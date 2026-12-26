import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {schedule} from './schedule-task-fixtures.mjs';
import { createScheduleStore, createReceiptStore } from '@rez-claims/db';
import { planNote, planDecisionCsv } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox((lab) =>
  stage(lab, 3, async ({ store, ids, worker, rows: [professional] }) => {
    const receipts = createReceiptStore(lab.url);
    const claims = await Promise.all(
      ids.map(async (id) =>
        (await store.list(undefined, id))[0].claims.find((c) => c.scenario === 'zero-pay'),
      ),
    );
    const [claim, second, conflict] = claims;
    const group = 'SYN-A',
      plan = 'SYN-P',
      start = '2026-01-01',
      end = '2026-12-31';
    assert.equal((await store.planFinding(claim.id, 'reviewer')).status, 'Missing enrollment');
    await store.operate({
      action: 'register_employer',
      revision: 0,
      group,
      issuer: 'SYN-I',
      roster: 'SYN-R',
    });
    await store.operate({
      action: 'add_route',
      revision: 1,
      group,
      plan,
      start,
      end,
      system: 'SYN-X',
      location: 'SYN-N',
      schedule: 'SYN-V1',
      contract: 'SYN-C',
      funding: 'SYN-F',
      comparison: { network: 'SYN-N', confirmed: true, forms: 'PB' },
    });
    await store.operate({
      action: 'add_coverage',
      revision: 2,
      group,
      plan,
      start,
      end,
      eligibilityId: 'SYN-M',
      individual: 'SYN-I',
      personId: claim.personId,
    });
    const reference = { plan, start, end, kind: 'BUNDLE', section: 'B5', version: 'A' };
    for (const c of claims) {
      for (const step of ['REQUEST', 'DRAFT', 'VERIFY']) {
        if (c !== second && step === 'VERIFY') break;
        await store.command(
          {
            action: 'review_update',
            operation: step === 'REQUEST' ? 'ASSIGN' : 'NOTE',
            id: c.id,
            version: c.version++,
            owner: 'REVIEWER',
            note: planNote(step),
            planCheck: { step, confirmed: true, ...(step === 'DRAFT' && { reference: c===conflict ? {...reference, section:'B6'} : reference, written:{authority:'SYN-PLAN',source:'SYN-TERM',received:'2026-04-11'} }) },
          },
          'reviewer',
        );
      }
    }
    assert.equal((await store.planFinding(claim.id, 'reviewer')).status, 'Missing version');
    try {
      await withControlBrowser(
        lab.root,
        receipts,
        async (page, origin) => {
          page.setDefaultTimeout(9000);
          const button = (name) => page.getByRole('button', { name, exact: true });
          const open = async (i) => page.goto(origin + '/runs?batch=' + ids[i] + '&claim=' + claims[i].id);
          await open(1);
          const shared = page.getByRole('region',{name:'Shared rule request'});
          const consent = shared.getByRole('checkbox');
          const create = button('Create plan change request');
          await create.waitFor();
          assert.ok(await create.isDisabled());
          await consent.check();
          assert.ok(await create.isEnabled());
          await consent.uncheck();
          assert.ok(await create.isDisabled());
          assert.equal((await store.planLibrary()).events.length,0);

          await open(0);
          const verify = {
            action: 'review_update', operation: 'NOTE', id: claim.id, version: claim.version,
            owner: 'REVIEWER', note: planNote('VERIFY'),
          };
          for (const submitRule of [{ group: 'SYN-OTHER', base: 0 }, { group, base: 1 }, { group, base: 0, target: randomUUID() }]) {
            await assert.rejects(store.command({ ...verify,
              planCheck: { step: 'VERIFY', confirmed: true, submitRule },
            }, 'reviewer'), /STALE/);
            assert.equal((await store.planFinding(claim.id, 'reviewer')).revision, claim.version);
            assert.equal((await store.planLibrary()).events.length, 0);
          }
          const panel = page.getByRole('region', { name: 'Plan rule review' });
          await panel.getByLabel('Verification outcome').selectOption('SUBMIT');
          const submit = button('Verify and submit rule');
          assert.ok(await submit.isDisabled());
          await panel.getByRole('checkbox').check();
          if (process.env.PLAN_SHOTS) await panel.screenshot({ path: process.env.PLAN_SHOTS + 'shared.png' });
          await submit.click();
          claim.version++;
          await page.getByText(/Pending approval.*Independent Admin/).waitFor();
          await page.getByText('View linked request').waitFor();
          const [proposal] = (await store.planLibrary()).events;
          assert.equal(proposal.action, 'propose');
          assert.equal(proposal.written.source,'SYN-TERM');
          assert.equal(proposal.claim, claim.id);
          assert.equal(proposal.revision, claim.version);
          assert.deepEqual(proposal.line.reference, reference);
          // A pending change for the same service can still describe a different provision.
          const finding = await store.planFinding(conflict.id, 'reviewer');
          assert.deepEqual(finding.pending, { version:1, reference, matches:false });
          assert.equal(finding.candidate, undefined);
          assert.equal(finding.draftBase, undefined);
          assert.equal((await store.planFinding(conflict.id, 'benefits')).pending, undefined);
          await assert.rejects(store.command({ ...verify, id:conflict.id, version:conflict.version,
            planCheck:{step:'VERIFY', confirmed:true, submitRule:{group, base:1, target:proposal.id}},
          },'reviewer'), /STALE/);
          assert.equal((await store.planFinding(conflict.id,'reviewer')).revision, conflict.version);
          for (const width of [320,768,1440]) {
            await page.setViewportSize({width,height:900});
            await open(2);
            if(width!==1440) await button('Claim actions').click();
            await panel.getByText(/Pending rule differs/).waitFor();
            await panel.getByText(/Section B6/).first().waitFor();
            await panel.locator('.pending-provision').getByText(/Claim B6 · Pending B5/).waitFor();
            assert.equal(await panel.locator('option[value=SUBMIT]').count(),0);
            assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS) await panel.screenshot({path:process.env.PLAN_SHOTS+'pending-'+width+'.png'});
          }
          await panel.getByLabel('Verification outcome').selectOption('VERIFY');
          await panel.getByRole('checkbox').check();
          await button('Use rule for this claim').click();
          await page.getByText('Plan reference verified',{exact:true}).waitFor();
          conflict.version++;
          const retained=await store.planFinding(conflict.id,'reviewer');
          assert.equal(retained.revision,conflict.version);
          assert.equal(retained.canLink,false);
          await assert.rejects(store.planChange({action:'link',group,base:1,confirmed:true,claim:conflict.id,
            revision:conflict.version,target:proposal.id},'reviewer'),/STALE/);
          assert.equal((await store.planLibrary()).events.length,1);
          const linkedFinding=await store.planFinding(second.id,'reviewer');
          assert.deepEqual(linkedFinding.pending,{version:1,reference,matches:true});
          assert.equal(linkedFinding.candidate,proposal.id);
          const link = {
            action: 'link', group, base:1, confirmed:true,
            claim: second.id,
            target: proposal.id,
            revision: second.version,
          };
          assert.equal(linkedFinding.linkBase,1);
          assert.equal(proposal.confirmed_base,0);
          for(const override of [{confirmed:false},{confirmed:undefined},{base:undefined},{group:undefined}])
            await assert.rejects(store.planChange({...link,...override},'reviewer'),{name:'ZodError'});
          for(const override of [{base:0},{group:'SYN-DIFFERENT'},{revision:0},{target:undefined}])
            await assert.rejects(store.planChange({...link,...override},'reviewer'),/STALE/);
          assert.equal((await store.planLibrary()).events.length,1);
          await assert.rejects(store.planChange(link, 'finance'));
          const firstPreview = await store.planImpact(proposal.id, 'sandbox');
          const damagedReply = async (check) => {
            const {rows:[saved]} = await lab.db.query(
              "SELECT id,review_digest FROM audit_events WHERE entity_id=$1 AND action='PLAN_EVIDENCE_VERIFY'",
              [conflict.id]);
            await lab.db.query('ALTER TABLE audit_events DISABLE TRIGGER preserve_review_link, DISABLE TRIGGER preserve_plan_event');
            try {
              await lab.db.query("UPDATE audit_events SET review_digest=repeat('0',64) WHERE id=$1",[saved.id]);
              await check();
            } finally {
              await lab.db.query('UPDATE audit_events SET review_digest=$2 WHERE id=$1',[saved.id,saved.review_digest]);
              await lab.db.query('ALTER TABLE audit_events ENABLE TRIGGER preserve_review_link, ENABLE TRIGGER preserve_plan_event');
            }
          };
          await damagedReply(async () => {
            const preview = await store.planImpact(proposal.id, 'sandbox');
            const affected = preview.rows.find(row=>row.claim===conflict.id);
            assert.equal(affected.status,'unresolved');
            assert.doesNotMatch(affected.comparison.nextCheck,/Section B6/);
            assert.match(affected.comparison.nextCheck,/Admin/);
            assert.equal(affected.comparison.afterCents,null);
            assert.deepEqual(preview.rows.filter(r=>r.claim!==conflict.id),firstPreview.rows.filter(r=>r.claim!==conflict.id));
            assert.notEqual(preview.digest,firstPreview.digest);
            await assert.rejects(store.planChange({action:'publish',confirmed:true,target:proposal.id,
              digest:firstPreview.digest},'sandbox'),/STALE/);
          });
          assert.deepEqual(await store.planImpact(proposal.id,'sandbox'),firstPreview);
          const different = firstPreview.rows.find(row=>row.claim===conflict.id);
          assert.equal(different.linked,false);
          assert.equal(different.reason,'Verified claim provision differs from the proposal');
          assert.match(different.comparison.nextCheck,/Benefits.*Section B6/);
          assert.equal(different.comparison.afterCents,0);
          assert.equal(firstPreview.rows.filter((r) => !r.linked && r.status === 'held').length, 2);
          await assert.rejects(store.planImpact(proposal.id, 'finance'), /FORBIDDEN/);
          // A wrong registry link cannot supply another person's plan or payable.
          for (const entry of [claim,second]) {
            try {
              await lab.db.query('UPDATE local_claims SET person_id=$1 WHERE id=$2',[professional.personId,entry.id]);
              const blocked = await store.planImpact(proposal.id,'sandbox');
              const affected = blocked.rows.find(r=>r.claim===entry.id);
              assert.equal(affected.status,'unresolved');
              assert.equal(affected.reason,'Patient link needs verification');
              assert.equal(affected.payableCents,null);
              assert.equal(affected.enrollment,undefined);
              assert.equal(affected.comparison.afterCents,null);
              assert.equal(blocked.conflicts.length>0,entry===claim);
              await assert.rejects(store.planFinding(entry.id,'reviewer'),/STALE/);
              await assert.rejects(store.planChange({action:'publish',confirmed:true,target:proposal.id,
                digest:firstPreview.digest},'sandbox'),/STALE/);
            } finally {
              await lab.db.query('UPDATE local_claims SET person_id=$1 WHERE id=$2',[entry.personId,entry.id]);
            }
          }
          // An inconsistent adjustment cannot be treated as a verified zero or enter a recheck.
          for(const id of [claim.id,second.id]){
            const {review}=(await lab.db.query('SELECT review FROM local_claims WHERE id=$1',[id])).rows[0];
            assert.equal(firstPreview.rows.find(r=>r.claim===id).payableCents,0);
            try{
              await lab.db.query("UPDATE local_claims SET review=jsonb_set(review,'{lines,0,adjustment}','1') WHERE id=$1",[id]);
              const blocked=await store.planImpact(proposal.id,'sandbox');
              const affected=blocked.rows.find(r=>r.claim===id);
              assert.equal(affected.status,'unresolved');
              assert.equal(affected.payableCents,null);
              assert.equal(affected.comparison.afterCents,null);
              assert.match(affected.comparison.nextCheck,/adjustment/);
              assert.equal(blocked.conflicts.length>0,id===claim.id);
              await assert.rejects(store.planChange({action:'publish',confirmed:true,target:proposal.id,
                digest:firstPreview.digest},'sandbox'),/STALE/);
            }finally{
              await lab.db.query('UPDATE local_claims SET review=$1 WHERE id=$2',[review,id]);
            }
          }
          assert.equal((await store.planImpact(proposal.id,'sandbox')).digest,firstPreview.digest);
          const join = button('Link existing change request');
          for(const width of [320,768,1440]) {
            await page.setViewportSize({width,height:900});
            await open(1);
            if(width!==1440) await button('Claim actions').click();
            await page.getByText(/Matching change request/).waitFor();
            await join.waitFor();
            assert.ok(await join.isDisabled());
            await consent.check();
            assert.ok(await join.isEnabled());
            assert.ok(await shared.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS) await shared.screenshot({path:process.env.PLAN_SHOTS+'join-'+width+'.png'});
          }
          await join.click();
          await page.getByText('View linked request').click();
          await page.getByText('Linked claims · 2').waitFor();
          await assert.rejects(
            store.planChange(
              { action: 'publish', confirmed: true, target: proposal.id, digest: firstPreview.digest },
              'sandbox',
            ),
            /STALE/,
          );
          const fingerprint = async (tables) => {
            const hashes = [];
            for (const table of tables) {
              const { rows } = await lab.db.query(
                'SELECT md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text), $$empty$$)) AS digest FROM ' +
                  table +
                  ' t',
              );
              hashes.push(rows[0].digest);
            }
            return hashes;
          };
          const financial = [
            'local_claims',
            'local_batches',
            'local_ledger_entries',
            'local_documents',
            'local_bank_dispatch',
            'local_events',
          ];
          const all = [...financial, 'audit_events', 'local_plan_events', 'local_plan_rechecks'];
          const baseline = await fingerprint(all);
          const before = await store.planLibrary();
          assert.equal(await button('Publish for comparison').count(), 0);
          await button('Preview impact').click();
          const preview = page.getByRole('region', { name: 'Impact preview' });
          await preview.getByText('Linked 2', { exact: true }).waitFor();
          await preview.getByText('Written sources · 2').click();
          assert.equal(await preview.getByText(/Reference SYN-TERM/).count(),2);
          await preview.getByText('Held for review · 3').click();
          await preview.getByText(new RegExp('Claim ' + claim.id.slice(0, 8) + ' · Linked ·')).waitFor();
          const mismatchLine=preview.locator('.impact-line').filter({hasText:'Verified claim provision differs'});
          await mismatchLine.getByText(/Benefits.*Section B6/).waitFor();
          assert.equal(await preview.getByText('Before $0.00',{exact:true}).count(),3);
          assert.equal(await preview.getByText('After comparison $0.00',{exact:true}).count(),3);
          const { digest } = await store.planImpact(proposal.id, 'sandbox');
          const publish = { action: 'publish', target: proposal.id, confirmed: true, digest };
          await assert.rejects(store.planChange(publish, 'benefits'));
          const publishButton = button('Publish for comparison');
          assert.ok(await publishButton.isDisabled());
          for (const width of [1440, 320]) {
            await page.setViewportSize({ width, height: 850 });
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
            if (process.env.PLAN_SHOTS) await mismatchLine.screenshot({path:process.env.PLAN_SHOTS+'difference-'+width+'.png'});
            if (process.env.PLAN_SHOTS) await preview.locator('.impact-amounts').first().locator('..').screenshot({path: process.env.PLAN_SHOTS+'amounts-'+width+'.png'});
            if (process.env.PLAN_MANAGER_SHOTS)
              await page
                .getByRole('region', { name: 'Plan manager' })
                .screenshot({ path: process.env.PLAN_MANAGER_SHOTS + width + '.png' });
          }
          await page.getByLabel(/I checked the source, effective dates/).check();
          assert.ok(await publishButton.isEnabled());
          await button('Refresh preview').click();
          await page.getByLabel(/I checked the source, effective dates/).waitFor();
          assert.ok(await publishButton.isDisabled());
          assert.ok(await button('Reject proposal').isDisabled());
          assert.deepEqual(await store.planLibrary(), before);
          await page.getByLabel(/I checked the source, effective dates/).check();
          assert.deepEqual(await fingerprint(all), baseline);
          await publishButton.click();
          await page.getByText(/Decision recorded/).waitFor();
          await button('View reviewed impact').click();
          await page
            .getByRole('region', { name: 'Reviewed impact' })
            .getByText('Held claim rechecks · 3')
            .waitFor();
          const [download] = await Promise.all([
            page.waitForEvent('download'),
            button('Export plan review').click(),
          ]);
          const report = await readFile(await download.path(), 'utf8');
          assert.match(report,/Verified claim provision differs.*Benefits.*Section B6/);
          assert.ok(report.includes('after_comparison_cents') && report.includes('next_check'));
          assert.ok(report.includes(digest) && report.includes('unsigned sandbox'));
          assert.equal(report.trim().split('\r\n').length, 4);
          await button('Close history').click();
          const decision = (await store.planLibrary()).events.find((e) => e.action === 'publish');
          const recorded = await store.planDecision(decision.id, 'sandbox');
          assert.equal(recorded.impact.digest, digest);
          assert.equal(recorded.rechecks.length, 3);
          assert.equal(new Set(recorded.rechecks.map((r) => r.claim)).size, 3);
          await assert.rejects(store.planDecision(decision.id, 'reviewer'), /FORBIDDEN/);
          await assert.rejects(store.planChange(publish, 'sandbox'));
          assert.deepEqual(await fingerprint(financial), baseline.slice(0, financial.length));
          for (const c of claims) {
            const result = await store.planFinding(c.id, 'reviewer');
            assert.equal(result.status, 'Matched');
            assert.equal(result.version, 1);
            assert.equal(result.revision, c.version);
          }
          await page.setViewportSize({ width: 1440, height: 900 });
          await open(0);
          await page.getByText(/Plan lookup · Matched/).waitFor();
          const routeCard = page.locator('.plan-route:visible').first();
          await routeCard.getByText(/Missing schedule/).waitFor();
          for(const width of [1440,320]){
            await page.setViewportSize({width,height:900});
            if(width===320){
              const launch=button('Claim actions');
              await launch.click();
              await routeCard.waitFor();
            }
            assert.ok(await routeCard.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS)await routeCard.locator('..').screenshot({path:process.env.PLAN_SHOTS+'routing-'+width+'.png'});
          }
          await page.setViewportSize({width:1440,height:900});
          const next = {
            action: 'propose', confirmed:true,
            written:{authority:'SYN-PLAN',source:'SYN-AMEND',received:'2026-01-01'},
            base: 1,
            line: { ...proposal.line, reference: { ...reference, version: 'B' } },
          };
          await assert.rejects(
            store.planChange(
              { ...next, line: { ...next.line, reference: { ...reference, start: '2026-03-01' } } },
              'benefits',
            ),
            /OVERLAP/,
          );
          await assert.rejects(store.planChange({...next,confirmed:false},'benefits'));
          await assert.rejects(store.planChange({...next,written:{...next.written,received:'2099-01-01'}},'benefits'));
          const draft = await store.planChange(next, 'benefits');
          const impact = await store.planImpact(draft.id, 'sandbox');
          await store.planChange(
            { action: 'reject', confirmed: true, target: draft.id, digest: impact.digest },
            'sandbox',
          );
          assert.equal((await store.planFinding(claim.id, 'reviewer')).version, 1);
          await assert.rejects(
            lab.db.query('DELETE FROM local_plan_events WHERE id=$1', [proposal.id]),
            /immutable/,
          );
          // A different, explicitly authorized employee must review an attributed amendment.
          const author = { employeeId: randomUUID(), role: 'benefits' };
          const approver = { employeeId: randomUUID(), role: 'admin' };
          const amendment = await store.planChange({ ...next, base: 2 }, 'benefits', author);
          const proposed = await store.planImpact(amendment.id, 'admin', approver);
          assert.equal(proposed.decisionAccess,'eligible');
          assert.equal((await store.planImpact(amendment.id,'admin',{...author,role:'admin'})).decisionAccess,'contributor');
          const beforeReadOnly=await fingerprint(all);
          await page.goto(origin+'/operations?tab=Benefits&section=requests&request='+amendment.id);
          await button('Preview impact').click();
          await preview.getByText('Read-only comparison').waitFor();
          await preview.getByText(/different approval modes/).waitFor();
          assert.equal(await preview.locator('input,select').count(),0);
          for(const label of ['Publish for comparison','Request changes','Reject proposal'])
            assert.equal(await button(label).count(),0);
          for(const width of [320,1440]) {
            await page.setViewportSize({width,height:900});
            assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS) await preview.screenshot({path:process.env.PLAN_SHOTS+'readonly-'+width+'.png'});
          }
          await button('Close preview').click();
          assert.deepEqual(await fingerprint(all),beforeReadOnly);
          const approve = {
            action: 'publish',
            target: amendment.id,
            confirmed: true,
            digest: proposed.digest,
          };
          await assert.rejects(store.planChange(approve, 'sandbox'), /FORBIDDEN/);
          await assert.rejects(store.planChange(approve, 'admin', { ...author, role: 'admin' }), /FORBIDDEN/);
          const concurrent = await Promise.allSettled([
            store.planChange(approve, 'admin', approver),
            store.planChange(approve, 'admin', approver),
          ]);
          assert.equal(concurrent.filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal((await store.planFinding(claim.id, 'reviewer')).version, 3);
          const rollback = await store.planChange(
            { ...next, base: 3, line: proposal.line },
            'benefits',
            author,
          );
          const rollbackImpact = await store.planImpact(rollback.id, 'admin', approver);
          assert.ok(rollbackImpact.rows.every((row) => row.currentVersion === 3));
          await store.planChange(
            { ...approve, target: rollback.id, digest: rollbackImpact.digest },
            'admin',
            approver,
          );
          const restored = await store.planFinding(claim.id, 'reviewer');
          assert.equal(restored.version, 4);
          assert.equal(restored.linkedVersion, 1);
          assert.equal(restored.linkedStatus, 'Historical comparison');
          assert.notEqual(restored.linked, restored.request);
          await page.goto(origin + '/operations?tab=Benefits&section=plans');
          await page.getByText(/SYN-A · SYN-P · .* versions/).click();
          const form = page.locator('details').filter({has:page.getByText('Propose a rule version')}).last();
          await form.locator('summary').click();
          await form.locator('select').selectOption({index:1});
          for (const [label,value] of Object.entries({
            'Service code':'VISIT','Document section':'SYN-B','Source version':'SYN-C',
            'Effective from':start,Through:end,'Responding authority':'SYN-A',
            'Response reference':'SYN-B','Received on':'2026-04-11'
          })) await form.getByLabel(label).fill(value);
          const confirm = form.getByRole('checkbox');
          await confirm.check();
          assert.ok(await form.getByRole('button').isEnabled());
          await form.getByLabel('Response reference').fill('SYN-C');
          assert.equal(await confirm.isChecked(),false);
          assert.ok(await form.getByRole('button').isDisabled());
          for(const width of [1280,320]){
            await page.setViewportSize({width,height:920});
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
            const box = await confirm.boundingBox();
            const caption = await form.getByText('I verified this shared proposal against the written response.').boundingBox();
            assert.ok(caption.x >= box.x + box.width && Math.abs(caption.y-box.y)<5);
            if(process.env.PLAN_SHOTS)await form.screenshot({path:process.env.PLAN_SHOTS+'draft-'+width+'.png'});
          }
          const returned = await store.planChange({...next,base:4},'benefits');
          const frozen = await store.planImpact(returned.id,'sandbox');
          const request = {action:'reject',target:returned.id,confirmed:true,digest:frozen.digest,correction:'DATES'};
          await assert.rejects(store.planChange(request,'benefits'), /FORBIDDEN/);
          await assert.rejects(store.planChange({...request,digest:'0'.repeat(64)},'sandbox'), /STALE/);
          await assert.rejects(store.planChange({...request,action:'publish'},'sandbox'));
          await page.goto(origin+'/operations?tab=Benefits&section=requests&request='+returned.id);
          await button('Preview impact').click();
          const attest = page.getByLabel(/I checked the source, effective dates/);
          await attest.check();
          const correction = page.getByLabel('Return for correction');
          await correction.selectOption('DATES');
          assert.ok(await button('Request changes').isDisabled());
          assert.equal(await button('Publish for comparison').count(),0);
          await attest.check();
          for (const width of [320,1440]) {
            await page.setViewportSize({width,height:900});
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
            if(process.env.PLAN_SHOTS) await preview.screenshot({path:process.env.PLAN_SHOTS+'correct-'+width+'.png'});
          }
          await button('Request changes').click();
          await page.getByText(/Decision recorded/).waitFor();
          await page.getByText(/Changes requested · Correct the effective dates/).first().waitFor();
          const changed = (await store.planLibrary()).events.find(e=>e.request===returned.id && e.correction);
          const review = await store.planDecision(changed.id,'sandbox');
          assert.equal(review.impact.digest,frozen.digest);
          assert.equal(review.decision.correction,'DATES');
          assert.equal(review.rechecks.length,0);
          await assert.rejects(store.planChange(request,'sandbox'),/STALE/);
          assert.equal((await store.planFinding(claim.id,'reviewer')).version,4);
          await assert.rejects(store.planChange({...next,base:5},'benefits'),/UNCHANGED/);
          await page.goto(origin+'/operations?tab=Benefits&section=requests');
          await page.getByText('Prepare corrected version').click();
          const fix = page.locator('.zero-decision[open]');
          assert.equal(await fix.getByLabel('Service code').inputValue(),'ZERO');
          await fix.getByLabel('Responding authority').fill('SYN-PLAN');
          await fix.getByLabel('Response reference').fill('SYN-FIX');
          await fix.getByLabel('Received on').fill('2026-04-12');
          await fix.getByRole('checkbox').check();
          for (const width of [320,1440]) {
            await page.setViewportSize({width,height:900});
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
            if(process.env.PLAN_SHOTS) await fix.screenshot({path:process.env.PLAN_SHOTS+'returned-'+width+'.png'});
          }
          await fix.getByRole('button').click();
          await page.getByText(/ZERO · v6 · Pending review/).waitFor();
          assert.equal(await page.getByText('Prepare corrected version').count(),0);
          const heldRows=await store.planReassessments('reviewer');
          assert.equal(heldRows.length,3);
          assert.match(heldRows.find(r=>r.claim===conflict.id).nextCheck,/Benefits.*Section B6/);
          const priorChecks=(await store.planHistory(conflict.id,'reviewer')).comparisons;
          assert.equal(priorChecks.length,3);
          assert.equal(priorChecks[2].nextCheck,different.comparison.nextCheck);
          assert.ok(priorChecks.every(r=>!r.linked && r.recordedCents===0));
          assert.ok(heldRows.every(r=>r.version===4 && r.previous.version==='B' && r.current.version==='A'));
          assert.deepEqual(await store.planReassessments('benefits'),[]);
          await assert.rejects(store.planReassessments('finance'),/FORBIDDEN/);
          await page.goto(origin+'/operations?tab=Benefits&section=rechecks');
          const rechecks = page.getByRole('region',{name:'Held claim comparisons'});
          await rechecks.getByText(/Current v4/).first().waitFor();
          assert.equal(await rechecks.getByRole('link').count(),3);
          const heldDifference = rechecks.locator('article').filter({hasText:/Benefits.*Section B6/});
          assert.equal(await heldDifference.count(),1);
          for(const width of [320,1440]){
            await page.setViewportSize({width,height:900});
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
            if(process.env.PLAN_SHOTS) await heldDifference.screenshot({path:process.env.PLAN_SHOTS+'held-'+width+'.png'});
          }
          await rechecks.getByRole('link').first().click();
          await page.waitForURL(/runs.*claim=/);
          const history=await store.planHistory(claim.id,'reviewer');
          assert.deepEqual(history.comparisons.map(r=>r.version),[4,3,1]);
          assert.deepEqual(history.comparisons.map(r=>r.reference.version),['A','B','A']);
          assert.equal(history.comparisons[2].digest,recorded.impact.digest);
          assert.equal(history.verified[0].written.source,'SYN-TERM');
          assert.deepEqual(history.comparisons.map(r=>r.priorVersion),[3,1,undefined]);
          assert.deepEqual(history.comparisons.map(r=>r.proposalSource?.source),['SYN-AMEND','SYN-AMEND','SYN-TERM']);
          assert.ok(history.comparisons.every(r=>r.recordedCents===0));
          await assert.rejects(store.planHistory(claim.id,'finance'),/FORBIDDEN/);
          for(const width of [1440,320]){
            await page.setViewportSize({width,height:900});
            await open(0);
            if(width===320) await button('Claim actions').click();
            const currentLink = page.getByRole('link', {name:'View current comparison v4'});
            await currentLink.waitFor();
            assert.equal(new URL(await currentLink.getAttribute('href'),origin).searchParams.get('request'),restored.request);
            assert.equal(await page.getByRole('link',{name:'View linked request'}).count(),0);
            const card = page.locator('.plan-shadow:visible').first();
            await card.getByText(/original link to v1/).waitFor();
            assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            if(process.env.PLAN_SHOTS) await card.screenshot({path:process.env.PLAN_SHOTS+'current-'+width+'.png'});
            await currentLink.click();
            await page.getByText(/ZERO · v4 · Published for comparison/).waitFor();
            await open(0);
            if(width===320) await button('Claim actions').click();
            const past=page.locator('.plan-history:visible').first();
            await past.getByText('Claim plan history',{exact:true}).click();
            const requests = past.getByText(/Request history ·/);
            await requests.click();
            const entries = past.locator('.plan-correspondence');
            await entries.getByText('Written response requested').waitFor();
            await entries.getByText('Reference verified').waitFor();
            assert.ok(await entries.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS)await entries.screenshot({path:process.env.PLAN_SHOTS+'requests-'+width+'.png'});
            await requests.click();
            await past.getByText('View decision v4').waitFor();
            await past.getByText(/^At publication ·/).waitFor();
            await past.getByText(/^Before v3/).waitFor();
            await past.getByText('Enrollment at review · '+group+' · '+start+' to '+end).waitFor();
            await past.getByText(/^Proposal source .*SYN-AMEND/).waitFor();
            const comparison = past.locator('.history-list > div').filter({hasText:'Enrollment at review'});
            assert.ok(await comparison.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            assert.ok(await comparison.locator('time').count()>=3);
            assert.ok(await comparison.locator('time').evaluateAll(els=>els.every(el=>el.getClientRects().length===1)));
            if(process.env.PLAN_SHOTS) await comparison.screenshot({path:process.env.PLAN_SHOTS+'restore-'+width+'.png'});
            assert.equal(await past.locator('option').count(),3);
            await past.getByLabel('Compared version').selectOption({index:2});
            await past.getByText('View decision v1').waitFor();
            await past.getByText(/^Proposal source .*SYN-TERM/).waitFor();
            assert.equal(await past.getByText(/^Before v/).count(),0);
            assert.ok(await past.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            await past.getByLabel('Compared version').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
            if(process.env.PLAN_SHOTS)await page.screenshot({path:process.env.PLAN_SHOTS+'past-'+width+'.png'});
            await past.getByText('View decision v1').click();
            await page.getByText(/ZERO · v1 · Published for comparison/).waitFor();
          }
          const checkRoute=async()=> (await store.planFinding(claim.id,'reviewer')).routing;
          assert.equal((await checkRoute()).schedule,'SYN-V1');
          const schedules=createScheduleStore(lab.url,'synthetic-fixtures');
          try{
            const sid=await schedules.importProposal({...schedule,version:'SYN-V1',status:'PROPOSED',signedBy:null});
            assert.equal((await checkRoute()).status,'Unsigned schedule');
            await lab.db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1",[sid]);
            assert.equal((await checkRoute()).status,'Signed schedule');
            await lab.db.query("UPDATE fee_schedules SET effective_through='2026-01-02' WHERE id=$1",[sid]);
            assert.equal((await checkRoute()).status,'Outside effective dates');
            assert.equal((await checkRoute()).effectiveThrough,'2026-01-02');
            await store.operate({action:'add_route',revision:3,group,plan,start,end,system:'SYN-Y',location:'SYN-N',schedule:'SYN-V2',contract:'SYN-C',funding:'SYN-F'});
            assert.deepEqual(await checkRoute(), {
              status: 'Competing routes',
              candidates: [
                { system: 'SYN-X', location: 'SYN-N', schedule: 'SYN-V1', start, end },
                { system: 'SYN-Y', location: 'SYN-N', schedule: 'SYN-V2', start, end },
              ],
            });
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({width, height:900});
              await open(0);
              const launch = button('Claim actions');
              await page.locator('.local-launch').first().waitFor({state:'attached'});
              if (await launch.isVisible()) await launch.click();
              await routeCard.getByText('Compare 2 routes').click();
              await routeCard.getByText('Schedule · SYN-V1').waitFor();
              await routeCard.getByText('Schedule · SYN-V2').waitFor();
              assert.equal(await routeCard.getByText(start+' through '+end).count(), 2);
              assert.doesNotMatch(await routeCard.innerText(), /SYN-F|SYN-C/);
              assert.ok(await routeCard.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
              if(process.env.PLAN_SHOTS) await routeCard.screenshot({
                path: process.env.PLAN_SHOTS+'competing-'+width+'.png',
              });
            }
            await page.setViewportSize({width:1440,height:900});
          }finally{await schedules.close();}
          assert.deepEqual(restored.reference, reference);
          assert.deepEqual(await store.planDecision(decision.id, 'sandbox'), recorded);
          assert.deepEqual(await fingerprint(financial), baseline.slice(0, financial.length));
          assert.equal(
            (await lab.db.query('SELECT count(*)::int AS n FROM local_plan_rechecks')).rows[0].n,
            9,
          );
          // Exercise the normal simulated settlement, 835 and bank return services.
          await store.operate({action:'add_coverage',revision:4,group,plan,start,end,
            eligibilityId:'SYN-PB',individual:'SYN-PB',personId:professional.personId});
          const paidClaim = async () => (await store.list(undefined, ids[0]))[0].claims.find(c=>c.id===professional.id);
          const move = async (action, args={}) => store.command({
            action,id:professional.id,version:(await paidClaim()).version,...args,
          });
          for (const action of ['approve','reserve','initiate']) await move(action);
          await move('settle',{bankReference:randomUUID(),confirmedCents:professional.review.total});
          await worker.tick();
          await move('acknowledge',{documentId:(await paidClaim()).documents.find(d=>d.kind==='835').id,response:'999_ACCEPTED'});
          await move('reconcile');
          const visit = await store.planChange({...next, base:0, line:{...next.line,service:'VISIT'}},'benefits');
          const prior = await store.planImpact(visit.id,'sandbox');
          const paidLine = prior.rows.find(r=>r.claim===professional.id);
          assert.equal(paidLine.status,'historical');
          assert.equal(paidLine.comparison.financial.returned,false);
          await store.operate({action:'return_payment',id:professional.id,version:(await paidClaim()).version,reference:randomUUID()});
          const afterReturn = await fingerprint(all);
          const approveVisit = {action:'publish',confirmed:true,target:visit.id,digest:prior.digest};
          await assert.rejects(store.planChange(approveVisit,'sandbox'),/STALE/);
          const revised = await store.planImpact(visit.id,'sandbox');
          const line = revised.rows.find(r=>r.claim===professional.id);
          assert.equal(line.status,'historical');
          assert.equal(line.comparison.payment,'RECONCILED');
          assert.deepEqual(line.comparison.financial,{claim:'APPROVED',remit:'ACKNOWLEDGED',returned:true});
          await page.goto(origin+'/operations?tab=Benefits&section=requests&request='+visit.id);
          await button('Preview impact').click();
          await preview.getByText('Bank returns 1',{exact:true}).waitFor();
          await preview.getByText('835 acknowledged 1',{exact:true}).waitFor();
          await preview.getByText('Settled or reconciled 0',{exact:true}).waitFor();
          await preview.getByText(/Separate historical review/).click();
          const historical = preview.locator('.impact-line').filter({hasText:'Bank return recorded'});
          await historical.getByText(/Original payment · Reconciled · 835 · Acknowledged/).waitFor();
          for(const width of [1440,320]){
            await page.setViewportSize({width,height:900});
            assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS)await historical.screenshot({path:process.env.PLAN_SHOTS+'returned-payment-'+width+'.png'});
          }
          assert.deepEqual(await fingerprint(all),afterReturn);
          const visitDecision = await store.planChange({...approveVisit,digest:revised.digest},'sandbox');
          const savedVisit = await store.planDecision(visitDecision.id,'sandbox');
          assert.ok(!savedVisit.rechecks.some(r=>r.claim===professional.id));
          assert.match(planDecisionCsv(savedVisit),/"ACKNOWLEDGED","true"/);
          assert.deepEqual(await fingerprint(financial),afterReturn.slice(0,financial.length));
          const visitHolds = revised.rows.filter(r=>r.status==='held').map(r=>r.claim).sort();
          assert.equal(visitHolds.length,3);
          const zeroRechecks = async () => {
            const queue = await store.planReassessments('reviewer');
            assert.deepEqual(queue.filter(r=>r.service==='VISIT').map(r=>r.claim).sort(),visitHolds);
            assert.ok(queue.every(r=>r.service==='VISIT'||r.service==='ZERO'));
            return queue.filter(r=>r.service==='ZERO');
          };
          await damagedReply(async () => {
            const current = await zeroRechecks();
            assert.equal(current.length,2);
            assert.ok(!current.some(r=>r.claim===conflict.id));
          });
          const decisionSnapshot = (await lab.db.query(
            "SELECT id,impact_snapshot FROM local_plan_events WHERE request=$1 AND action='publish'",[restored.request])).rows[0];
          await lab.db.query('ALTER TABLE local_plan_events DISABLE TRIGGER preserve_plan_history');
          try {
            await lab.db.query(
              `UPDATE local_plan_events SET impact_snapshot=jsonb_set(impact_snapshot,'{line,reference,section}','"OTHER"')
                WHERE id=$1`,[decisionSnapshot.id]);
            await assert.rejects(store.planDecision(decisionSnapshot.id,'sandbox'));
            await assert.rejects(store.planHistory(claim.id,'reviewer'),/STALE/);
            assert.equal((await zeroRechecks()).length,0);
          } finally {
            await lab.db.query('UPDATE local_plan_events SET impact_snapshot=$1 WHERE id=$2',
              [decisionSnapshot.impact_snapshot,decisionSnapshot.id]);
            await lab.db.query('ALTER TABLE local_plan_events ENABLE TRIGGER preserve_plan_history');
          }
          assert.deepEqual(await store.planHistory(claim.id,'reviewer'),history);
          // Alter disposable records only after verifying the entire financial fingerprint.
          // Both patients have the same plan and service period, but the signed review was for one person.
          assert.notEqual(claim.personId,professional.personId);
          assert.equal((await zeroRechecks()).length,3);
          try {
            await lab.db.query('UPDATE local_claims SET person_id=$1 WHERE id=$2',[professional.personId,claim.id]);
            const held = await zeroRechecks();
            assert.ok(!held.some(r=>r.claim===claim.id),'A different patient on the same plan inherited the original finding');
            assert.equal(held.length,2);
            assert.deepEqual(await store.planHistory(claim.id,'reviewer'),history);
          } finally {
            await lab.db.query('UPDATE local_claims SET person_id=$1 WHERE id=$2',[claim.personId,claim.id]);
          }
          assert.equal((await zeroRechecks()).length,3);
          assert.deepEqual(await fingerprint(financial),afterReturn.slice(0,financial.length));
          const person = {name:'Alex Example',birthDate:'1990-01-01',sex:'Male',
            address:'100 Example Lane, Sample City, NC 00000'};
          const parties = {patient:person,subscriber:person,relationship:'Self',subscriberId:'SYN-SUB-1',
            payer:'Example Health Plan',groupNumber:'SYN-GROUP-2'};
          const original = (await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1',[claim.id])).rows[0].canonical;
          const oldReview=(await lab.db.query('SELECT review FROM local_claims WHERE id=$1',[claim.id])).rows[0].review;
          for(const [canonical,review] of [
            [{...original,lines:original.lines.map(line=>({...line,modifiers:['25']}))},oldReview],
            [original,{...oldReview,schedule:randomUUID()}],
            [original,{...oldReview,total:1}],
            [{...original,billedCents:original.billedCents+1},oldReview],
          ]){
            await lab.db.query('UPDATE local_claims SET canonical=$1,review=$2 WHERE id=$3',[canonical,review,claim.id]);
            const active=await zeroRechecks();
            assert.equal(active.length,2);
            assert.ok(!active.some(row=>row.claim===claim.id));
            assert.deepEqual(await store.planHistory(claim.id,'reviewer'),history);
          }
          await lab.db.query('UPDATE local_claims SET canonical=$1,review=$2 WHERE id=$3',[original,oldReview,claim.id]);
          assert.equal((await zeroRechecks()).length,3);
          await lab.db.query('UPDATE local_claims SET canonical=$1 WHERE id=$2',[{...original,syntheticParties:parties},claim.id]);
          const mismatch = await store.planFinding(claim.id,'reviewer');
          assert.equal(mismatch.status,'Group conflict');
          assert.equal(mismatch.canLink,false);
          for(const key of ['reference','request','draftBase','candidate','group','plan','linked','linkedStatus','linkedVersion'])assert.equal(mismatch[key],undefined);
          assert.equal((await zeroRechecks()).length,2);
          assert.deepEqual(await store.planHistory(claim.id,'reviewer'),history);
          // An altered companion must stop at intake before plan review.
          await page.setViewportSize({width:1440,height:900});
          await open(0);
          await page.getByText('Verify original 837',{exact:true}).first().waitFor();
          assert.equal(await page.locator('.plan-shadow').count(),0);
          await lab.db.query('UPDATE local_claims SET canonical=$1 WHERE id=$2',[original,claim.id]);
          // Independently render the captured plan finding against the intact sandbox shell.
          // Standard single-line fixtures have no group in the archived submission.
          const lookupUrl = origin + '/api/plan-manager?claim=' + claim.id;
          await page.route(lookupUrl, route=>route.fulfill({json:mismatch}));
          for(const width of [1440,320]){
            await page.setViewportSize({width,height:900});
            await open(0);
            if(width===320)await button('Claim actions').click();
            const conflict = page.locator('.plan-shadow:visible').filter({hasText:'Plan lookup · Group conflict'}).first();
            await conflict.getByText('Plan lookup · Group conflict').waitFor();
            await conflict.getByText('Benefits review required').waitFor();
            assert.equal(await conflict.getByRole('link').count(),0);
            assert.doesNotMatch(await conflict.innerText(),/Approved for comparison|reopen this claim/);
            assert.ok(await conflict.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS)await conflict.screenshot({path:process.env.PLAN_SHOTS+'group-'+width+'.png'});
          }
          await page.unroute(lookupUrl);
          const intact = (await lab.db.query('SELECT owner,escalated,reasons,version FROM local_claims WHERE id=$1',[claim.id])).rows[0];
          await lab.db.query("UPDATE local_claims SET owner='BENEFITS', escalated=true, reasons=array_append(reasons,'PROVIDER_NOT_ON_LIST') WHERE id=$1",[claim.id]);
          const assigned=await store.planReassessments('benefits');
          assert.equal(assigned.length,1);
          assert.equal(assigned[0].team,'Benefits');
          assert.ok(assigned[0].otherHolds);
          assert.equal((await zeroRechecks()).length,2);
          await lab.db.query("UPDATE local_claims SET version=version+1 WHERE id=$1",[claim.id]);
          assert.equal((await zeroRechecks()).length,2);
          assert.deepEqual(await store.planReassessments('benefits'),[]);
          await lab.db.query("UPDATE local_claims SET claim_state='APPROVED',reasons='{}',payment_state='SETTLED' WHERE id=$1",[second.id]);
          assert.equal((await zeroRechecks()).length,1);
          assert.deepEqual(await store.planHistory(claim.id,'reviewer'),history);
          assert.deepEqual(await store.planDecision(decision.id,'sandbox'),recorded);
          // Exercise conflicting historical publications in this disposable database only.
          await lab.db.query('UPDATE local_claims SET owner=$2,escalated=$3,reasons=$4,version=$5 WHERE id=$1',
            [claim.id, intact.owner, intact.escalated, intact.reasons, intact.version]);
          const competingId = randomUUID();
          const competingLine = { group, service: 'ZERO', reference: {
            ...reference, start: '2026-02-01', section: 'C6', version: 'B', kind: 'EXCLUSION',
          }};
          await lab.db.query(
            `INSERT INTO local_plan_events (id,request,version,actor,action,line)
             VALUES ($1,$1,5,'benefits','propose',$2)`, [competingId, competingLine]);
          const competingImpact = await store.planImpact(competingId, 'sandbox');
          assert.equal(competingImpact.decisionAccess,'unverified');
          // Model inconsistent historical data only. Normal publication may not bypass impact checks.
          await lab.db.query(
            `INSERT INTO local_plan_events (request,version,actor,action,line,impact_snapshot)
             VALUES ($1,5,'admin','publish',$2,$3)`, [competingId, competingLine, competingImpact]);
          const competingFinding = await store.planFinding(claim.id, 'reviewer');
          assert.equal(competingFinding.status, 'Conflicting provisions');
          assert.deepEqual(competingFinding.conflicts.map(x => x.revision).sort(), [4,5]);
          assert.equal(competingFinding.canLink, false);
          await assert.rejects(store.planChange({
            action: 'link', group, base:5, confirmed:true, claim: claim.id, revision: competingFinding.revision,
          }, 'reviewer'), /STALE/);
          for (const key of ['request','reference','draftBase','linked','candidate']) assert.equal(competingFinding[key], undefined);
          assert.ok(!JSON.stringify(competingFinding.conflicts).includes(competingId));
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 900 });
            await open(0);
            await page.locator('.local-launch').first().waitFor({ state: 'attached' });
            if (await button('Claim actions').isVisible()) await button('Claim actions').click();
            const card = page.locator('.plan-route:visible').filter({ hasText: 'Benefits clarification required' }).first();
            await card.getByText('Compare 2 provisions').click();
            await card.getByText('Section B5 · Document A').waitFor();
            await card.getByText('Section C6 · Document B').waitFor();
            assert.equal(await card.getByRole('link').count(), 0);
            assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.PLAN_SHOTS) await card.screenshot({path: process.env.PLAN_SHOTS+'provisions-'+width+'.png'});
          }
          assert.deepEqual((await lab.db.query('SELECT owner,escalated,reasons,version FROM local_claims WHERE id=$1',[claim.id])).rows[0], intact);
          // Restore a publication whose decision points to a different revision.
          const broken = randomUUID();
          await lab.db.query(
            `INSERT INTO local_plan_events (id,request,version,actor,action,line)
             VALUES ($1,$1,6,'benefits','propose',$2)`, [broken, competingLine]);
          await lab.db.query(
            `INSERT INTO local_plan_events (request,version,actor,action,line,impact_snapshot)
             VALUES ($1,7,'admin','publish',$2,$3)`, [broken, competingLine, {...competingImpact,target:broken,version:7}]);
          const blocked = await store.planFinding(claim.id, 'reviewer');
          assert.equal(blocked.publicationMismatch, true);
          assert.equal(blocked.canLink, false);
          for (const key of ['reference','conflicts','request','linked','draftBase']) assert.equal(blocked[key], undefined);
          for (const width of [1440, 320]) {
            await page.setViewportSize({width,height:900});
            await open(0);
            await page.locator('.local-launch').first().waitFor({state:'attached'});
            if (await button('Claim actions').isVisible()) await button('Claim actions').click();
            const card = page.locator('.plan-route:visible').filter({hasText:'reconcile the publication'}).first();
            await card.waitFor();
            assert.equal(await card.locator('details,a').count(),0);
            assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.PLAN_SHOTS) await card.screenshot({path:process.env.PLAN_SHOTS+'publication-'+width+'.png'});
          }
          console.log(
            'Scoped proposal, explicit claim links, role gates, rejection, comparison and unchanged claims passed.',
          );
        },
        store,
      );
    } finally {
      await receipts.close();
    }
  }),
);
