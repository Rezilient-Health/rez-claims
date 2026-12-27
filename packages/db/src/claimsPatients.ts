import { changedSources } from './originalSubmission.js';
import { expectedPatientJoin, matchesPatient } from './patientLinkIssues.js';
import { createHash } from 'node:crypto';
import {
  ClaimsPatients,
  RegistryPage,
  RegistryQuery,
  registryPageSize,
} from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';
import { verifiedEmployerHistory } from './employerEvidence.js';
import { exampleClaims, familyExample, mixedExample } from './mixedFixture.js';

// A verified patient link preserves the encounter and its receipt. Suppress
// source-derived fields independently if the submission cannot be reproduced.
type Visit = ClaimsPatients[number]['claims'][number];
async function checkSources(tx: Prisma.TransactionClient, rows: Pick<Visit, 'id' | 'batch'>[]) {
  const held = await changedSources(tx, undefined, rows.filter(r => r.batch).map(r => r.id));
  return (visit: Visit): Visit => {
    if (!held.has(visit.id)) return visit;
    const { id, receipt, receivedAt, batch, state } = visit;
    return { id, receipt, receivedAt, batch, state, sourceUnverified: true };
  };
}

// Select only the registry links and encounter index. Keep names out of generic
// claim projections and use only the exact generated family fixture for this lab.
export async function claimsPatients(tx: Prisma.TransactionClient, claimId?: string) {
  const personId = await resolvePatient(tx, claimId);
  if (personId === null) return [];
  const people = await tx.local_claim_people.findMany({
    where: { namespace: 'synthetic-v1', ...(personId ? { id: personId } : {}) },
    orderBy: { person_token: 'asc' },
  });
  await requireExpectedVisits(tx, people);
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
      relationship: 'Self'|'Child'|null;
      linked: boolean;
      family: boolean;
      segment: number | null;
    }[]
  >`
 ${encounters(personId)}
 ORDER BY received DESC,e.segment,e.id`;
  if (claimId !== undefined && !rows.some((row) => row.id === claimId))
    throw Error('PATIENT_LINK_MISMATCH');
  const checked = await checkSources(tx, rows);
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
    profile.claims.push(checked({
      id: row.id,
      receipt: row.receipt,
      ...(row.family && row.relationship && {relationship:row.relationship}),
      submittedPayerId: row.payer,
      receivedAt: row.received.toISOString(),
      serviceDate: row.service,
      type: row.type as '837P' | '837I',
      batch: row.batch,
      state: row.state,
    }));
  }
  return ClaimsPatients.parse([...profiles.values()]);
}

async function resolvePatient(tx: Prisma.TransactionClient, claimId?: string) {
  // Resolve the exact encounter in the same snapshot as the history. A claim
  // appearing in both indexes is ambiguous even when the person IDs agree.
  let personId: string | undefined;
  if (claimId !== undefined) {
    const links = await tx.$queryRaw<{ person: string | null }[]>`
      SELECT person_id AS person FROM local_claims WHERE id=${claimId}::uuid
      UNION ALL
      SELECT l.person_id FROM local_mixed_claims c
      LEFT JOIN local_mixed_people l ON l.claim_id=c.id WHERE c.id=${claimId}::uuid`;
    if (!links.length) return null;
    if (links.length !== 1 || !links[0]?.person) throw Error('PATIENT_LINK_MISMATCH');
    personId = links[0].person;
  }
  return personId;
}

// Reconstruct known mixed visits independently of restored index rows.
// Receipt IDs vary by import and are verified separately against inbound_files.
const familySample = familyExample();
const mixedSources = JSON.stringify(
  [familySample, mixedExample(), mixedExample(true)].map(sample => {
    const digest = createHash('sha256').update(sample.bytes).digest('hex');
    const visits = exampleClaims(sample, '00000000-0000-4000-8000-000000000000', digest);
    return {
      digest, bytes: sample.bytes.length, family: sample === familySample,
      visits: Object.fromEntries(visits.map(v => [v.source.claimSegment, v])),
    };
  }),
);

// A partial restore can lose both the encounter and its link. Start from
// committed source receipts so surviving rows cannot mask missing visits.
async function requireExpectedVisits(tx: Prisma.TransactionClient, people: { id: string }[]) {
  if (!people.length) return;
  const gaps = await tx.$queryRaw<{ missing: number }[]>`
    SELECT 1 AS missing
    FROM jsonb_to_recordset(${mixedSources}::jsonb) sample(digest text, visits jsonb)
    JOIN inbound_files f ON f.sha256=sample.digest AND f.duplicate_of IS NULL
    CROSS JOIN LATERAL jsonb_each(sample.visits) expected(segment, visit)
    JOIN local_claim_people p ON p.person_token=expected.visit->>'memberId'
    WHERE p.namespace='synthetic-v1' AND p.id=ANY(${people.map(p => p.id)}::uuid[])
      AND (EXISTS (SELECT FROM audit_events a WHERE a.entity='inbound_file'
            AND a.action='MIXED_CLAIMS_INDEXED' AND a.entity_id=f.receipt_id)
        OR EXISTS (SELECT FROM local_mixed_claims c WHERE c.receipt_id=f.receipt_id))
      AND NOT EXISTS (
        SELECT FROM local_mixed_claims c JOIN local_mixed_people l ON l.claim_id=c.id
        WHERE c.receipt_id=f.receipt_id AND c.segment=expected.segment::int AND l.person_id=p.id
      )
    LIMIT 1`;
  if (gaps.length) throw Error('PATIENT_LINK_MISMATCH');
}

function encounters(personId?: string) {
  // Include a failing row for the expected patient when an encounter was
  // lost or attached elsewhere. Never infer or save a replacement link.
  return Prisma.sql` WITH indexed AS (
 SELECT c.id,c.person_id AS person,c.receipt_id AS receipt,c.canonical,c.batch_id AS batch,c.claim_state AS state,NULL::int AS segment, (${matchesPatient}) AS expected,x.member AS token
 FROM local_claims c ${expectedPatientJoin} WHERE c.person_id IS NOT NULL OR c.canonical IS NOT NULL OR c.review IS NOT NULL
 UNION ALL
 SELECT c.id,l.person_id,c.receipt_id,c.canonical,NULL::uuid,'INDEXED',c.segment,TRUE,c.canonical->>'memberId'
 FROM local_mixed_claims c LEFT JOIN local_mixed_people l ON c.id=l.claim_id
 ), encounters AS (
 SELECT * FROM indexed
 UNION ALL
 SELECT i.id,p.id,i.receipt,i.canonical,i.batch,i.state,i.segment,FALSE,i.token
 FROM indexed i JOIN local_claim_people p ON p.namespace='synthetic-v1' AND p.person_token=i.token
 WHERE i.person IS DISTINCT FROM p.id
 )
 SELECT e.id,e.person,e.receipt,f.received_at AS received,
 encode(sha256(convert_to(jsonb_build_array(e.id,e.receipt,e.batch,e.segment,e.state,
    extract(epoch from f.received_at),f.size,e.canonical)::text,'UTF8')),'hex') AS visit_revision,
 e.canonical->>'payerId' AS payer,
 e.canonical #>> '{lines,0,serviceDate}' AS service,e.canonical->>'type' AS type,e.batch,e.state,e.segment,
 e.canonical #>> '{syntheticParties,relationship}' AS relationship,
 (e.expected AND (CASE WHEN sample.digest IS NOT NULL THEN
    e.batch IS NULL AND f.size=sample.bytes
    AND (e.canonical #- '{source,receiptId}') =
        ((sample.visits -> e.segment::text) #- '{source,receiptId}')
 ELSE e.batch IS NOT NULL OR NOT (e.canonical ? 'syntheticParties') END)
 AND f.archive_ref=f.sha256||'.bin' AND f.duplicate_of IS NULL AND p.namespace='synthetic-v1' AND p.person_token=e.canonical->>'memberId'
 AND e.canonical #>> '{source,receiptId}'=f.receipt_id::text AND e.canonical #>> '{source,sha256}'=f.sha256) AS linked,
 COALESCE(sample.family,FALSE) AS family
 FROM encounters e JOIN inbound_files f ON f.receipt_id=e.receipt
 LEFT JOIN jsonb_to_recordset(${mixedSources}::jsonb)
   sample(digest text,bytes int,family boolean,visits jsonb) ON sample.digest=f.sha256
 LEFT JOIN local_claim_people p ON p.id=e.person
 ${personId ? Prisma.sql`WHERE e.person=${personId}::uuid` : Prisma.empty}
`;
}

// Count and verify the complete history before limiting rows. A bad link outside
// the visible page must never turn into an apparently verified patient record.
export async function registryPage(tx: Prisma.TransactionClient, input: RegistryQuery) {
  const request = RegistryQuery.parse(input);
  const claimId = request.mode === 'claim' ? request.claim : undefined;
  const personId = await resolvePatient(tx, claimId);
  const empty = { revision: null, total: 0, people: [], profile: null, historyTotal: 0 };
  if (personId === null) {
    if (request.revision) throw Error('REGISTRY_CHANGED');
    return empty;
  }
  const term = request.mode === 'browse' ? request.search.toLowerCase() : '';
  const directoryPage = request.mode === 'browse' ? request.directoryPage : 0;
  const family = familyExample().companions.map(({ claimSegment, companion }) => ({
    segment: claimSegment,
    token: companion.memberId,
    name: companion.syntheticParties!.patient.name,
    birth: companion.syntheticParties!.patient.birthDate,
  }));
  type Summary = RegistryPage['people'][number] & {
    revision: string;
    birth: string | null;
    total: number;
    valid: boolean;
    matches: number;
    personal: boolean;
  };
  const summaries = await tx.$queryRaw<Summary[]>`
    WITH visits AS (${encounters(personId)}),
    fixture AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(family)}::jsonb)
      AS x(segment int, token text, name text, birth text)
    ), directory AS (
      SELECT p.id, p.person_token AS token, max(f.name) AS name, max(f.birth) AS birth,
        string_agg(jsonb_build_array(v.visit_revision,b.s3_demo,b.replay_of,
          replay.state,replay.original_id,replay.scenario)::text,',' ORDER BY v.received DESC,v.segment,v.id) AS visits,
        count(v.id)::int AS count, max(v.received) AS latest,
        count(*) FILTER (WHERE strpos(v.id::text, ${term}) > 0)::int AS matches,
        bool_and(v.id IS NULL OR (v.linked IS TRUE AND (NOT v.family OR f.token IS NOT NULL))) AS valid
      FROM local_claim_people p
      LEFT JOIN visits v ON v.person=p.id
      LEFT JOIN local_batches b ON b.id=v.batch
      LEFT JOIN local_replay_checks replay ON replay.id=v.batch
      LEFT JOIN fixture f ON v.family AND f.segment=v.segment AND f.token=p.person_token
      WHERE p.namespace='synthetic-v1' ${personId ? Prisma.sql`AND p.id=${personId}::uuid` : Prisma.empty}
      GROUP BY p.id,p.person_token
    ), matched AS (
      SELECT *, (strpos(id::text,${term})>0 OR strpos(lower(token),${term})>0
        OR strpos(lower(coalesce(name,'')),${term})>0) AS personal
      FROM directory
    ), results AS (
      SELECT * FROM matched WHERE personal OR matches>0
    ), enrollments AS (
      SELECT h.person_id, jsonb_agg(h.change ORDER BY h.group_code,h.revision) AS terms
      FROM local_employer_history h JOIN results r ON r.id=h.person_id
      GROUP BY h.person_id
    ), version AS (
      SELECT encode(sha256(convert_to(string_agg(
        jsonb_build_array(id,visits,terms)::text,','
        ORDER BY (name IS NULL), latest DESC NULLS LAST, id),'UTF8')),'hex') AS revision
      FROM results LEFT JOIN enrollments ON person_id=id
    )
    SELECT id,token,name,birth,count,valid,matches,personal,revision,count(*) OVER()::int AS total
    FROM results CROSS JOIN version
    ORDER BY (name IS NULL), latest DESC NULLS LAST, id
    LIMIT ${registryPageSize} OFFSET ${directoryPage * registryPageSize}`;
  if (summaries.some((row) => !row.valid)) throw Error('PATIENT_LINK_MISMATCH');
  await requireExpectedVisits(tx, summaries);
  if (request.revision && summaries[0]?.revision !== request.revision)
    throw Error('REGISTRY_CHANGED');
  if (!summaries.length) {
    if (claimId) throw Error('PATIENT_LINK_MISMATCH');
    return empty;
  }
  const selected = request.mode === 'browse' ? request.selected : null;
  const current = selected ? summaries.find((p) => p.id === selected) : summaries[0];
  if (!current) throw Error('PATIENT_SELECTION_CHANGED');
  const historyTotal = current.personal ? current.count : current.matches;
  const offset = request.historyPage * registryPageSize;
  type IndexedVisit = Omit<Extract<Visit,{serviceDate:string}>, 'relationship'> & { relationship: 'Child'|'Self'|null };
  const claims = await tx.$queryRaw<IndexedVisit[]>`
    SELECT id,receipt,CASE WHEN family THEN relationship END AS relationship,payer AS "submittedPayerId",service AS "serviceDate",type,batch,state,
      to_char(received AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "receivedAt"
    FROM (${encounters(current.id)}) v
    WHERE ${current.personal} OR strpos(id::text,${term})>0
    ORDER BY ${claimId ? Prisma.sql`(id=${claimId}::uuid) DESC,` : Prisma.empty}
      received DESC, segment, id
    LIMIT ${registryPageSize} OFFSET ${offset}`;
  if (
    claims.length !== Math.min(registryPageSize, Math.max(0, historyTotal - offset)) ||
    (claimId && !offset && claims[0]?.id !== claimId)
  )
    throw Error('PATIENT_LINK_MISMATCH');
  const history = await verifiedEmployerHistory(tx);
  const coverage = history.flatMap(({ change }) =>
    change.action === 'add_coverage' && change.personId === current.id ? [change] : [],
  );
  return RegistryPage.parse({
    revision: current.revision,
    total: current.total,
    people: summaries.map(({ id, token, name, count }) => ({ id, token, name, count })),
    profile: {
      id: current.id,
      token: current.token,
      name: current.name,
      birthDate: current.birth,
      coverage,
      claims: claims.map(({relationship,...visit})=>relationship?{...visit,relationship}:visit).map(await checkSources(tx, claims)),
    },
    historyTotal,
  });
}
