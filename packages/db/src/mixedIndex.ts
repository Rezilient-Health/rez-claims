import { createHash } from 'node:crypto';
import { exampleClaims, familyExample, mixedExample } from './mixedFixture.js';
import { isDeepStrictEqual } from 'node:util';
import { parseCanonicalClaim, type CanonicalClaim } from '@rez-claims/contracts';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import { jobKey } from './JobStore.js';

export function mixedIndex(db: PrismaClient, mode: 'index' | 'verify') {
  return async (
    receiptId: string,
    sha256: string,
    size: number,
    claims: readonly CanonicalClaim[],
    transaction?: Prisma.TransactionClient,
  ) => {
    if (claims.length < 2) throw Error('MIXED_BATCH_REQUIRED');
    // Only the approved local family example supplies relationship evidence.
    // A shared subscriber number never authorizes an individual link.
    const family = familyExample();
    const knownFamily = createHash('sha256').update(family.bytes).digest('hex') === sha256;
    const known = knownFamily ? family : [mixedExample(), mixedExample(true)].find(
      sample => createHash('sha256').update(sample.bytes).digest('hex') === sha256,
    );
    const rows = claims
      .map((input) => {
        const canonical = parseCanonicalClaim(input);
        const { source } = canonical;
        const expected = knownFamily ? family.companions.find(c=>c.claimSegment===source.claimSegment) : undefined;
        if (knownFamily && (!expected || expected.companion.memberId!==canonical.memberId) ||
            !isDeepStrictEqual(canonical.syntheticParties, expected?.companion.syntheticParties))
          throw Error('INVALID_FAMILY_EVIDENCE');
        if (
          source.receiptId !== receiptId ||
          source.sha256 !== sha256 ||
          source.version !== 'FIXTURE' ||
          canonical.payerId !== 'SYN-P' ||
          !/^SYN-M[0-9]+$/.test(canonical.memberId) ||
          canonical.lines.reduce((total, line) => total + line.billedCents, 0) !==
            canonical.billedCents
        )
          throw Error('INVALID_MIXED_EVIDENCE');
        return {
          receipt_id: receiptId,
          segment: source.claimSegment,
          job_key: jobKey(receiptId, source.transaction, canonical.claimReference),
          canonical,
        };
      })
      .sort((a, b) => a.segment - b.segment);
    // An individual ID alone cannot distinguish two visits by the same dependent.
    // Check the whole decoded batch before even the first identity write.
    if (known && !isDeepStrictEqual(rows.map(r=>r.canonical),exampleClaims(known,receiptId,sha256)))
      throw Error(knownFamily ? 'INVALID_FAMILY_EVIDENCE' : 'MIXED_INDEX_MISMATCH');
    const run = async (tx: Prisma.TransactionClient) => {
        // Lock only after archive I/O. Concurrent importers must see the winner's complete index.
        const [receipt] = await tx.$queryRaw<{ receipt_id: string }[]>`
 SELECT receipt_id FROM inbound_files WHERE receipt_id=${receiptId}::uuid AND duplicate_of IS NULL
 AND sha256=${sha256} AND archive_ref=${sha256 + '.bin'} AND size=${BigInt(size)}
 FOR UPDATE`;
        if (!receipt) throw Error('INVALID_MIXED_RECEIPT');
        const read = () =>
          tx.local_mixed_claims.findMany({
            where: { receipt_id: receiptId },
            orderBy: { segment: 'asc' },
            select: { id: true, receipt_id: true, segment: true, canonical: true, job_key: true },
          });
        const prior = await read();
        const audit = {
          entity: 'inbound_file',
          entity_id: receiptId,
          action: 'MIXED_CLAIMS_INDEXED',
          actor: 'system',
        };
        const events = await tx.audit_events.count({ where: audit });
        if (!prior.length && !events && mode === 'index') {
          await tx.local_mixed_claims.createMany({ data: rows });
          await tx.audit_events.create({ data: audit });
        } else if (events !== 1 || !prior.length) throw Error('MIXED_INDEX_MISMATCH');
        const records = prior.length ? prior : await read();
        if (
          !isDeepStrictEqual(
            records.map(({ id, ...row }) => row),
            rows,
          )
        )
          throw Error('MIXED_INDEX_MISMATCH');
        // Only FIXTURE member tokens are individual identifiers. Never use the
        // eligibility number, employer, location or file sender to create this link.
        const namespace = 'synthetic-v1';
        if (!prior.length) {
          const tokens = [...new Set(rows.map((r) => r.canonical.memberId))].sort();
          await tx.local_claim_people.createMany({
            data: tokens.map((person_token) => ({ namespace, person_token })),
            skipDuplicates: true,
          });
          const people = await tx.local_claim_people.findMany({
            where: { namespace, person_token: { in: tokens } },
            select: { id: true, person_token: true },
          });
          const ids = new Map(people.map((p) => [p.person_token, p.id]));
          await tx.local_mixed_people.createMany({
            data: records.map((r, i) => ({
              claim_id: r.id,
              person_id: ids.get(rows[i]!.canonical.memberId)!,
            })),
          });
        }
        const links = await tx.local_mixed_people.findMany({
          where: { claim_id: { in: records.map((r) => r.id) } },
          select: {
            claim_id: true,
            person: { select: { namespace: true, id: true, person_token: true } },
          },
        });
        const peopleByClaim = new Map(links.map((l) => [l.claim_id, l.person]));
        const indexed = records.map((r, i) => {
          const person = peopleByClaim.get(r.id);
          if (
            person?.namespace !== namespace ||
            person.person_token !== rows[i]!.canonical.memberId
          )
            throw Error('MIXED_PERSON_MISMATCH');
          return { id: r.id, segment: r.segment, personId: person.id };
        });
        return {
          status: prior.length ? ('replayed' as const) : ('indexed' as const),
          claims: indexed,
        };
    };
    return transaction ? run(transaction) : db.$transaction(run, { isolationLevel: 'ReadCommitted' });
  };
}
