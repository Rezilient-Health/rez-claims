import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assess, scenarios, referenceTemplate } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { wakeMed } from './wakemed-group.mjs';

await browserSandbox(lab=>stage(lab,1,async({store,worker,ids:[batch]})=>{
  const get=async()=> (await store.list(undefined,batch))[0];
  const run=await get();
  assert.deepEqual(run.claims.map(c=>c.scenario).sort(),[...scenarios].sort());
  assert.ok(assess(run).every(x=>x.status==='Passed'));
  const {group,groupName}=wakeMed;
  const period={start:'2026-01-01',end:'2026-12-31',plan:'SYN-PLAN',group};
  await store.importReference(referenceTemplate);
  await store.operate({action:'register_employer',revision:0,group,groupName,issuer:'SYN-ISS',roster:referenceTemplate.version});
  await store.operate({action:'add_route',revision:1,...period,system:'SYN-X',location:'SYN-NORTH',
    schedule:referenceTemplate.version,contract:'SYN-C',funding:'SYN-WM'});
  const people=new Set();
  for(const c of run.claims){
    if(!c.personId || people.has(c.personId)) continue;
    people.add(c.personId);
    await store.operate({action:'add_coverage',revision:1+people.size,...period,
      ...(c.scenario==='ineligible'?{end:'2026-03-31'}:{}),
      personId:c.personId,eligibilityId:'SYN-ID-'+people.size,individual:'SYN-M-'+people.size});
  }
  const summary=await store.overview(true,true,true);
  assert.deepEqual(summary.financeEmployers,[{id:group,name:groupName}]);
  for(const c of run.claims){
    const row=summary.rows.find(r=>r.id===c.id);
    if(c.scenario==='bad-isa'||c.scenario==='ineligible'){
      assert.equal(row.groupName,undefined);
      assert.notEqual(row.coverageLabel,group);
    }else{
      assert.equal(row.coverageLabel,group,c.scenario+' '+row.coverageLabel);
      assert.equal(row.groupName,groupName);
    }
    if(['HELD','REJECTED'].includes(c.claim))
      await assert.rejects(store.command({action:'reserve',version:c.version,id:c.id}));
  }
  const ready=run.claims.filter(c=>c.claim==='REVIEW');
  assert.equal(ready.length,5);
  for(const office of ready){
    const read=async()=> (await get()).claims.find(c=>c.id===office.id);
    const act=async(action,fields={})=>store.command({id:office.id,version:(await read()).version,action,...fields});
    await act('approve');
    assert.deepEqual((await store.overview(true,true)).rows.find(r=>r.id===office.id).financeGroup,{id:group,name:groupName});
    await act('reserve');
    await assert.rejects(act('reserve'));
    await act('initiate');
    await act('settle',{confirmedCents:office.review.total,bankReference:randomUUID()});
    await worker.tick();
    const remit=(await read()).documents.filter(d=>d.kind==='835');
    assert.equal(remit.length,1);
    assert.ok(remit[0].sent);
    const response={'multi-line':'999_REJECTED','multi-unit':'TA1_REJECTED'}[office.scenario]??'999_ACCEPTED';
    await act('acknowledge',{documentId:remit[0].id,response});
    if(response==='999_ACCEPTED'){
      await act('reconcile');
      assert.equal((await read()).payment,'RECONCILED');
      if(office.scenario==='modifier'){
        await store.operate({action:'return_payment',id:office.id,version:(await read()).version,reference:randomUUID()});
        assert.equal((await store.overview()).rows.find(r=>r.id===office.id).returned,true);
      }
    }else{
      await assert.rejects(act('reconcile'));
      assert.notEqual((await read()).payment,'RECONCILED');
    }
    await assert.rejects(act('initiate'));
  }
  assert.deepEqual((await lab.db.query('SELECT employer_group,employer_name,adapter FROM local_transaction_owners')).rows,
    ready.map(()=>({employer_group:group,employer_name:groupName,adapter:'local'})));
  const report=await store.registeredReport(batch);
  assert.deepEqual(report.groups.map(g=>g.group),[group]);
  assert.equal(report.groups[0].totals.approved,107500);
  assert.equal(report.groups[0].totals.returned,15000);
  assert.equal(report.ledgerNet,92500);
  console.log('WakeMed Operations passed',scenarios.length,'scenarios, local settlement and 835 reconciliation');
}));
