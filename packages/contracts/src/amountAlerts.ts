import { z } from 'zod';
import type { CaseRow, Operator } from './operations.js';

const group = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
const recipient = z.enum(['finance','admin']);
const cents = z.int().positive();
export const AmountRule = z.strictObject({
  group, revision:z.int().positive(), basis:z.enum(['billed','approved']),
  threshold:cents, recipient, enabled:z.boolean(),
});
export type AmountRule = z.infer<typeof AmountRule>;
export const AmountCommand = z.discriminatedUnion('action',[
  AmountRule.extend({action:z.literal('configure'),confirmed:z.literal(true)}),
  z.strictObject({action:z.literal('refresh')}),
]);
export type AmountCommand = z.infer<typeof AmountCommand>;
export const AmountNotice = AmountRule.extend({
  claim:z.uuid(), batch:z.uuid(), amount:cents, enabled:z.literal(true),
}).refine(n=>n.amount>=n.threshold);
export type AmountNotice = z.infer<typeof AmountNotice>;
export const AmountBoard = z.strictObject({
  groups:z.array(z.strictObject({id:group,name:z.string().optional()})),
  rules:z.array(AmountRule),
  delivered:z.array(z.strictObject({notice:AmountNotice,at:z.iso.datetime()})),
});
export type AmountBoard = z.infer<typeof AmountBoard>;
export function canReadAmounts(role:Operator) {
  return role==='admin'||role==='finance'||role==='sandbox';
}
export function amountNotices(rows:CaseRow[], rules:AmountRule[]):AmountNotice[] {
  const byGroup = new Map(rules.map(rule=>[rule.group,rule]));
  if(byGroup.size!==rules.length) throw Error('AMBIGUOUS_RULE');
  return rows.flatMap(row=>{
    const rule = byGroup.get(row.coverageLabel ?? '');
    if (!rule?.enabled || row.submissionIssue || row.patientLinkProblems?.length ||
        row.referenceIssues?.includes('SUBMISSION_MISMATCH')) return [];
    const amount = rule.basis==='billed' ? row.billed :
      row.claim==='APPROVED' && !row.approvalAuditIssue && !row.referenceIssues?.length &&
      row.amount!==null && row.billed!==null && row.amount<=row.billed ? row.amount : null;
    if (amount===null || amount<rule.threshold) return [];
    return [AmountNotice.parse({...rule,claim:row.id,batch:row.batch,amount})];
  });
}
