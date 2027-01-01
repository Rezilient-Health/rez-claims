import { earlierControl, rejectionSteps, type LocalRuns, type Operator } from '@rez-claims/contracts';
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
  const linked=ack?.acknowledgment;
  const published=ack?.sent && !ack.failed && linked?.kind==='TA1' && linked.receipt===c.receipt &&
    linked.accepted===false && linked.errors.length===1 && linked.errors[0]===c.reasons[0];
  // Keep all identifiers and raw records in the local revalidation snapshot.
  return {
    receipt:c.receipt, previous:last?.audit??null, earlier:prior?.receipt, reply:ack?.id,
    digest:c.submission?.source.sha256, earlierDigest:prior?.submission?.source.sha256,
    facts:{
      envelope:reused?'REUSED_CONTROL':'INVALID_ISA',
      comparison:reused ? prior?'SAME_CONTROL_DISTINCT_FILES':'UNVERIFIED' : 'HEADER_REJECTED',
      acknowledgment:published?'TA1_PUBLISHED':'UNVERIFIED',
    },
  };
}

type Facts=NonNullable<ReturnType<typeof escalationSnapshot>>['facts'];
const finding=z.strictObject({
  destination:z.enum(['OPERATIONS','FINTHRIVE']),
  reason:z.enum(['VERIFY_RECORDS','NEW_CONTROL','CORRECT_HEADER']),
  citations:z.array(z.enum(['envelope','comparison','acknowledgment'])),
});
const instructions='Evaluate this synthetic 837 intake rejection. Recommend OPERATIONS / VERIFY_RECORDS if any evidence is UNVERIFIED. Otherwise recommend FINTHRIVE / NEW_CONTROL for distinct files with the same control or FINTHRIVE / CORRECT_HEADER for a rejected header. Cite envelope, comparison and acknowledgment once each. No authority to send, modify claims, pay, or release files. Return schema only.';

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
    if (result.destination!==(internal?'OPERATIONS':'FINTHRIVE') || result.reason!==reason ||
        result.citations.length!==3 || new Set(result.citations).size!==3) throw Error('unsupported finding');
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
