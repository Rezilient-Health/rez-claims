import {createHash,randomUUID} from 'node:crypto';
import type {EmployeeAudit,ProcessingPolicy,ScheduleCommand,ScheduleInbox} from '@rez-claims/contracts';
import {routeEmployerInquiry} from '@rez-claims/domain';
import {inspectTestSubmissions} from '@rez-claims/x12';
import type {Prisma} from './generated/prisma/client.js';
import type {ScheduleHost} from './scheduleWorkspace.js';

import {readRejected,rejected} from './intakeRejections.js';

type Tx=Prisma.TransactionClient;
type Command=Extract<ScheduleCommand,{action:'EMPLOYER_INQUIRY'}>;
type View=NonNullable<ScheduleInbox['inquiries']>[number];
type Task={receipt:string;ordinal:number;revision:number;owner:View['owner'];
  archive:string;binding:string} & ({task:string;form:string}|{task:null;source:Awaited<ReturnType<typeof rejected>>[number]});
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
  const tasks=rows.filter(row=>{
    const assignment=host.assignments?.get(key(row));
    return Object.hasOwn(owners,row.owner) && assignment?.sha256===row.archive && hash(assignment)===row.binding;
  });
  const assigned=[...(host.assignments?.values()??[])];
  if(!assigned.length) return tasks;
  const sources=await rejected(tx,[...new Set(assigned.map(a=>a.id))]);
  const byReceipt=new Map(sources.map(row=>[row.id,row]));
  if(rows.some(row=>byReceipt.has(row.receipt))) throw Error('STALE_REVIEW');
  for(const a of assigned){
    const source=byReceipt.get(a.id);
    if(!source || source.sha256!==a.sha256 || !source.verified) continue;
    tasks.push({task:null,receipt:a.id,ordinal:a.ordinal,revision:p.revision,owner:'admin',
      archive:a.sha256,source,binding:hash([a,host.route,source.duplicate,source.conflict,source.scope])});
  }
  return tasks;
}

function intake(task:Task){
  if(task.task!==null) return undefined;
  const reason=task.source.duplicate?'DUPLICATE' as const:'REUSED_CONTROL' as const;
  return {receipt:task.receipt,ordinal:task.ordinal,reason};
}

export async function verifyCallback(host:ScheduleHost,p:ProcessingPolicy,task?:Task){
  if(!task || task.task!==null) throw Error('STALE_REVIEW');
  const item=(await readRejected(host,task.source))[task.ordinal-1];
  if(item?.ordinal!==task.ordinal || item.group!==p.group) throw Error('STALE_REVIEW');
  return task;
}

export async function identifyInquiry(host:ScheduleHost,p:ProcessingPolicy,rows:Task[],
  request:Extract<Command['request'],{kind:'OPEN'}>) {
  const matches=[];
  let previous='',items:ReturnType<typeof inspectTestSubmissions>=[];
  for (const task of rows) {
    if(request.receipt && task.receipt!==request.receipt) continue;
    if(task.task!==null && task.archive!==previous) {
      const bytes=await host.readVerifiedArchive(task.archive);
      if(!bytes || createHash('sha256').update(bytes).digest('hex')!==task.archive) throw Error('ARCHIVE_READ_FAILED');
      items=inspectTestSubmissions(bytes);
      previous=task.archive;
    }
    const item=task.task===null?(await readRejected(host,task.source))[task.ordinal-1]:items[task.ordinal-1];
    if(item?.ordinal===task.ordinal && (task.task===null || item.form===task.form) && item.group===p.group && item.reference===request.claim)
      matches.push({organization:p.organization,group:p.group,id:key(task),receipt:task.receipt,
        revision:task.revision,reference:item.reference,owner:owners[task.owner]});
  }
  const route=routeEmployerInquiry({grants:[p],verifiedCaller:p},{reference:request.claim},matches,[]);
  if(route.action!=='OPEN') throw Error('STALE_REVIEW');
  return rows.find(t=>key(t)===route.claim)!;
}

export async function inquiryQueue(tx:Tx,p:ProcessingPolicy,host:ScheduleHost,actor:EmployeeAudit,all=false) {
  const events=await tx.$queryRaw<Array<View['events'][number]&{id:string;sequence:number;receipt:string;
    ordinal:number;binding:string;rejection:string|null;reason:View['reason'];stamp:Date}>>`
    SELECT i.inquiry AS id,i.sequence,coalesce(t.receipt_id,i.rejected_receipt) AS receipt,
      coalesce(t.ordinal,i.ordinal) AS ordinal,coalesce(t.revision,i.policy_revision) AS revision,
      coalesce(t.evidence->>'assignmentHash',i.binding) AS binding,i.rejection,i.reason,i.kind,i.reference,a.at AS stamp
    FROM local_employer_inquiries i JOIN audit_events a ON a.id=i.audit
    LEFT JOIN local_schedule_tasks t ON t.id=i.task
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
    if(!task || task.binding!==e.binding || (intake(task)?.reason??null)!==e.rejection) {
      held.add(e.id);
      if(task) heldTasks.add(key(task));
    }
  }
  for (const e of events) {
    if(held.has(e.id)) continue;
    const task=tasks.get(e.receipt+'/'+e.ordinal)!;
    const at=e.stamp.toISOString();
    const view:View=result.get(e.id)??{id:e.id,task:task.task,intake:intake(task),owner:task.owner,opened:at,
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
  cmd:Command,verifiedTask?:Task) {
  const r=cmd.request;
  const {inquiries:open,heldTasks}=await inquiryQueue(tx,p,host,actor,true);
  const current=r.kind==='OPEN'?undefined:open.find(v=>v.id===r.id);
  if(r.kind==='OPEN'){
    if(!verifiedTask || heldTasks.has(key(verifiedTask)) || open.some(v=>v.intake?
      v.intake.receipt===verifiedTask.receipt && v.intake.ordinal===verifiedTask.ordinal:v.task===verifiedTask.task)) throw Error('STALE_REVIEW');
  } else if(!current || current.sequence!==r.sequence || current.task!==r.task ||
    (r.kind==='LEAD' && current.lead)) throw Error('STALE_REVIEW');
  if(actor.role!=='reviewer' && actor.role!=='admin' && !(r.kind==='LEAD' && current?.owner===actor.role))
    throw Error('NOT_ALLOWED');
  const source=verifiedTask && intake(verifiedTask);
  if(current && (current.intake?.receipt!==source?.receipt || current.intake?.ordinal!==source?.ordinal))
    throw Error('STALE_REVIEW');
  const id=current?.id??randomUUID();
  const event=await tx.audit_events.create({data:{actor:actor.role,employee_id:actor.employeeId,
    employee_role:actor.role,entity:'employer_inquiry',entity_id:id,action:'INQUIRY_'+r.kind}});
  await tx.$executeRaw`INSERT INTO local_employer_inquiries
    (audit,organization,employer_group,inquiry,sequence,task,policy_hash,kind,reason,reference,confirmed,rejected_receipt,ordinal,rejection,binding,policy_revision)
    VALUES (${event.id}::uuid,${p.organization},${p.group},${id}::uuid,${(current?.sequence??0)+1},
      ${r.kind==='OPEN'?verifiedTask!.task:r.task}::uuid,${cmd.policy},${r.kind},
      ${r.kind==='OPEN'?r.reason:current!.reason},${cmd.reference},true,
      ${source?.receipt??null}::uuid,${source?.ordinal??null},${source?.reason??null},
      ${source?verifiedTask!.binding:null},${source?p.revision:null})`;
}
