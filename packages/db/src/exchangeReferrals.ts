import { CanonicalClaim, ExchangeReferral, referralSteps, rejectionSteps, type LocalCommand } from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';
import { reservationGroups } from './reservationGroups.js';
import { bankFindings } from './bankEvidence.js';
import { responseIssues } from './responseEvidence.js';
import { acknowledgmentIssues } from './acknowledgmentEvidence.js';
import { duplicateChecks } from './duplicateEvidence.js';
import { patientLinkIssues } from './patientLinkIssues.js';
import { changedSources } from './originalSubmission.js';

type Tx = Prisma.TransactionClient;
type Command = Extract<LocalCommand, {action:'refer_exchange'}>;

export async function exchangeHistory(tx: Tx, ids?: string[]) {
  const result = new Map<string,ExchangeReferral[]>();
  if (ids && !ids.length) return result;
  const rows = await tx.$queryRaw<(Omit<ExchangeReferral,'at'|'reference'> & {
    claim_id:string; action:string; at:Date; reference:string|null;
  })[]>`SELECT r.claim_id,r.audit,r.issue,r.stage,r.receipt,r.revision AS version,
        r.document,r.reference,r.prior_claim AS "priorClaim",a.at,a.action
    FROM local_exchange_referrals r JOIN audit_events a ON a.id=r.audit
    ${ids ? Prisma.sql`WHERE r.claim_id=ANY(${ids}::uuid[])` : Prisma.empty}
    ORDER BY r.seq DESC`;
  for (const {claim_id, at, reference,action,...row} of rows) {
    const history = result.get(claim_id) ?? [];
    const finding = action==='EXCHANGE_'+row.issue+'_REPLY_MATCHED' ? 'MATCHED' :
      action==='EXCHANGE_'+row.issue+'_REPLY_UNVERIFIED' ? 'UNVERIFIED' : undefined;
    history.push(ExchangeReferral.parse({...row,...(finding ? {finding}:{}),priorClaim:row.priorClaim ?? undefined,at:at.toISOString(),reference:reference ?? undefined}));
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
    select:{reasons:true,documents:{where:{kind:{not:'835'}},select:{kind:true,failed_at:true,sent_at:true}}},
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
  const [last,request] = (await exchangeHistory(tx,[id])).get(id)?.filter(e =>
    e.issue===issue && e.version===version && e.receipt===receipt && e.document===document) ?? [];
  const review=cmd.replyReview;
  if (last?.stage==='RECEIVED') {
    if (!review || !last.reference || request?.stage!=='REQUESTED' || !request.reference ||
        review.request!==request.audit ||
        !(review.finding==='MATCHED' && stage==='OPERATIONS' ||
          review.finding==='UNVERIFIED' && stage==='LEAD')) throw Error('STALE');
  } else if (review) throw Error('STALE');
  const allowed = rejected ? rejectionSteps(rejected.reasons,last?.stage).includes(stage)
    : reservation
    ? finance ? stage==='OPERATIONS' && !last : stage==='LEAD' && last?.stage==='OPERATIONS'
    : approval
    ? (stage==='LEAD' || stage==='AUDIT_ADMIN') && stage!==last?.stage
    : referralSteps(last?.stage).includes(stage);
  if ((last?.audit ?? null)!==previous || !allowed ||
      (stage==='REQUESTED' || stage==='RECEIVED') !== !!reference) throw Error('STALE');
  if (stage==='REQUESTED' && rejected && (rejected.documents.length!==1 ||
      rejected.documents[0]?.kind!=='TA1' || !rejected.documents[0].sent_at)) throw Error('STALE');
  if (stage==='REQUESTED' && rejected?.reasons.includes('REUSED_CONTROL')) {
    const files=await tx.local_claims.findMany({where:{batch_id:batch},
      select:{id:true,receipt_id:true,canonical:true,events:{orderBy:{revision:'asc'},take:1,select:{at:true}}}});
    const submissions=files.map(f=>({id:f.id,receipt:f.receipt_id,at:f.events[0]?.at,
      source:CanonicalClaim.safeParse(f.canonical).data?.source}));
    const current=submissions.find(f=>f.id===id);
    if (!current?.source || !current.at) throw Error('STALE');
    const earlier=submissions.filter(f=>f.at && f.at<current.at! &&
      f.source?.interchange===current.source!.interchange);
    const prior=earlier[0];
    if (earlier.length!==1 || !prior?.source || prior.receipt===receipt ||
        prior.source.sha256===current.source.sha256 || (await changedSources(tx,batch,[prior.id])).has(prior.id))
      throw Error('STALE');
  }
  if (stage==='DUPLICATE_CONFIRMED') {
    if (!rejected || !cmd.priorClaim || rejected.reasons.length!==1 || rejected.reasons[0]!=='EXACT_DUPLICATE')
      throw Error('STALE');
    const patients=await patientLinkIssues(tx,[batch]);
    const responses=await acknowledgmentIssues(tx,[batch]);
    const pairs=await duplicateChecks(tx,patients,responses,[batch]);
    if (pairs.links.get(id)!==cmd.priorClaim || (await changedSources(tx,batch,[cmd.priorClaim])).has(cmd.priorClaim))
      throw Error('STALE');
  } else if(cmd.priorClaim!==undefined) throw Error('STALE');
  const audit = await tx.audit_events.create({data:{
    ...employee,actor:finance ? 'simulated finance' : 'simulated operations',entity:'local_claim',entity_id:id,
    action:'EXCHANGE_'+issue+'_'+(review ? 'REPLY_'+review.finding : stage),
  }});
  await tx.$executeRaw`INSERT INTO local_exchange_referrals
    (audit,claim_id,receipt,revision,document,issue,stage,previous,reference,prior_claim)
    VALUES (${audit.id}::uuid,${id}::uuid,${receipt}::uuid,${version},${document}::uuid,
      ${issue},${stage},${previous}::uuid,${reference ?? null},${cmd.priorClaim ?? null}::uuid)`;
}
