import {exerciseTransport} from './managed-intake-proof.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';
import {
  managedRuntime,
  createScheduleStore,
  createLocalClaims,
  createReceiptStore,
} from '@rez-claims/db';
import { managedTick } from '@rez-claims/worker';
import { file, policy, schedule } from './schedule-task-fixtures.mjs';

await browserSandbox(async ({ url, root, db }) => {
  const receipts = createReceiptStore(url),
    local = createLocalClaims(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures');
  const person = (role) => ({
    role,
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    expiresAt: Date.now() + 240000,
  });
  const admin = person('admin'),
    pricing = person('pricing'),
    benefits = person('benefits');
  const files = new Map(),
    readVerifiedArchive = async (hash) => files.get(hash);
  const assignments = [];
  const range = process.argv.includes('--periods');
  const facilityTerms = process.argv.find(arg => arg.startsWith('--amendment='))?.split('=')[1];
  const alternate = process.argv.includes('--pay-to');
  const facilityReason = alternate ? 'Verify pay-to address' : 'Missing payee mapping';
  let runtime;
  try {
    for (const [name, clinician] of [
      [range ? 'range' : 'office', '82*1*EXAMPLE*TEST****XX*0000000014'],
      ['outpatient', '71*1*EXAMPLE*TEST****XX*0000000022'],
    ]) {
      const address = alternate && name === 'outpatient';
      const bytes = Buffer.from(
        file(name)
          .toString()
          .replace('EI*000000000', 'EI*000000001' + (address ? '~NM1*87*2~N3*TEST ADDRESS' : ''))
          .replace('XX*SYN-PROVIDER', 'XX*0000000006')
          .replace('LX*1~', 'NM1*' + clinician + '~LX*1~')
          .replace(/SE\*(\d+)\*/, (_, n) => 'SE*' + (+n + (address ? 3 : 1)) + '*'),
      );
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      files.set(sha256, bytes);
      await receipts.record({
        sourceHash: sha256,
        sha256,
        size: bytes.length,
        archiveRef: sha256 + '.bin',
      });
      assignments.push({ id: (await receipts.list())[0].id, ordinal: 1, sha256 });
    }
    if (facilityTerms) {
      const other = schedule.entries.find(e => e.setting === 'OUTPATIENT');
      other.codeStart = other.codeEnd = '99284';
      assignments[1].amendment = {
        document: 'SYN-HB', digest: 'a'.repeat(64), setting: 'OUTPATIENT', service: '99283',
        location: '13', modifier: null, from: '2026-01-01', through: '2026-12-31',
        ...(facilityTerms !== 'missing' && { revenue: facilityTerms }),
      };
    }
    const sid = await schedules.importProposal({ ...schedule, status: 'PROPOSED', signedBy: null });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      sid,
    ]);
    const records = ['billing', 'rendering', 'attending'].map((role, i) => ({
      role,
      npi: ['0000000006', '0000000014', '0000000022'][i],
      start: '2026-12-01',
      end: '2026-12-31',
      participating: true,
    }));
    const profiles = [1, 2].map((revision) => ({
      ...policy,
      revision,
      assistance: revision === 1,
      providerRoster: {
        organization: policy.organization,
        group: policy.group,
        version: 'SYN-R' + revision,
        verifiedThrough: '2026-12-08',
        records: range
          ? [...records.slice(0, 1), { ...records[1], start: '2026-12-08' }, records[2],
              ...(revision === 2 ? [{ ...records[1], end: '2026-12-07' }] : [])]
          : revision === 1 ? records.slice(0, 1) : records,
      },
    }));
    profiles.push({ ...policy, revision: 3 });
    const laterPolicy=process.argv.includes('--later-policy');
    if (laterPolicy) profiles[1].providerRoster.records=records.slice(0,1);
    const scope = {
      group: policy.group,
      organization: policy.organization,
      location: 'SYN-SITE',
      contract: 'SYN-C',
      plan: 'SYN-PLAN',
      revision: 'SYN-D1',
      enabled: true,
    };
    const row = {
      form: '837P',
      billingNpi: '0000000006',
      tin: '000000001',
      status: 'approved',
      approvalRevision: scope.revision,
      mapping: 'SYN-MAP',
      payee: 'SYN-PAYEE',
      start: '2026-01-01',
      end: '2026-12-31',
    };
    const site = {
      system: 'SYN-SYS',
      plan: scope.plan,
      location: scope.location,
      contract: scope.contract,
      group: scope.group,
      schedule: policy.scheduleVersion,
      funding: 'SYN-FBO',
    };
    const network = 'SYN-R2',
      roster = 'SYN-ROSTER';
    await local.operate({
      action: 'register_employer',
      group: scope.group,
      revision: 0,
      issuer: 'SYN-I',
      roster,
    });
    const addRoute = (revision, location) =>
      local.operate({
        action: 'add_route',
        ...site,
        location,
        revision,
        start: '2026-01-01',
        end: '2026-12-31',
        comparison: { network, forms: 'BOTH', confirmed: true },
      });
    await addRoute(1, scope.location);
    const settings = {
      testMailbox:{mailbox:'SYN-INBOX',contacts:[{
        organization:scope.organization,group:scope.group,partner:'ROSTER_OWNER',issue:'PARTICIPATION',
        recipient:'SYN-ROSTER',approval:randomUUID(),from:'2020-01-01',through:'2099-12-31',
      }]},
      profiles,
      receipts: assignments,
      finance: {
        directory: { scope, rows: alternate ? [row, { ...row, form: '837I', mapping: 'SYN-HB' }] : [row] },
        assignments: assignments.map(({ id, ordinal }) => ({
          receipt: id,
          ordinal,
          scope,
          route: {
            ...site,
            organization: scope.organization,
            enabled: true,
            receipt: id,
            ordinal,
            revision: 2,
            network,
            roster,
          },
        })),
      },
    };
    const mixed = structuredClone(settings);
    mixed.profiles[0].providerRoster.group = 'SYN-OTHER';
    assert.throws(() => managedRuntime(url, mixed, readVerifiedArchive), /INVALID_ROSTER_SCOPE/);
    runtime = managedRuntime(url, settings, readVerifiedArchive);
    const w = runtime.workspace;
    const choices = (await w.inbox(admin)).choices;
    const activate = (i) =>
      w.command(admin, {
        action: 'ACTIVATE',
        previous: i,
        fingerprint: choices[i].fingerprint,
        confirmed: true,
      });
    if (laterPolicy) await w.command(admin,{action:'ACTIVATE', previous:0, fingerprint:choices[1].fingerprint,confirmed:true});
    else await activate(0);
    const config=(await w.inbox(admin)).mailboxSetup;
    await w.command(admin,{action:'CONFIGURE_MAILBOX',enable:true,confirmed:true,
      fingerprint:config.fingerprint,sequence:config.sequence});
    const tick = managedTick(runtime, receipts, { readVerifiedArchive });
    await tick();
    if(!range && !facilityTerms && !alternate){
      const extra=[];
      const source=files.get(assignments[0].sha256);
      for(const bytes of [source,Buffer.from(source.toString().replace('CLM*SYN-000000910','CLM*SYN-000000980')),
        Buffer.from(source.toString().replace('SYN-GROUP','SYN-OTHER'))]){
        const sha256=createHash('sha256').update(bytes).digest('hex');
        files.set(sha256,bytes);
        const sourceHash=createHash('sha256').update(randomUUID()).digest('hex');
        await receipts.record({sourceHash,sha256,size:bytes.length,archiveRef:sha256+'.bin'});
        const id=(await db.query('SELECT receipt_id FROM inbound_files WHERE source_hash=$1',[sourceHash])).rows[0].receipt_id;
        extra.push({id,ordinal:1,sha256});
      }
      const reportRuntime=managedRuntime(url,{...settings,receipts:[...assignments,...extra]},readVerifiedArchive);
      try{
        const board=reportRuntime.workspace;
        const valid=async()=>true;
        await assert.rejects(managedTick(reportRuntime,receipts,{readVerifiedArchive})(),/SCHEDULE_RECHECK_PENDING/);
        assert.equal((await w.intakeRejections(admin,valid)).rows.length,0);
        await assert.rejects(board.intakeRejections(benefits,valid),/NOT_ALLOWED/);
        let checks=0;
        await assert.rejects(board.intakeRejections(admin,async()=>++checks<3),/SERVICE_DENIED/);
        const report=await board.intakeRejections(admin,valid);
        assert.equal(report.withheld,1);
        assert.deepEqual(report.rows.map(r=>r.reason).sort(),['DUPLICATE','REUSED_CONTROL']);
        assert.doesNotMatch(JSON.stringify(report),new RegExp(assignments[0].id+'|SYN-OTHER|SYN-000000910|'+extra[2].id));
        const agent=person('reviewer');
        const priority={action:'EMPLOYER_INQUIRY',policy:report.policy,reference:'SYN-URGENT01',confirmed:true,
          request:{kind:'OPEN',claim:'SYN-000000910',reason:'DELAY'}};
        const scoped=i=>({...priority,request:{...priority.request,receipt:extra[i].id}});
        await assert.rejects(board.command(agent,priority),/STALE_REVIEW/);
        await assert.rejects(board.command(agent,scoped(2)),/STALE_REVIEW/);
        await board.command(agent,scoped(0));
        const urgent=(await board.inbox(admin)).inquiries[0];
        assert.deepEqual(urgent.intake,{receipt:extra[0].id,ordinal:1,reason:'DUPLICATE'});
        assert.equal(urgent.task,null);
        assert.equal(urgent.owner,'admin');
        assert.equal((await board.inbox(benefits)).inquiries.length,0);
        assert.equal((await w.inbox(admin)).heldInquiryCount,1);
        await assert.rejects(board.command(agent,{...scoped(0),reference:'SYN-URGENT02'}),/STALE_REVIEW/);
        const update=(kind,sequence,id=urgent.id)=>({...priority,reference:'SYN-STEP'+sequence+kind.replace('_',''),
          request:{kind,id,sequence,task:null}});
        files.delete(extra[0].sha256);
        await assert.rejects(board.command(admin,update('FOLLOW_UP',1)),/INVALID_ARCHIVE/);
        try { assert.equal((await board.intakeRejections(admin,valid)).withheld,2); }
        finally { files.set(extra[0].sha256,source); }
        await board.command(agent,update('FOLLOW_UP',1));
        await assert.rejects(board.command(admin,update('CLOSE',1)),/STALE_REVIEW/);
        await board.command(admin,update('LEAD',2));
        await board.command(agent,update('CLOSE',3));
        await board.command(agent,{...priority,reference:'SYN-URGENT02',request:{...priority.request,claim:'SYN-000000980'}});
        const conflict=(await board.inbox(agent)).inquiries[0];
        assert.equal(conflict.intake.receipt,extra[1].id);
        await exerciseTransport({root,url,db,store:receipts,settings:{...settings,receipts:[...assignments,...extra]},files,
          admin,report,receipt:extra[1],testUI:transport=>withControlBrowser(root,receipts,async(page,origin)=>{
          await page.goto(origin+'/operations?tab=Reference%20data');
          const calls=page.getByRole('region',{name:'Employer inquiries'});
          await calls.getByRole('button',{name:'Inquiry history'}).click();
          await calls.getByText(/request a new control number/).waitFor();
          assert.equal(await calls.getByRole('button',{name:'Review task'}).count(),0);
          const region=page.getByRole('region',{name:'Intake rejection report'});
          await region.getByRole('button',{name:'Review rejected files'}).click();
          await region.getByText('2 affected files · 2 assigned claims').waitFor();
          assert.equal(await region.getByRole('article').count(),2);
          await region.getByLabel('Filter by reason').selectOption('REUSED_CONTROL');
          assert.equal(await region.getByRole('article').count(),1);
          assert.match(await region.getByRole('article').innerText(),/Control number reused/);
          await region.getByText('Test TA1 · Pickup verified').waitFor();
          await region.getByText('New interchange control verified').waitFor();
          await region.getByLabel('Filter by reason').selectOption('');
          for(const width of [320,768,1440]){
            await page.setViewportSize({width,height:900});
            assert.ok(await region.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
            assert.ok(await calls.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
            if(process.env.PROVIDER_SHOTS)await calls.screenshot({path:process.env.PROVIDER_SHOTS+'priority-'+width+'.png'});
            if(process.env.PROVIDER_SHOTS)await region.screenshot({path:process.env.PROVIDER_SHOTS+'rejected-'+width+'.png'});
          }
        },local,'dist',{access:async()=>admin,schedule:()=>transport})});
        await board.command(admin,{...update('CLOSE',1,conflict.id),reference:'SYN-CLOSE02'});
        assert.deepEqual(await board.intakeRejections(admin,valid),report);
        assert.equal((await db.query('SELECT count(*)::int AS n FROM local_employer_inquiries WHERE task IS NULL')).rows[0].n,6);
        assert.equal((await db.query('SELECT count(*)::int AS n FROM local_schedule_tasks WHERE receipt_id=ANY($1::uuid[])',[extra.map(e=>e.id)])).rows[0].n,0);
      }finally{await reportRuntime.close()}
    }
    const rows = async (who) => (await w.inbox(who)).rows;
    const original = await rows(benefits);
    assert.equal(original.length, 2);
    assert.equal((await rows(pricing)).length, 0);
    assert.doesNotMatch(JSON.stringify([original, choices]), /00000000|EXAMPLE|records/);
    const claim = original.find((r) => r.form === '837P');
    const confirm = (row) => ({
      action: 'RECORD',
      taskId: row.taskId,
      fingerprint: row.fingerprint,
      confirmed: true,
      outcome: 'CONFIRM_PROVIDER',
    });
    if (laterPolicy) {
      // This receipt first arrived under the second policy. Its first task is revision one.
      assert.equal(claim.revision,1);
      await w.command(benefits,{...confirm(claim),outcome:'REQUEST_EVIDENCE'});
      const current=async()=> (await rows(benefits)).find(r=>r.taskId===claim.taskId);
      const contact=(await current()).rosterContact;
      assert.equal(contact.recipient,'SYN-ROSTER');
      await w.command(benefits,{action:'SAVE_CONTACT_DRAFT',requestId:claim.taskId,
        sequence:0,option:'STANDARD',context:contact.context});
      assert.equal((await current()).rosterContact.state,'DRAFT');
      console.log('Verified first roster request on a later policy revision.');
      return;
    }
    await assert.rejects(w.command(benefits, confirm(claim)), /REVIEW_NOT_ALLOWED/);
    await assert.rejects(w.command(pricing, confirm(claim)), /STALE_REVIEW/);
    await assert.rejects(
      w.command(benefits, { ...confirm(claim), outcome: 'CONFIRM_COMPARISON' }),
      /REVIEW_NOT_ALLOWED/,
    );
    const reviewer=person('reviewer');
    const exerciseInquiry=!range&&!facilityTerms&&!alternate;
    const call={action:'EMPLOYER_INQUIRY',policy:(await w.inbox(reviewer)).active.fingerprint,
      reference:'SYN-CALL01',confirmed:true,request:{kind:'OPEN',claim:'SYN-000000910',reason:'DELAY'}};
    if(exerciseInquiry){
      await assert.rejects(w.command(pricing,call),/NOT_ALLOWED/);
      await assert.rejects(w.command(reviewer,{...call,confirmed:false}));
      await assert.rejects(w.command(reviewer,{...call,request:{...call.request,receipt:assignments[1].id}}),/STALE_REVIEW/);
      await assert.rejects(w.command(reviewer,{...call,policy:'a'.repeat(64)}),/STALE_REVIEW/);
      let authChecks=0;
      await assert.rejects(w.command(reviewer,call,async()=>++authChecks===1),/SERVICE_DENIED/);
      assert.equal((await w.inbox(reviewer)).inquiries.length,0);
    }
    let operator = benefits;
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const panel = page.getByRole('region', { name: 'Schedule review' });
        const visit = async () => {
          await page.goto(origin + '/operations?tab=Claims');
          await panel.getByRole('button', { name: /837P/ }).click();
        };
        const proof = panel.locator('.schedule-proof');
        async function inspect(stage) {
          await checkPhonePanel(page, panel);
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 900 });
            // Wait for the responsive layout to paint before interacting with it.
            // Screenshot capture used to be the only synchronization between resizes.
            await proof.evaluate(async (el, width) => {
              await document.fonts.ready;
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const box = el.getBoundingClientRect();
              if (innerWidth !== width || !box.height || box.left < -1 || box.right > width + 1)
                throw Error('Provider evidence does not fit the ' + width + 'px viewport');
            }, width);
            if (process.env.PROVIDER_SHOTS)
              await proof.screenshot({
                path: process.env.PROVIDER_SHOTS + stage + '-' + width + '.png',
              });
          }
        }
        async function submitEvidence(button) {
          const attestation = proof.getByRole('checkbox');
          await attestation.check();
          assert.ok(await attestation.isChecked());
          assert.ok(await button.isEnabled());
          await button.scrollIntoViewIfNeeded();
          await button.click();
        }
        if(exerciseInquiry){
          operator=reviewer;
          await page.goto(origin+'/operations?tab=Claims');
          const calls=page.getByRole('region',{name:'Employer inquiries'});
          await calls.getByRole('button',{name:'Employer called'}).click();
          await calls.getByLabel(/837 claim reference/).fill(call.request.claim);
          await calls.getByLabel('Reason').selectOption('DELAY');
          await calls.getByLabel('Secure case reference').fill(call.reference);
          await calls.getByRole('checkbox').check();
          for(const width of [1440,768,320]){
            await page.setViewportSize({width,height:900});
            assert.ok(await calls.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
            if(process.env.PROVIDER_SHOTS)await calls.screenshot({path:process.env.PROVIDER_SHOTS+'call-'+width+'.png'});
          }
          await calls.getByRole('button',{name:'Prioritize claim'}).click();
          await calls.getByText('Processing delay · Benefits').waitFor();
          const first=(await w.inbox(benefits)).inquiries[0];
          assert.equal(first.task,claim.taskId);
          assert.equal((await w.inbox(pricing)).inquiries.length,0);
          await assert.rejects(w.command(reviewer,{...call,reference:'SYN-CALL02'}),/STALE_REVIEW/);
          const follow={...call,reference:'SYN-CALL02',request:{kind:'FOLLOW_UP',id:first.id,sequence:1,task:first.task}};
          await assert.rejects(w.command(benefits,follow),/NOT_ALLOWED/);
          const both=await Promise.allSettled([w.command(reviewer,follow),w.command(reviewer,{...follow,reference:'SYN-CALL03'})]);
          assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
          await w.command(benefits,{...follow,reference:'SYN-LEAD01',request:{...follow.request,kind:'LEAD',sequence:2}});
          const lead=(await w.inbox(admin)).inquiries[0];
          assert.equal(lead.lead,true);
          assert.equal(lead.opened,first.opened);
          assert.equal(lead.events.length,3);
          await page.setViewportSize({width:1440,height:900});
          operator=benefits;
        }
        await visit();
        await proof.getByText('Request dated participation').waitFor();
        await proof.getByText('NPI ending in 0014').waitFor();
        await proof.getByText('2026-12-01', { exact: true }).waitFor();
        if (range) await proof.getByText('Line 1 · 2026-12-07 – 2026-12-08').waitFor();
        assert.equal(await proof.locator('.provider-history').count(), 0);
        await inspect('missing');
        const request = proof.getByRole('button', { name: 'Record evidence request' });
        assert.ok(await request.isDisabled());
        await submitEvidence(request);
        await panel.getByText(/Prepare the roster request/).waitFor();
        const item=(await rows(benefits)).find(r=>r.taskId===claim.taskId);
        assert.equal(item.rosterContact.recipient,'SYN-ROSTER');
        const submit={action:'SUBMIT_TEST_REQUEST',requestId:claim.taskId,confirmed:true,
          sequence:0,option:'STANDARD',context:item.rosterContact.context};
        await assert.rejects(w.command(pricing,submit),/NOT_ALLOWED/);
        const hash=assignments[0].sha256;
        const originalBytes=files.get(hash);
        files.delete(hash);
        try {await assert.rejects(w.command(benefits,submit),/ARCHIVE_READ_FAILED/);}
        finally {files.set(hash,originalBytes);}
        await proof.getByText('Roster owner request template').click();
        await proof.getByText(/Test recipient · SYN-ROSTER/).waitFor();
        await inspect('contact');
        await proof.getByRole('button',{name:'Save draft'}).click();
        await panel.getByText('Continue the roster draft').waitFor();
        await proof.getByText('Roster owner request template').click();
        await submitEvidence(proof.getByRole('button',{name:'Submit to test outbox'}));
        await panel.getByText('Await delivery confirmation').waitFor();
        await proof.getByText(/Submitted to test outbox/).waitFor();
        await assert.rejects(w.command(benefits,submit),/STALE_REVIEW/);
        await activate(1);
        if(exerciseInquiry){
          const held=await w.inbox(admin);
          assert.equal(held.heldInquiryCount,1);
          assert.equal(held.inquiries.length,0);
          operator=admin;
          await page.goto(origin+'/operations?tab=Reference%20data');
          const paused=page.getByRole('region',{name:'Employer inquiries'});
          await paused.getByText(/Operations verification required/).waitFor({timeout:5000});
          await paused.getByRole('heading',{name:'Priority reviews · 1'}).waitFor();
          assert.doesNotMatch(await paused.innerText(), /SYN-CALL|SYN-LEAD|Processing delay/);
          for(const width of [320,768,1440]){
            await page.setViewportSize({width,height:900});
            assert.ok(await paused.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
            if(process.env.PROVIDER_SHOTS)await paused.screenshot({path:process.env.PROVIDER_SHOTS+'paused-'+width+'.png'});
          }
          operator=benefits;
          for(const role of [reviewer,benefits,pricing]){
            const restricted=await w.inbox(role);
            assert.equal(restricted.heldInquiryCount,undefined);
            assert.equal(restricted.inquiries.length,0);
          }
          await assert.rejects(w.command(reviewer,{...call,policy:held.active.fingerprint,reference:'SYN-STALE01'}),/STALE_REVIEW/);
        }
        await assert.rejects(w.command(benefits,submit),/STALE_REVIEW/);
        await tick();
        await assert.rejects(w.command(benefits, confirm(claim)), /STALE_REVIEW/);
        await visit();
        const send = proof.getByRole('button', { name: 'Confirm and send to Pricing' });
        await send.waitFor();
        if (range) {
          const current = proof.locator('.provider-checks').first();
          assert.equal(await current.locator('small time').count(), 6);
          await current.getByText('Matched').nth(1).waitFor();
        }
        const history = proof.locator('.provider-history');
        await history.locator('summary').click();
        await history.getByText('Evidence requested', { exact: true }).waitFor();
        await history.getByText('Request dated participation').waitFor();
        await history.getByText('NPI ending in 0014').waitFor();
        assert.doesNotMatch(await history.innerText(), /\d{10}/);
        assert.ok(await send.isDisabled());
        await inspect('prior');
        await history.locator('summary').click();
        await proof.getByRole('checkbox').check();
        await proof.getByRole('button', { name: 'Request clarification' }).click();
        assert.ok(await request.isDisabled());
        await proof.getByRole('button', { name: 'Back to confirmation' }).click();
        assert.ok(await send.isDisabled());
        await inspect('matched');
        await submitEvidence(send);
        await panel.getByText(/Sent to Pricing/).waitFor();
        if(exerciseInquiry){
          const changed=(await w.inbox(pricing)).inquiries[0];
          assert.equal((await w.inbox(admin)).heldInquiryCount,0);
          assert.equal(changed.events[0].reference,call.reference);
          assert.equal(changed.owner,'pricing');
          assert.notEqual(changed.task,claim.taskId);
          assert.equal((await w.inbox(benefits)).inquiries.length,0);
          const close={...call,policy:(await w.inbox(reviewer)).active.fingerprint,reference:'SYN-DONE01',
            request:{kind:'CLOSE',id:changed.id,sequence:3,task:changed.task}};
          await assert.rejects(w.command(reviewer,{...close,request:{...close.request,task:claim.taskId}}),/STALE_REVIEW/);
          await assert.rejects(w.command(pricing,close),/NOT_ALLOWED/);
          const before=await rows(pricing);
          await w.command(reviewer,close);
          assert.deepEqual(await rows(pricing),before);
          assert.equal((await w.inbox(reviewer)).inquiries.length,0);
          assert.equal((await db.query('SELECT count(*)::int AS n FROM local_employer_inquiries WHERE task IS NOT NULL')).rows[0].n,4);
          await assert.rejects(db.query('DELETE FROM local_employer_inquiries'),/append only/);
        }
        if (range) {
          operator = pricing;
          await visit();
          await proof.getByText(/Check the signed rates for the full service period/).waitFor();
          assert.equal(await proof.getByText(/NPI ending|Confirm comparison/).count(), 0);
          await inspect('held');
        }
      },
      local,
      'dist',
      {
        access: async () => operator,
        schedule: (e) => (e.workspaceKey === operator.workspaceKey ? w : undefined),
      },
    );
    if (range) {
      const held = await rows(pricing);
      assert.equal(held.length, 1);
      assert.equal(held[0].confirmedRoster, 'SYN-R2');
      assert.equal(held[0].comparable, false);
      assert.equal(held[0].reason, 'SPECIAL_REVIEW');
      await assert.rejects(w.command(pricing, { ...confirm(held[0]), outcome: 'CONFIRM_COMPARISON' }), /REVIEW_NOT_ALLOWED/);
      console.log('Confirmed corrected range participation. Pricing remains held.');
      return;
    }
    const [facility] = await rows(benefits);
    assert.deepEqual(facility.providerHistory, []);
    assert.equal(facility.form, '837I');
    assert.equal(facility.participation.findings[1].role, 'attending');
    await assert.rejects(w.command(benefits, { ...confirm(facility), confirmed: false }));
    // Confirming a provider writes both a Benefits finding and the next Pricing task.
    const pricingBefore = await rows(pricing);
    await assert.rejects(w.command(benefits, confirm(facility), async () => false), /SERVICE_DENIED/);
    assert.deepEqual(await rows(pricing), pricingBefore);
    assert.deepEqual(await rows(benefits), [facility]);
    const race = await Promise.allSettled([1, 2].map(() => w.command(benefits, confirm(facility))));
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    await managedTick(runtime, receipts, { readVerifiedArchive })();
    const priced = await rows(pricing);
    assert.equal(priced.length, 2);
    if (facilityTerms) {
      const hb = priced.find(r => r.form === '837I');
      const matches = facilityTerms === '0450';
      assert.equal(hb.reason, 'RATE_MISSING');
      assert.equal(hb.amendment.matches, matches);
      assert.equal(hb.rateEvidence.basis, matches ? 'APPLICABLE' : 'CONFLICT');
      assert.ok(!hb.comparable && priced.find(r => r.form === '837P').comparable);
      await withControlBrowser(root, receipts, async (page, origin) => {
        await page.goto(origin + '/operations?tab=Claims');
        const panel = page.getByRole('region', { name: 'Schedule review' });
        await panel.getByRole('button', { name: /837I/ }).click();
        const proof = panel.locator('.rate-review');
        await proof.getByText(/Revenue code 0450 ·/).waitFor({timeout:5000});
        await proof.getByText('Revenue code ' + (facilityTerms === 'missing' ? 'not supplied' : facilityTerms),
          { exact: true }).waitFor();
        await proof.getByText(matches ? /Terms match this line/ : /Request dated terms/).waitFor();
        await checkPhonePanel(page, panel);
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await proof.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.PROVIDER_SHOTS)
            await proof.screenshot({ path: process.env.PROVIDER_SHOTS + 'hb-' + facilityTerms + '-' + width + '.png' });
        }
      }, local, 'dist', { access: async () => pricing,
        schedule: e => e.workspaceKey === pricing.workspaceKey ? w : undefined });
      // A legacy comparison cannot supply guidance or inspection actions.
      await db.query(
        `INSERT INTO local_schedule_tasks
         (id,receipt_id,ordinal,revision,policy_revision,policy_hash,fingerprint,evidence)
         SELECT $1,receipt_id,ordinal,revision+1,policy_revision,policy_hash,fingerprint,
                evidence #- '{amendment,submittedRevenue}'
         FROM local_schedule_tasks WHERE id=$2`,
        [randomUUID(), hb.taskId],
      );
      const old = (await w.inbox(pricing, hb.fingerprint)).rows.find(r => r.form === '837I');
      assert.equal(old.reason, 'VERIFY_AMENDMENT');
      assert.ok(!old.amendment && !old.guidance && !old.rateEvidence && !old.comparable);
      if (facilityTerms === 'missing') await withControlBrowser(root, receipts, async (page, origin) => {
        await page.goto(origin + '/operations?tab=Claims');
        const panel = page.getByRole('region', { name: 'Schedule review' });
        await panel.getByLabel('Filter schedule work').selectOption('Waiting');
        await panel.getByText(/Operations must recheck the original 837/).click();
        await panel.getByText('Facility amendment needs a new comparison').waitFor();
        assert.equal(await panel.getByRole('button', { name: 'Check comparison again' }).count(), 1);
        await checkPhonePanel(page, panel);
      }, local, 'dist', { access: async () => pricing,
        schedule: e => e.workspaceKey === pricing.workspaceKey ? w : undefined });
      console.log('Verified facility amendment', facilityTerms);
      return;
    }
    assert.ok(
      priced.every((r) => r.confirmedRoster === 'SYN-R2' && r.comparable && !r.participation && !r.providerHistory),
    );
    assert.equal((await rows(benefits)).length, 0);
    assert.ok(priced.every(r => !r.submittedCoding));
    const selected = await w.inbox(pricing, priced[0].fingerprint);
    assert.equal(selected.rows.filter(r => r.submittedCoding).length, 1);
    assert.doesNotMatch(JSON.stringify(selected), /00000000|EXAMPLE/);
    const withheld = await w.inbox(benefits, priced[0].fingerprint);
    assert.ok(withheld.rows.every(r => !r.submittedCoding));
    const stored = new Map(files);
    files.clear();
    try {
      const unavailable = await w.inbox(pricing, priced[0].fingerprint);
      assert.equal(unavailable.rows.find(r => r.taskId === priced[0].taskId).archiveCheck, 'UNAVAILABLE');
      assert.ok(unavailable.rows.every(r => !r.submittedCoding && !r.guidance));
    } finally {
      for (const [hash, bytes] of stored) files.set(hash, bytes);
    }
    if (!alternate) {
      await withControlBrowser(root, receipts, async (page, origin) => {
        await page.goto(origin + '/operations?tab=Claims');
        const panel = page.getByRole('region', { name: 'Schedule review' });
        for (const [form, code, details] of [
          ['837P', '99213', 'Place of service 11'],
          ['837I', '99283', 'Facility type 13 · Revenue code 0450'],
        ]) {
          await panel.getByRole('button', { name: new RegExp(form) }).click();
          const proof = panel.locator('.schedule-proof');
          await proof.getByText('837 · ' + code + ' · No modifier').waitFor();
          await proof.getByText(details).waitFor();
          assert.doesNotMatch(await proof.innerText(), /00000000|EXAMPLE/);
          await checkPhonePanel(page, panel);
          if (process.env.PROVIDER_SHOTS) {
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 900 });
              await proof.screenshot({ path: process.env.PROVIDER_SHOTS + form + '-' + width + '.png' });
            }
          }
        }
      }, local, 'dist', { access: async () => pricing,
        schedule: e => e.workspaceKey === pricing.workspaceKey ? w : undefined });
    }
    await assert.rejects(w.command(pricing, confirm(priced[0])), /REVIEW_NOT_ALLOWED/);
    await assert.rejects(activate(2), /ROSTER_REQUIRED/);
    const first = person('finance'),
      second = person('finance'),
      authorized = async () => true;
    await assert.rejects(w.payees(pricing, authorized), /FINANCE_REQUIRED/);
    assert.deepEqual(await w.payees(first, authorized), []);
    for (const r of priced)
      await w.command(pricing, { ...confirm(r), outcome: 'CONFIRM_COMPARISON' });
    const reviews = await w.payees(first, authorized);
    assert.equal(reviews.length, 2);
    assert.doesNotMatch(JSON.stringify(reviews), /0000000006|000000001|EXAMPLE/);
    assert.equal(reviews.find((r) => r.form === '837I').reason, facilityReason);
    const { task, fingerprint, mapping } = reviews.find((r) => r.form === '837P');
    assert.equal(mapping, 'SYN-MAP');
    const command = {
      base: 1,
      step: 'approve',
      evidence: 'SYN-OK',
      revision: 'SYN-R2',
      confirmed: true,
    };
    let reviewed = fingerprint;
    const submit = (user, patch = {}, auth = authorized) =>
      w.payees(user, auth, { task, fingerprint: reviewed, command: { ...command, ...patch } });
    const facilityReview = reviews.find(r => r.form === '837I');
    await assert.rejects(w.payees(first, authorized, {
      task: facilityReview.task,
      fingerprint: facilityReview.fingerprint,
      command: { ...command, step: 'prepare', base: 0, start: '2025-01-01', end: '2099-01-01' },
    }), /MAPPING_REQUIRED/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM local_payee_history')).rows[0].n, 0);
    // A partial restore can retain both signatures and the policy hash but
    // pair one decision with the wrong policy revision. Isolate the affected PB.
    const benefitsTask = (await db.query(
      `SELECT r.task_id FROM local_schedule_tasks t JOIN local_schedule_reviews r
       ON r.event_id=(t.evidence->>'providerEvent')::uuid WHERE t.id=$1`, [task],
    )).rows[0].task_id;
    for (const [id, reason, error] of [
      [task, 'Verify Pricing review', /UNVERIFIED_PRICING_REVIEW/],
      [benefitsTask, 'Verify Benefits review', /UNVERIFIED_PROVIDER_REVIEW/],
    ]) {
      const setRevision = async delta => {
        await db.query('BEGIN');
        try {
          await db.query('ALTER TABLE local_schedule_tasks DISABLE TRIGGER preserve_schedule_tasks');
          const result = await db.query(
            'UPDATE local_schedule_tasks SET policy_revision=policy_revision+$2 WHERE id=$1', [id, delta],
          );
          assert.equal(result.rowCount, 1);
          await db.query('ALTER TABLE local_schedule_tasks ENABLE TRIGGER preserve_schedule_tasks');
          await db.query('COMMIT');
        } catch (err) {
          await db.query('ROLLBACK');
          throw err;
        }
      };
      await setRevision(-1);
      try {
        const rows = await w.payees(first, authorized);
        assert.deepEqual(rows.find(r => r.task === facilityReview.task), facilityReview);
        const held = rows.find(r => r.task === task);
        assert.equal(held.reason, reason);
        if (id === task) {
          await assert.rejects(w.process(assignments[0].id, 1), /STALE_POLICY/);
          const row = priced.find(r => r.taskId === task);
          await assert.rejects(w.command(pricing, { ...confirm(row), outcome: 'CONFIRM_COMPARISON' }), /STALE_REVIEW/);
        }
        assert.equal(held.paymentAllowed, false);
        for (const key of ['payee','mapping','enrollment','fundingRoute']) assert.ok(!(key in held));
        await assert.rejects(submit(first, {step:'prepare',base:0,start:'2025-01-01',end:'2099-01-01'}), error);
        assert.equal((await db.query('SELECT count(*)::int AS n FROM local_payee_history')).rows[0].n, 0);
      } finally {
        await setRevision(1);
      }
      assert.deepEqual(await w.payees(first, authorized), reviews);
    }
    const changeRate = (entry, cents) => db.query(
      'UPDATE fee_schedule_entries SET rate_cents=$3 WHERE schedule_id=$1 AND entry_id=$2',
      [sid, entry, cents],
    );
    const stalePricing = async () => {
      const list = await w.payees(first, authorized);
      assert.equal(list.length, 2);
      for (const item of list) {
        assert.equal(item.reason, 'Recheck signed schedule');
        assert.equal(item.paymentAllowed, false);
        assert.ok(!item.fundingRoute);
        assert.ok(!item.mappingCheck);
      }
    };
    await changeRate('P1', 1001);
    await stalePricing();
    await assert.rejects(submit(first, {
      step: 'prepare', base: 0, start: '2025-01-01', end: '2099-01-01',
    }), /STALE_PRICING/);
    await changeRate('P1', 1000);
    async function financeVisit(user, step) {
      await withControlBrowser(
        root,
        receipts,
        async (page, origin) => {
          await page.goto(origin + '/operations?tab=Payments');
          const panel = page.getByRole('region', { name: 'Payee verification' });
          const button = (name) => panel.getByRole('button', { name });
          if (!alternate && step === 'prepare') {
            await button(/837I/).click();
            await panel.getByText('Line 1 · 2026-12-08').waitFor();
            await panel.getByText('Directory SYN-D1 · 0 effective entries').waitFor();
            await panel.getByText(/verify the billing NPI and TIN/).waitFor();
            assert.equal(await panel.getByRole('button').count(), 2);
            assert.doesNotMatch(await panel.innerText(), /00000000|SYN-MAP|SYN-PAYEE/);
            await checkPhonePanel(page, panel);
            if (process.env.PROVIDER_SHOTS) {
              for (const width of [1440, 320]) {
                await page.setViewportSize({ width, height: 900 });
                await panel.screenshot({ path: process.env.PROVIDER_SHOTS + 'mapping-' + width + '.png' });
              }
            }
          }
          if (alternate && step === 'prepare') {
            await button(/837I/).click();
            await panel.getByText(/Finance must confirm the intended recipient/).waitFor();
            assert.equal(await panel.getByRole('button').count(), 2);
            assert.doesNotMatch(await panel.innerText(), /TEST ADDRESS|SYN-HB|SYN-PAYEE/);
            await checkPhonePanel(page, panel);
            if (process.env.PROVIDER_SHOTS) {
              for (const width of [1440, 390]) {
                await page.setViewportSize({ width, height: 900 });
                await panel.screenshot({ path: process.env.PROVIDER_SHOTS + 'hold-' + width + '.png' });
              }
            }
          }
          await button(/837P/).click();
          if (step === 'schedule') {
            await panel.getByText(/Ask Pricing to recheck/).waitFor();
            assert.equal(await button('Approve enrollment').count(), 0);
            assert.equal(await button('Prepare enrollment').count(), 0);
            await button('Revoke enrollment').waitFor();
            await checkPhonePanel(page, panel);
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 900 });
              if (process.env.PROVIDER_SHOTS)
                await panel.screenshot({ path: process.env.PROVIDER_SHOTS + 'schedule-' + width + '.png' });
            }
            return;
          }
          if (['held', 'signoff', 'history'].includes(step)) {
            const prompt = step === 'held' ? /Ask Benefits to recheck/ :
              step === 'signoff' ? /Ask Pricing to verify/ : /Ask Finance to reconcile/;
            await panel.getByText(prompt).waitFor();
            if (step !== 'history') await panel.getByText(/active policy revision/).waitFor();
            assert.equal(await panel.locator('form').count(), 0);
            await checkPhonePanel(page, panel);
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 900 });
              if (process.env.PROVIDER_SHOTS)
                await panel.screenshot({path: process.env.PROVIDER_SHOTS + step + '-' + width + '.png'});
            }
            return;
          }
          await button(step === 'prepare' ? 'Prepare enrollment' : 'Approve enrollment').click();
          if (step === 'prepare') {
            await panel.getByLabel('New revision').fill('SYN-R2');
            await panel.getByLabel('Effective from').fill('2000-01-01');
            await panel.getByLabel('Through').fill('2001-01-01');
            await panel.getByText(/Enrollment ended before/).waitFor();
            await panel.getByLabel('Through').fill('2099-01-01');
            await panel.getByLabel('Effective from').fill('2098-01-01');
            await panel.getByText(/Enrollment starts after/).waitFor();
            await panel.getByLabel('Effective from').fill('2025-01-01');
            assert.equal(await panel.getByRole('status').count(), 0);
            await panel.getByLabel('Through').fill('2099-01-01');
          }
          const save = button('Confirm and ' + step);
          assert.ok(await save.isDisabled());
          await panel.getByRole('checkbox').check();
          await panel.getByLabel('Evidence reference').fill('SYN-DOC');
          assert.ok(await save.isDisabled());
          await panel.getByRole('checkbox').check();
          await checkPhonePanel(page, panel);
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 900 });
            if (process.env.PROVIDER_SHOTS)
              await panel.screenshot({
                path: process.env.PROVIDER_SHOTS + step + '-' + width + '.png',
              });
          }
          if (step === 'approve' && !alternate) {
            // Replay the previously displayed directory snapshot with the
            // current command. The API must refuse it and clear the sign-off.
            await page.route('**/api/schedule-payees', async route => {
              const request = route.request();
              if (request.method() !== 'POST') return route.continue();
              await route.continue({ postData: JSON.stringify({ ...request.postDataJSON(), fingerprint }) });
            }, { times: 1 });
            const rejected = page.waitForResponse(r => r.url().endsWith('/api/schedule-payees') &&
              r.request().method() === 'POST');
            await save.click();
            assert.equal((await rejected).status(), 409);
            await panel.getByRole('alert').filter({ hasText: 'Decision unconfirmed' }).waitFor();
            assert.equal(await panel.locator('form').count(), 0);
            await checkPhonePanel(page, panel);
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 900 });
              if (process.env.PROVIDER_SHOTS)
                await panel.screenshot({ path: process.env.PROVIDER_SHOTS + 'retry-' + width + '.png' });
            }
            await button('Approve enrollment').click();
            assert.ok(!(await panel.getByRole('checkbox').isChecked()));
            assert.equal(await panel.getByLabel('Evidence reference').inputValue(), '');
            assert.ok(await save.isDisabled());
            await panel.getByLabel('Evidence reference').fill('SYN-DOC');
            await panel.getByRole('checkbox').check();
          }
          await save.click();
          await panel
            .getByText(
              step === 'prepare' ? /Another Finance employee/ : /Compare the funding group/,
            )
            .waitFor();
          if (step === 'approve') {
            await panel.getByText('Verified employer route').waitFor();
            await panel.getByText('Enrollment history · SYN-R2').click();
            await panel.getByText('Independently approved', { exact: true }).waitFor();
            assert.equal(await panel.locator('details time').count(), 2);
            assert.deepEqual(await panel.locator('.payee-parties dt').allTextContents(),
              ['Funding employer group', 'Administrator', 'Verified recipient', 'Funding account']);
            const parties = panel.locator('.payee-parties dd');
            assert.deepEqual(await parties.allTextContents(), [scope.group,'Rezilient','SYN-PAYEE','SYN-FBO']);
            await panel.getByText('Enrollment check · ' + reviews.find(r=>r.task===task).enrollmentAsOf + ' UTC').waitFor();
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({ width, height: 900 });
              assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
              if (process.env.PROVIDER_SHOTS)
                await panel.screenshot({
                  path: process.env.PROVIDER_SHOTS + 'route-' + width + '.png',
                });
            }
            const current = (await w.payees(first, authorized)).find((r) => r.task === task);
            assert.equal(current.reason, 'Review funding group');
            assert.deepEqual(current.enrollment.decisions.map(d => d.step), ['prepare', 'approve']);
            for (const d of current.enrollment.decisions) {
              assert.deepEqual(Object.keys(d).sort(), ['at', 'evidence', 'step']);
              assert.equal(d.evidence, 'SYN-DOC');
            }
            assert.equal(current.paymentAllowed, false);
            assert.equal(current.fundingRoute.funding, site.funding);
            await changeRate('P1', 1001);
            await stalePricing();
            await changeRate('P1', 1000);
            assert.deepEqual((await w.payees(first, authorized)).find(r => r.task === task), current);
            await addRoute(2, 'SYN-NEW');

            await page.reload();
            await button(/837P/).click();
            await panel.getByText(/Ask Admin to verify/).waitFor();
            assert.equal(await panel.getByText(/SYN-FBO/).count(), 0);
            await checkPhonePanel(page, panel);
            if (process.env.PROVIDER_SHOTS)
              await panel.screenshot({ path: process.env.PROVIDER_SHOTS + 'stale-320.png' });
          }
        },
        local,
        'dist',
        {
          access: async () => user,
          schedule: (e) => (e.workspaceKey === user.workspaceKey ? w : undefined),
        },
      );
    }
    await financeVisit(first, 'prepare');
    const pending = (await w.payees(second, authorized)).find(r => r.task === task);
    // Correct base and enrollment ID, but the displayed evidence predates preparation.
    await assert.rejects(submit(second), /STALE_DIRECTORY/);
    assert.deepEqual((await w.payees(second, authorized)).find(r => r.task === task), pending);
    reviewed = pending.fingerprint;
    assert.notEqual(reviewed, fingerprint);
    await changeRate('O1', 999);
    await stalePricing();
    await assert.rejects(submit(second), /STALE_PRICING/);
    await financeVisit(second, 'schedule');
    await changeRate('O1', 1000);
    await assert.rejects(submit(first), /INDEPENDENT/);
    await assert.rejects(submit(second, { base: 0 }), /STALE/);
    let checks = 0;
    await assert.rejects(
      submit(second, {}, async () => ++checks === 1),
      /ACCESS_CHANGED/,
    );
    await financeVisit(second, 'approve');
    const stale = (await w.payees(first, authorized)).find((r) => r.task === task);
    assert.equal(stale.fundingRoute, undefined);
    assert.equal(stale.paymentAllowed, false);
    assert.equal(stale.enrollment.status, 'approved');
    await changeRate('P2', 1100);
    await stalePricing();
    const revoke = () => submit(second, { base: 2, step: 'revoke' });
    await assert.rejects(revoke(), /STALE_DIRECTORY/);
    assert.notEqual(reviewed, stale.fingerprint);
    reviewed = stale.fingerprint;
    assert.equal(
      (await Promise.allSettled([revoke(), revoke()])).filter((r) => r.status === 'fulfilled')
        .length,
      1,
    );
    assert.equal(
      (await w.payees(first, authorized)).find((r) => r.task === task).enrollment.status,
      'revoked',
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int as n from local_payee_history where entry->'context'->>'task'=$1",
          [task],
        )
      ).rows[0].n,
      3,
    );
    const actions = await db.query(
      'SELECT action FROM audit_events WHERE employee_id=$1 ORDER BY at',
      [benefits.employeeId],
    );
    assert.deepEqual(
      actions.rows.map((r) => r.action),
      [...(exerciseInquiry?['INQUIRY_LEAD']:[]),'REQUEST_EVIDENCE','SAVE_CONTACT_DRAFT','SUBMIT_TEST_REQUEST','CONFIRM_PROVIDER','CONFIRM_PROVIDER'],
    );
    await changeRate('P2', 1000);
    // Append faults after normal revocation. Each successive check fails earlier in the chain.
    const signatures = await db.query(
      `SELECT a.id, a.actor FROM audit_events a
       JOIN local_schedule_tasks t ON t.id=$1
       WHERE a.id=(t.evidence->>'providerEvent')::uuid
          OR (a.entity='schedule_task' AND a.entity_id=t.id)
          OR (a.entity='payee_history' AND a.action='ENROLLMENT_approve')`, [task]);
    assert.deepEqual(signatures.rows.map(r => r.actor).sort(), ['Finance','benefits','pricing']);
    for (const actor of ['Finance', 'benefits', 'pricing']) {
      const { id } = signatures.rows.find(r => r.actor === actor);
      if (alternate && actor === 'Finance') {
        // A restored row with one linked audit event but no valid confirmation.
        await db.query(
          `WITH added AS (
            INSERT INTO audit_events(id,actor,action,entity,entity_id,employee_id,employee_role)
            VALUES ($1,'Finance','ENROLLMENT_prepare','payee_history',$1,$2,'finance') RETURNING id
          )
          INSERT INTO local_payee_history(id,stream,sequence,entry)
          SELECT added.id, h.stream, 4, jsonb_set(h.entry,'{command,confirmed}','false')
          FROM local_payee_history h CROSS JOIN added WHERE h.sequence=1`,
          [randomUUID(), first.employeeId],
        );
      } else await db.query(
        `INSERT INTO audit_events(actor,action,entity,entity_id,employee_id,employee_role)
         SELECT actor,action,entity,entity_id,employee_id,employee_role FROM audit_events WHERE id=$1`, [id]);
      const [reason, failure, step] = {
        Finance: ['Verify enrollment history', /INVALID_ENROLLMENT_HISTORY/, 'history'],
        benefits: ['Verify Benefits review', /UNVERIFIED_PROVIDER_REVIEW/, 'held'],
        pricing: ['Verify Pricing review', /UNVERIFIED_PRICING_REVIEW/, 'signoff'],
      }[actor];
      if (actor === 'benefits') {
        const professional = priced.find(r => r.form === '837P');
        const result = await w.inbox(pricing, professional.fingerprint);
        const invalid = result.rows.find(r => r.taskId === professional.taskId);
        assert.equal(invalid.reason, 'VERIFY_PROVIDER_HISTORY');
        assert.equal(invalid.comparable, false);
        assert.deepEqual(invalid.matches, []);
        assert.ok(!invalid.guidance && !invalid.submittedCoding && !invalid.confirmedRoster);
        assert.equal(result.rows.find(r => r.form === '837I').confirmedRoster, 'SYN-R2');
        await assert.rejects(w.process(assignments[0].id, 1), /UNVERIFIED_PROVIDER_REVIEW/);
        if (!alternate) await withControlBrowser(root, receipts, async (page, origin) => {
          await page.goto(origin + '/operations?tab=Claims');
          const panel = page.getByRole('region', { name: 'Schedule review' });
          await panel.getByRole('button', { name: /Verify Benefits sign-off/ }).click();
          const proof = panel.locator('.schedule-proof');
          await proof.getByText('Benefits sign-off could not be verified').waitFor();
          assert.deepEqual(await proof.locator('button').allTextContents(), ['Recheck sign-off']);
          await proof.getByRole('button').click();
          for (const width of [1440,320]) {
            await page.setViewportSize({width,height:900});
            await proof.getByText('Benefits sign-off could not be verified').waitFor();
            assert.ok(await proof.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if (process.env.PROVIDER_SHOTS)
              await panel.screenshot({path:process.env.PROVIDER_SHOTS+'provider-signoff-'+width+'.png'});
          }
        }, local, 'dist', { access: async () => pricing,
          schedule: e => e.workspaceKey === pricing.workspaceKey ? w : undefined });
      }
      const list = await w.payees(first, authorized);
      assert.deepEqual(list.find(r => r.form === '837I'), facilityReview);
      const held = list.find(r => r.task === task);
      assert.equal(held.reason, reason);
      assert.equal(held.paymentAllowed, false);
      for (const key of ['payee','mapping','enrollment','fundingRoute']) assert.ok(!(key in held));
      await assert.rejects(submit(first, {base: 3, step: 'prepare', revision: 'SYN-R3', start: '2026-01-01', end: '2099-01-01'}), failure);
      if (step !== 'held') await financeVisit(first, step);
    }
    // A restored record can retain a valid employee event and the original
    // fingerprint while the dated finding itself belongs to a different line.
    // Append a disposable pair without changing the original audit history.
    const originalTask = (await db.query(
      'SELECT evidence FROM local_schedule_tasks WHERE id=$1', [task],
    )).rows[0].evidence;
    async function appendFinding(source, revision, role, action, evidence) {
      const id = randomUUID();
      await db.query(
        `INSERT INTO local_schedule_tasks
         (id,receipt_id,ordinal,revision,policy_revision,policy_hash,fingerprint,evidence)
         SELECT $1,receipt_id,ordinal,$2,policy_revision,policy_hash,fingerprint,$3
         FROM local_schedule_tasks WHERE id=$4`,
        [id, revision, evidence, source],
      );
      const event = randomUUID();
      await db.query(
        `INSERT INTO audit_events (id,actor,action,entity,entity_id,employee_id,employee_role)
         VALUES ($1,$2,$3,'schedule_task',$4,$5,$2)`,
        [event, role.role, action, id, role.employeeId],
      );
      await db.query(
        'INSERT INTO local_schedule_reviews (event_id,task_id,outcome,confirmed) VALUES ($1,$2,$3,true)',
        [event, id, action],
      );
      return { id, event };
    }
    const prior = (await db.query(
      `SELECT t.id,t.evidence,t.revision FROM local_schedule_tasks t
       JOIN local_schedule_reviews r ON r.task_id=t.id WHERE r.event_id=$1`,
      [originalTask.providerEvent],
    )).rows[0];
    prior.evidence.participation.findings[1].line = '99';
    const changed = await appendFinding(prior.id, prior.revision + 2, benefits,
      'CONFIRM_PROVIDER', prior.evidence);
    const downstream = await appendFinding(task, prior.revision + 3, pricing,
      'CONFIRM_COMPARISON', { ...originalTask, providerEvent: changed.event });
    const altered = (await w.inbox(pricing, priced.find(r=>r.form==='837P').fingerprint))
      .rows.find(r => r.taskId === downstream.id);
    assert.equal(altered.reason, 'VERIFY_PROVIDER_HISTORY');
    // The queue can only detect this mismatch after re-reading the selected archive.
    const summary = (await rows(pricing)).find(r => r.taskId === downstream.id);
    assert.equal(summary.outcome, 'CONFIRM_COMPARISON');
    await withControlBrowser(root, receipts, async (page, origin) => {
      await page.goto(origin + '/operations?tab=Claims');
      const panel = page.getByRole('region', { name: 'Schedule review' });
      const filter = panel.getByLabel('Filter schedule work');
      await filter.selectOption('Recorded');
      const selectedTask = panel.locator('.schedule-row').filter({ hasText: downstream.id.slice(0, 8) });
      await selectedTask.click();
      const warning = panel.getByText('Benefits sign-off could not be verified');
      await warning.waitFor();
      assert.equal(await filter.inputValue(), '');
      assert.equal(await selectedTask.getAttribute('aria-expanded'), 'true');
      await selectedTask.getByText(/Operations review needed/).waitFor();
      assert.equal(await panel.getByLabel('Finding', { exact: true }).count(), 0);
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.PROVIDER_SHOTS) await panel.screenshot({
          path: process.env.PROVIDER_SHOTS + 'reclassified-' + width + '.png',
        });
      }
      await filter.selectOption('Recorded');
      assert.equal(await warning.count(), 0);
      await panel.getByText(/1 waiting · 1 recorded/).waitFor();
      assert.equal(await selectedTask.count(), 0);
      await filter.selectOption('Waiting');
      await selectedTask.click();
      await warning.waitFor();
      assert.equal(await filter.inputValue(), 'Waiting');
    }, local, 'dist', { access: async () => pricing,
      schedule: e => e.workspaceKey === pricing.workspaceKey ? w : undefined });

    assert.equal(altered.comparable, false);
    assert.ok(!altered.guidance && !altered.submittedCoding && !altered.confirmedRoster);
    await assert.rejects(w.process(assignments[0].id, 1), /UNVERIFIED_PROVIDER_REVIEW/);
    const held = await w.payees(first, authorized);
    assert.equal(held.length, 2);
    assert.equal(held.find(r => r.form === '837I').reason, facilityReason);
    const blocked = held.find(r => r.task === downstream.id);
    assert.equal(blocked.reason, 'Verify Benefits review');
    assert.equal(blocked.paymentAllowed, false);
    for (const key of ['payee', 'mapping', 'enrollment', 'fundingRoute']) assert.ok(!(key in blocked));
    await financeVisit(first, 'held');
    await assert.rejects(
      w.payees(first, authorized, {
        task: downstream.id, fingerprint, command: { ...command, step: 'prepare',
          base: 3, revision: 'SYN-R3', start: '2026-01-01', end: '2099-01-01' },
      }),
      /UNVERIFIED_PROVIDER_REVIEW/,
    );
    assert.equal((await db.query('SELECT count(*)::int AS n FROM local_payee_history')).rows[0].n, alternate ? 4 : 3);
    const { providerEvent, confirmedRoster, ...unlinked } = originalTask;
    const missingSignoff = await appendFinding(task, prior.revision + 4, pricing,
      'CONFIRM_COMPARISON', unlinked);
    const missing = (await rows(pricing)).find(r=>r.taskId===missingSignoff.id);
    assert.equal(missing.reason, 'VERIFY_PROVIDER_HISTORY');
    assert.equal(missing.comparable, false);
    assert.deepEqual(missing.lines, []);
    console.log(
      'Verified dated PB and HB roles, request, recheck, concurrent sign-off, audit and separate Pricing tasks.',
    );
  } finally {
    await Promise.all([runtime?.close(), schedules.close(), local.close(), receipts.close()]);
  }
});
