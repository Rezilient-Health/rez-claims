import {createHash,randomUUID} from 'node:crypto';
import type {EmployeeAudit,ProcessingPolicy,ScheduleCommand,ScheduleInbox} from '@rez-claims/contracts';
import {routeEmployerInquiry} from '@rez-claims/domain';
import {inspectTestSubmissions} from '@rez-claims/x12';
import type {Prisma} from './generated/prisma/client.js';
import type {ScheduleHost} from './scheduleWorkspace.js';

type Tx=Prisma.TransactionClient;
type Command=Extract<ScheduleCommand,{action:'EMPLOYER_INQUIRY'}>;
type View=NonNullable<ScheduleInbox['inquiries']>[number];
type Task={task:string;receipt:string;ordinal:number;revision:number;owner:View['owner'];
  archive:string;binding:string;form:string};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key=(row:Task)=>row.receipt+'/'+row.ordinal;
const owners={admin:'Operations',reviewer:'Claims Review',benefits:'Benefits',finance:'Finance',pricing:'Finance'} as const;

// Only use the assigned receipt and ordinal. A shared 837 can contain other groups.
export async function inquiryTasks(tx:Tx,p:ProcessingPolicy,host:ScheduleHost) {
  const rows=await tx.$queryRaw<Task[]>`
    SELECT t.id AS task,t.receipt_id AS receipt,t.ordinal,t.revision,t.evidence->>'owner' AS owner,
      f.sha256 AS archive,t.evidence->>'assignmentHash' AS binding,t.evidence->>'form' AS form
    FROM local_schedule_tasks t JOIN inbound_files f ON f.receipt_id=t.receipt_id AND f.sha256=t.evidence->>'archive'
    WHERE t.policy_hash=${hash(p)} AND t.policy_revision=${p.revision}
      AND t.evidence->>'organization'=${p.organization} AND t.evidence->>'group'=${p.group}
      AND NOT EXISTS(SELECT 1 FROM local_schedule_tasks newer WHERE newer.receipt_id=t.receipt_id
        AND newer.ordinal=t.ordinal AND newer.revision>t.revision)
    ORDER BY t.receipt_id,t.ordinal`;
  return rows.filter(row=>{
    const assignment=host.assignments?.get(key(row));
    return Object.hasOwn(owners,row.owner) && assignment?.sha256===row.archive && hash(assignment)===row.binding;
  });
}

export async function identifyInquiry(host:ScheduleHost,p:ProcessingPolicy,rows:Task[],
  request:Extract<Command['request'],{kind:'OPEN'}>) {
  const matches=[];
  let previous='',items:ReturnType<typeof inspectTestSubmissions>=[];
  for (const task of rows) {
    if(request.receipt && task.receipt!==request.receipt) continue;
    if(task.archive!==previous) {
      const bytes=await host.readVerifiedArchive(task.archive);
      if(!bytes || createHash('sha256').update(bytes).digest('hex')!==task.archive) throw Error('ARCHIVE_READ_FAILED');
      items=inspectTestSubmissions(bytes);
      previous=task.archive;
    }
    const item=items[task.ordinal-1];
    if(item?.ordinal===task.ordinal && item.form===task.form && item.group===p.group && item.reference===request.claim)
      matches.push({organization:p.organization,group:p.group,id:task.task,receipt:task.receipt,
        revision:task.revision,reference:item.reference,owner:owners[task.owner]});
  }
  const route=routeEmployerInquiry({grants:[p],verifiedCaller:p},{reference:request.claim},matches,[]);
  if(route.action!=='OPEN') throw Error('STALE_REVIEW');
  return route.claim;
}

export async function inquiryQueue(tx:Tx,p:ProcessingPolicy,host:ScheduleHost,actor:EmployeeAudit,all=false) {
  const events=await tx.$queryRaw<Array<View['events'][number]&{id:string;sequence:number;receipt:string;
    ordinal:number;binding:string;reason:View['reason'];stamp:Date}>>`
    SELECT i.inquiry AS id,i.sequence,t.receipt_id AS receipt,t.ordinal,t.revision,
      t.evidence->>'assignmentHash' AS binding,i.reason,i.kind,i.reference,a.at AS stamp
    FROM local_employer_inquiries i JOIN audit_events a ON a.id=i.audit
    JOIN local_schedule_tasks t ON t.id=i.task
    WHERE i.organization=${p.organization} AND i.employer_group=${p.group}
      AND NOT EXISTS(SELECT 1 FROM local_employer_inquiries c WHERE c.inquiry=i.inquiry AND c.kind='CLOSE')
    ORDER BY i.inquiry,i.sequence`;
  const held=new Set<string>();
  if(!events.length) return {inquiries:[],held,heldTasks:new Set<string>()};
  const tasks=new Map((await inquiryTasks(tx,p,host)).map(t=>[key(t),t]));
  const result=new Map<string,View>();
  // Suppress the entire history if any event no longer matches the active assignment.
  // Keep the underlying receipt and ordinal reserved while Operations verifies the change.
  const heldTasks=new Set<string>();
  for (const e of events) {
    const task=tasks.get(e.receipt+'/'+e.ordinal);
    if(!task || task.binding!==e.binding) {
      held.add(e.id);
      if(task) heldTasks.add(task.task);
    }
  }
  for (const e of events) {
    if(held.has(e.id)) continue;
    const task=tasks.get(e.receipt+'/'+e.ordinal)!;
    const at=e.stamp.toISOString();
    const view:View=result.get(e.id)??{id:e.id,task:task.task,owner:task.owner,opened:at,
      sequence:0,lead:false,reason:e.reason,events:[]};
    if(view.sequence+1!==e.sequence || view.task!==task.task) throw Error('STALE_REVIEW');
    view.sequence=e.sequence;
    if(e.kind==='LEAD') view.lead=true;
    view.events.push({at,kind:e.kind,reference:e.reference,revision:e.revision});
    result.set(e.id,view);
  }
  const inquiries=[...result.values()].filter(v=>all || actor.role==='reviewer' || actor.role==='admin' ||
    actor.role===v.owner).sort((a,b)=>a.opened.localeCompare(b.opened));
  return {inquiries,held,heldTasks};
}

// Called with the employer policy locked. A callback is never a claim disposition.
export async function recordInquiry(tx:Tx,p:ProcessingPolicy,host:ScheduleHost,actor:EmployeeAudit,
  cmd:Command,verifiedTask?:string) {
  const r=cmd.request;
  const {inquiries:open,heldTasks}=await inquiryQueue(tx,p,host,actor,true);
  const current=r.kind==='OPEN'?undefined:open.find(v=>v.id===r.id);
  if(r.kind==='OPEN'){
    if(!verifiedTask || heldTasks.has(verifiedTask) || open.some(v=>v.task===verifiedTask)) throw Error('STALE_REVIEW');
  } else if(!current || current.sequence!==r.sequence || current.task!==r.task ||
    (r.kind==='LEAD' && current.lead)) throw Error('STALE_REVIEW');
  if(actor.role!=='reviewer' && actor.role!=='admin' && !(r.kind==='LEAD' && current?.owner===actor.role))
    throw Error('NOT_ALLOWED');
  const id=current?.id??randomUUID();
  const event=await tx.audit_events.create({data:{actor:actor.role,employee_id:actor.employeeId,
    employee_role:actor.role,entity:'employer_inquiry',entity_id:id,action:'INQUIRY_'+r.kind}});
  await tx.$executeRaw`INSERT INTO local_employer_inquiries
    (audit,organization,employer_group,inquiry,sequence,task,policy_hash,kind,reason,reference,confirmed)
    VALUES (${event.id}::uuid,${p.organization},${p.group},${id}::uuid,${(current?.sequence??0)+1},
      ${r.kind==='OPEN'?verifiedTask:r.task}::uuid,${cmd.policy},${r.kind},
      ${r.kind==='OPEN'?r.reason:current!.reason},${cmd.reference},true)`;
}
