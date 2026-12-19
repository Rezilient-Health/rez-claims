import { scenarios } from '@rez-claims/contracts';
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

export async function patientLinkIssues(tx: Prisma.TransactionClient, batches?: string[]) {
  if (batches && !batches.length) return new Set<string>();
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM local_claims c
    LEFT JOIN local_claim_people p ON p.id=c.person_id
    LEFT JOIN inbound_files f ON f.receipt_id=c.receipt_id
    ${expectedPatientJoin}
    WHERE (c.canonical IS NOT NULL OR c.person_id IS NOT NULL OR c.review IS NOT NULL)
    ${batches ? Prisma.sql`AND c.batch_id=ANY(${batches}::uuid[])` : Prisma.empty}
    AND (p.namespace='synthetic-v1' AND p.person_token=x.member
      AND ${matchesPatient}
      AND f.duplicate_of IS NULL AND f.archive_ref=f.sha256||'.bin'
      AND c.canonical #>> '{source,receiptId}'=f.receipt_id::text
      AND c.canonical #>> '{source,sha256}'=f.sha256) IS NOT TRUE`;
  return new Set(rows.map((row) => row.id));
}
