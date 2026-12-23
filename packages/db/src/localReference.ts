import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Reference, referenceTemplate, Schedule, parseRoster, Roster } from '@rez-claims/contracts';
import type { ReferenceIssue } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

type Imported = { id: string; version: string; content: unknown; digest: string };

// Verify provenance in bulk so one damaged import cannot hide unrelated choices.
export async function verifiedImports(tx: Prisma.TransactionClient, refs: Imported[]) {
  const valid = new Map<string, Reference>();
  if (!refs.length) return valid;
  const events = await tx.audit_events.findMany({
    where: { entity: 'local_reference', entity_id: { in: refs.map(r => r.id) } },
    select: { entity_id: true, actor: true, action: true, employee_id: true, employee_role: true },
  });
  const confirmed = new Map<string, boolean>();
  for (const event of events) {
    confirmed.set(event.entity_id,
      !confirmed.has(event.entity_id) && event.action === 'DRAFT_IMPORTED' &&
      event.actor === 'simulated reviewer' &&
      event.employee_role === (event.employee_id === null ? null : 'admin'));
  }
  for (const ref of refs) {
    if (!confirmed.get(ref.id)) continue;
    const parsed = Reference.safeParse(ref.content);
    if (parsed.success && parsed.data.version === ref.version && digest(parsed.data) === ref.digest)
      valid.set(ref.version, parsed.data);
  }
  return valid;
}

export async function verifiedReference(tx: Prisma.TransactionClient, batch: {
  reference_version: string | null;
  reference: Imported | null;
}) {
  if (batch.reference_version === null && batch.reference === null) return null;
  if (!batch.reference || batch.reference.version !== batch.reference_version)
    throw Error('REFERENCE_CHANGED');
  const verified = await verifiedImports(tx, [batch.reference]);
  const saved = verified.get(batch.reference_version);
  if (!saved) throw Error('REFERENCE_CHANGED');
  return saved;
}

// This profile is exclusively for generated local runs. Keep the original
// import order for the hash, while checking database rows by their stable IDs.
export function localProposal(input: Reference | null) {
  const { entries, effectiveFrom, effectiveThrough } = input ?? referenceTemplate;
  return Schedule.parse({
    version: input?.version ?? 'SYN-LOCAL-V1',
    status: 'PROPOSED',
    signedBy: null,
    sourceDocRef: 'SYN-FIXTURE',
    sourceSha256: digest(entries),
    effectiveFrom,
    effectiveThrough,
    entries,
  });
}
type Stored = Prisma.fee_schedulesGetPayload<{ include: { entries: true } }>;
export function matchesProposal(row: Stored | null, expected: Schedule) {
  return !!row && row.status === 'PROPOSED' && row.signed_by === null && matchesImportedTerms(row, expected);
}

// Import replay compares the attested terms independently of a later approval.
// Local fixture processing still requires the original unsigned proposal.
export function matchesImportedTerms(row: Stored, expected: Schedule) {
  if (
    row.version !== expected.version ||
    row.source_doc_ref !== expected.sourceDocRef ||
    row.source_sha256 !== expected.sourceSha256 ||
    row.import_hash !== digest(expected) ||
    row.effective_from.valueOf() !== Date.parse(expected.effectiveFrom) ||
    row.effective_through.valueOf() !== Date.parse(expected.effectiveThrough) ||
    row.entries.length !== expected.entries.length
  )
    return false;
  const byId = new Map(row.entries.map((e) => [e.entry_id, e]));
  return expected.entries.every((e) =>
    isDeepStrictEqual(byId.get(e.id), {
      schedule_id: row.id,
      entry_id: e.id,
      setting: e.setting,
      code_system: e.codeSystem,
      code_start: e.codeStart,
      code_end: e.codeEnd,
      modifiers: e.modifiers,
      basis: e.basis,
      rate_cents: e.rateCents,
      percent_bps: e.percentBps,
    }),
  );
}

export async function verifiedSchedule(
  tx: Prisma.TransactionClient,
  batch: string,
  scheduleId: string,
) {
  const run = await tx.local_batches.findUniqueOrThrow({
    where: { id: batch },
    select: { reference_version: true, reference: true },
  });
  const saved = await verifiedReference(tx, run);
  const expected = localProposal(saved);
  const row = await tx.fee_schedules.findUnique({
    where: { id: scheduleId },
    include: { entries: true },
  });
  if (!row || !matchesProposal(row, expected)) throw Error('SCHEDULE_CHANGED');
  return { schedule: row, reference: saved ?? Reference.parse(referenceTemplate) };
}

export async function verifiedRoster(
  tx: Prisma.TransactionClient,
  reference: Reference,
  id: string,
) {
  const row = await tx.roster_snapshots.findUnique({ where: { id } });
  if (!row || !matchesRoster(row, reference)) throw Error('ROSTER_CHANGED');
  return { id, sourceHash: row.source_hash, records: Roster.parse(row.records) };
}

function matchesRoster(row: { records: unknown; source_hash: string }, reference: Reference) {
  const parsed = Roster.safeParse(row.records);
  return (
    row.source_hash === digest(reference.roster) &&
    parsed.success &&
    isDeepStrictEqual(parsed.data, parseRoster(reference.roster))
  );
}

// Only opaque version and verified snapshot IDs cross into the worklist query.
// A corrupt saved reference is isolated to the runs that selected it.
export async function referenceIndex(tx: Prisma.TransactionClient, versions: (string | null)[]) {
  const names = [...new Set(versions.filter((v): v is string => v !== null))];
  const refs = await tx.local_references.findMany({
    where: { version: { in: names } },
    select: { id: true, version: true, content: true, digest: true },
  });
  const catalog = await verifiedImports(tx, refs);
  const expected = [...new Set(versions)].map((version) => {
    try {
      const saved = version === null ? null : catalog.get(version);
      if (saved === undefined) return { version };
      const reference = saved ?? Reference.parse(referenceTemplate);
      return { version, proposal: localProposal(saved), reference, hash: digest(reference.roster) };
    } catch {
      return { version };
    }
  });
  const schedules = await tx.fee_schedules.findMany({
    where: { version: { in: expected.flatMap((r) => (r.proposal ? [r.proposal.version] : [])) } },
    include: { entries: true },
  });
  const rosters = await tx.roster_snapshots.findMany({
    where: { source_hash: { in: expected.flatMap((r) => (r.hash ? [r.hash] : [])) } },
  });
  const byVersion = new Map(schedules.map((s) => [s.version, s]));
  const byHash = new Map(rosters.map((r) => [r.source_hash, r]));
  return expected.map(({ version, proposal, reference, hash }) => {
    const schedule = proposal && byVersion.get(proposal.version);
    const roster = hash && byHash.get(hash);
    return {
      version,
      valid: !!proposal,
      schedule: schedule && matchesProposal(schedule, proposal!) ? schedule.id : null,
      roster: roster && matchesRoster(roster, reference!) ? roster.id : null,
    };
  });
}

// Keep current evidence separate from the reasons recorded at intake.
export async function issueLookup(tx: Prisma.TransactionClient, versions: (string | null)[]) {
  const pins = new Map((await referenceIndex(tx, versions)).map((row) => [row.version, row]));
  return (
    version: string | null,
    review: unknown,
    patientIssue: boolean,
    duplicateIssue: boolean,
    submissionIssue = false,
  ) => {
    const issues: ReferenceIssue[] = patientIssue ? ['PATIENT_LINK_MISMATCH'] : [];
    if (submissionIssue) issues.push('SUBMISSION_MISMATCH');
    if (duplicateIssue) issues.push('DUPLICATE_EVIDENCE_MISMATCH');
    if (!review) return issues.length ? { referenceIssues: issues } : {};
    const pin = pins.get(version);
    if (!pin?.valid) issues.push('REFERENCE_MISMATCH');
    else {
      const record = review as { schedule?: string; roster?: string };
      if (!pin.schedule || pin.schedule !== record.schedule) issues.push('SCHEDULE_MISMATCH');
      if (!pin.roster || pin.roster !== record.roster) issues.push('ROSTER_MISMATCH');
    }
    return issues.length ? { referenceIssues: issues } : {};
  };
}
