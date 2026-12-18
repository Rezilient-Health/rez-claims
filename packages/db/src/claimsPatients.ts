import { createHash } from 'node:crypto';
import { ClaimsPatients } from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';
import { verifiedEmployerHistory } from './employerEvidence.js';
import { familyExample } from './mixedFixture.js';

// Select only the registry links and encounter index. Keep names out of generic
// claim projections and use only the exact generated family fixture for this lab.
export async function claimsPatients(tx: Prisma.TransactionClient, claimId?: string) {
  // Resolve the exact encounter in the same snapshot as the history. A claim
  // appearing in both indexes is ambiguous even when the person IDs agree.
  let personId: string | undefined;
  if (claimId !== undefined) {
    const links = await tx.$queryRaw<{ person: string | null }[]>`
      SELECT person_id AS person FROM local_claims WHERE id=${claimId}::uuid
      UNION ALL
      SELECT l.person_id FROM local_mixed_claims c
      LEFT JOIN local_mixed_people l ON l.claim_id=c.id WHERE c.id=${claimId}::uuid`;
    if (!links.length) return [];
    if (links.length !== 1 || !links[0]?.person) throw Error('PATIENT_LINK_MISMATCH');
    personId = links[0].person;
  }
  const people = await tx.local_claim_people.findMany({
    where: { namespace: 'synthetic-v1', ...(personId ? { id: personId } : {}) },
    orderBy: { person_token: 'asc' },
  });
  const history = await verifiedEmployerHistory(tx);
  const rows = await tx.$queryRaw<
    {
      id: string;
      person: string;
      receipt: string;
      received: Date;
      payer: string;
      service: string;
      type: string;
      batch: string | null;
      state: string;
      linked: boolean;
      family: boolean;
      segment: number | null;
    }[]
  >`
 WITH encounters AS (
 SELECT c.id,c.person_id AS person,c.receipt_id AS receipt,c.canonical,c.batch_id AS batch,c.claim_state AS state,NULL::int AS segment
 FROM local_claims c WHERE c.person_id IS NOT NULL
 UNION ALL
 SELECT c.id,l.person_id,c.receipt_id,c.canonical,NULL::uuid,'INDEXED',c.segment
 FROM local_mixed_claims c LEFT JOIN local_mixed_people l ON c.id=l.claim_id
 )
 SELECT e.id,e.person,e.receipt,f.received_at AS received,e.canonical->>'payerId' AS payer,
 e.canonical #>> '{lines,0,serviceDate}' AS service,e.canonical->>'type' AS type,e.batch,e.state,e.segment,
 (f.duplicate_of IS NULL AND p.namespace='synthetic-v1' AND p.person_token=e.canonical->>'memberId'
 AND e.canonical #>> '{source,receiptId}'=f.receipt_id::text AND e.canonical #>> '{source,sha256}'=f.sha256) AS linked,
 (f.sha256=${createHash('sha256').update(familyExample().bytes).digest('hex')}) AS family
 FROM encounters e JOIN inbound_files f ON f.receipt_id=e.receipt
 LEFT JOIN local_claim_people p ON p.id=e.person
 ${personId ? Prisma.sql`WHERE e.person=${personId}::uuid` : Prisma.empty}
 ORDER BY received DESC,e.segment,e.id`;
  if (claimId !== undefined && !rows.some((row) => row.id === claimId))
    throw Error('PATIENT_LINK_MISMATCH');
  const profiles = new Map(
    people.map(({ id, person_token: token }) => [
      id,
      {
        id,
        token,
        name: null as string | null,
        birthDate: null as string | null,
        coverage: history.flatMap(({ change }) =>
          change.action === 'add_coverage' && change.personId === id ? [change] : [],
        ),
        claims: [] as ClaimsPatients[number]['claims'],
      },
    ]),
  );
  const family = familyExample();
  for (const row of rows) {
    const profile = profiles.get(row.person);
    if (!row.linked || !profile) throw Error('PATIENT_LINK_MISMATCH');
    if (row.family) {
      const entry = family.companions.find((c) => c.claimSegment === row.segment);
      if (!entry || entry.companion.memberId !== profile.token)
        throw Error('PATIENT_LINK_MISMATCH');
      const patient = entry.companion.syntheticParties!.patient;
      profile.name = patient.name;
      profile.birthDate = patient.birthDate;
    }
    profile.claims.push({
      id: row.id,
      receipt: row.receipt,
      submittedPayerId: row.payer,
      receivedAt: row.received.toISOString(),
      serviceDate: row.service,
      type: row.type as '837P' | '837I',
      batch: row.batch,
      state: row.state,
    });
  }
  return ClaimsPatients.parse([...profiles.values()]);
}
