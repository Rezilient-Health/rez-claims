import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { TestPostingScope, TestPostingReport, type postingOutcomes } from '@rez-claims/contracts';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { buildTestRemittance, type TestRemittance } from '@rez-claims/x12';

type Profile = NonNullable<Parameters<typeof buildTestRemittance>[1]>;
type Outcome = (typeof postingOutcomes)[number];
type Report = ReturnType<typeof TestPostingReport.parse>;
const key = (claim: string, control: string, line: string) => [claim, control, line].join('/');

// A report may carry forward an unchanged event, but a source or event
// cannot be the upstream reference it is meant to corroborate.
function requireIndependentPosting(batch: TestRemittance, ...reports: Report[]) {
  const reserved = new Set([batch.trace, batch.payee]);
  for (const claim of batch.claims) {
    reserved.add(claim.reference);
    reserved.add(claim.control);
    for (const line of claim.lines) reserved.add(line.reference);
  }
  for (const report of reports) {
    reserved.add(report.employer);
    reserved.add(report.revision);
    for (const row of report.rows) {
      reserved.add(row.claim);
      reserved.add(row.control);
      reserved.add(row.line);
    }
  }
  for (const report of reports) {
    if (reserved.has(report.source)) throw Error('POSTING_IDENTITY');
    reserved.add(report.source);
  }
  for (const report of reports) {
    for (const row of report.rows) {
      if (reserved.has(row.event) || (row.reversedEvent && reserved.has(row.reversedEvent)))
        throw Error('POSTING_IDENTITY');
    }
  }
}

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
      service: {
        procedure: l.procedure,
        modifiers: l.modifiers ?? [],
        ...(l.revenue !== undefined && { revenue: l.revenue }),
        date: l.date,
        units: l.units,
      },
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
  const original = scope.originalReport;
  const linked = new Map<string, number>();
  if (original) {
    if (!data || data.source === original.source || !data.rows.some((r) => r.reversedEvent))
      throw Error('INVALID_REVERSAL_SOURCE');
    const proof = await files.readPostingReport(original.source, original.sha256);
    const archived = JSON.parse(proof.toString());
    const prior = TestPostingReport.parse(archived.data);
    const authority = TestPostingScope.parse(archived.result?.scope);
    if (
      prior.source !== original.source ||
      Date.parse(prior.observedAt) >= Date.parse(data.observedAt) ||
      authority.employer !== scope.employer ||
      authority.digest !== scope.digest ||
      authority.revision !== scope.revision ||
      prior.employer !== data.employer ||
      prior.revision !== data.revision ||
      prior.digest !== data.digest ||
      prior.billing !== data.billing ||
      prior.trace !== data.trace ||
      prior.payee !== data.payee ||
      prior.interchange !== data.interchange
    )
      throw Error('INVALID_REVERSAL_SOURCE');
    requireIndependentPosting(batch, prior, data);
    const services = new Map(expected.map((e) => [key(e.claim, e.control, e.line), e.service]));
    const originals = new Map(prior.rows.map((p) => [p.event, p]));
    const uniqueLines = new Set(prior.rows.map((p) => key(p.claim, p.control, p.line)));
    if (originals.size !== prior.rows.length || uniqueLines.size !== prior.rows.length)
      throw Error('INVALID_REVERSAL_SOURCE');
    const reversedEvents = new Set(
      prior.rows.flatMap((p) => (p.reversedEvent ? [p.reversedEvent] : [])),
    );
    for (const row of data.rows) {
      // Linked reports may repeat unchanged service observations. Corrections
      // must use fresh events, including on lines outside the reversal.
      const existing = originals.get(row.event);
      if (reversedEvents.has(row.event) || (existing && !isDeepStrictEqual(existing, row)))
        throw Error('INVALID_REVERSAL_SOURCE');
      if (!row.reversedEvent) continue;
      const previous = originals.get(row.reversedEvent);
      const service = key(row.claim, row.control, row.line);
      if (
        !previous ||
        previous.reversedEvent ||
        previous.posted <= 0 ||
        key(previous.claim, previous.control, previous.line) !== service ||
        !services.has(service) ||
        !isDeepStrictEqual(services.get(service), previous.service) ||
        !isDeepStrictEqual(previous.service, row.service) ||
        originals.has(row.event)
      )
        throw Error('INVALID_REVERSAL_SOURCE');
      linked.set(service, previous.posted);
    }
  } else if (data) requireIndependentPosting(batch, data);
  const lines = expected.map((e) => {
    const id = key(e.claim, e.control, e.line);
    const row = rows.get(id);
    rows.delete(id);
    let outcome: Outcome = 'MISSING';
    const serviceVerified = !!row && isDeepStrictEqual(row.service, e.service);
    if (row && !serviceVerified) outcome = 'UNMATCHED';
    else if (row) {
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
      ...(row?.reversedEvent &&
        original && {
          originalPosting: {
            source: original.source,
            event: row.reversedEvent,
            posted: linked.get(id)!,
          },
        }),
      serviceVerified,
      observedService: row?.service ?? null,
      observedCents: row?.posted ?? null,
      posted: serviceVerified ? row.posted : null,
      outstanding: serviceVerified ? e.paid - row.posted : null,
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
