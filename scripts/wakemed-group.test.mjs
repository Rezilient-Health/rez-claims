import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareDelivery, indexClaimArchive, inspectTestSubmissions } from '@rez-claims/x12';
import { submissionTasks } from '@rez-claims/contracts';
import { InboundReceiptPoller, submissionGate } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { samples, target, variants, wakeMed } from './wakemed-group.mjs';
import { route, testFiles } from './submission-fixtures.mjs';
import { policy, schedule, library } from './schedule-task-fixtures.mjs';

test('WakeMed test inbox isolates one group, verifies original bytes and stops replays before pricing',async t=>{
  const root=await mkdtemp(join(tmpdir(),'wm837-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const exchange=await LocalFolderExchangeAdapter.create(root);
  const seen=new Map();
  const files=JSON.parse(await readFile(target,'utf8'));
  assert.deepEqual(files,samples);
  const expected={
    office:'VERIFY_SCHEDULE',outpatient:'VERIFY_SCHEDULE',multiple:'VERIFY_SCHEDULE',
    dependent:'SPECIAL_REVIEW',remote:'SPECIAL_REVIEW',lab:'RATE_MISSING',
    unidentified:'SPECIAL_REVIEW',mismatch:'INTAKE_REVIEW',room:'PROCESSING_DISABLED',
    'P-replace':'NON_ORIGINAL','I-void':'NON_ORIGINAL',
    replay:'REPEATED_BYTES',collision:'REUSED_CONTROL',
  };
  const results={};
  const sourceCases=new Map(testFiles.filter(f=>f.form!=='837D').map(f=>[variants[f.name]??f.name,f]));
  const covered=new Set();
  assert.equal(new Set(files.map(f=>f.name)).size,files.length);
  const zero={...schedule,entries:schedule.entries.map(e=>({...e,rateCents:0}))};
  for(const file of files){
    assert.equal(file.groupName,'WakeMed');
    assert.equal(file.organization,'SYN-TEST');
    assert.equal(file.group,'SYN-GROUP');
    assert.ok(file.text.includes('SBR*') && file.text.includes('*SYN-GROUP*'));
    const records=[];
    const poller=new InboundReceiptPoller(exchange,{record:async r=>{records.push(r);return 'recorded';}});
    const path=join(root,'inbound',file.name+'.837');
    await writeFile(path,file.text,{flag:'wx'});
    await poller.poll(Date.now());
    await poller.poll(Date.now());
    assert.equal(records.length,1);
    const [receipt]=records;
    const bytes=await readFile(join(root,'archive',receipt.archiveRef));
    assert.equal(bytes.toString(),file.text);
    const indexed=indexClaimArchive(bytes,receipt,route);
    assert.ok(indexed.entries.length && indexed.entries.every(e=>e.format===file.form));
    const delivery={sha256:indexed.sha256,control:indexed.interchange};
    const prior=seen.get(delivery.control);
    await rm(path);
    if(prior){
      results[file.name]=compareDelivery(prior,delivery);
      continue;
    }
    seen.set(delivery.control,delivery);
    const unverified=['unidentified','institutional-secondary','secondary'].includes(file.name);
    if(unverified)assert.throws(()=>inspectTestSubmissions(bytes,'SYN-PLAN'),/PAYER_UNVERIFIED/);
    const items=inspectTestSubmissions(bytes,unverified?undefined:'SYN-PLAN');
    const base=sourceCases.get(file.name);
    if(base) {
      covered.add(file.name);
      assert.equal(items.length,base.expected.length);
    }
    assert.equal(items[0].reference,file.reference);
    const reasons=items.map((claim,i)=>{
      assert.equal(claim.group,wakeMed.group);
      assert.equal(claim.form,file.form);
      const tasks=submissionTasks(claim,library);
      if(base) assert.deepEqual([tasks.primary,...tasks.remaining].map(t=>t.key),base.expected[i],file.name);
      if(claim.prior.length) assert.deepEqual(claim.prior,[file.form==='837P'?'SYN-PCN-101':'SYN-PCN-102']);
      const gate=submissionGate(claim,tasks,{...policy,organization:wakeMed.organization},
        file.name==='zero-pay'?zero:schedule);
      assert.equal(gate.paymentAllowed,false);
      if(file.name==='multiple')assert.deepEqual(gate.matches.map(m=>m.allowedCents),[2000,1000]);
      if(file.name==='multi-unit')assert.equal(gate.matches[0].allowedCents,2000);
      return gate.reason;
    });
    if(file.name in expected) results[file.name]=reasons.join();
    if(!base && !(file.name in expected)) {
      const special={'zero-pay':'ZERO_PAY_REVIEW','below-rate':'AMOUNT_REVIEW'};
      assert.deepEqual(reasons,[special[file.name]??'VERIFY_SCHEDULE']);
    }
  }
  assert.deepEqual(covered,new Set(sourceCases.keys()));
  assert.deepEqual(results,expected);
});
