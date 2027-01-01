// Disposable test transport. Publish and collect separate readbacks before
// handing the managed reader the hashes. No partner or S3 access.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {encodeTestReply} from '@rez-claims/x12';
import {managedRuntime} from '@rez-claims/db';

export async function exerciseTransport({root,url,settings,files,admin,report,receipt,testUI}){
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const read=async hash=>files.get(hash);
  const save=record=>{
    const bytes=Buffer.from(JSON.stringify(record));
    files.set(digest(bytes),bytes);
    return digest(bytes);
  };
  const generated=new Date().toISOString();
  const control='000080010';
  const address={sender:'SYN-PARTNER',receiver:'SYN-REZ',senderGs:'SYN-INBOX',receiverGs:'SYN-CLAIMS',
    original:'000000910',date:'261218',time:'1200',control,generated:generated.replace(/\D/g,'').slice(0,12)};
  const reply=encodeTestReply(address,{kind:'TA1',reason:'025'});
  const outbound=join(root,'reply.ta1'),collected=join(root,'collected.ta1');
  await writeFile(outbound,reply,{flag:'wx'});
  const published=new Date().toISOString();
  const copy=await readFile(outbound);
  const response=digest(copy);
  files.set(response,copy);
  const common={environment:'MANAGED_TEST',organization:report.organization,group:report.group,policy:report.policy,
    partner:report.partner,receipt:receipt.id,archive:receipt.sha256,level:'INTERCHANGE',position:1,
    kind:'TA1',control,response,generated};
  const event={...common,event:'PUBLISHED',at:published};
  const publication=save(event);
  const base={receipt:receipt.id,archive:receipt.sha256,policy:report.policy,control,response,generated,published,publication};
  const check=async(evidence,expected,show=false)=>{
    const runtime=managedRuntime(url,{...settings,intakeEvidence:evidence},read);
    try{
      const output=await runtime.workspace.intakeRejections(admin,async()=>true);
      const result=output.rows.find(row=>row.receipt===receipt.id);
      assert.equal(result.acknowledgment,expected);
      assert.equal(!!result.response,expected!=='UNVERIFIED');
      assert.equal(!!result.response?.pickedUp,expected==='TEST_PICKED_UP');
      assert.equal(output.rows.find(row=>row.reason==='DUPLICATE').acknowledgment,'UNVERIFIED');
      if(show)await testUI(runtime.workspace);
    }finally{await runtime.close()}
  };
  await check([base],'TEST_PUBLISHED');
  await rename(outbound,collected);
  const picked=await readFile(collected);
  assert.equal(digest(picked),response);
  const at=new Date().toISOString();
  const pickup={...common,event:'PICKED_UP',publication,at};
  const complete={...base,pickup:{at,digest:save(pickup)}};
  await check([base],'TEST_PUBLISHED');
  await check([complete,complete],'UNVERIFIED');
  for(const patch of [{group:'OTHER'},{environment:'DEMO'},{position:2},{receipt:report.rows.find(r=>r.reason==='DUPLICATE').receipt},
    {partner:'SYN-OTHER'},{policy:'b'.repeat(64)},{event:'DRAFT'}]){
    await check([{...complete,publication:save({...event,...patch})}],'UNVERIFIED');
  }
  await check([{...complete,pickup:{at,digest:save({...pickup,publication:'a'.repeat(64)})}}],'TEST_PUBLISHED');
  const wrong=encodeTestReply(address,{kind:'TA1',reason:'000'});
  const other=digest(wrong);
  files.set(other,wrong);
  await check([{...base,response:other,publication:save({...event,response:other})}],'UNVERIFIED');
  files.delete(response);
  await check([complete],'UNVERIFIED');
  files.set(response,copy);
  await check([complete],'TEST_PICKED_UP',true);
}
