import { createHash } from 'node:crypto';
import { TestPostingScope, TestPostingReport, type postingOutcomes } from '@rez-claims/contracts';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { buildTestRemittance, type TestRemittance } from '@rez-claims/x12';

type Profile = NonNullable<Parameters<typeof buildTestRemittance>[1]>;
type Outcome = (typeof postingOutcomes)[number];
type Report = ReturnType<typeof TestPostingReport.parse>;
const key = (claim: string, control: string, line: string) => [claim, control, line].join('/');

// Single test employer per isolated host. Bind expected posting to the preserved
// remittance, never to a pickup event, acknowledgment or reconstructed payment.
export async function inspectTestPosting(
  files: LocalFolderExchangeAdapter,
  batch: TestRemittance,
  profile: Profile,
  grant?: unknown,
  evidence?: unknown,
) {
  const auth = TestPostingScope.safeParse(grant);
  if (
    !(files instanceof LocalFolderExchangeAdapter) ||
    !auth.success ||
    auth.data.revision !== profile.revision
  )
    throw Error('POSTING_DISABLED');
  const scope = auth.data;
  const bytes = buildTestRemittance(batch, profile);
  if (createHash('sha256').update(bytes).digest('hex') !== scope.digest)
    throw Error('POSTING_SOURCE');
  const billing = profile.form === '837P' ? 'PB' : 'HB';
  const expected = batch.claims.flatMap((c) =>
    c.lines.map((l) => ({
      claim: c.reference,
      control: c.control,
      line: l.reference,
      billed: l.billed,
      allowed: l.billed - l.contractual,
      paid: l.paid,
      co45: l.contractual,
      pr3: l.responsibility,
    })),
  );
  const report = evidence === undefined ? undefined : TestPostingReport.safeParse(evidence);
  if (report && !report.success) throw Error('INVALID_POSTING_REPORT');
  const data = report?.data;
  if (
    data &&
    (data.employer !== scope.employer ||
      data.revision !== scope.revision ||
      data.digest !== scope.digest ||
      data.billing !== billing ||
      data.payee !== batch.payee ||
      data.trace !== batch.trace ||
      data.interchange !== batch.control)
  )
    throw Error('POSTING_SCOPE');
  const rows = new Map<string, Report['rows'][number]>();
  const events = new Set<string>();
  for (const row of data?.rows ?? []) {
    const id = key(row.claim, row.control, row.line);
    if (events.has(row.event) || rows.has(id)) throw Error('DUPLICATE_POSTING');
    events.add(row.event);
    if (row.reversedEvent !== undefined) {
      if (events.has(row.reversedEvent) || row.posted !== 0 || !row.workqueue)
        throw Error('INVALID_REVERSAL');
      events.add(row.reversedEvent);
    }
    rows.set(id, row);
  }
  const lines = expected.map((e) => {
    const id = key(e.claim, e.control, e.line);
    const row = rows.get(id);
    rows.delete(id);
    let outcome: Outcome = 'MISSING';
    if (row) {
      if (row.reversedEvent) {
        outcome = 'REVERSED';
      } else if (row.posted > e.paid || row.co45 !== e.co45 || row.pr3 !== e.pr3)
        outcome = 'VARIANCE';
      else if (row.posted === 0) outcome = 'ZERO';
      else if (row.posted < e.paid) outcome = 'PARTIAL';
      else outcome = row.workqueue ? 'UNMATCHED' : 'FULL';
    }
    return {
      ...e,
      outcome,
      posted: row?.posted ?? null,
      outstanding: row ? e.paid - row.posted : null,
      event: row?.event,
      workqueue: row?.workqueue,
    };
  });
  const unmatched = [...rows.values()].map((row) => row.event);
  const matched = !unmatched.length && lines.every((l) => l.outcome === 'FULL');
  const result = {
    billing,
    matched,
    lines,
    unmatched,
    source: data?.source,
    scope,
    trace: batch.trace,
    payee: batch.payee,
    interchange: batch.control,
  };
  if (!(await files.readVerifiedArchive(scope.digest))?.equals(bytes))
    throw Error('POSTING_SOURCE');
  // Save the complete observation and derived comparison. An amended report
  // requires a new source ID and cannot overwrite the original finding.
  if (data)
    await files.archive(
      'posting-' + data.source + '.json',
      Buffer.from(JSON.stringify({ data, result })),
    );
  return result;
}
