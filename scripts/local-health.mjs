import { execFileSync } from 'node:child_process';
import {
  AlertSettings,
  Alerts,
  FrameworkStatusSchema,
  IntakeResponse,
  Overview,
} from '@rez-claims/contracts';

async function read(path, schema, timeout = 5000) {
  const response = await fetch('http://127.0.0.1:4311/api/' + path, {
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  });
  if (!response.ok) throw new Error();
  return schema.parse(await response.json());
}
function compose(args) {
  return execFileSync('docker', ['compose', '--profile', 'app', ...args], {
    timeout: 10000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
let step = 'services';
try {
  const healthy = compose([
    'ps',
    '--status',
    'running',
    '--format',
    '{{.Service}} {{.Health}}',
  ]).split('\n');
  for (const service of ['worker', 'api', 'web', 'postgres']) {
    if (!healthy.includes(service + ' healthy')) throw new Error();
  }
  step = 'synthetic_configuration';
  await read('status', FrameworkStatusSchema);
  step = 'review_queue';
  const started = Date.now();
  const queue = await read('operations', Overview, 35000);
  const queueMs = Date.now() - started;
  if (queue.rows.some((row) => row.version === undefined)) {
    step = 'review_queue_api_version';
    throw new Error();
  }
  step = 'intake';
  const { receipts } = await read('intake', IntakeResponse);
  step = 'alerts';
  const settings = AlertSettings.parse({
    review: process.env.CLAIMS_REVIEW_MINUTES,
    response: process.env.CLAIMS_RESPONSE_MINUTES,
    worker: process.env.CLAIMS_WORKER_MINUTES,
  });
  const alerts = await read('local-alerts?' + new URLSearchParams(settings), Alerts);
  step = 'journal';
  const counts = JSON.parse(
    compose([
      'exec',
      '-T',
      'postgres',
      'psql',
      '-XAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'claims_local',
      '-d',
      'claims_local',
      '-c',
      `
 SELECT json_build_object(
  'responseVerificationFailures',(SELECT count(*) FROM local_documents WHERE response_failed_at IS NOT NULL),
 'blockedBatches',(SELECT count(*) FROM local_batches WHERE problem IS NOT NULL),
  'publicationFailures',(SELECT count(*) FROM local_documents WHERE failed_at IS NOT NULL),
  'localResponseRejected',(SELECT count(*) FROM local_claims WHERE remit_state='REJECTED'),
  'localResponsePending',(SELECT count(*) FROM local_claims WHERE remit_state='SENT'),
  'bankMismatches',(SELECT count(*) FROM local_claims c JOIN local_events e ON e.claim_id=c.id WHERE e.action='BANK_MISMATCH' AND c.payment_state='INITIATED'),
 'approvedPendingReservation',(SELECT count(*) FROM local_events WHERE action='APPROVE' AND consumed_at IS NULL),
 'awaitingFunds',(SELECT count(*) FROM local_claims WHERE payment_state='AWAITING_FUNDS'),
  'localOnHold',(SELECT count(*) FROM local_claims WHERE claim_state='HELD'),
  'jobsRunning',(SELECT count(*) FROM claim_jobs WHERE status='RUNNING'),
  'jobsReady',(SELECT count(*) FROM claim_jobs WHERE status='READY'),
  'deadLetters',(SELECT count(*) FROM dead_letters),
  'unreportedDeadLetters',(SELECT count(*) FROM dead_letters WHERE alerted_at IS NULL),
  'deliveryUnconfirmed',(SELECT count(*) FROM outbound_files WHERE delivered_at IS NULL),
  'responsePending',(SELECT count(*) FROM outbound_files WHERE delivered_at IS NOT NULL AND ack_state='PENDING'),
  'responseRejected',(SELECT count(*) FROM outbound_files WHERE ack_state='REJECTED')
 )`,
    ]),
  );
  if (Object.values(counts).some((n) => !Number.isSafeInteger(n) || n < 0)) throw new Error();
  // Counts can overlap. A missing approval can also invalidate the 835 history.
  const evidence = {
    reservationConflicts: queue.rows.filter((r) => r.reservationIssue).length,
    missingBatchApprovals: queue.rows.filter((r) => r.missingBatchApproval).length,
    missingPaymentActors: queue.rows.filter((r) => r.missingPaymentActor).length,
    remittanceConflicts: queue.rows.filter((r) => r.responseIssue).length,
    approvalAuditConflicts: queue.rows.filter((r) => r.approvalAuditIssue).length,
  };
  const review =
    Object.values(evidence).some((count) => count > 0) ||
    alerts.total > 0 ||
    counts.responseVerificationFailures > 0 ||
    counts.bankMismatches > 0 ||
    counts.awaitingFunds > 0 ||
    counts.blockedBatches > 0 ||
    counts.publicationFailures > 0 ||
    counts.localResponseRejected > 0 ||
    counts.deadLetters > 0 ||
    counts.deliveryUnconfirmed > 0 ||
    counts.responseRejected > 0;
  console.log(
    JSON.stringify({
      status: review ? 'review' : 'healthy',
      mode: 'synthetic',
      queueClaims: queue.rows.length,
      queueRuns: queue.runs.length,
      queueMs,
      receipts: receipts.length,
      activeAlerts: alerts.total,
      archivedRepliesToConfirm: queue.rows.filter((r) => r.pendingReply && !r.responseIssue).length,
      ...evidence,
      duplicates: receipts.filter((r) => r.duplicateOf).length,
      ...counts,
    }),
  );
  if (review) process.exitCode = 2;
} catch {
  console.error(JSON.stringify({ status: 'unavailable', step }));
  process.exitCode = 1;
}
