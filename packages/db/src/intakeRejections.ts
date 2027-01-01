import { intakeTransport } from './intakeTransport.js';
import { isDeepStrictEqual } from 'node:util';
import { IntakeRejections, type EmployeeAudit, type ProcessingPolicy } from '@rez-claims/contracts';
import { rejectionReport, type RejectedItem } from '@rez-claims/domain';
import { indexClaimArchive, inspectTestSubmissions } from '@rez-claims/x12';
import { controlScope } from './controlExamples.js';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import type { ScheduleHost } from './scheduleWorkspace.js';

type Tx = Prisma.TransactionClient;
type Receipt = {
  id: string; received: Date; sha256: string; size: bigint; duplicate: string | null;
  conflict: string | null; scope: string | null; verified: boolean;
};

// Fetch only configured receipts. Never reveal the first sender's receipt to another group.
export async function rejected(tx: Tx, ids: string[]) {
  return tx.$queryRaw<Receipt[]>`
    SELECT f.receipt_id AS id, f.received_at AS received, f.sha256, f.size,
      f.duplicate_of AS duplicate, c.conflict_with AS conflict, c.scope_hash AS scope,
      (h.verified AND h.linked AND (f.duplicate_of IS NOT NULL OR
       (o.verified AND o.linked AND original.conflict_with IS NULL AND
        original.scope_hash=c.scope_hash AND original.sha256<>c.sha256))) IS TRUE AS verified
    FROM inbound_files f
    JOIN intake_history h ON h.receipt_id=f.receipt_id
    LEFT JOIN test_interchange_controls c ON c.receipt_id=f.receipt_id
    LEFT JOIN test_interchange_controls original ON original.receipt_id=c.conflict_with
    LEFT JOIN intake_history o ON o.receipt_id=original.receipt_id
    WHERE f.receipt_id=ANY(${ids}::uuid[]) AND
      (f.duplicate_of IS NOT NULL OR c.conflict_with IS NOT NULL)
    ORDER BY f.received_at, f.receipt_id`;
}

export async function readRejected(host: ScheduleHost, row: Receipt) {
  return (await inspectAssigned(host,row)).claims;
}

async function inspectAssigned(host: ScheduleHost, row: Receipt) {
  if (!row.verified) throw Error('STALE_SOURCE');
  const bytes = await host.readVerifiedArchive(row.sha256);
  if (!bytes || BigInt(bytes.length) !== row.size) throw Error('INVALID_ARCHIVE');
  const index = indexClaimArchive(bytes, { size: bytes.length, sha256: row.sha256 }, host.route);
  if (row.scope && controlScope(host.route, index.interchange) !== row.scope)
    throw Error('INVALID_CONTROL');
  const claims = inspectTestSubmissions(bytes);
  return {bytes,control:index.interchange,claims:claims.map(c => index.entries[c.transaction - 1]?.format === c.form ? c : undefined)};
}

// Only compare explicitly paired receipts. A later CLM01 match by itself is
// insufficient. Neither recording nor reading the link reprocesses the claim.
async function replacements(tx:Tx,ids:string[]){
  if(!ids.length)return [];
  return tx.$queryRaw<Receipt[]>`
    SELECT f.receipt_id AS id,f.received_at AS received,f.sha256,f.size,
      f.duplicate_of AS duplicate,c.conflict_with AS conflict,c.scope_hash AS scope,
      (h.verified AND h.linked) IS TRUE AS verified
    FROM inbound_files f
    JOIN intake_history h ON h.receipt_id=f.receipt_id
    JOIN test_interchange_controls c ON c.receipt_id=f.receipt_id
    WHERE f.receipt_id=ANY(${ids}::uuid[]) AND f.duplicate_of IS NULL AND c.conflict_with IS NULL
    ORDER BY f.receipt_id`;
}

async function verifyResend(host:ScheduleHost,group:string,row:Receipt,
  original:Awaited<ReturnType<typeof inspectAssigned>>,replacement:Receipt){
  if(!row.conflict || row.duplicate || !replacement.scope || replacement.scope===row.scope ||
    replacement.received<=row.received || !replacement.verified)return;
  const positions=original.claims.filter(c=>c && c.group===group &&
    host.assignments?.get(row.id+'/'+c.ordinal)?.sha256===row.sha256);
  if(!positions.length || positions.some(c=>!c ||
    host.assignments?.get(replacement.id+'/'+c.ordinal)?.sha256!==replacement.sha256))return;
  const fresh=await inspectAssigned(host,replacement);
  if(fresh.control===original.control || fresh.claims.length!==original.claims.length)return;
  // Test route uses fixed-width ISA13 and final IEA02. Compare all other bytes,
  // including line charges, BHT, claim references and unassigned positions.
  const raw=Buffer.from(original.bytes).toString('latin1');
  if(raw.slice(90,99)!==original.control || !raw.endsWith('*'+original.control+'~'))return;
  const updated=raw.slice(0,90)+fresh.control+raw.slice(99,-10)+fresh.control+'~';
  if(!Buffer.from(updated,'latin1').equals(fresh.bytes))return;
  return {receipt:replacement.id,received:replacement.received.toISOString()};
}

export function intakeRejections(db: PrismaClient, host: ScheduleHost,
  active: (tx: Tx) => Promise<ProcessingPolicy | null>, digest: (p: ProcessingPolicy) => string) {
  return async (actor: EmployeeAudit, authorized: () => Promise<boolean>) => {
    if (actor.role !== 'admin' || !host.assignments || !await authorized()) throw Error('NOT_ALLOWED');
    const assigned = new Map<string, Map<number, string>>();
    for (const a of host.assignments.values()) {
      const ordinals = assigned.get(a.id) ?? new Map<number, string>();
      ordinals.set(a.ordinal, a.sha256);
      assigned.set(a.id, ordinals);
    }
    const links=host.intakeResends??[];
    const uses=new Map<string,number>();
    for(const pair of links)for(const id of [pair.rejected,pair.replacement])uses.set(id,(uses.get(id)??0)+1);
    const unique=links.filter(l=>uses.get(l.rejected)===1 && uses.get(l.replacement)===1 &&
      assigned.has(l.rejected) && assigned.has(l.replacement));
    const snapshot = () => db.$transaction(async tx => {
      const p = await active(tx);
      if (!p) throw Error('NO_POLICY');
      return { policy: digest(p), organization: p.organization, group: p.group,
        targets:await replacements(tx,unique.map(l=>l.replacement)),
        receipts: await rejected(tx, [...assigned.keys()]) };
    });
    const before = await snapshot();
    const { receipts,targets, ...scope } = before;
    const targetById=new Map(targets.map(t=>[t.id,t]));
    const pairs=new Map(unique.filter(l=>l.policy===scope.policy).map(l=>[l.rejected,targetById.get(l.replacement)]));
    const resends=new Map<string,NonNullable<IntakeRejections['rows'][number]['resend']>>();
    const partner = host.route.sender.interchangeId;
    const items: RejectedItem[] = [];
    const verify=intakeTransport(host,scope);
    const responses=new Map<string,Awaited<ReturnType<typeof verify>>>();
    let withheld = 0;
    // One read per affected interchange, outside the policy lock. A missing assignment
    // never grants access to other claims in a shared file.
    for (const row of receipts) {
      if (!await authorized()) throw Error('SERVICE_DENIED');
      const ordinals = assigned.get(row.id)!;
      try {
        if (!row.verified || ![...ordinals.values()].includes(row.sha256)) throw Error('STALE_SOURCE');
        const original=await inspectAssigned(host,row);
        const {bytes,claims}=original;
        const replacement=pairs.get(row.id);
        if(replacement){
          const link=await verifyResend(host,scope.group,row,original,replacement).catch(()=>undefined);
          if(link)resends.set(row.id,link);
        }
        for (const [ordinal, sha] of ordinals) {
          const claim = claims[ordinal - 1];
          if (sha !== row.sha256 || !claim || claim.ordinal !== ordinal || claim.group !== scope.group) {
            withheld++;
            continue;
          }
          if (!responses.has(row.id)) responses.set(row.id,await verify(row,bytes));
          items.push({ organization: scope.organization, group: scope.group, partner,
            receipt: row.id, level: 'INTERCHANGE', position: '1',
            reason: row.duplicate ? 'DUPLICATE' : 'REUSED_CONTROL',
            claim: String(ordinal), acknowledgment: responses.get(row.id)?.response?.digest??null });
        }
      } catch {
        withheld += ordinals.size;
      }
    }
    if (!isDeepStrictEqual(before, await snapshot()) || !await authorized()) throw Error('STALE_REVIEW');
    const received = new Map(receipts.map(r => [r.id, r.received.toISOString()]));
    return IntakeRejections.parse({ ...scope, partner, withheld,
      rows: rejectionReport([scope], items).map(r => ({
        receipt: r.receipt, received: received.get(r.receipt), resend:resends.get(r.receipt), reason: r.reason, level: r.level,
        claims: r.claims.map(Number).sort((a,b) => a-b), ...responses.get(r.receipt),
      })),
    });
  };
}
