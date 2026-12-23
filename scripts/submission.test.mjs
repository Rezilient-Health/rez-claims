import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decisionLibrary, submissionTasks, submissionChecks } from '@rez-claims/contracts';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { guide } from './analysis/guided.mjs';
import { testFiles } from './submission-fixtures.mjs';
const library = decisionLibrary(
  readFileSync(new URL('../docs/GUIDED_ASSISTANCE.md', import.meta.url), 'utf8'),
);
const parse = (text) => inspectTestSubmissions(Buffer.from(text));
const source = (name) => testFiles.find((x) => x.name === name).text;
const tasks = (item) => submissionTasks(item, library);
const seen = new Set();
for (const { name, form, text, expected } of testFiles) {
  test('837 test submission ' + name, () => {
    const items = parse(text);
    assert.equal(items.length, expected.length);
    for (const [index, item] of items.entries()) {
      assert.equal(item.form, form);
      const result = tasks(item);
      const checks = [result.primary, ...result.remaining];
      assert.deepEqual(
        checks.map((t) => t.key),
        expected[index],
      );
      assert.equal(result.paymentAllowed, false);
      for (const t of checks) {
        const state = {
          authorized: true,
          current: true,
          pending: false,
          inspected: false,
          facts: t.evidence.map(() => 'confirmed'),
        };
        const manual = guide(t.key, { ...state, enabled: false });
        assert.deepEqual(guide(t.key, { ...state, enabled: true }), manual);
        assert.equal(manual.kind, 'HUMAN_REVIEW');
        assert.equal(manual.owner, t.owner);
        assert.equal(manual.action, t.next);
        assert.equal(
          guide(t.key, { ...state, authorized: false, enabled: true }).kind,
          'WAIT_FOR_OWNER',
        );
        assert.equal(guide(t.key, { ...state, current: false, enabled: true }).kind, 'REFRESH');
        assert.ok(!JSON.stringify(result).includes(item.reference));
      }
    }
  });
}
test('every submission instruction has a fixture and the service lines retain cents and references', () => {
  for (const { text } of testFiles)
    for (const item of parse(text)) {
      const result = tasks(item);
      for (const t of [result.primary, ...result.remaining]) seen.add(t.key);
    }
  assert.deepEqual([...seen].sort(), submissionChecks.map((c) => 'submission/' + c).sort());
  const [multi] = parse(source('multiple'));
  assert.equal(multi.cents, 15025);
  assert.deepEqual(
    multi.lines.map((l) => l.cents),
    [10025, 5000],
  );
  assert.deepEqual(tasks(multi).remaining[0].lines, ['1']);
  assert.equal(parse(source('I-void'))[0].prior[0], 'SYN-ORIGINAL');
});
test('reject unsafe envelopes, invalid parent relationships and incorrect test guides', () => {
  const s = source('office');
  for (const bad of [
    s.slice(0, -2),
    s.replace('*T*:', '*P*:'),
    s.replace('HL*2*1', 'HL*2*9'),
    s.replace('ST*837', 'ST*835'),
    s.replace('SE*', 'SE*999'),
    s.replaceAll('005010X222A1', 'UNKNOWN'),
  ])
    assert.throws(() => parse(bad));
});
test('malformed lines and conflicting prior evidence cannot continue as ordinary submissions', () => {
  const s = source('office');
  for (const bad of [
    s.replace('SV1', 'SV2'),
    s.replace('D8*20261208', 'D8*20260230'),
    s.replace('100.25', '100.259'),
    s.replace('LX*1', 'LX*2'),
    s.replace('UN*1', 'UN*0'),
  ])
    assert.equal(tasks(parse(bad)[0]).primary.key, 'submission/repair');
  const repeated = source('P-replace').replace('HI*ABK:Z0000', 'REF*F8*SYN-OTHER');
  assert.equal(tasks(parse(repeated)[0]).primary.key, 'submission/prior');
});
test('a change to the encoded frequency changes routing without changing file name or charge', () => {
  const s = source('office');
  const changed = s.replace('11:B:1', '11:B:8');
  assert.equal(tasks(parse(changed)[0]).primary.key, 'submission/prior');
  const alternate = changed.replaceAll(':', '>').replaceAll('*', '|').replaceAll('~', '!');
  assert.deepEqual(parse(alternate), parse(changed));
});

import { createHash } from 'node:crypto';
import { planTest837 } from '../apps/worker/dist/claimArchive.js';
import { route } from './submission-fixtures.mjs';
test('archive planner verifies bytes and route, suppresses duplicate work and excludes patient fields', async () => {
  for (const { form, text, expected } of testFiles) {
    const bytes = Buffer.from(text);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const receipts = {
      archiveMetadata: async (id) => ({
        receipt_id: id,
        archive_ref: sha256 + '.bin',
        sha256,
        size: BigInt(bytes.length),
        duplicate_of: id === 'copy' ? 'original' : null,
      }),
    };
    const archive = { readVerifiedArchive: async () => bytes };
    const plan = (id, profile = route) => planTest837(library, receipts, archive, id, profile);
    if (form === '837D') {
      await assert.rejects(plan('original'), /UNSUPPORTED_VERSION/);
      continue;
    }
    const result = await plan('original');
    assert.equal(result.status, 'planned');
    assert.deepEqual(
      result.claims.map((c) => [c.primary, ...c.remaining].map((t) => t.key)),
      expected,
    );
    assert.doesNotMatch(JSON.stringify(result), /SYN-|JORDAN|RILEY|EXAMPLE/);
    assert.deepEqual(await plan('copy'), {
      status: 'duplicate',
      receiptId: 'copy',
      original: 'original',
    });
    await assert.rejects(plan('original', { ...route, usage: 'P' }), /TEST_INBOUND_ONLY/);
    bytes[150] ^= 1;
    await assert.rejects(plan('original'), /CLAIM_ARCHIVE_MISMATCH/);
  }
});

test('transactions reset subscriber, patient and service context', () => {
  const first = source('dependent');
  const next = source('missing-biller')
    .split('~')
    .slice(2, -3)
    .join('~')
    .replace('ST*837*0001', 'ST*837*0002')
    .replace(/\*0001$/, '*0002');
  const combined = first.replace('GE*1*1', next + '~GE*2*1');
  const rows = parse(combined);
  assert.deepEqual(
    rows.map((row) => [row.transaction, row.dependent, tasks(row).primary.key]),
    [
      [1, true, 'submission/dependent'],
      [2, false, 'submission/provider'],
    ],
  );
});
test('an incomplete procedure cannot silently become a revenue-only service', () => {
  const broken = source('outpatient').replace('HC:99283', 'HC:');
  assert.equal(tasks(parse(broken)[0]).primary.key, 'submission/repair');
});

import { inspectParticipation } from '../apps/worker/dist/claimArchive.js';
const billing = '0000000006', rendering = '0000000014', attending = '0000000022';
const providers = {
  organization:'SYN-ORG', group:'SYN-GROUP', version:'SYN-R1', verifiedThrough:'2026-12-08',
  records: Object.entries({billing,rendering,attending}).map(([role,npi])=>({
    role,npi,start:'2026-12-08',end:'2026-12-08',participating:true,
  })),
};
function providerFile(name, claimRole, override) {
  const text = source(name).replace('XX*SYN-PROVIDER','XX*'+billing)
    .replace('LX*1~',claimRole+'~LX*1~')
    .replace('LX*2~',override+'~LX*2~')
    .replace(/SE\*(\d+)\*/,(_,n)=>'SE*'+(+n+(override ? 2 : 1))+'*');
  return Buffer.from(text);
}
async function compareProviders(bytes, roster) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const result = await inspectParticipation('SYN-ORG',roster,{
    archiveMetadata:async receipt_id=>({receipt_id,archive_ref:sha256+'.bin',sha256,size:BigInt(bytes.length)}),
  },{readVerifiedArchive:async()=>bytes},'original',route);
  assert.doesNotMatch(JSON.stringify(result),/00000000|JORDAN|EXAMPLE/);
  assert.equal(result.claims[0].paymentAllowed,false);
  return result.claims[0];
}
test('837P line override needs its own dated role and a corrected roster never releases funds',async()=>{
  const provider = 'NM1*82*1*EXAMPLE*TEST****XX*';
  const bytes = providerFile('multiple',provider+rendering,provider+attending);
  const first = await compareProviders(bytes,providers);
  assert.equal(first.owner,'Benefits');
  assert.deepEqual(first.findings.map(f=>f.result),['Matched','Request dated participation','Matched','Matched']);
  const correction = {...providers.records[1],npi:attending};
  const corrected = {...providers,version:'SYN-R2',records:[...providers.records,correction]};
  assert.equal((await compareProviders(bytes,corrected)).owner,'Claims Review');
  assert.equal((await compareProviders(bytes,{...corrected,records:[...corrected.records,correction]})).findings[1].result,'Clarify overlapping entries');
  assert.equal((await compareProviders(bytes,{...providers,group:'SYN-X'})).reason,'Verify roster source');
  assert.equal((await compareProviders(bytes,providers)).owner,'Benefits');
});
test('837P participation checks the entire range independently of the pricing hold', async () => {
  const file = providerFile('range', 'NM1*82*1*EXAMPLE*TEST****XX*' + rendering);
  const bytes = Buffer.from(file.toString().replace('20261207-20261208', '20261206-20261208'));
  const full = { ...providers.records[0], start: '2026-12-06' };
  const last = providers.records[1];
  const early = { ...last, start: full.start, end: '2026-12-07' };
  const compare = async (...entries) => (await compareProviders(bytes, {
    ...providers, records: [full, ...entries],
  })).findings;
  const findings = await compare(last, early);
  assert.deepEqual(findings.map(f => f.result), ['Matched', 'Matched']);
  assert.deepEqual(findings[1].periods.map(p => p.start), [early.start, last.start]);
  for (const partial of [[early], [last], [{ ...early, end: full.start }, last]])
    assert.equal((await compare(...partial))[1].result, 'Request dated participation');
  assert.equal((await compare(last, { ...early, end: last.start }))[1].result, 'Clarify overlapping entries');
  assert.equal((await compare(last, { ...early, participating: false }))[1].result, 'Review nonparticipation');
  const stale = await compareProviders(bytes, { ...providers, verifiedThrough: early.end });
  assert.ok(stale.findings.every(f => f.result === 'Request current roster'));
  const plan = tasks(parse(bytes.toString())[0]);
  assert.ok([plan.primary, ...plan.remaining].some(t => t.key === 'submission/span'));
  assert.equal(plan.paymentAllowed, false);
});
test('837I outpatient span cannot borrow billing coverage for a missing attending day', async () => {
  const file = providerFile('outpatient', 'NM1*71*1*EXAMPLE*TEST****XX*' + attending);
  const bytes = Buffer.from(file.toString()
    .replace('434*RD8*20261208-', '434*RD8*20261207-')
    .replace('472*D8*20261208', '472*RD8*20261207-20261208'));
  const records = [{ ...providers.records[0], start: '2026-12-07' }, providers.records[2]];
  const first = await compareProviders(bytes, { ...providers, records });
  assert.deepEqual(first.findings.map(f => [f.role, f.result]),
    [['billing', 'Matched'], ['attending', 'Request dated participation']]);
  const revised = await compareProviders(bytes, {
    ...providers, version: 'SYN-R2', records: [records[0], { ...records[1], start: '2026-12-07' }],
  });
  assert.equal(revised.owner, 'Claims Review');
  assert.equal(first.owner, 'Benefits');
});

test('837I attending evidence requires a current participating roster and never substitutes for billing',async()=>{
  const bytes = providerFile('outpatient','NM1*71*1*EXAMPLE*TEST****XX*'+attending);
  const first = await compareProviders(bytes,providers);
  assert.deepEqual(first.findings.map(f=>f.role),['billing','attending']);
  assert.equal(first.owner,'Claims Review');
  assert.equal((await compareProviders(bytes,{...providers,verifiedThrough:'2026-12-07'})).findings[1].result,'Request current roster');
  assert.equal((await compareProviders(bytes,{...providers,records:providers.records.map(r=>({...r,participating:false}))})).findings[1].result,'Review nonparticipation');
  assert.equal((await compareProviders(bytes,{...providers,records:providers.records.slice(1)})).findings[0].result,'Request dated participation');
});

import { inspectPayee, inspectEnrollment } from '../apps/worker/dist/claimArchive.js';
test('verified billing pair requires one effective approved mapping and cannot supply bank instructions',async()=>{
  const scope = {organization:'SYN-ORG',group:'SYN-GROUP',contract:'SYN-C',plan:'SYN-A',
    location:'SYN-N',revision:'SYN-V1',enabled:true};
  const row = {form:'837P',billingNpi:billing,tin:'000000001',mapping:'SYN-M1',payee:'SYN-P1',
    start:'2026-12-08',end:'2026-12-08',status:'approved',approvalRevision:'SYN-V1'};
  const text = source('office').replace('XX*SYN-PROVIDER','XX*'+billing).replace('EI*000000000','EI*'+row.tin);
  assert.ok(!JSON.stringify(parse(text)).includes(row.tin));
  async function compare(rows, config=scope, input=text) {
    const bytes=Buffer.from(input);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    const result=await inspectPayee(1,config,{scope,rows},{
      archiveMetadata:async receipt_id=>({receipt_id,archive_ref:sha256+'.bin',sha256,size:BigInt(bytes.length)}),
    },{readVerifiedArchive:async()=>bytes},'original',route);
    assert.equal(result.paymentAllowed,false);
    assert.doesNotMatch(JSON.stringify(result),/00000000|JORDAN|EXAMPLE/);
    return result;
  }
  assert.equal((await compare([row])).payee,row.payee);
  const multiple = source('multiple').replace('XX*SYN-PROVIDER', 'XX*' + billing)
    .replace('EI*000000000', 'EI*' + row.tin)
    .replace('472*D8*20261208', '472*D8*20261207');
  const earlier = { ...row, mapping: 'SYN-M2', start: '2026-12-07', end: '2026-12-07' };
  const entire = { ...earlier, end: row.end };
  assert.equal((await compare([entire], scope, multiple)).mapping, entire.mapping);
  for (const [records, reason, matches] of [
    [[earlier], 'No effective payee mapping', 0],
    [[earlier, row], 'Conflicting payee mappings', 1],
    [[entire, row], 'Conflicting payee mappings', 2],
    [[earlier, { ...row, payee: 'SYN-P2' }], 'Conflicting payee mappings', 1],
  ]) {
    const result = await compare(records, scope, multiple);
    assert.equal(result.reason, reason);
    assert.deepEqual(result.mappingCheck, { line: 2, date: row.end, matches });
    assert.doesNotMatch(JSON.stringify(result), /SYN-M[12]|SYN-P[12]/);
  }
  assert.equal((await compare([row], { ...scope, plan: 'SYN-B' })).mappingCheck, undefined);
  assert.deepEqual((await compare([{ ...row, status: 'pending' }])).mappingCheck,
    { line: 1, date: row.start, matches: 1 });
  for (const change of [
    {status:'pending'}, {status:'revoked'}, {approvalRevision:'SYN-V0'}, {form:'837I'},
    {start:'2026-12-07',end:'2026-12-07'}, {billingNpi:rendering}, {tin:'000000002'},
    {bank:'SYN-BANK'},
  ]) assert.equal((await compare([{...row,...change}])).payee,undefined);
  assert.equal((await compare([row,{...row,mapping:'SYN-M2'}])).reason,'Conflicting payee mappings');
  assert.equal((await compare([row],null)).reason,'Payee lookup disabled');
  assert.equal((await compare([row],{...scope,plan:'SYN-B'})).reason,'Verify directory scope');
  assert.equal((await compare([row],scope,text.replace('REF*EI','REF*XX'))).reason,'Verify billing identifiers');
  const hb = source('outpatient').replace('XX*SYN-PROVIDER','XX*'+billing).replace('EI*000000000','EI*'+row.tin);
  assert.equal((await compare([row],scope,hb)).payee,undefined);
  assert.equal((await compare([{...row,form:'837I'}],scope,hb)).payee,row.payee);
  for (const [form, original] of [['837I', hb], ['837P', text]]) {
    const span = original.replace('434*RD8*20261208-', '434*RD8*20261206-')
      .replace('472*D8*20261208', '472*RD8*20261206-20261208');
    const first = { ...earlier, form, start:'2026-12-06', end:'2026-12-06' };
    const full = { ...first, end:row.end };
    for (const [entries, reason, date, matches] of [
      [[first, { ...row, form }], 'No effective payee mapping', '2026-12-07', 0],
      [[full, { ...row, form, start:'2026-12-07', end:'2026-12-07' }], 'Conflicting payee mappings', '2026-12-07', 2],
      [[{ ...first, end:'2026-12-07' }, { ...row, form }], 'Conflicting payee mappings', '2026-12-08', 1],
      [[{ ...full, status:'revoked' }], 'Current mapping approval required', '2026-12-06', 1],
    ]) {
      const result = await compare(entries, scope, span);
      assert.equal(result.reason, reason);
      assert.deepEqual(result.mappingCheck, { line:1, date, matches });
      assert.equal(result.mapping, undefined);
      assert.equal(result.payee, undefined);
    }
    const heldSpan = await compare([full], scope, span);
    assert.equal(heldSpan.reason, 'Verify service dates');
    assert.equal(heldSpan.mapping, undefined);
    const alternate = original.replace('HL*2*', 'NM1*87*2~N3*TEST ADDRESS~HL*2*')
      .replace(/SE\*(\d+)\*/, (_, n) => 'SE*' + (+n + 2) + '*');
    const held = await compare([{ ...row, form }], scope, alternate);
    assert.equal(held.reason, 'Verify pay-to address');
    assert.equal(held.owner, 'Finance');
    assert.equal(held.mapping, undefined);
    assert.equal(held.payee, undefined);
    assert.doesNotMatch(JSON.stringify(held), /TEST ADDRESS/);
  }
});

import { compareEnrollment } from '@rez-claims/domain';
test('Finance checks separate enrollment and current independent approval without authorizing payment',async()=>{
  const scope={organization:'SYN-ORG',group:'SYN-GROUP',contract:'SYN-C',plan:'SYN-A',
    location:'SYN-N',revision:'SYN-V1',enabled:true};
  const mapping={mapping:'SYN-M1',payee:'SYN-P1'};
  const period={start:'2026-12-01',end:'2026-12-31'};
  const directory={scope,rows:[{...period,...mapping,form:'837P',billingNpi:billing,tin:'000000001',
    status:'approved',approvalRevision:scope.revision}]};
  const item=parse(source('office').replace('XX*SYN-PROVIDER','XX*'+billing).replace('EI*000000000','EI*000000001'))[0];
  const current={revision:'SYN-E2',date:period.end};
  const preparedBy='cf7db91a-3cfc-412f-bdfb-bff32696fdba';
  const decision={role:'finance',reviewer:'68e1daa7-a4b7-442a-8f31-21dea4aeb124',confirmed:true,
    revision:current.revision,evidence:'SYN-RECORD'};
  const record={scope,...mapping,...period,preparedBy,status:'approved',revision:current.revision,decision};
  const inspect=(patch={},expected=current)=>compareEnrollment(item,scope,directory,expected,{...record,...patch});
  const bytes=Buffer.from(source('office').replace('XX*SYN-PROVIDER','XX*'+billing).replace('EI*000000000','EI*000000001'));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const verified=await inspectEnrollment(1,scope,directory,current,record,{
    archiveMetadata:async receipt_id=>({receipt_id,archive_ref:sha256+'.bin',sha256,size:BigInt(bytes.length)}),
  },{readVerifiedArchive:async()=>bytes},'original',route);
  assert.deepEqual(verified,{receiptId:'original',ordinal:1,...inspect()});
  assert.equal(inspect().enrollmentRevision,current.revision);
  assert.equal(inspect().paymentAllowed,false);
  for(const patch of [{status:'pending'},{status:'revoked'},{decision:undefined},{account:'123'},
    {scope:{...scope,plan:'SYN-ALT'}},{mapping:'SYN-OTHER'},{payee:'SYN-P2'},
    {end:'2026-12-30'}, {decision:{...decision,revision:'SYN-E1'}},
    {decision:{...decision,confirmed:false}}, {decision:{...decision,role:'reviewer'}},
    {decision:{...decision,reviewer:preparedBy.toUpperCase()}}]){
    assert.equal(inspect(patch).payee,undefined);
  }
  assert.equal(inspect({}, {...current,revision:'SYN-E3'}).payee,undefined);
});

import { inspectEmployerRoute } from '@rez-claims/worker';
test('employer site comparison requires current group, route, network and form permission', async () => {
  const receipt = crypto.randomUUID();
  const scope = {
    enabled: true, receipt, ordinal: 1, organization: providers.organization,
    group: providers.group, revision: 2, plan: 'SYN-P', system: 'SYN-X', location: 'SYN-N',
    contract: 'SYN-C', funding: 'SYN-F', schedule: 'SYN-S', network: providers.version, roster: 'SYN-R',
  };
  const { group, plan, system, location, contract, schedule, funding, roster, network } = scope;
  const registration = {action:'register_employer',revision:0,group,issuer:'SYN-I',roster};
  const site = {
    action:'add_route', revision:1, group, plan, system, location, contract, schedule, funding,
    start:'2026-12-08',end:'2026-12-08',
  };
  const compare = async (forms, patch={}, changes={}, bytes=providerFile('outpatient','NM1*71*1*EXAMPLE*TEST****XX*'+attending))=>{
    const sha256=createHash('sha256').update(bytes).digest('hex');
    const saved={...site,...(forms && {comparison:{network,forms,confirmed:true}}),...changes};
    const employers=async()=>({history:[registration,saved].map(change=>({change}))});
    return inspectEmployerRoute({employers},{...scope,...patch},providers,{
      archiveMetadata:async receipt_id=>({receipt_id,archive_ref:sha256+'.bin',sha256,size:BigInt(bytes.length)}),
    },{readVerifiedArchive:async()=>bytes},receipt,route);
  };
  for (const forms of ['BOTH','HB_OUTPATIENT']) {
    const checked=await compare(forms);
    assert.equal(checked.reason,'Confirm dated findings');
    assert.equal(checked.paymentAllowed,false);
  }
  for (const forms of ['PB',undefined])assert.equal((await compare(forms)).reason,'Verify dated setup');
  for(const patch of [{enabled:false},{receipt:crypto.randomUUID()},{network:'SYN-OTHER'},{group:'SYN-OTHER'},
    {revision:3},{ordinal:2},{roster:'SYN-X'},{contract:'SYN-X'},{schedule:'SYN-X'},{funding:'SYN-X'},{location:'SYN-X'}])
    assert.equal((await compare('BOTH',patch)).findings,undefined);
  assert.equal((await compare('BOTH',{},{start:'2026-12-09'})).reason,'Verify dated setup');
  const role = 'NM1*82*1*EXAMPLE*TEST****XX*';
  const multiple = providerFile('multiple', role + rendering, role + rendering);
  const bytes = Buffer.from(multiple.toString().replace('D8*20261208', 'D8*20261206'));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const dated = { ...site, comparison: { network, forms: 'PB', confirmed: true } };
  const earlier = { ...dated, revision: 2, start: '2026-12-06', end: '2026-12-06' };
  const bridge = { ...dated, revision: 3, start: '2026-12-07', end: '2026-12-07' };
  const rosterForBoth = { ...providers, records: providers.records.map(r => ({...r, start: earlier.start})) };
  for (const middle of [undefined, { ...bridge, funding: 'SYN-OTHER' }, bridge]) {
    const changes = [registration, dated, earlier, ...(middle ? [middle] : [])];
    const employers = async () => ({ history: changes.map(change => ({ change })) });
    const result = await inspectEmployerRoute({ employers }, { ...scope, revision: changes.length }, rosterForBoth, {
      archiveMetadata:async receipt_id=>({receipt_id,archive_ref:sha256+'.bin',sha256,size:BigInt(bytes.length)}),
    }, { readVerifiedArchive: async () => bytes }, receipt, route);
    assert.equal(result.reason, middle === bridge ? 'Confirm dated findings' : 'Verify dated setup');
    assert.equal(result.paymentAllowed, false);
  }
  const pb=providerFile('office','NM1*82*1*EXAMPLE*TEST****XX*'+rendering);
  assert.equal((await compare('PB',{},{},pb)).reason,'Confirm dated findings');
  assert.equal((await compare('HB_OUTPATIENT',{},{},pb)).reason,'Verify dated setup');
});

import { managedTick } from '@rez-claims/worker';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const form of ['office', 'outpatient']) test(form + ' managed restart isolates quarantine, work and retry records from both exchange folders', async t => {
  const root = await mkdtemp(join(tmpdir(), 'claims-recovery-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const files = await LocalFolderExchangeAdapter.create(root);
  const bytes = Buffer.from(source(form));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const archive_ref = sha256 + '.bin';
  await files.archive(archive_ref, bytes);
  const [sourceChanged, reused, duplicate, retry, clean] = Array.from({length:5}, () => crypto.randomUUID());
  const receipts = [sourceChanged, reused, duplicate, retry, clean].map(id => ({id,ordinal:1,sha256}));
  const metadata = {
    archiveMetadata:async id => ({
      receipt_id:id, archive_ref, sha256:id === sourceChanged?'0'.repeat(64):sha256,
      size:BigInt(bytes.length),duplicate_of:id === duplicate?clean:null,
    }),
    registerTestControl:async id => id === reused?clean:null,
  };
  const processed = new Set();
  let unavailable = true;
  const workspace = {
    activeRevision:async()=>1,
    process:async id => {
      if(id === retry && unavailable)throw Error('sensitive error text');
      processed.add(id);
    }
  };
  const restart = async () => managedTick({workspace,receipts},metadata,
    await LocalFolderExchangeAdapter.create(root));
  const run = async (tick) => assert.rejects(tick(),/SCHEDULE_RECHECK_PENDING/);
  const stages = async area => {
    const names=await readdir(join(root,area));
    return (await Promise.all(names.map(async name=>{
      const raw=await readFile(join(root,area,name),'utf8');
      assert.equal(createHash('sha256').update(raw).digest('hex')+'.json',name);
      assert.doesNotMatch(raw,/sensitive|SYN-|NM1/);
      return JSON.parse(raw).stage;
    }))).sort();
  };
  const firstTick = await restart();
  await run(firstTick);
  assert.deepEqual([...processed],[clean]);
  assert.deepEqual(await stages('quarantine'),['DUPLICATE','REUSED_CONTROL','SOURCE_CHANGED']);
  assert.deepEqual(await stages('error'),['RETRY']);
  unavailable=false;
  await run(firstTick);
  // A restarted worker must honor the recorded holds even when the current
  // metadata no longer exposes the original conflict.
  metadata.archiveMetadata = async id => ({
    receipt_id:id, archive_ref, sha256, size:BigInt(bytes.length), duplicate_of:null,
  });
  metadata.registerTestControl = async () => null;
  await run(await restart());
  assert.deepEqual([...processed],[clean,retry]);
  assert.deepEqual(await stages('work'),['PROCESSED','PROCESSED',...Array(5).fill('STARTED')]);
  for(const area of ['inbound','outbound'])assert.deepEqual(await readdir(join(root,area)),[]);
  assert.deepEqual(await files.readVerifiedArchive(sha256),bytes);
  const [name] = await readdir(join(root,'quarantine'));
  const path = join(root,'quarantine',name);
  const {receipt} = JSON.parse(await readFile(path,'utf8'));
  await writeFile(path,'{}');
  await assert.rejects(files.intakeQuarantined(receipt,1,1,sha256),/INTAKE_JOURNAL_UNAVAILABLE/);
  await run(await restart());
  assert.deepEqual([...processed],[clean,retry]);
  assert.deepEqual(await stages('error'),['RETRY','RETRY']);
});

test('a rendering override before the service cannot establish line participation', async () => {
  const party = 'NM1*82*1*EXAMPLE*TEST****XX*' + rendering;
  for (const name of ['office', 'outpatient']) {
    const bytes = providerFile(name, party);
    const misplaced = Buffer.from(bytes.toString().replace(party + '~LX*1~', 'LX*1~' + party + '~'));
    assert.ok(parse(misplaced.toString())[0].issues.includes('PROVIDER_SCOPE'));
    const result = await compareProviders(misplaced, providers);
    assert.equal(result.reason, 'Verify submission');
    assert.equal(result.owner, 'Benefits');
    assert.equal(result.findings, undefined);
  }
});

test('pay-to presence follows the billing hierarchy and excludes address text', () => {
  const text = source('office');
  const block = text.slice(text.indexOf('HL*1**20'), text.indexOf('SE*'));
  const second = block.replace('HL*1**20', 'HL*3**20').replace('HL*2*1*22', 'HL*4*3*22')
    .replace(/SYN-\d{9}/g, 'SYN-SECOND');
  const mixed = text.replace('HL*2*', 'NM1*87*2~N3*TEST ADDRESS~HL*2*')
    .replace(/SE\*(\d+)\*/, (_, n) => second + 'SE*' + (+n + 2 + second.split('~').length - 1) + '*');
  const claims = parse(mixed);
  assert.deepEqual(claims.map(c => !!c.payToAddressPresent), [true, false]);
  assert.doesNotMatch(JSON.stringify(claims), /TEST ADDRESS/);
});

for (const form of ['office', 'outpatient']) for (const change of ['archive', 'link', 'size', 'identity', 'missing']) {
  test(form + ' changed ' + change + ' cannot claim an interchange control during managed intake', async () => {
    const id = crypto.randomUUID();
    const original = Buffer.from(source(form));
    const replacement = Buffer.from(source(form === 'office' ? 'outpatient' : 'office'));
    const digest = bytes => createHash('sha256').update(bytes).digest('hex');
    const receipts = [{id, ordinal:1, sha256:digest(original)}];
    const stages = [];
    let reads = 0, registrations = 0, processed = 0;
    const workspace = {
      activeRevision: async () => 1,
      process: async () => { processed++; },
    };
    const tick = managedTick({workspace, receipts}, {
      archiveMetadata: async () => {
        const changed = ++reads > 1;
        if (changed && change === 'missing') return null;
        const bytes = changed && change === 'archive' ? replacement : original;
        const sha256 = digest(bytes);
        return {
          receipt_id: changed && change === 'identity' ? crypto.randomUUID() : id,
          archive_ref: sha256 + '.bin', sha256,
          size: BigInt(bytes.length + (changed && change === 'size' ? 1 : 0)),
          duplicate_of: changed && change === 'link' ? crypto.randomUUID() : null,
        };
      },
      registerTestControl: async () => { registrations++; return null; },
    }, {
      intakeQuarantined: async () => false,
      readVerifiedArchive: async sha => sha === digest(original) ? original : replacement,
      recordIntakeStage: async (...args) => { stages.push(args[4]); },
    });
    await assert.rejects(tick(), /SCHEDULE_RECHECK_PENDING/);
    assert.equal(registrations, 0);
    assert.equal(processed, 0);
    assert.deepEqual(stages, ['STARTED','SOURCE_CHANGED']);
  });
}
