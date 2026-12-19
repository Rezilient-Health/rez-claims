import { scenarios, type PatientLinkProblem } from '@rez-claims/contracts';
import { fixture } from './fixture.js';
import { Prisma } from './generated/prisma/client.js';

// Synthetic identity fields are constant across runs and corrections. Check
// them even if both the submitted token and the registry link were changed.
const expected = JSON.stringify(
  scenarios.map((scenario) => {
    const { memberId, payerId } = JSON.parse(fixture('identity', scenario).toString()).companion;
    return { scenario, member: memberId, payer: payerId };
  }),
);

// Both the queue and the patient registry use the same local_claims alias.
export const expectedPatientJoin = Prisma.sql`LEFT JOIN jsonb_to_recordset(${expected}::jsonb) x(scenario text,member text,payer text)
      ON x.scenario=c.scenario`;
export const matchesPatient = Prisma.sql`c.canonical->>'memberId'=x.member AND c.canonical->>'payerId'=x.payer`;

// Derive the hold and its explanation from the same checks. Missing evidence
// fails closed, including null fields in a partially restored claim.
export async function patientLinkFindings(tx: Prisma.TransactionClient, batches?: string[], claimId?: string) {
  const findings = new Map<string, PatientLinkProblem[]>();
  if (batches && !batches.length) return findings;
  const rows = await tx.$queryRaw<{ id: string; problems: PatientLinkProblem[] }[]>`
    SELECT id, problems FROM (
      SELECT c.id, array_remove(ARRAY[
        CASE WHEN p.id IS NULL THEN 'MISSING_LINK'
          WHEN (p.namespace='synthetic-v1' AND p.person_token=x.member) IS NOT TRUE THEN 'REGISTRY' END,
        CASE WHEN (c.canonical->>'memberId'=x.member) IS NOT TRUE THEN 'MEMBER' END,
        CASE WHEN (c.canonical->>'payerId'=x.payer) IS NOT TRUE THEN 'PAYER' END,
        CASE WHEN (c.canonical #>> '{source,receiptId}'=f.receipt_id::text) IS NOT TRUE THEN 'RECEIPT' END,
        CASE WHEN f.duplicate_of IS NOT NULL THEN 'DUPLICATE_RECEIPT' END,
        CASE WHEN (f.archive_ref=f.sha256||'.bin'
          AND c.canonical #>> '{source,sha256}'=f.sha256) IS NOT TRUE THEN 'ARCHIVE' END
      ], NULL) AS problems
      FROM local_claims c
      LEFT JOIN local_claim_people p ON p.id=c.person_id
      LEFT JOIN inbound_files f ON f.receipt_id=c.receipt_id
      ${expectedPatientJoin}
      WHERE (c.canonical IS NOT NULL OR c.person_id IS NOT NULL OR c.review IS NOT NULL)
      ${claimId ? Prisma.sql`AND c.id=${claimId}::uuid` : Prisma.empty}
      ${batches ? Prisma.sql`AND c.batch_id=ANY(${batches}::uuid[])` : Prisma.empty}
    ) checked WHERE cardinality(problems)>0`;
  for (const row of rows) findings.set(row.id, row.problems);
  return findings;
}

export async function patientLinkIssues(tx: Prisma.TransactionClient, batches?: string[]) {
  return new Set((await patientLinkFindings(tx, batches)).keys());
}
