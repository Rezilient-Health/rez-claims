// Disposable test transport. Publish and collect separate readbacks before
// handing the managed reader the hashes. No partner or S3 access.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {encodeTestReply} from '@rez-claims/x12';
import {managedRuntime,managedTestRoute} from '@rez-claims/db';
import {register837} from '@rez-claims/worker';

export async function exerciseTransport({root,url,settings,files,admin,report,receipt,testUI,store,db}){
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
  const addResend=async(control,changed=false)=>{
    const content=files.get(receipt.sha256).toString();
    const bytes=Buffer.from((content.slice(0,90)+control+content.slice(99,-10)+control+'~')
      .replace('CLM*SYN-000000980',changed?'CLM*SYN-000000981':'CLM*SYN-000000980'));
    const sha256=digest(bytes);
    files.set(sha256,bytes);
    await store.record({sourceHash:sha256,sha256,size:bytes.length,archiveRef:sha256+'.bin'});
    const id=(await db.query('SELECT receipt_id FROM inbound_files WHERE source_hash=$1',[sha256])).rows[0].receipt_id;
    assert.equal((await register837(store,{readVerifiedArchive:read},id,managedTestRoute)).status,'indexed');
    return {id,sha256,ordinal:1};
  };
  const fresh=await addResend('000012340');
  const changed=await addResend('000012341',true);
  const link={rejected:receipt.id,replacement:fresh.id,policy:report.policy};
  const paired={receipts:[...settings.receipts,fresh,changed],intakeResends:[link]};
  const check=async(evidence,expected,options={},show=false)=>{
    const runtime=managedRuntime(url,{...settings,...options,intakeEvidence:evidence},read);
    try{
      const output=await runtime.workspace.intakeRejections(admin,async()=>true);
      const result=output.rows.find(row=>row.receipt===receipt.id);
      assert.equal(result.acknowledgment,expected);
      assert.equal(!!result.response,expected!=='UNVERIFIED');
      assert.equal(!!result.response?.pickedUp,expected==='TEST_PICKED_UP');
      assert.equal(output.rows.find(row=>row.reason==='DUPLICATE').acknowledgment,'UNVERIFIED');
      if(show){
        assert.equal(result.resend.receipt,fresh.id);
        assert.equal(output.rows.find(row=>row.reason==='DUPLICATE').resend,undefined);
        await testUI(runtime.workspace);
      }else assert.equal(result.resend,undefined);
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
  await check([complete],'TEST_PICKED_UP',{intakeResends:[link]});
  await check([complete],'TEST_PICKED_UP',{...paired,intakeResends:[link,link]});
  await check([complete],'TEST_PICKED_UP',{...paired,intakeResends:[{...link,replacement:changed.id}]});
  await check([complete],'TEST_PICKED_UP',{...paired,intakeResends:[{...link,policy:'c'.repeat(64)}]});
  const archived=files.get(fresh.sha256);
  files.delete(fresh.sha256);
  await check([complete],'TEST_PICKED_UP',paired);
  files.set(fresh.sha256,archived);
  await check([complete],'TEST_PICKED_UP',paired,true);
}
