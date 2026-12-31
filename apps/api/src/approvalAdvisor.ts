import type { LocalRuns, Operator } from '@rez-claims/contracts';
import { reservationEvidence } from '@rez-claims/domain/reservation-evidence';
import { z } from 'zod';

type Case = LocalRuns[number]['claims'][number];
export type ApprovalAdvisor = {
  complete(input:{instructions:string; evidence:unknown; schema:unknown; signal:AbortSignal}):Promise<string>;
};
const result = z.strictObject({
  finding:z.enum(['INSUFFICIENT','CONFLICT']),
  priority:z.enum(['HANDOFF','RESERVATION','AUTHORIZATION','SIGNED_HISTORY']),
  citations:z.array(z.enum(['HANDOFF','RESERVATION','AUTHORIZATION','SIGNED_HISTORY'])),
});
const instructions = 'Investigate a synthetic claims approval hold. Use only supplied evidence. Identify the first unresolved source to retrieve and cite every affected source exactly once. HANDOFF applies to a positive count or failed signature check. RESERVATION applies only to a label ending in needs review and takes priority as CONFLICT. AUTHORIZATION applies only to verify. No payout instruction is expected while blocked, so none is normal. Cite SIGNED_HISTORY for an unverified approval or reservation signature chain even when amounts match, or as fallback when no other source applies. Without a reservation conflict report INSUFFICIENT. No authority to clear a hold, authorize payment or send files. Return only the schema.';
export function approvalFacts(c:Case,role:Operator) {
  const assigned = c.auditReferredAt ? role==='admin'||role==='sandbox' : role==='finance';
  if (!assigned || !c.approvalAuditIssue) return;
  const financial = reservationEvidence(c.payment,c.review?.total??null,c.events);
  const facts = {
    HANDOFF: { ...(c.approvalChecks?.handoff===false ? {failedSignatureCheck:true} : {}), unsigned:c.updates.filter(u=>u.audit_expected===false).length,
      missingReturns:c.updates.filter(u=>u.action==='RETURN'&&!u.confirmation).length },
    RESERVATION:financial.label,
    AUTHORIZATION:c.approvalChecks?.signer===false ? 'verify' : c.bankDispatch ? 'recorded' : 'none',
    SIGNED_HISTORY:c.approvalChecks ? (c.approvalChecks.reservation ? 'matched' : 'unverified') : 'unknown',
  };
  return facts;
}
export function approvalAnalysis(provider:ApprovalAdvisor) {
  // Cache only classifications. No raw history, source strings or identifiers cross the provider boundary.
  const cache=new Map<string,Promise<z.infer<typeof result>>>();
  async function compare(evidence:NonNullable<ReturnType<typeof approvalFacts>>) {
    const signal=AbortSignal.timeout(20000);
    const reply=await Promise.race([provider.complete({instructions,evidence,schema:z.toJSONSchema(result),signal}),
      new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout')),{once:true}))]);
    if(reply.length>512) throw Error('invalid finding');
    const output=result.parse(JSON.parse(reply));
    const expected=new Set<string>();
    if(evidence.HANDOFF.failedSignatureCheck || evidence.HANDOFF.unsigned || evidence.HANDOFF.missingReturns) expected.add('HANDOFF');
    const mismatch=evidence.RESERVATION.endsWith('needs review');
    if(mismatch) expected.add('RESERVATION');
    if(evidence.AUTHORIZATION==='verify') expected.add('AUTHORIZATION');
    if(evidence.SIGNED_HISTORY==='unverified' || !expected.size) expected.add('SIGNED_HISTORY');
    if(output.finding!==(mismatch?'CONFLICT':'INSUFFICIENT') || !expected.has(output.priority) ||
      (mismatch && output.priority!=='RESERVATION') || output.citations.length!==expected.size ||
      !output.citations.every(slot=>expected.delete(slot))) throw Error('unsupported finding');
    return output;
  }
  return async (evidence:NonNullable<ReturnType<typeof approvalFacts>>)=>{
    const key=JSON.stringify(evidence);
    const prior=cache.get(key);
    if(prior) return prior;
    if(cache.size>=64) cache.delete(cache.keys().next().value!);
    const pending=compare(evidence);
    cache.set(key,pending);
    try { return await pending; }
    catch (error) {
      setTimeout(()=>{if(cache.get(key)===pending) cache.delete(key);},30000).unref();
      throw error;
    }
  };
}
