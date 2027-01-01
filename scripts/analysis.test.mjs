import { comparePlan } from './analysis/compare-plan.mjs';
import { compareRoster } from './analysis/compare-roster.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { analyze, runAnalysis, version } from './analysis/framework.mjs';
import { complete } from './analysis/codex.mjs';
import { reviewLab, summarize } from './review-lab.mjs';
import cases from '../apps/web/src/reviewCases.json' with { type:'json' };

const topic = 'ZERO_PAY_REVIEW';
const result = { gap:'RATE', check:'RATE_MATCH', process:'RATE_HISTORY' };
const fake = {name:'Test model',complete:async () => JSON.stringify(result)};
test('one instruction and schema work with an in-memory model and the CLI adapter',async () => {
  for (const [key, item] of Object.entries(cases)) for (const process of item.process) {
    const response = {gap:item.gap,check:item.checks[0],process};
    const data = JSON.stringify(response);
    let prompt;
    await analyze(key, {complete: async request => {
      assert.equal(request.version,version);
      assert.deepEqual(Object.keys(request.evidence), ['example','choices']);
      assert.equal(request.evidence.example,item.sample);
      assert.equal(request.schema.additionalProperties,false);
      prompt = request.instructions + '\n' + JSON.stringify(request.evidence);
      return data;
    }});
    const actual = await analyze(key, {complete:request => complete(request,async (cmd,args,opts,input) => {
      assert.equal(cmd,'codex');
      assert.ok(args.includes('read-only') && args.includes('--ephemeral') && args.includes('--ignore-user-config'));
      assert.equal(opts.env.DATABASE_URL,undefined);
      assert.equal(input,prompt);
      await writeFile(args[args.indexOf('--output-last-message')+1],data);
    })});
    assert.deepEqual(actual,response);
  }
});
test('unknown, out-of-scope, oversized or inconsistent results fail closed',async () => {
  let called = false;
  await assert.rejects(analyze('constructor',{complete(){called = true;}}));
  assert.equal(called,false);
  for (const response of ['x',' '.repeat(600)+JSON.stringify(result),
    ...[{...result,claimId:'x'},{...result,check:'GROUP'},{...result,gap:'POLICY'},
      {...result,process:'PAY'},{gap:'UNSURE',check:'UNSURE',process:'UNSURE'}].map(v=>JSON.stringify(v))]) {
    await assert.rejects(analyze(topic,{complete:async()=>response}),/^Error: analysis_unavailable$/);
  }
});
test('provider deadline cancels the request without retry', async () => {
  let aborted = false;
  await assert.rejects(analyze(topic,{complete:({signal}) => new Promise(() => {
    signal.addEventListener('abort', () => { aborted=true; });
  })},5));
  assert.ok(aborted);
});
test('loopback lab rejects extra input and counts one rating per analysis separately from claims',async t => {
  const events = [];
  const server = reviewLab(fake,e=>events.push({version,...e}));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const post=(body,path='analyze',origin='http://127.0.0.1:4311') =>
    fetch('http://127.0.0.1:'+server.address().port+'/'+path,{method:'POST',
      headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({topic},'analyze','https://invalid.example')).status,403);
  assert.equal((await post({topic,note:'unwanted'})).status,400);
  assert.equal((await post({topic:'toString'})).status,400);
  assert.equal(events.length,0);
  const answer = await (await post({topic})).json();
  assert.deepEqual(answer.result,result);
  assert.equal((await post({topic})).status,429);
  const rating = {id:answer.id,rating:'MISSING_CONTEXT'};
  assert.equal((await post(rating,'feedback')).status,200);
  assert.equal((await post(rating,'feedback')).status,400);
  assert.equal(summarize(events)[0].MISSING_CONTEXT,1);
  assert.equal(summarize(events)[0].unrated,0);
});


test('roster orchestration uses only scoped fictional facts and skips unhelpful reads', async () => {
  let calls = 0;
  const provider = {complete: async ({evidence}) => {
    calls++;
    assert.deepEqual(Object.keys(evidence), ['question','serviceDate','entries','citation']);
    const active = evidence.entries[0].end >= evidence.serviceDate;
    return JSON.stringify({finding: active ? 'MATCH' : 'MISSING',
      action: active ? 'RECHECK_PROVIDER' : 'REQUEST_ROSTER', citations:[evidence.citation]});
  }};
  assert.equal((await compareRoster('active',provider)).proposal.action,'RECHECK_PROVIDER');
  assert.equal((await compareRoster('expired',provider)).proposal.action,'REQUEST_ROSTER');
  assert.equal((await compareRoster('unchanged',provider)).kind,'SKIP');
  assert.equal((await compareRoster('conflict',provider)).kind,'MANUAL');
  await assert.rejects(compareRoster('constructor',provider));
  assert.equal(calls,2);
  for (const complete of [async () => '{}', async () => new Promise(() => {}),
      async () => JSON.stringify({finding:'MATCH', action:'RECHECK_PROVIDER', citations:['invented']})]) {
    assert.deepEqual(await compareRoster('active',{complete},10),{kind:'MANUAL',owner:'BENEFITS',
      lines:[{line:1,date:'2026-04-10',citation:'roster-v2-line-1',next:'RECHECK_PROVIDER'}]});
  }
});

test('plan comparison permits only reviewed vocabulary and immutable fictional sections across adapters', async () => {
  for (const [example, finding, action] of [
    ['bundle','BUNDLE','VERIFY_RELATED_VISIT'],
    ['exclusion','EXCLUSION','CHECK_EXCEPTIONS'],
    ['cost-share','COST_SHARE','CHECK_ACCUMULATORS'],
    ['expired','MISSING','REQUEST_DATED_PROVISION'],
  ]) {
    let prompt;
    const reply = evidence => JSON.stringify({finding,action,citations:[evidence.proposed.citation,evidence.previous.citation]});
    const expected = await comparePlan(example,{complete:async ({evidence, schema, instructions}) => {
      assert.deepEqual(Object.keys(evidence),['evaluationDate','previous','proposed']);
      assert.throws(() => { evidence.proposed.kind='NEW'; });
      assert.throws(() => { schema.properties.citations.items.enum.push('spoof'); });
      prompt = instructions+'\n'+JSON.stringify(evidence);
      return reply(evidence);
    }});
    assert.equal(expected.kind,'PROPOSAL');
    assert.equal(expected.proposal.requiresReview,true);
    assert.equal(expected.proposal.owner,'BENEFITS');
    assert.equal(expected.proposal.action,action);
    const cli = await comparePlan(example,{complete:request=>complete(request,async (cmd,args,opts,input)=>{
      assert.equal(input,prompt);
      await writeFile(args[args.indexOf('--output-last-message')+1],reply(request.evidence));
    })});
    assert.deepEqual(cli,expected);
  }
});

test('plan comparisons skip repeated or equivalent evidence and fail closed on conflicts or unsafe responses', async () => {
  let calls = 0;
  const provider = {complete: async () => { calls++; }};
  const manual = {kind:'MANUAL',owner:'BENEFITS'};
  for (const example of ['unchanged','reviewed','no-alternative'])
    assert.deepEqual(await comparePlan(example,provider),{kind:'SKIP'});
  assert.deepEqual(await comparePlan('conflict',provider),manual);
  for (const input of ['constructor',{},['bundle'],'claim']) await assert.rejects(comparePlan(input,provider));
  assert.equal(calls,0);
  for (const tamper of [
    a=>({...a,citations:['invented',a.citations[1]]}),
    a=>({...a,citations:[a.citations[1],a.citations[1]]}),
    a=>({...a,citations:[a.citations[0]]}),
    a=>({...a,action:'PUBLISH'}),
    a=>({...a,finding:'MISSING',action:'REQUEST_DATED_PROVISION'}),
    a=>({...a,comment:'unexpected'}),
  ]) {
    const result = await comparePlan('bundle',{complete:async ({evidence})=>JSON.stringify(tamper({
      finding:'BUNDLE',action:'VERIFY_RELATED_VISIT',citations:[evidence.previous.citation,evidence.proposed.citation],
    }))});
    assert.deepEqual(result,manual);
  }
  assert.deepEqual(await comparePlan('bundle',{complete:()=>new Promise(()=>{})},5),manual);
});

test('allowance comparison requires new contract evidence, complete citations and a supported review action', async()=>{
  const { compareAllowance } = await import('./analysis/compare-allowance.mjs');
  let calls=0;
  const correct = {finding:'SCHEDULE',action:'CHECK_RATE',citations:['TERMS-A','RATE-B','REPLY-C']};
  const adapter = result=>({complete:async request=>{
    calls++;
    assert.deepEqual(Object.keys(request.evidence),['service','day','contract','schedule','written']);
    assert.equal(request.version,'claims-allowance-v1');
    return JSON.stringify(result);
  }});
  for (const key of ['unavailable','inspected'])
    assert.equal((await compareAllowance(key,adapter(correct))).kind,'SKIP');
  assert.equal((await compareAllowance({notes:'not allowed'},adapter(correct))).kind,'MANUAL');
  assert.equal(calls,0);
  const proposal=await compareAllowance('schedule-gap',adapter(correct));
  assert.equal(proposal.proposal.requiresReview,true);
  assert.equal(proposal.proposal.owner,'PRICING');
  const other={...correct,finding:'RESPONSE',action:'CHECK_SOURCE'};
  assert.equal((await compareAllowance('response-gap',adapter(other))).kind,'PROPOSAL');
  for (const invalid of [other,{...correct,action:'PAY'},{...correct,citations:['RATE-B','RATE-B','REPLY-C']},
    {...correct,comment:'unexpected'}])
    assert.equal((await compareAllowance('schedule-gap',adapter(invalid))).kind,'MANUAL');
  assert.equal((await compareAllowance('third-amount',adapter(correct))).kind,'MANUAL');
  assert.equal((await compareAllowance('schedule-gap',{complete:()=>new Promise(()=>{})},5)).kind,'MANUAL');
});

test('Pricing lab limits input to fixed questions, checks citations and falls back to manual review',async t=>{
 const {investigateRate}=await import('./analysis/rate-lab.mjs');
 let calls=0;
 const provider={name:'Test',complete:async({evidence})=>{
 calls++;
 const slots=evidence.sources.map(s=>s.slot);
 return JSON.stringify({finding:'INSUFFICIENT',citations:slots.slice(0,-1),gaps:slots.slice(-1)});
 }};
 await assert.rejects(investigateRate('unknown',provider));
 const server=reviewLab(provider,()=>{});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 const post=body=>fetch('http://127.0.0.1:'+server.address().port+'/rate',{method:'POST',headers:{origin:'http://127.0.0.1:4311','content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await post({topic:'missing',claim:'unexpected'})).status,400);
 assert.equal(calls,0);
 const first=await (await post({topic:'missing'})).json();
 assert.equal(first.kind,'INSUFFICIENT');
 assert.equal(first.gaps.length,1);
 assert.equal((await investigateRate('competing',provider)).kind,'INSUFFICIENT');
 assert.equal((await investigateRate('missing',{complete:async()=>'{}'})).kind,'MANUAL');
 assert.equal(calls,2);
});

test('only an applicable signed lab example can support a linked recheck',async()=>{
 const {investigateRate}=await import('./analysis/rate-lab.mjs');
 const provider={complete:async()=>JSON.stringify({finding:'SUPPORTS',citations:[1,2,3],gaps:[]})};
 assert.equal((await investigateRate('signed',provider)).kind,'HUMAN_REVIEW');
 assert.equal((await investigateRate('missing',provider)).kind,'MANUAL');
});

test('prepared pricing advice preserves independently verified citations and gaps across adapters',async()=>{
 const { prepareGuidance } = await import('./analysis/prepare-guidance.mjs');
 const { PricingGuide } = await import('@rez-claims/contracts');
 const answer = ({evidence})=>JSON.stringify(evidence.sources.at(-1).fact.includes('explicitly covers')
   ? {finding:'SUPPORTS',citations:[3,1,2],gaps:[]}
   : {finding:'INSUFFICIENT',citations:[2,1],gaps:[3]});
 const local=await prepareGuidance({name:'Local',complete:async request=>answer(request)});
 const cli=await prepareGuidance({name:'CLI',complete:request=>complete(request,async(_cmd,args,_opts,_prompt)=>{
   await writeFile(args[args.indexOf('--output-last-message')+1],answer(request));
 })});
 assert.deepEqual({...local,provider:'CLI'},cli);
 assert.deepEqual(local.signed.citations,['service code','modifiers','dated schedule']);
 assert.deepEqual(local.missing.gaps,['dated schedule']);
 assert.deepEqual(local.missing.citations,['service code','modifiers']);
 for (const patch of [{citations:[]},{citations:['modifiers','modifiers']},{gaps:[]},{action:'Release payment'}])
   assert.equal(PricingGuide.safeParse({...local,missing:{...local.missing,...patch}}).success,false);
 await assert.rejects(prepareGuidance({name:'Invalid',complete:async()=>JSON.stringify({finding:'SUPPORTS',citations:[1,1,3],gaps:[]})}));
});

test('partial roster coverage keeps both dated lines in manual review without a model', async () => {
  let attempts = 0;
  const result = await compareRoster('partial', {complete:async () => { attempts++; }});
  assert.equal(attempts, 0);
  assert.deepEqual(result, {kind:'MANUAL', owner:'BENEFITS', lines:[
    {line:1, date:'2026-04-10', citation:'roster-v2-line-1', next:'RECHECK_PROVIDER'},
    {line:2, date:'2026-04-11', citation:'roster-v2-line-2', next:'REQUEST_ROSTER'},
  ]});
});

test('pending single-line roster replies survive changes to multi-line analysis', async () => {
  const {checkRosterReply} = await import('../packages/db/dist/rosterReply.js');
  const id = '4a950eb8-6148-4c11-94b3-8761f08d0363';
  const date = '2026-04-10';
  const line = {lineNo:1, serviceDate:date};
  const claim = {billingNpi:'0000000000', source:{sha256:'a'.repeat(64)}, lines:[line]};
  const review = {roster:id, lines:[line], evidence:[{date,providerListed:false}]};
  const received = checkRosterReply({step:'RECEIVED', confirmed:true, provider:claim.billingNpi,
    method:'MANUAL', periods:[{start:date,end:date}]}, [], review, claim, id, 1, 'benefits', id, null);
  const inspect = instruction => checkRosterReply({step:'CHECKED',confirmed:true,version:received.version},
    [{revision:2,action:'ROSTER',roster_record:{...received,instruction}}], review, claim, id, 2, 'benefits', id, null);
  assert.equal(inspect('claims-comparison-v1').result,'RECHECK_PROVIDER');
  assert.throws(() => inspect('unknown'), /STALE/);
});

test('ambiguous provider responses cannot hide uncertainty or change a citation', async () => {
  const {compareAllowance} = await import('./analysis/compare-allowance.mjs');
  const answer = JSON.stringify({finding:'SCHEDULE',action:'CHECK_RATE',citations:['TERMS-A','RATE-B','REPLY-C']});
  for (const extra of ['"finding":"UNSURE"', '"act\\u0069on":"MANUAL"', '"citations":["other"]']) {
    const provider = {complete:async () => '{' + extra + ',' + answer.slice(1)};
    assert.deepEqual(await compareAllowance('schedule-gap',provider), {kind:'MANUAL'});
  }
  const response = '{"finding":"MATCH","action":"RECHECK_PROVIDER","citations":["roster-v2-line-1"]}';
  const bad = '{"action":"MANUAL",' + response.slice(1);
  assert.equal((await compareRoster('active',{complete:async () => bad})).kind,'MANUAL');
});

test('signed rate comparisons require exact integer source slots across adapters', async () => {
  const {investigateRate} = await import('./analysis/rate-lab.mjs');
  for (const token of ['1.00000000000000001','1e0','1.0','1']) {
    const data = '{"finding":"SUPPORTS","citations":[' + token + ',2,3],"gaps":[]}';
    const adapters = [
      {complete:async () => data},
      {complete:request => complete(request, async (_cmd,args) => {
        await writeFile(args[args.indexOf('--output-last-message') + 1],data);
      })},
    ];
    for (const provider of adapters) {
      const actual = await investigateRate('signed',provider);
      assert.equal(actual.kind, token === '1' ? 'HUMAN_REVIEW' : 'MANUAL');
      if (token !== '1') assert.deepEqual(actual.citations, []);
    }
  }
});

test('multi-date roster keeps the same evidence for manual review, timeouts and incomplete proposals', async () => {
  for (const [example, finding, action] of [
    ['both-active','MATCH','RECHECK_PROVIDER'], ['both-expired','MISSING','REQUEST_ROSTER'],
  ]) {
    const citations = ['roster-v2-line-1','roster-v2-line-2'];
    const manual = {kind:'MANUAL', owner:'BENEFITS', lines:citations.map((citation,i) =>
      ({line:i+1,date:['2026-04-10','2026-04-11'][i],citation,next:action}))};
    assert.deepEqual(await compareRoster(example,null),manual);
    const provider = {complete:async ({evidence,schema}) => {
      assert.deepEqual(Object.keys(evidence).sort(),['entries','question','services']);
      assert.deepEqual(evidence.services,manual.lines.map(({date,citation})=>({serviceDate:date,citation})));
      assert.deepEqual(schema.properties.citations.items.enum,citations);
      return JSON.stringify({finding,action,citations});
    }};
    assert.deepEqual(await compareRoster(example,provider),{kind:'PROPOSAL',
      proposal:{finding,action,citations,owner:'BENEFITS',requiresReview:true}});
    for (const complete of [async ()=>new Promise(()=>{}), async ()=>{throw Error('offline');},
      async ()=>JSON.stringify({finding,action,citations:citations.slice(0,1)}),
      async ()=>JSON.stringify({finding:'UNSURE',action:'MANUAL',citations})])
      assert.deepEqual(await compareRoster(example,{complete},10),manual);
  }
});

test('closing the comparison cancels a stalled provider without disclosing the failure', {timeout:2000}, async () => {
  const controller = new AbortController();
  let calls = 0, signal;
  const provider = { complete(request) {
    calls++;
    signal = request.signal;
    return new Promise(() => {});
  } };
  const run = () => runAnalysis(provider, {}, 60000, () => assert.fail(), controller.signal);
  const pending = run();
  assert.equal(calls,1);
  controller.abort(Error('private context'));
  await assert.rejects(pending, {message:'analysis_unavailable'});
  assert.equal(signal.aborted,true);
  await assert.rejects(run(), {message:'analysis_unavailable'});
  assert.equal(calls,1);
});

test('late signed schedule comparisons retain the manual path without a proposal', async () => {
  const { investigateRate } = await import('./analysis/rate-lab.mjs');
  let signal;
  const slow = { complete(request) {
    signal = request.signal;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    return JSON.stringify({ finding: 'SUPPORTS', citations: [1,2,3], gaps: [] });
  } };
  const reference = await investigateRate('signed', {complete: async () => '{}'});
  assert.equal(reference.kind, 'MANUAL');
  assert.deepEqual(await investigateRate('signed', slow, 5), reference);
  assert.equal(signal.aborted, true);
});

test('invalid deadlines and canceled replies never reach verification', async () => {
  let calls = 0;
  const provider = { complete() { calls++; return '{}'; } };
  for (const ms of [0, -1, 0.5, 2147483648, NaN, Infinity]) {
    await assert.rejects(runAnalysis(provider, {}, ms, () => true), {message: 'analysis_unavailable'});
  }
  assert.equal(calls, 0);
  const parent = new AbortController();
  let verified = false;
  await assert.rejects(runAnalysis({
    complete() {
      queueMicrotask(() => parent.abort());
      return Promise.resolve('{}');
    },
  }, {}, 1000, () => { verified = true; }, parent.signal), {message: 'analysis_unavailable'});
  assert.equal(verified, false);
});

for (const [route, example] of [['analyze', topic], ['rate','missing']]) {
  test('closing /'+route+' cancels analysis without feedback or a recommendation', {timeout:5000}, async t => {
    const started = Promise.withResolvers();
    const recorded = Promise.withResolvers();
    const server = reviewLab({name:'Test', complete({signal}) {
      started.resolve(signal);
      return new Promise(()=>{});
    }}, recorded.resolve);
    t.after(()=>{server.closeAllConnections();server.close()});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const controller = new AbortController();
    const request = fetch('http://127.0.0.1:'+server.address().port+'/'+route,{
      method:'POST',signal:controller.signal,body:JSON.stringify({topic:example}),
      headers:{origin:'http://127.0.0.1:4311','content-type':'application/json'},
    });
    const signal = await started.promise;
    controller.abort();
    await assert.rejects(request,{name:'AbortError'});
    const event = await recorded.promise;
    assert.equal(signal.aborted,true);
    assert.equal(event.canceled,true);
    assert.equal(event.topic,route==='rate'?'rate/'+example:example);
    assert.equal(event.result,undefined);
    assert.deepEqual(summarize([{version,...event}]),[]);
  });
}

test('manual lab evidence and allowed responses match each fictional schedule question', async () => {
  const { investigateRate, rateCases } = await import('./analysis/rate-lab.mjs');
  const { default: fixtures } = await import('../apps/web/src/rateExamples.json',{with:{type:'json'}});
  assert.deepEqual(Object.keys(fixtures),Object.keys(rateCases));
  for (const [key,{sources,manual,expected}] of Object.entries(fixtures)) {
    const answer = key==='signed' ? {finding:'SUPPORTS',citations:[1,2,3],gaps:[]} :
      key==='missing' ? {finding:'INSUFFICIENT',citations:[1,2],gaps:[3]} :
        {finding:'INSUFFICIENT',citations:[1],gaps:[2]};
    assert.deepEqual(await investigateRate(key,{complete:async()=>JSON.stringify(answer)}),{sources,...expected});
    assert.deepEqual(await investigateRate(key,{complete:async()=>'{}'}),
      {kind:'MANUAL',sources,action:manual,citations:[],gaps:[]});
  }
});

test('recovery advice is restricted to fictional topics and cannot authorize a payment',async () => {
  const {prepareRecovery,recoveryTopics}=await import('./analysis/recovery-guidance.mjs');
  const {default:guidance}=await import('../apps/web/src/auditGuidance.json',{with:{type:'json'}});
  for(const key of recoveryTopics){
    const sample=cases[key];
    const answer=guidance[key]?.result ?? {gap:sample.gap,check:sample.checks[0],process:sample.process[0]};
    const result=await prepareRecovery(key,{complete:async request=>{
      assert.equal(request.evidence.example,sample.sample);
      assert.deepEqual(Object.keys(request.evidence),['example','choices']);
      return JSON.stringify(answer);
    }});
    if(guidance[key])assert.deepEqual(result,guidance[key]);
    await assert.rejects(prepareRecovery(key,{complete:async()=>JSON.stringify({...answer,action:'PAY'})}));
  }
  await assert.rejects(prepareRecovery('unknown',fake),/unsupported_example/);
});

test('approval analysis accepts cited gaps only and never sends identifiers or payment amounts',async()=>{
  const {approvalAnalysis,approvalFacts}=await import('../apps/api/dist/approvalAdvisor.js');
  const claim={approvalAuditIssue:true,review:{total:12500},events:[],payment:'NONE',
    updates:[{action:'RETURN',audit_expected:false,note:'private-record'}],id:'hidden-claim'};
  assert.equal(approvalFacts(claim,'observer'),undefined);
  assert.equal(approvalFacts({...claim,approvalAuditIssue:false},'finance'),undefined);
  assert.equal(approvalFacts({...claim,auditReferredAt:'now'},'finance'),undefined);
  const facts=approvalFacts(claim,'finance');
  assert.deepEqual(facts.HANDOFF,{unsigned:1,missingReturns:1});
  const valid={priority:'RESERVATION',finding:'CONFLICT',citations:['RESERVATION','HANDOFF']};
  let calls=0;
  const run=approvalAnalysis({complete:async({evidence})=>{
    calls++;
    assert.doesNotMatch(JSON.stringify(evidence),/hidden-claim|private-record|12500/);
    return JSON.stringify(valid);
  }});
  assert.deepEqual(await Promise.all([run(facts),run(facts)]),[valid,valid]);
  assert.equal(calls,1);
  for(const bad of [{...valid,finding:'SUPPORTS'},{...valid,citations:['RESERVATION']},
    {...valid,citations:['HANDOFF','HANDOFF']},{...valid,command:'pay'}, {...valid,priority:'AUTHORIZATION'}])
    await assert.rejects(approvalAnalysis({complete:async()=>JSON.stringify(bad)})(facts));
  await assert.rejects(approvalAnalysis({complete:async()=>{throw Error('disabled')}})(facts));
});

test('approval analysis distinguishes incomplete signatures from a failed payout signer check', async () => {
  const { approvalAnalysis, approvalFacts } = await import('../apps/api/dist/approvalAdvisor.js');
  const claim = { approvalAuditIssue: true, bankIssue: true, bankDispatch: {}, updates: [],
    review: { total: 12500 }, events: [], payment: 'NONE' };
  const evidence = approvalFacts({ ...claim,
    approvalChecks: { handoff: false, reservation: false, signer: true } }, 'finance');
  assert.equal(evidence.AUTHORIZATION, 'recorded');
  assert.equal(evidence.HANDOFF.failedSignatureCheck, true);
  assert.equal(evidence.SIGNED_HISTORY, 'unverified');
  const result = { finding: 'CONFLICT', priority: 'RESERVATION',
    citations: ['RESERVATION', 'HANDOFF', 'SIGNED_HISTORY'] };
  const compare = approvalAnalysis({ complete: async () => JSON.stringify(result) });
  assert.deepEqual(await compare(evidence), result);
  const different = approvalFacts({ ...claim,
    approvalChecks: { handoff: true, reservation: true, signer: false } }, 'finance');
  assert.equal(different.AUTHORIZATION, 'verify');
  await assert.rejects(compare(different), /unsupported finding/);
});

test('envelope escalation limits evidence to the Integration owner and current rejected revision',async()=>{
  const {escalationSnapshot}=await import('../apps/api/dist/escalationAdvisor.js');
  const c={id:'private',version:2,claim:'REJECTED',payment:'NONE',remit:'NONE',receipt:'private-receipt',events:[{at:'2026-10-10T10:00:00Z'}],
    reasons:['INVALID_ISA'],exchangeReferrals:[],documents:[{id:'private-ta1',kind:'TA1',sent:true,sentAt:'2026-10-10T10:00:01Z',
      acknowledgment:{kind:'TA1',accepted:false,errors:['INVALID_ISA'],receipt:'private-receipt'}}]};
  const snapshot=(change={},role='admin',version='2',s3Demo=false)=>
    escalationSnapshot({claims:[{...c,...change}],s3Demo},c.id,version,role);
  assert.deepEqual(snapshot().facts,{envelope:'INVALID_ISA',comparison:'HEADER_REJECTED',acknowledgment:'TA1_PUBLISHED'});
  for(const role of ['observer','reviewer','finance','benefits','pricing']) assert.equal(snapshot({},role),undefined);
  assert.equal(snapshot({},'admin','1'),undefined);
  assert.equal(snapshot({},'admin','2',true),undefined);
  for(const change of [{payment:'RESERVED'},{remit:'READY'},{claim:'HELD'},{submissionIssue:true},
    {reasons:['EXACT_DUPLICATE']},{acknowledgmentIssue:true},{exchangeReferrals:[{issue:'REJECTION',
      version:2,receipt:c.receipt,stage:'REQUESTED',document:null}]}]) assert.equal(snapshot(change),undefined);
  assert.equal(snapshot({documents:[]}).facts.acknowledgment,'UNVERIFIED');
  assert.equal(snapshot({documents:[{...c.documents[0],acknowledgment:null}]}).facts.acknowledgment,'UNVERIFIED');
});

test('envelope advice rejects uncited, unauthorized or inconsistent suggestions',async()=>{
  const {escalationAnalysis}=await import('../apps/api/dist/escalationAdvisor.js');
  const facts={envelope:'REUSED_CONTROL',comparison:'SAME_CONTROL_DISTINCT_FILES',acknowledgment:'TA1_PUBLISHED'};
  const answer={destination:'FINTHRIVE',reason:'NEW_CONTROL',template:'ISA13_REUSE',sections:['IDENTIFY','COMPARE','REJECTION','RENUMBER','CONFIRM'],citations:['envelope','comparison','acknowledgment']};
  const analyze=result=>escalationAnalysis({complete:async()=>JSON.stringify(result)});
  assert.deepEqual(await analyze(answer)(facts),answer);
  for (const bad of [{...answer,destination:'OPERATIONS'}, {...answer,reason:'CORRECT_HEADER'},
    {...answer,citations:['comparison','comparison','acknowledgment']},{...answer,citations:[]},
    {...answer,template:'INVALID_HEADER'}, {...answer,sections:[]},
    {...answer,sections:['IDENTIFY','REPAIR','REJECTION','RENUMBER','CONFIRM']},
    {...answer,action:'send'}]) await assert.rejects(analyze(bad)(facts));
  for(const key of ['comparison','acknowledgment']){
    const missing={...facts,[key]:'UNVERIFIED'};
    await assert.rejects(analyze(answer)(missing));
    assert.equal((await analyze({...answer,destination:'OPERATIONS',reason:'VERIFY_RECORDS',template:'INTERNAL_CHECK',sections:[]})(missing)).destination,'OPERATIONS');
  }
});

test('FinThrive template uses only verified identifiers and distinguishes missing header from reused control',async()=>{
  const {rejectionDraft,exchangeSummary}=await import('@rez-claims/contracts');
  const {escalationAnalysis}=await import('../apps/api/dist/escalationAdvisor.js');
  const plan=await escalationAnalysis({complete:async()=>JSON.stringify({
    reason:'CORRECT_HEADER',template:'INVALID_HEADER',destination:'FINTHRIVE',
    sections:['IDENTIFY','REJECTION','REPAIR','CONFIRM'],citations:['envelope','comparison','acknowledgment'],
  })})({envelope:'INVALID_ISA',comparison:'HEADER_REJECTED',acknowledgment:'TA1_PUBLISHED'});
  const ack={kind:'TA1',sent:true,sentAt:'2026-12-17T12:00:02Z',acknowledgment:{
    kind:'TA1',accepted:false,errors:['INVALID_ISA'],receipt:'private-receipt'}};
  const c={claim:'REJECTED',payment:'NONE',remit:'NONE',id:'private-id',receipt:'private-receipt',
    documents:[ack],events:[{at:'2026-12-17T12:00:01Z'}],reasons:['INVALID_ISA']};
  const draft=rejectionDraft(c,[c],plan);
  assert.match(draft,/ISA header failed validation/);
  assert.match(draft,/identifiers could not be verified/);
  assert.doesNotMatch(draft,/private|CLM01|ISA13|undefined|approved reference/);
  assert.equal(draft,rejectionDraft(c,[c]));
  for (const patch of [{sentAt:'bogus'},{sent:false},{failed:true},{acknowledgment:{...ack.acknowledgment,receipt:'other'}},
    {acknowledgment:{...ack.acknowledgment,accepted:true}}])
    assert.equal(rejectionDraft({...c,documents:[{...ack,...patch}]},[c],plan),undefined);
  const source={interchange:'000000123',group:'9',transaction:'01',sha256:'a'.repeat(64)};
  const earlier={...c,receipt:'other',id:'other',submission:{type:'837P',claimReference:'SYN-FIRST',source}};
  const later={...c,submission:{type:'837P',claimReference:'SYN-SECOND',source:{...source,sha256:'b'.repeat(64)}},
    events:[{at:'2026-12-17T12:00:01.500Z'}],reasons:['REUSED_CONTROL'],
    documents:[{...ack,acknowledgment:{...ack.acknowledgment,errors:['REUSED_CONTROL']}}]};
  assert.equal(rejectionDraft(later,[earlier],plan),undefined);
  assert.match(rejectionDraft(later,[earlier]),/CLM01\) SYN-SECOND/);
  for (const claimReference of ['private','SYN-123\nSend now','']) {
    const invalid={...later,submission:{...later.submission,claimReference}};
    assert.equal(rejectionDraft(invalid,[earlier]),undefined);
    assert.doesNotMatch(exchangeSummary(invalid,false),/CLM01|Send now|private/);
  }
});
