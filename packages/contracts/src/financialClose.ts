import { syntheticPreparer, syntheticApprover } from './reservationActors.js';
import { postingTimeKey } from './posting.js';
import { z } from 'zod';
import type { LocalRuns } from './localRun.js';
import { ledgerMatches, paymentRegister, registerOnHold } from './register.js';
import { remittanceLinesAgree } from './paymentRecords.js';

const cents = z.int().nonnegative();
const scope = z.strictObject({
  enabled: z.literal(true),
  role: z.literal('finance'),
  employee: z.uuid(),
  batch: z.uuid(),
  claim: z.uuid(),
  version: z.int().nonnegative(),
  reviewedAt: z.iso.datetime(),
});
// Finance receives these observations from the posting source. Neither an
// accepted 999 nor a settlement is evidence that Epic released the payment.
const milestone = z.strictObject({ reference: z.uuid(), at: z.iso.datetime() });
const report = z.strictObject({
  batch: z.uuid(),
  trace: z.uuid(),
  claimReference: z.string().min(1),
  billing: z.enum(['PB', 'HB']),
  bankReference: z.uuid(),
  document: z.uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  source: z.uuid(),
  confirmed: z.literal(true),
  observedAt: z.iso.datetime(),
  epicImport: milestone.extend({ status: z.enum(['ACCEPTED', 'REJECTED']) }).optional(),
  cashRelease: milestone.optional(),
  lines: z
    .array(
      z.strictObject({
        event: z.uuid(),
        line: z.int().positive(),
        posted: cents,
        adjustment: cents,
        workqueue: z.uuid().optional(),
        reversalOf: z.uuid().optional(),
      }),
    ),
});

// Recheck the snapshot at the Finance boundary. Revisions order the journal
// because document and event timestamps can come from different clocks.
function closeHistoryAgrees(
  run: LocalRuns[number],
  claim: LocalRuns[number]['claims'][number],
  reviewedAt: string,
) {
  const cutoff = postingTimeKey(reviewedAt);
  const doc = claim.documents.find(d => d.kind === '835');
  if (!['INITIATION', 'SETTLEMENT'].includes(run.trigger) ||
      !doc?.sentAt || !doc.respondedAt || !doc.sha256 || !/^[a-f0-9]{64}$/.test(doc.sha256) || !doc.summary ||
      !remittanceLinesAgree(claim) || doc.requested || claim.pendingReply ||
      !z.iso.datetime().safeParse(doc.sentAt).success ||
      !z.iso.datetime().safeParse(doc.respondedAt).success ||
      postingTimeKey(doc.sentAt) > postingTimeKey(doc.respondedAt) || postingTimeKey(doc.respondedAt) > cutoff)
    return false;
  const unique = (action: string) => {
    const matches = claim.events.filter(e => e.action === action);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const approval = unique('APPROVE'), reserve = unique('RESERVE'), initiation = unique('INITIATE');
  const settlement = unique('SETTLE'), release = unique('REMITTANCE_SENT');
  const reply = unique('999_ACCEPTED'), close = unique('RECONCILE');
  if (!approval || !reserve || !initiation || !settlement?.bank_reference || !release || !reply || !close ||
      approval.actor !== 'simulated reviewer' || reserve.actor !== 'simulated approver' ||
      approval.actor_id !== syntheticPreparer || reserve.actor_id !== syntheticApprover ||
      approval.amount !== doc.summary.amount || !approval.consumedAt ||
      !z.iso.datetime().safeParse(approval.consumedAt).success || postingTimeKey(approval.consumedAt) > cutoff ||
      initiation.actor !== 'local bank' || settlement.actor !== 'local bank' ||
      release.actor !== 'worker' || reply.actor !== 'synthetic gateway' || close.actor !== 'simulated finance' ||
      claim.events.some(e => ['999_REJECTED', 'TA1_REJECTED'].includes(e.action))) return false;
  const history = [approval, reserve, initiation, settlement, release, reply, close];
  const revisions = history.map(e => e.revision ?? 0);
  if (history.some(e => !z.iso.datetime().safeParse(e.at).success || postingTimeKey(e.at) > cutoff) ||
      new Set(revisions).size !== history.length ||
      revisions.some(r => !Number.isSafeInteger(r) || r <= 0 || r > claim.version)) return false;
  const milestone = run.trigger === 'SETTLEMENT' ? settlement : initiation;
  if (!(approval.revision! < reserve.revision! && reserve.revision! < initiation.revision! &&
        initiation.revision! < settlement.revision! && settlement.revision! < close.revision! &&
        milestone.revision! < release.revision! && release.revision! < reply.revision! &&
        reply.revision! < close.revision!)) return false;

  // Local releases have one bank reference and one document per claim.
  // Check the entire run, even when Finance selected only one claim.
  const bank = settlement.bank_reference.toLowerCase();
  if (claim.bankDispatch && (claim.bankDispatch.state !== 'ACCEPTED' ||
      claim.bankDispatch.reference.toLowerCase() !== bank)) return false;
  return !run.claims.some(other =>
    other.documents.some(d => d !== doc && (d.id.toLowerCase() === doc.id.toLowerCase() ||
      (d.kind === '835' && d.sha256 === doc.sha256))) ||
    other.events.some(e => (e !== settlement && e.bank_reference?.toLowerCase() === bank) ||
      (e.action === 'PAYMENT_RETURNED' && e.evidence_ref?.toLowerCase() === bank)) ||
    (other !== claim && other.bankDispatch && other.bankDispatch.state !== 'PENDING' &&
      other.bankDispatch.reference.toLowerCase() === bank));
}

// Internal comparison only. The authenticated host supplies the fresh run and
// claim grant. Local 835 summaries use ordinal lines and no member liability.
export function compareLocalClose(run: LocalRuns[number], grant?: unknown, input?: unknown) {
  const access = scope.safeParse(grant);
  if (!access.success || access.data.batch !== run.id || run.s3Demo) throw Error('CLOSE_DISABLED');
  const auth = access.data;
  const claims = run.claims.filter((c) => c.id === auth.claim);
  const claim = claims[0];
  if (claims.length !== 1 || !claim || claim.version !== auth.version) throw Error('REFRESH_CLAIM');
  const row = paymentRegister(run).rows.find((r) => r.trace === claim.id);
  const doc = claim.documents.find((d) => d.kind === '835');
  const hold = (reason: string) => ({
    route: 'FINANCE_DISPUTE' as const,
    ticket: 'RP-1802',
    reason,
    auth,
  });
  if (
    !run.ready ||
    run.problem ||
    !run.funded ||
    !ledgerMatches(run) ||
    registerOnHold(run) ||
    !row ||
    row.verification === 'Needs verification'
  )
    return hold('Verify ledger, payment approval and bank history');
  if (row.verification === 'Verified' && !closeHistoryAgrees(run, claim, auth.reviewedAt))
    return hold('Verify the settlement, 835 publication, acknowledgment and reconciliation history');
  if (row.returnedCents) return hold('Review the bank return and prior posting before recovery');
  if (
    !row.reference ||
    !doc?.sent ||
    !doc.sha256 ||
    !doc.summary ||
    !doc.sentAt ||
    !claim.submission ||
    !remittanceLinesAgree(claim) ||
    row.verification !== 'Verified'
  )
    return { route: 'WAIT_FOR_SETTLEMENT' as const, auth };
  if (input === undefined) return { route: 'REQUEST_POSTING' as const, auth };
  const evidence = report.safeParse(input);
  if (!evidence.success) throw Error('INVALID_POSTING');
  const data = evidence.data;
  const sent = postingTimeKey(doc.sentAt);
  const upstream = new Set([run.id.toLowerCase(), row.reference.toLowerCase(), auth.employee.toLowerCase()]);
  // Internal reservation and payment evidence cannot corroborate an Epic
  // posting, even when Finance selects only one claim from a payment run.
  for (const group of run.reservationGroups ?? []) upstream.add(group.trace.toLowerCase());
  for (const item of run.claims) {
    upstream.add(item.id.toLowerCase());
    upstream.add(item.receipt.toLowerCase());
    if (item.personId) upstream.add(item.personId.toLowerCase());
    if (item.bankDispatch && item.bankDispatch.state !== 'PENDING')
      upstream.add(item.bankDispatch.reference.toLowerCase());
    for (const document of item.documents) upstream.add(document.id.toLowerCase());
    for (const event of item.events) {
      if (event.actor_id) upstream.add(event.actor_id.toLowerCase());
      if (event.bank_reference) upstream.add(event.bank_reference.toLowerCase());
      if (event.evidence_ref)
        upstream.add(event.evidence_ref.toLowerCase());
    }
  }
  if (
    data.batch !== run.id ||
    data.trace !== claim.id ||
    data.claimReference !== claim.submission.claimReference ||
    data.billing !== (claim.submission.type === '837P' ? 'PB' : 'HB') ||
    data.bankReference !== row.reference ||
    data.document !== doc.id ||
    data.digest !== doc.sha256 ||
    postingTimeKey(data.observedAt) < sent ||
    postingTimeKey(data.observedAt) > postingTimeKey(auth.reviewedAt) ||
    upstream.has(data.source.toLowerCase())
  )
    throw Error('POSTING_MISMATCH');
  const stage = !data.epicImport ? 'IMPORT_PENDING' as const :
    data.epicImport.status === 'REJECTED' ? 'IMPORT_REJECTED' as const :
    !data.cashRelease ? 'RELEASE_PENDING' as const : 'RELEASED' as const;
  if ((data.cashRelease && data.epicImport?.status !== 'ACCEPTED') ||
      (stage === 'IMPORT_REJECTED' && data.lines.length) ||
      (stage === 'RELEASED' && !data.lines.length)) throw Error('INVALID_POSTING');
  let boundary = sent;
  for (const checkpoint of [data.epicImport, data.cashRelease]) {
    if (!checkpoint) continue;
    const id = checkpoint.reference.toLowerCase();
    const at = postingTimeKey(checkpoint.at);
    if (upstream.has(id) || id === data.source.toLowerCase() ||
        at < boundary || at > postingTimeKey(data.observedAt)) throw Error('POSTING_MISMATCH');
    upstream.add(id);
    boundary = at;
  }
  for (const line of data.lines) {
    if (!line.workqueue) continue;
    const queue = line.workqueue.toLowerCase();
    if (queue === data.source.toLowerCase() || upstream.has(queue)) throw Error('INVALID_POSTING');
  }
  for (const line of data.lines) if (line.workqueue) upstream.add(line.workqueue.toLowerCase());
  const observations = new Map(data.lines.map((l) => [l.line, l]));
  const events = data.lines.flatMap((l) => (l.reversalOf ? [l.event, l.reversalOf] : [l.event]));
  if (
    events.some((id) => upstream.has(id.toLowerCase()) || id.toLowerCase() === data.source.toLowerCase()) ||
    new Set(events.map((id) => id.toLowerCase())).size !== events.length ||
    observations.size !== data.lines.length ||
    data.lines.some((l) => l.reversalOf && (!l.workqueue || l.posted !== 0))
  )
    throw Error('INVALID_POSTING');
  const lines = doc.summary.lines.map((line, i) => {
    const item = observations.get(i + 1);
    observations.delete(i + 1);
    const allowed = line.billed - line.adjustment!;
    return {
      line: i + 1,
      billed: line.billed,
      allowed,
      adjustment: line.adjustment,
      remitted: line.paid,
      posted: item?.posted ?? null,
      postedAdjustment: item?.adjustment ?? null,
      // Preserve observed cents for Finance even when application is disputed.
      workqueue: !!item?.workqueue,
      reversed: !!item?.reversalOf,
      outstanding: item && !item.workqueue ? allowed - item.posted : null,
      matched:
        !!item &&
        !item.workqueue &&
        !item.reversalOf &&
        item.posted === allowed &&
        item.adjustment === line.adjustment,
    };
  });
  const matched =
    !observations.size && lines.every((l) => l.matched) && row.paidCents === doc.summary.amount;
  return {
    stage,
    ...(stage === 'IMPORT_PENDING' ? hold('Request Epic import evidence from WakeMed') :
      stage === 'IMPORT_REJECTED' ? hold('Review the Epic rejection with WakeMed before correction') :
      stage === 'RELEASE_PENDING' ? hold('Request Cash Management release evidence from WakeMed') :
      matched
      ? { route: 'FINANCE_SIGN_OFF' as const, auth }
      : hold('Trace posting differences by service before adjustment')),
    evidence: data,
    lines,
    bankPaid: row.paidCents,
    remitted: doc.summary.amount,
    unlinked: [...observations.keys()],
  };
}

// Compare mapped lines before summing. Opposite differences must remain
// visible even when the report total agrees with the remittance.
type PostingAmounts = {
  workqueue?: boolean; reversed?: boolean;
  allowed: number; adjusted: number; posted: number | null; postedAdjustment: number | null;
};
export function postingVariances(lines: readonly PostingAmounts[], unlinked: number) {
  if (unlinked || !lines.length) return null;
  const totals = { below: 0, above: 0, adjustmentBelow: 0, adjustmentAbove: 0 };
  for (const line of lines) {
    if (line.workqueue || line.reversed || line.posted === null || line.postedAdjustment === null) return null;
    const payment = line.posted - line.allowed;
    const adjustment = line.postedAdjustment - line.adjusted;
    totals.below += Math.max(0, -payment);
    totals.above += Math.max(0, payment);
    totals.adjustmentBelow += Math.max(0, -adjustment);
    totals.adjustmentAbove += Math.max(0, adjustment);
  }
  if (!Object.values(totals).every(Number.isSafeInteger)) throw Error('UNSAFE_TOTAL');
  return totals;
}

// A trusted host supplies one current grant per selected claim and independently
// retrieved posting evidence. Keep the projection free of patient and bank IDs.
export function postingPosition(
  run: LocalRuns[number],
  selected: readonly { grant: unknown; posting?: unknown }[],
) {
  if (!selected.length) throw Error('CLOSE_DISABLED');
  const viewer = scope.safeParse(selected[0]!.grant).data?.employee;
  if (!viewer) throw Error('CLOSE_DISABLED');
  const seen = new Set<string>(),
    sources = new Map<string, string>(),
    queues = new Set<string>(),
    events = new Set<string>();
  const register = paymentRegister(run);
  const linked: PostingAmounts[] = [];
  const comparable: PostingAmounts[] = [];
  const rows = selected.map(({ grant, posting }) => {
    const check = compareLocalClose(run, grant, posting);
    if (check.auth.employee !== viewer) throw Error('CLOSE_DISABLED');
    const id = check.auth.claim;
    if (seen.has(id)) throw Error('DUPLICATE_SELECTION');
    seen.add(id);
    const item = register.rows.find((r) => r.trace === id);
    const claim = run.claims.find((c) => c.id === id);
    if (
      !item ||
      !claim?.submission ||
      !run.ready ||
      run.problem ||
      !run.funded ||
      registerOnHold(run) ||
      !ledgerMatches(run) ||
      (check.route === 'FINANCE_DISPUTE' && !item.returnedCents && !('evidence' in check)) ||
      item.verification === 'Needs verification'
    )
      throw Error('VERIFY_REGISTER');
    const { type, billedCents: billed } = claim.submission;
    const allowed = item.approvedCents;
    if (billed < allowed || allowed !== item.outstandingCents + item.paidCents)
      throw Error('VERIFY_REGISTER');
    const base = {
      type,
      billed,
      allowed,
      adjusted: billed - allowed,
      // Show a verified remittance even before posting arrives. Never infer
      // its amount from the bank or treat a pending release as zero.
      remitted: item.verification === 'Verified'
        ? claim.documents.find(d => d.kind === '835')!.summary!.amount : null,
      paid: item.paidCents,
      returned: item.returnedCents,
      outstanding: item.outstandingCents,
    };
    if (!('lines' in check) || !check.lines)
      return {
        ...base,
        posted: null,
        postingDifference: null,
        status: item.returnedCents
          ? 'Returned'
          : check.route === 'REQUEST_POSTING'
            ? 'Posting pending'
            : 'Settlement or remittance pending',
      };
    for (const checkpoint of [check.evidence.epicImport, check.evidence.cashRelease]) {
      if (!checkpoint) continue;
      const id = checkpoint.reference.toLowerCase();
      if (events.has(id) || queues.has(id) || sources.has(id)) throw Error('DUPLICATE_POSTING_EVENT');
      events.add(id);
    }
    const source = check.evidence.source.toLowerCase();
    if (events.has(source) || queues.has(source)) throw Error('DUPLICATE_POSTING_EVENT');
    // A shared report is one dated observation, even when split across claims.
    const observed = postingTimeKey(check.evidence.observedAt);
    if (sources.has(source) && sources.get(source) !== observed) throw Error('POSTING_MISMATCH');
    sources.set(source, observed);
    for (const line of check.evidence.lines) {
      if (!line.workqueue) continue;
      const queue = line.workqueue.toLowerCase();
      if (events.has(queue) || sources.has(queue)) throw Error('DUPLICATE_POSTING_EVENT');
      queues.add(queue);
    }
    for (const line of check.evidence.lines) {
      for (const event of line.reversalOf ? [line.event, line.reversalOf] : [line.event]) {
        if (events.has(event.toLowerCase()) || sources.has(event.toLowerCase()) || queues.has(event.toLowerCase()))
          throw Error('DUPLICATE_POSTING_EVENT');
        events.add(event.toLowerCase());
      }
    }
    const amounts = check.lines.map(line => ({ ...line, adjusted: line.adjustment! }));
    if (check.stage !== 'RELEASED')
      return { ...base, posted: null, postingDifference: null, stage: check.stage, status: 'Posting discrepancy' };
    linked.push(...amounts);
    // Only whole claims with independent, complete evidence enter the comparison.
    if (!check.unlinked.length && postingVariances(amounts, 0)) comparable.push(...amounts);
    const posted =
      check.unlinked.length || check.lines.some((l) => l.workqueue || l.posted === null)
        ? null
        : check.lines.reduce((n, l) => n + l.posted!, 0);
    return {
      ...base,
      stage: check.stage,
      posted,
      postingDifference: posted === null ? null : allowed - posted,
      status:
        check.route === 'FINANCE_SIGN_OFF' ? 'Ready for Finance review' : 'Posting discrepancy',
    };
  });
  function sum(
    k:
      | 'billed'
      | 'allowed'
      | 'adjusted'
      | 'paid'
      | 'remitted'
      | 'returned'
      | 'outstanding'
      | 'posted'
      | 'postingDifference',
  ) {
    const total = rows.reduce((n, r) => n + BigInt(r[k] ?? 0), 0n);
    if (!Number.isSafeInteger(Number(total))) throw Error('UNSAFE_TOTAL');
    return Number(total);
  }
  const unknown = rows.filter((r) => r.posted === null).length;
  const count = (status: string) => rows.filter(row => row.status === status).length;
  const matched = count('Ready for Finance review');
  return {
    rows,
    followUp: {
      matched,
      postingPending: count('Posting pending'),
      settlementOrRemittancePending: count('Settlement or remittance pending'),
      returned: count('Returned'),
      discrepancies: count('Posting discrepancy'),
      comparableLines: comparable.length,
      comparableVariances: postingVariances(comparable, 0),
    },
    totals: {
      billed: sum('billed'),
      allowed: sum('allowed'),
      adjusted: sum('adjusted'),
      paid: sum('paid'),
      returned: sum('returned'),
      remitted: rows.some(r => r.remitted === null) ? null : sum('remitted'),
      outstanding: sum('outstanding'),
      unknown,
      posted: unknown ? null : sum('posted'),
      variances: unknown ? null : postingVariances(linked, 0),
      postingDifference: unknown ? null : sum('postingDifference'),
      discrepancies: count('Posting discrepancy'),
    },
  };
}
