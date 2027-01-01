import { z } from 'zod';
import { earlierControl, type LocalRuns } from './localRun.js';

type Row = LocalRuns[number]['claims'][number];
type Document = Row['documents'][number];
const stamp = (at?:string|null) => at && Number.isFinite(Date.parse(at)) ?
  new Date(at).toISOString().replace('T',' ').replace('Z',' UTC') : undefined;

// A claim reference can be sensitive. Only allow synthetic fixture references
// into the isolated workspace draft. Never interpolate raw X12, notes or model prose.
function controls(row:Row) {
  const s=row.submission;
  if (!s || row.submissionIssue || row.referenceIssues?.length ||
      !/^SYN-[a-zA-Z0-9-]{1,64}$/.test(s.claimReference) ||
      !/^\d{9}$/.test(s.source.interchange) || !/^\d{1,9}$/.test(s.source.group) ||
      !/^[A-Za-z0-9]{1,9}$/.test(s.source.transaction) || !/^[a-f0-9]{64}$/.test(s.source.sha256)) return;
  return s;
}

export const rejectionPlan=z.strictObject({
  destination:z.enum(['OPERATIONS','FINTHRIVE']),
  reason:z.enum(['VERIFY_RECORDS','NEW_CONTROL','CORRECT_HEADER']),
  citations:z.array(z.enum(['envelope','comparison','acknowledgment'])),
  template:z.enum(['INTERNAL_CHECK','ISA13_REUSE','INVALID_HEADER']),
  sections:z.array(z.enum(['IDENTIFY','COMPARE','REJECTION','RENUMBER','REPAIR','CONFIRM'])),
});
export type RejectionPlan=z.infer<typeof rejectionPlan>;

export function requiredDraft(reason:RejectionPlan['reason']):Pick<RejectionPlan,'template'|'sections'> {
  if (reason==='VERIFY_RECORDS') return {template:'INTERNAL_CHECK',sections:[]};
  if (reason==='NEW_CONTROL') return {template:'ISA13_REUSE',sections:['IDENTIFY','COMPARE','REJECTION','RENUMBER','CONFIRM']};
  return {template:'INVALID_HEADER',sections:['IDENTIFY','REJECTION','REPAIR','CONFIRM']};
}

export function matchesDraft(plan:RejectionPlan,reason:RejectionPlan['reason']) {
  const required=requiredDraft(reason);
  return plan.reason===reason && plan.destination===(reason==='VERIFY_RECORDS'?'OPERATIONS':'FINTHRIVE') &&
    plan.template===required.template && plan.sections.length===required.sections.length &&
    required.sections.every(s=>plan.sections.includes(s)) &&
    (!plan.sections.length || (plan.sections[0]==='IDENTIFY' && plan.sections.at(-1)==='CONFIRM')) &&
    plan.citations.length===3 && new Set(plan.citations).size===3;
}

export function rejectionEvidence(row:Row,rows:readonly Row[]) {
  const prior=earlierControl(row,rows);
  const ack=row.documents.length===1 ? row.documents[0] : undefined;
  const linked=ack?.acknowledgment;
  const received=stamp(row.events[0]?.at);
  const sent=stamp(ack?.sentAt);
  const published=!!(received && sent && sent>=received && ack?.kind==='TA1' && ack.sent && !ack.failed &&
    linked?.kind==='TA1' && linked.receipt===row.receipt && linked.accepted===false &&
    linked.errors.length===1 && linked.errors[0]===row.reasons[0] && !row.acknowledgmentIssue);
  const current=controls(row);
  const earlier=prior && controls(prior);
  const comparison=current && earlier && prior && stamp(prior.events[0]?.at) ?
    {current,earlier,first:stamp(prior.events[0]?.at)!} : undefined;
  return {published,received,sent,comparison};
}

export function rejectionDraft(row:Row,rows:readonly Row[],plan?:RejectionPlan) {
  const {published,received,sent,comparison}=rejectionEvidence(row,rows);
  if (!published || row.reasons.length!==1 || row.claim!=='REJECTED' || row.submissionIssue ||
      row.referenceIssues?.length || row.payment!=='NONE' || row.remit!=='NONE') return;
  const reused=row.reasons[0]==='REUSED_CONTROL';
  if (reused ? !comparison : row.reasons[0]!=='INVALID_ISA') return;
  const reason=reused?'NEW_CONTROL':'CORRECT_HEADER';
  if (plan && !matchesDraft(plan,reason)) return;
  const {sections}=plan ?? requiredDraft(reason);
  const s=comparison?.current;
  const subject=reused ? 'Reused ISA13 '+s!.source.interchange : 'Invalid 837 interchange header';
  const paragraphs={
    IDENTIFY:reused ?
      'We rejected the '+s!.type+' received '+received+'.\nClaim (CLM01) '+s!.claimReference+
      '\nISA13 '+s!.source.interchange+' · GS06 '+s!.source.group+' · ST02 '+s!.source.transaction :
      'We rejected the 837 received '+received+' because its ISA header failed validation. The interchange and claim identifiers could not be verified.',
    COMPARE:'The file received '+comparison?.first+' used the same ISA13. The file fingerprints differ. The earlier file remains unchanged.',
    REJECTION:'We issued a TA1 rejection at '+sent+'. The rejected file did not reach pricing or payment.',
    RENUMBER:'Please resend only the rejected file with a new, unique ISA13. Do not resend the earlier file.',
    REPAIR:'Please correct the ISA header and resubmit the rejected file.',
    CONFIRM:'Please confirm the corrected interchange control number and expected delivery time through the agreed secure channel.',
  };
  return ['Subject: '+subject,'Hello FinThrive,',...sections.map(s=>paragraphs[s])].join('\n\n');
}

export function exchangeSummary(row:Row,remit:boolean) {
  const s=controls(row);
  const lines:string[]=[];
  if (s) lines.push('Submitted '+s.type+' · CLM01 '+s.claimReference,
    'ISA13 '+s.source.interchange+' · GS06 '+s.source.group+' · ST02 '+s.source.transaction);
  const received=stamp(row.events[0]?.at);
  if (received) lines.push('837 received '+received);
  const documents=row.documents.filter(d=>remit ? d.kind==='835' : ['TA1','999','277CA'].includes(d.kind));
  for (const d of documents) lines.push(documentStatus(d));
  return lines.join('\n');
}

function documentStatus(d:Document) {
  const when=stamp(d.sentAt);
  const status=d.failed?'publication failed':d.sent && when?'published '+when:'publication unverified';
  if (d.kind!=='835') return d.kind+' · '+status;
  const reply=d.response && ['999_ACCEPTED','999_REJECTED','TA1_REJECTED'].includes(d.response) && !d.responseFailed
    ? d.response.replaceAll('_',' ').toLowerCase() : 'unverified';
  return '835 · '+status+'\nRecorded response · '+reply;
}
