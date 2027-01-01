import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {IntakeRejections} from '@rez-claims/contracts';
import {tokenize,verifyTestReply} from '@rez-claims/x12';
import type {ScheduleHost} from './scheduleWorkspace.js';

type Row=IntakeRejections['rows'][number];
type Status=Pick<Row,'acknowledgment'|'response'>;
type Source={id:string;sha256:string;received:Date;duplicate:string|null;conflict:string|null};
const unknown:Status={acknowledgment:'UNVERIFIED'};
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');

// A draft, missing outbound file, or registration never proves delivery.
// Trust only independently pinned records from the isolated transport archive.
export function intakeTransport(host:ScheduleHost,scope:Pick<IntakeRejections,'organization'|'group'|'policy'>){
  const evidence=host.intakeEvidence??[];
  const counts=new Map<string,number>();
  const byReceipt=new Map(evidence.map(e=>[e.receipt,e]));
  for(const e of evidence){
    for(const id of [e.receipt,e.control,e.response,e.publication,...(e.pickup?[e.pickup.digest]:[])])
      counts.set(id,(counts.get(id)??0)+1);
  }
  async function read(digest:string){
    const bytes=await host.readVerifiedArchive(digest);
    if(!bytes || bytes.length>4096 || hash(bytes)!==digest)throw Error('INVALID_TEST_PROOF');
    return bytes;
  }
  return async(row:Source,source:Uint8Array):Promise<Status>=>{
    const e=byReceipt.get(row.id);
    if(!e || row.duplicate || !row.conflict || e.archive!==row.sha256 || e.policy!==scope.policy ||
      [e.receipt,e.control,e.response,e.publication].some(id=>counts.get(id)!==1))return unknown;
    try{
      const generated=Date.parse(e.generated),published=Date.parse(e.published);
      const isa=tokenize(source).segments[0]!;
      if(hash(source)!==row.sha256 || !Number(e.control) || e.control===isa[13] ||
        generated<row.received.getTime() || published<generated || published>Date.now())return unknown;
      const sender=host.route.sender,receiver=host.route.receiver;
      const reply=await read(e.response);
      verifyTestReply(reply,{
        sender:sender.interchangeId,receiver:receiver.interchangeId,
        senderGs:sender.applicationId,receiverGs:receiver.applicationId,
        original:isa[13]!,date:isa[9]!,time:isa[10]!,control:e.control,
        generated:new Date(generated).toISOString().replace(/\D/g,'').slice(0,12),
      },{kind:'TA1',reason:'025'});
      const binding={environment:'MANAGED_TEST',organization:scope.organization,group:scope.group,
        policy:scope.policy,partner:sender.interchangeId,receipt:row.id,archive:row.sha256,
        level:'INTERCHANGE',position:1,kind:'TA1',control:e.control,response:e.response,generated:e.generated};
      const matches=async(digest:string,expected:object)=>{
        const bytes=await read(digest);
        return isDeepStrictEqual(JSON.parse(Buffer.from(bytes).toString('utf8')),expected);
      };
      if(!await matches(e.publication,{...binding,event:'PUBLISHED',at:e.published}))return unknown;
      const response={control:e.control,digest:e.response,published:e.published};
      const sent:Status={acknowledgment:'TEST_PUBLISHED',response};
      const pickup=e.pickup;
      if(!pickup || counts.get(pickup.digest)!==1 || Date.parse(pickup.at)<published ||
         Date.parse(pickup.at)>Date.now())return sent;
      const verified=await matches(pickup.digest,{...binding,event:'PICKED_UP',
        publication:e.publication,at:pickup.at}).catch(()=>false);
      return verified?{acknowledgment:'TEST_PICKED_UP',response:{...response,pickedUp:pickup.at}}:sent;
    }catch{return unknown}
  };
}
