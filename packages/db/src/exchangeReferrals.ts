import { ExchangeReferral, referralSteps, rejectionSteps, type LocalCommand } from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';
import { reservationGroups } from './reservationGroups.js';
import { bankFindings } from './bankEvidence.js';
import { responseIssues } from './responseEvidence.js';
import { acknowledgmentIssues } from './acknowledgmentEvidence.js';
import { changedSources } from './originalSubmission.js';

type Tx = Prisma.TransactionClient;
type Command = Extract<LocalCommand, {action:'refer_exchange'}>;

export async function exchangeHistory(tx: Tx, ids?: string[]) {
  const result = new Map<string,ExchangeReferral[]>();
  if (ids && !ids.length) return result;
  const rows = await tx.$queryRaw<(Omit<ExchangeReferral,'at'|'reference'> & {
    claim_id:string; at:Date; reference:string|null;
  })[]>`SELECT r.claim_id,r.audit,r.issue,r.stage,r.receipt,r.revision AS version,
        r.document,r.reference,a.at
    FROM local_exchange_referrals r JOIN audit_events a ON a.id=r.audit
    ${ids ? Prisma.sql`WHERE r.claim_id=ANY(${ids}::uuid[])` : Prisma.empty}
    ORDER BY r.seq DESC`;
  for (const {claim_id, at, reference,...row} of rows) {
    const history = result.get(claim_id) ?? [];
    history.push(ExchangeReferral.parse({...row,at:at.toISOString(),reference:reference ?? undefined}));
    result.set(claim_id, history);
  }
  return result;
}

// The caller holds the batch lock. No review revision, delivery or payment is changed here.
export async function recordReferral(tx:Tx, cmd:Command, batch:string,
  employee:{ employee_id?:string; employee_role?:string }, finance = false) {
  const {id,issue,stage,receipt,version,document,reference,previous} = cmd;
  const approval = issue==='APPROVAL' ? await bankFindings(tx,{claim:id}) : undefined;
  const reservation = issue === 'RESERVATION';
  const rejected = issue==='REJECTION' ? await tx.local_claims.findFirst({
    where:{id,batch_id:batch,claim_state:'REJECTED',payment_state:'NONE',receipt_id:receipt,version},
    select:{reasons:true,documents:{where:{kind:{not:'835'}},select:{failed_at:true}}},
  }) : null;
  const valid = issue==='REJECTION' ? rejected && !rejected.documents.some(d=>d.failed_at) &&
    !(await changedSources(tx,batch,[id])).has(id) && !(await acknowledgmentIssues(tx,[batch],[id])).has(id)
    : reservation ? (await reservationGroups(tx,batch)).some(group =>
    !group.verified && (group.observed.includes(id) || group.items.some(item=>item.id===id)))
    : approval ? approval.approvalAudit.has(id) && approval.auditReferrals.has(id)
    : issue === 'SOURCE' ? (await changedSources(tx,batch,[id])).has(id)
    : issue === 'INTAKE' ? (await acknowledgmentIssues(tx,[batch],[id])).has(id)
    : (await responseIssues(tx,{claim:id})).get(id)?.missingAcceptance;
  const files = issue === 'ACCEPTANCE'
    ? await tx.local_documents.findMany({where:{claim_id:id,kind:'835'},select:{id:true}}) : [];
  if (!valid || document !== (files.length===1 ? files[0]!.id : null)) throw Error('STALE');
  const last = (await exchangeHistory(tx,[id])).get(id)?.find(e =>
    e.issue===issue && e.version===version && e.receipt===receipt && e.document===document);
  const allowed = rejected ? rejectionSteps(rejected.reasons,last?.stage).includes(stage)
    : reservation
    ? finance ? stage==='OPERATIONS' && !last : stage==='LEAD' && last?.stage==='OPERATIONS'
    : approval
    ? (stage==='LEAD' || stage==='AUDIT_ADMIN') && stage!==last?.stage
    : referralSteps(last?.stage).includes(stage);
  if ((last?.audit ?? null)!==previous || !allowed ||
      (stage==='REQUESTED' || stage==='RECEIVED') !== !!reference) throw Error('STALE');
  const audit = await tx.audit_events.create({data:{
    ...employee,actor:finance ? 'simulated finance' : 'simulated operations',entity:'local_claim',entity_id:id,
    action:'EXCHANGE_'+issue+'_'+stage,
  }});
  await tx.$executeRaw`INSERT INTO local_exchange_referrals
    (audit,claim_id,receipt,revision,document,issue,stage,previous,reference)
    VALUES (${audit.id}::uuid,${id}::uuid,${receipt}::uuid,${version},${document}::uuid,
      ${issue},${stage},${previous}::uuid,${reference ?? null})`;
}
