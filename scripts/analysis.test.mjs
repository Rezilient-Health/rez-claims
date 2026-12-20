import { compareRoster } from './analysis/compare-roster.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { analyze, version } from './analysis/framework.mjs';
import { complete } from './analysis/codex.mjs';
import { reviewLab, summarize } from './review-lab.mjs';
import cases from '../apps/web/src/reviewCases.json' with { type:'json' };

const topic = 'ZERO_PAY_REVIEW';
const result = { gap:'RATE', check:'RATE_MATCH', process:'RATE_HISTORY' };
const fake = {name:'Test model',complete:async () => JSON.stringify(result)};
test('one instruction and schema work with an in-memory model and the CLI adapter',async () => {
  for (const [key, item] of Object.entries(cases)) {
    const response = {gap:item.gap,check:item.checks[0],process:item.process[1]};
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
    assert.deepEqual(await compareRoster('active',{complete},10),{kind:'MANUAL',owner:'BENEFITS'});
  }
});
