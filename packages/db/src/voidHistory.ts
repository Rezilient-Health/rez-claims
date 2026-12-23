import { voidKeys } from './voidControls.js';
import { createHash } from 'node:crypto';
import type { ManagedSettings, ProcessingPolicy } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Assignment = ManagedSettings['receipts'][number];
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Recheck the evidence behind the step labels before displaying or advancing a
// void. A revision can retain an offset, but it cannot supply a new signature
// for the settlement on which that offset was based.
export async function invalidVoidHistory(
  tx: Prisma.TransactionClient,
  policy: ProcessingPolicy,
  assignments: Assignment[],
) {
  const invalid = new Set<string>();
  if (!assignments.length) return invalid;
  const indexed = new Map(assignments.map(a => [a.id + '/' + a.ordinal, a]));
  const records = await tx.$queryRaw<Array<{
    claim: string; task: string; assignment: string; original: string;
    step: string | null; signed: boolean; key: string; delta: bigint | null;
    document: string | null; at: Date; controls: string[];
  }>>`
    WITH tasks AS (
      SELECT id, receipt_id::text || '/' || ordinal AS claim,
        evidence->>'assignmentHash' AS assignment,
        COALESCE(evidence#>>'{settlement,original}', evidence#>>'{unpaidVoid,original}') AS original
      FROM local_schedule_tasks
      WHERE receipt_id = ANY(${assignments.map(a => a.id)}::uuid[])
        AND evidence->>'organization' = ${policy.organization}
        AND evidence->>'group' = ${policy.group}
    )
    SELECT t.claim, t.id AS task, t.assignment, t.original, s.step,
      a.entity='schedule_task' AND a.entity_id=t.id AND a.action=s.step
      AND a.employee_id IS NOT NULL AND a.employee_role=a.actor
      AND a.actor=CASE WHEN s.step='VOID_UNPAID' THEN 'reviewer' ELSE 'finance' END AS signed,
      s.original_key AS key, s.delta_cents AS delta, s.document, a.at,
      ARRAY(SELECT scope_key::text FROM local_correction_controls WHERE reversal_id=s.event_id) AS controls
    FROM tasks t JOIN local_schedule_steps s ON s.task_id=t.id
    LEFT JOIN audit_events a ON a.id=s.event_id
    WHERE s.step IN ('MATCH_SETTLEMENT','REVERSE','STAGE_835','VOID_UNPAID')
    UNION ALL
    SELECT t.claim, t.id, t.assignment, t.original, NULL, false, NULL, NULL, NULL, a.at, ARRAY[]::text[]
    FROM tasks t JOIN audit_events a ON a.entity_id=t.id
    WHERE a.entity='schedule_task' AND a.action IN ('MATCH_SETTLEMENT','REVERSE','STAGE_835','VOID_UNPAID')
      AND NOT EXISTS (SELECT 1 FROM local_schedule_steps s WHERE s.event_id=a.id AND s.task_id=t.id)
    ORDER BY at, step`;
  const matched = new Set<string>();
  const reversed = new Set<string>();
  const staged = new Set(records.filter(row => row.step === 'STAGE_835').map(row => row.claim));
  const finished = new Set<string>();
  for (const row of records) {
    const a = indexed.get(row.claim);
    if (!a) continue;
    const prior = a.prior ?? a.unpaidOriginal;
    // A settlement match applies only to that task. Superseded matches alone
    // do not constitute an offset on the replacement evidence.
    if (row.assignment !== hash(a) && row.step === 'MATCH_SETTLEMENT') continue;
    const key = [policy.organization, policy.group, prior?.original];
    if (!row.signed || !prior || row.original !== prior.original || row.assignment !== hash(a) ||
        finished.has(row.claim) || row.key !== hash(row.step === 'MATCH_SETTLEMENT' ? [...key, row.task] : key)) {
      invalid.add(row.claim);
    } else if (row.step === 'MATCH_SETTLEMENT') {
      if (!a.prior || matched.has(row.task) || reversed.has(row.claim)) invalid.add(row.claim);
      matched.add(row.task);
    } else if (row.step === 'REVERSE') {
      if (!a.prior || !matched.has(row.task) || reversed.has(row.claim) ||
          row.delta !== -BigInt(a.prior.expected)) invalid.add(row.claim);
      try {
        const keys = voidKeys(policy, a.prior!);
        const legacy = !staged.has(row.claim) && row.controls.length === 2;
        const expected = legacy ? keys.slice(0, 2) : keys;
        if (row.controls.length !== expected.length || expected.some(k => !row.controls.includes(k)))
          invalid.add(row.claim);
      } catch {
        invalid.add(row.claim);
      }
      reversed.add(row.claim);
    } else {
      if (row.step === 'VOID_UNPAID' ? !a.unpaidOriginal || reversed.has(row.claim)
        : !reversed.has(row.claim) || row.document !== a.prior?.correction?.document)
        invalid.add(row.claim);
      finished.add(row.claim);
    }
  }
  return invalid;
}
