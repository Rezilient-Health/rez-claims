import { randomUUID } from 'node:crypto';
import { AmountRule, AmountBoard, AmountNotice, amountNotices, canReadAmounts,
  type AmountCommand, type Operator, type Overview, type EmployeeAudit } from '@rez-claims/contracts';
import type { PrismaClient } from './generated/prisma/client.js';
import { enrollmentEvidence } from './employerEvidence.js';

export function amountAlerts(db:PrismaClient) {
  return async (command:AmountCommand, role:Operator, employee:EmployeeAudit|undefined,
    authorized:()=>Promise<boolean>, snapshot?:Overview) => {
    if (!canReadAmounts(role) || (employee && employee.role!==role) ||
        (command.action==='configure' && role==='admin')) throw Error('SERVICE_DENIED');
    return db.$transaction(async tx=>{
      const directory = await enrollmentEvidence(tx);
      if (!directory) throw Error('EMPLOYER_HISTORY');
      const groups = directory.flatMap(({change})=>change.action==='register_employer' ?
        [{id:change.group,name:change.groupName}] : []);
      const events = await tx.audit_events.findMany({
        where:{entity:'amount_alert',action:'SET_AMOUNT_RULE'},
        select:{amount_alert:true},
      });
      const current = new Map<string,AmountRule>();
      for (const event of events) {
        const rule = AmountRule.parse(event.amount_alert);
        if (rule.revision > (current.get(rule.group)?.revision ?? 0)) current.set(rule.group,rule);
      }
      const actor = {actor:role, employee_id:employee?.employeeId ?? null, employee_role:employee?.role ?? null};
      if (!await authorized()) throw Error('SERVICE_DENIED');
      if (command.action==='configure') {
        const {action,confirmed,...rule} = command;
        if (!confirmed || !groups.some(g=>g.id===rule.group) ||
            rule.revision !== (current.get(rule.group)?.revision ?? 0)+1) throw Error('STALE_POLICY');
        await tx.audit_events.create({data:{...actor,entity:'amount_alert',entity_id:randomUUID(),
          action:'SET_AMOUNT_RULE',amount_alert:AmountRule.parse(rule)}});
        current.set(rule.group,rule);
      } else if (snapshot) {
        // Delivery is the internal inbox insert itself. Failed writes roll back and can be retried.
        const notices = amountNotices(snapshot.rows,[...current.values()]);
        if (notices.length) await tx.audit_events.createMany({skipDuplicates:true,
          data:notices.map(n=>({...actor,entity:'amount_alert',entity_id:n.claim,
            action:'QUEUE_AMOUNT_NOTICE',amount_alert:n}))});
      }
      const history = await tx.audit_events.findMany({
        where:{entity:'amount_alert',action:'QUEUE_AMOUNT_NOTICE'},
        select:{at:true,amount_alert:true},orderBy:[{at:'desc'},{id:'desc'}],
      });
      const visible = (n:AmountRule)=>role==='sandbox'||role===n.recipient;
      return AmountBoard.parse({
        groups:role==='admin'?[]:groups,
        rules:[...current.values()].filter(r=>role!=='admin'||visible(r)),
        delivered:history.flatMap(e=>{
          const notice = AmountNotice.parse(e.amount_alert);
          return visible(notice) ? [{notice,at:e.at.toISOString()}] : [];
        }),
      });
    },{isolationLevel:'RepeatableRead'});
  };
}
