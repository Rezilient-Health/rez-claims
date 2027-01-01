import { earlierControl, rejectionEvidence, matchesDraft, rejectionPlan as finding, rejectionSteps, type LocalRuns, type Operator } from '@rez-claims/contracts';
import { z } from 'zod';
import type { ApprovalAdvisor } from './approvalAdvisor.js';

export function escalationSnapshot(run:LocalRuns[number],id:string,version:string,role:Operator) {
  if (run.s3Demo || !['admin','sandbox'].includes(role)) return;
  const c=run.claims.find(row=>row.id===id);
  if (!c || String(c.version)!==version || c.claim!=='REJECTED' || c.payment!=='NONE' ||
      c.remit!=='NONE' || c.submissionIssue || c.acknowledgmentIssue || c.referenceIssues?.length ||
      c.reasons.length!==1 || !c.exchangeReferrals) return;
  const last=c.exchangeReferrals.find(r=>r.issue==='REJECTION' && r.version===c.version &&
    r.receipt===c.receipt && r.document===null);
  if (!rejectionSteps(c.reasons,last?.stage).includes('REQUESTED')) return;
  const reused=c.reasons[0]==='REUSED_CONTROL';
  const prior=reused ? earlierControl(c,run.claims) : undefined;
  const ack=c.documents.length===1 && c.documents[0]?.kind==='TA1' ? c.documents[0] : undefined;
  const evidence=rejectionEvidence(c,run.claims);
  const {published}=evidence;
  // Keep all identifiers and raw records in the local revalidation snapshot.
  return {
    evidence,receipt:c.receipt, previous:last?.audit??null, earlier:prior?.receipt, reply:ack?.id,
    digest:c.submission?.source.sha256, earlierDigest:prior?.submission?.source.sha256,
    facts:{
      envelope:reused?'REUSED_CONTROL':'INVALID_ISA',
      comparison:reused ? evidence.comparison?'SAME_CONTROL_DISTINCT_FILES':'UNVERIFIED' : 'HEADER_REJECTED',
      acknowledgment:published?'TA1_PUBLISHED':'UNVERIFIED',
    },
  };
}

type Facts=NonNullable<ReturnType<typeof escalationSnapshot>>['facts'];
const instructions=`Investigate the rejected synthetic 837 using envelope, comparison and acknowledgment. Cite each exactly once. Choose the destination, reason and template, then compose a secure request by arranging approved sections. Local rendering supplies verified identifiers, UTC receipt times and publication evidence.
If any evidence is UNVERIFIED, return OPERATIONS, VERIFY_RECORDS, INTERNAL_CHECK and an empty sections array. Never draft externally in that case.
For REUSED_CONTROL with SAME_CONTROL_DISTINCT_FILES and TA1_PUBLISHED, use FINTHRIVE, NEW_CONTROL and ISA13_REUSE. Include IDENTIFY (rejected claim and controls), COMPARE (earlier receipt and different fingerprints), REJECTION (TA1), RENUMBER (resend only the rejected file), CONFIRM (new control and delivery time).
For INVALID_ISA with HEADER_REJECTED and TA1_PUBLISHED, use FINTHRIVE, CORRECT_HEADER and INVALID_HEADER. Include IDENTIFY, REJECTION, REPAIR (correct the header), CONFIRM.
Use each required section once. Begin with IDENTIFY and end with CONFIRM for external drafts. No sending, release, payment or claim changes. Return schema only.`;

export function escalationAnalysis(provider:ApprovalAdvisor) {
  const cache=new Map<string,Promise<z.infer<typeof finding>>>();
  async function evaluate(facts:Facts) {
    const signal=AbortSignal.timeout(20000);
    const raw=await Promise.race([
      provider.complete({instructions,evidence:{...facts},schema:z.toJSONSchema(finding),signal}),
      new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout')),{once:true})),
    ]);
    if (raw.length>512) throw Error('invalid finding');
    const result=finding.parse(JSON.parse(raw));
    const internal=facts.comparison==='UNVERIFIED'||facts.acknowledgment!=='TA1_PUBLISHED';
    const reason=internal?'VERIFY_RECORDS':facts.envelope==='REUSED_CONTROL'?'NEW_CONTROL':'CORRECT_HEADER';
    if (!matchesDraft(result,reason)) throw Error('unsupported finding');
    return result;
  }
  return async (facts:Facts)=>{
    const key=JSON.stringify(facts);
    const cached=cache.get(key);
    if (cached) return cached;
    const work=evaluate(facts);
    cache.set(key,work);
    try { return await work; }
    finally { setTimeout(()=>cache.delete(key),30000).unref(); }
  };
}
