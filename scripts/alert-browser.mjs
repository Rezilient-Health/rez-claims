import { randomUUID } from 'node:crypto';
import { readinessSummary } from '@rez-claims/domain/review-readiness';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { createApiServer } from '@rez-claims/api';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

// Delay publication across settlement. The configured 835 trigger determines
// its age even if the bank settles before the next worker poll.
for (const trigger of ['INITIATION', 'SETTLEMENT']) {
  await browserSandbox((lab) =>
    stage(lab, 1, async ({ store, rows, worker, ids }) => {
      const { id, version } = rows[0];
      await store.command({ action: 'approve', id, version }, 'reviewer');
      await store.command({ action: 'reserve', id, version: version + 1 }, 'finance');
      await store.command({ action: 'initiate', id, version: version + 2 }, 'finance');
      await store.command({
        action: 'settle', id, version: version + 3, confirmedCents: 12500, bankReference: randomUUID(),
      }, 'finance');
      const late = async () => (await store.alerts({ team: 'Operations' })).rows
        .filter((row) => row.kind === 'Delivery overdue');
      assert.deepEqual(await late(), []);
      const age = async (action, minutes) => (await lab.db.query(
        "UPDATE local_events SET at=now()-$3::int*interval '1 minute' WHERE claim_id=$1 AND action=$2 RETURNING at",
        [id, action, minutes],
      )).rows[0].at.toISOString();
      const initiated = await age('INITIATE', 120);
      assert.equal((await late()).length, Number(trigger === 'INITIATION'));
      const settled = await age('SETTLE', 90);
      const alerts = await late();
      assert.equal(alerts.length, 1);
      assert.deepEqual(alerts[0].delivery, ['835']);
      assert.equal(alerts[0].claim, id);
      assert.equal(alerts[0].since, trigger === 'INITIATION' ? initiated : settled);
      const pending = (await store.unsent()).filter(doc => doc.claim_id === id && doc.kind === '835');
      assert.equal(pending.length, 1);
      // Aging the journal creates a real discrepancy with the append-only
      // ledger. The worker must hold this 835 until those timestamps agree.
      await assert.rejects(store.verifyOutbound(pending[0]), /LEDGER_CONFLICT/);
      await worker.tick();
      assert.ok((await store.unsent()).find(doc => doc.id === pending[0].id)?.failed_at);
      assert.deepEqual(await late(), alerts);
      const {rows:[failed]}=await lab.db.query("SELECT id FROM audit_events WHERE action='PUBLICATION_FAILED' AND entity_id=$1",[pending[0].id]);
      const scope={employer:'SYN-OPS',batch:ids[0],claim:id,failure:failed.id};
      const blocked=await store.deliveryRecovery(scope);
      assert.equal(blocked.resolved,false);
      assert.deepEqual(blocked.alert.documents,['835']);
      const restored = await lab.db.query(
        `UPDATE local_events e SET at=p.source_at FROM local_ledger_entries p
         WHERE p.source_event=e.id AND e.claim_id=$1 AND e.action IN ('INITIATE','SETTLE')`, [id]);
      assert.equal(restored.rowCount, 2);
      await store.verifyOutbound(pending[0]);
      await worker.tick();
      assert.equal((await store.unsent()).some(doc => doc.id === pending[0].id), false);
      const recovered=await store.deliveryRecovery(scope);
      assert.equal(recovered.resolved,true);
      assert.equal(recovered.opened,blocked.opened);
      assert.notEqual(recovered.alert.digest,blocked.alert.digest);
      // Even with an old trigger time the published file is no longer overdue.
      await age(trigger === 'INITIATION' ? 'INITIATE' : 'SETTLE', 120);
      assert.deepEqual(await late(), []);
      await assert.rejects(store.deliveryRecovery(scope),/LEDGER_CONFLICT/);
      console.log('835 delivery and recovery passed for', trigger);
    }, trigger),
  );
}

await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids, rows, worker }) => {
    await lab.db.query("UPDATE local_events SET at=now()-interval '2 days' WHERE revision=0");
    const roster = (
      await lab.db.query('SELECT source_hash FROM roster_snapshots WHERE id=$1', [
        rows[0].review.roster,
      ])
    ).rows[0];
    await lab.db.query('UPDATE roster_snapshots SET source_hash=$1 WHERE id=$2', [
      '2'.repeat(64),
      rows[0].review.roster,
    ]);
    const readiness = async () => readinessSummary((await store.list(undefined, ids[0]))[0]);
    const unverified = await readiness();
    assert.equal(unverified.candidates, 0);
    assert.equal(unverified.evidenceConflicts, 11);
    const original = await store.alerts({});
    assert.equal(original.total, 44);
    assert.equal(
      (await store.alerts({ team: 'Reviewer', batch: ids[0], page: '1' })).rows.length,
      1,
    );
    const benefits = await store.alerts({ team: 'Benefits', page: '2' });
    assert.equal(benefits.total, 22);
    assert.equal(benefits.rows.length, 2);
    const receipts = createReceiptStore(lab.url);
    const server = createApiServer(undefined, receipts, store);
    const browser = await chromium.launch();
    let web;
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const api = 'http://127.0.0.1:' + server.address().port;
      // Navigation can cancel a batch read while the API is still responding.
      // Keep transport outside the browser request context during teardown.
      web = await preview({
        configFile: false,
        root: 'apps/web',
        preview: {
          host: '127.0.0.1',
          port: 0,
          proxy: {
            '/api/': {
              target: api,
              configure(proxy) {
                proxy.on('proxyReq', (_, request) => assert.equal(request.method, 'GET'));
              },
            },
          },
        },
      });
      const root = 'http://127.0.0.1:' + web.httpServer.address().port;
      for (const invalid of ['team=Other', 'team=Reviewer&team=Finance', 'view=Other', 'view=Benefits&view=Finance']) {
        assert.equal((await fetch(api + '/api/local-alerts?' + invalid)).status, 400);
      }
      const teams = ['', 'Reviewer', 'Benefits', 'Operations', 'Pricing', 'Finance', 'Engineering'];
      const pages = await Promise.all(teams.map(async (team) => {
        const result = await fetch(api + '/api/local-alerts?page=1' + (team ? '&team=' + team : ''));
        assert.equal(result.status, 200);
        return result.json();
      }));
      for (const [i, team] of teams.entries()) {
        assert.deepEqual(pages[i], await store.alerts({ page: '1', ...(team && { team }) }));
      }
      const views = ['Integration', 'Operations', 'Benefits', 'Finance', 'Claims Review'];
      const grouped = await Promise.all(views.map(async view => {
        const response = await fetch(api + '/api/local-alerts?' + new URLSearchParams({ view }));
        assert.equal(response.status, 200);
        return response.json();
      }));
      assert.deepEqual(grouped.map(g => g.total), [0, 0, 22, 0, 22]);
      assert.ok(grouped[4].rows.every(r => r.team === 'Reviewer'));
      assert.deepEqual(await store.alerts({ view: 'Benefits', page: '2' }), benefits);
      assert.equal((await store.alerts({ view: 'Benefits', team: 'Finance' })).total, 0);
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 320, height: 760 },
      });
      await page.goto(root + '/');
      await page.getByRole('group', {name:'Pipeline status'}).waitFor();
      const review = page.getByRole('navigation', {name:'Review views'});
      assert.deepEqual(await review.getByRole('link').allTextContents(), ['Pipeline','Review queue','Activity']);
      await review.getByRole('link',{name:'Review queue'}).click();
      await page.getByLabel('Search claims').waitFor();
      await review.getByRole('link',{name:'Activity'}).click();
      await page.getByRole('heading',{name:'Recent claim activity'}).waitFor();
      await review.getByRole('link',{name:'Pipeline'}).click();
      const search = page.getByLabel('Search across runs');
      await search.fill('zero-pay');
      const firstClaim = page.locator('.operations-claims .event').first();
      const href = await firstClaim.getAttribute('href');
      await firstClaim.press('Enter');
      await page.waitForURL(root + href);
      await page.getByRole('heading', { name: 'Claim review' }).waitFor();
      await page.getByRole('button', { name: 'Back to Claims' }).tap();
      await search.waitFor();
      assert.equal(await search.inputValue(), 'zero-pay');
      const nav = page.getByRole('navigation', { name: 'Operations' });
      const main = page.getByRole('navigation', { name: 'Main' });
      const workspaces = ['Operations', 'Integration', 'Benefits & Claims', 'Finance', 'Review', 'Settings'];
      await page.setViewportSize({ width: 1280, height: 760 });
      for (const [index, section] of ['Overview', 'Claims', 'Claims', 'Payments', 'Claims', 'Settings'].entries()) {
        const link = main.getByRole('link', { name: workspaces[index], exact: true });
        await link.click();
        await page.waitForURL(url => url.searchParams.get('tab') === section);
        assert.equal(await link.getAttribute('aria-current'), 'location');

        await page.getByRole('heading', { level: 1, name: workspaces[index], exact: true }).waitFor();
        if (index === 1) {
          assert.equal(await page.getByLabel('Team view').inputValue(), 'Integration');
          const bell = page.getByRole('button', {name:/^Integration alerts/});
          await bell.click();
          const drawer = page.getByRole('dialog', {name:'Integration alerts'});
          await drawer.waitFor();
          await page.keyboard.press('Escape');
          await drawer.waitFor({state:'hidden'});
          assert.equal(await bell.getAttribute('aria-expanded'), 'false');
        }
        if (section === 'Settings') {
          const toggle = page.getByRole('switch',{name:'Show Demo in header'});
          const demo = main.getByRole('link',{name:'Demo',exact:true});
          await toggle.waitFor();
          assert.equal(await demo.count(),0);
          await toggle.click();
          await demo.waitFor();
          await page.reload();
          await demo.waitFor();
          await toggle.click();
          await demo.waitFor({state:'detached'});
          await page.getByRole('navigation', {name:'Settings sections'}).getByRole('link',{name:'Audit'}).click();
          await page.getByRole('navigation',{name:'Audit views'}).waitFor();
          assert.equal(await link.getAttribute('aria-current'), 'location');
        }
        if (workspaces[index] === 'Review') {
          await page.getByRole('link', {name:'Files',exact:true}).click();
          await page.getByRole('link', {name:/View all receipts/}).waitFor();
          assert.equal(await link.getAttribute('aria-current'), 'location');
          await page.getByRole('link',{name:'Claim pipeline',exact:true}).click();
          assert.equal(await page.getByLabel('Team view').inputValue(), 'All teams');
          const bar = page.getByRole('group', { name: 'Pipeline status' });
          const counts = (await bar.locator('b').allTextContents()).map(Number);
          assert.equal(counts.length, 6);
          assert.equal(counts[0], counts.slice(1).reduce((a, b) => a + b, 0));
          await bar.getByRole('button', { name: /^On hold/ }).click();
          await search.fill('zero-pay');
          await firstClaim.waitFor();
          assert.match(await firstClaim.innerText(), /On hold/);
          assert.ok(await firstClaim.locator('.claim-event-work b').count());
          await bar.getByRole('button', { name: /^Complete/ }).click();
          await firstClaim.waitFor({state:'hidden'});
          await bar.getByRole('button', { name: /^All claims/ }).click();
          await firstClaim.waitFor();
        }
      }
      for (const view of views) {
        await page.getByLabel('Team view').selectOption(view);
        await page.getByRole('heading', { name: new RegExp(view + ' claims') }).waitFor();
        assert.equal(await search.inputValue(), '');
        assert.equal(new URL(page.url()).searchParams.get('view'), view);
        for (const width of [320, 768, 1280]) {
          await page.setViewportSize({ width, height: 760 });
          const picker = nav.getByLabel('Operations section');
          assert.equal(await picker.isVisible(), width < 1280);
          assert.deepEqual(await main.locator('.workspace-tabs a').allTextContents(), workspaces.filter(w => w !== 'Review'));
          for (const [group, value] of [['Settings','Audit'],['Pipeline','Files']])
            assert.equal(await picker.locator('optgroup[label="'+group+'"] option[value="'+value+'"]').count(),1);
          const teamBox = await nav.getByLabel('Team view').boundingBox();
          const peer = await (width === 1280 ? nav.getByLabel('More sections') : picker).boundingBox();
          if (width < 360) {
            assert.ok(peer.y >= teamBox.y + teamBox.height);
            assert.ok(Math.abs(peer.x - teamBox.x) <= 1 && Math.abs(teamBox.width - peer.width) <= 1);
          } else assert.ok(Math.abs(teamBox.y - peer.y) <= 1);
          if (process.env.NAV_SHOTS && view === 'Integration') await nav.screenshot({path:process.env.NAV_SHOTS+width+'.png'});
          const choices = await picker.locator('option:not(:disabled)').evaluateAll(nodes => nodes.map(n => n.value));
          assert.ok(choices.includes('Pipeline'));
          assert.equal(choices.length, 16);
          assert.equal(new Set(choices).size, choices.length);
          assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
        }
        await page.setViewportSize({ width: 320, height: 760 });
        await nav.getByLabel('Operations section').selectOption('Pipeline');
        await page.getByRole('group',{name:'Pipeline status'}).waitFor();
        assert.equal(await nav.getByLabel('Team view').inputValue(), 'All teams');
      }
      await page.goto(root + '/operations');
      const panel = page.locator('.operational-alerts');
      const count = (n) => panel.getByText('Operational alerts · ' + n, { exact: true });
      await page.getByRole('button', { name: 'Operational alerts · 44' }).tap();
      await count(44).waitFor();
      const team = panel.getByLabel('Suggested team');
      await team.selectOption('Benefits');
      await count(22).waitFor();
      const matches = panel.getByRole('button', { name: /Roster mismatch.*Ask Benefits/ });
      assert.equal(await matches.count(), 10);
      await checkPhonePanel(page, panel);
      const more = panel.getByRole('button', { name: 'More alerts' });
      await more.tap();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      await matches.nth(9).waitFor();
      await more.tap();
      await panel.getByText('Page 3', { exact: true }).waitFor();
      await matches.first().waitFor();
      assert.equal(await matches.count(), 2);
      assert.ok(await more.isDisabled());
      await team.selectOption('Finance');
      await count(0).waitFor();
      assert.ok(await panel.getByRole('button', { name: 'Previous alerts' }).isDisabled());
      await team.selectOption('Reviewer');
      await count(22).waitFor();
      await more.tap();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      const first = (await store.alerts({ team: 'Reviewer', page: '1' })).rows[0];
      await panel
        .getByRole('button', { name: /Review overdue/ })
        .first()
        .tap();
      await page.getByRole('heading', { name: 'Claim review', exact: true }).waitFor();
      const params = new URL(page.url()).searchParams;
      assert.equal(new URL(page.url()).pathname, '/runs');
      assert.equal(params.get('claim'), first.claim);
      assert.equal(params.get('batch'), first.batch);
      await page.getByRole('button', { name: 'Back to alerts' }).tap();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      assert.equal(await team.inputValue(), 'Reviewer');
      await page.reload();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      assert.equal(await team.inputValue(), 'Reviewer');
      await panel.getByRole('button', {name:'Close alerts'}).tap();
      await page.waitForURL((url) => !url.searchParams.has('alerts'));
      assert.deepEqual(await store.alerts({}), original);
      // A reservation in another batch cannot borrow a valid group's approval.
      await lab.db.query('UPDATE roster_snapshots SET source_hash=$1 WHERE id=$2', [
        roster.source_hash,
        rows[0].review.roster,
      ]);
      const restored = await readiness();
      assert.equal(restored.evidenceConflicts, 0);
      assert.equal(restored.candidates, 5);
      const [batch] = await store.list(undefined, ids[0]);
      const held = batch.claims.find((c) => c.scenario === 'unlisted');
      let version = held.version;
      const update = async (role, operation, owner) => {
        await store.command({
          action: 'review_update', id: held.id, version: version++, operation, owner,
          ...(operation === 'RETURN' && { confirmedReview: 'CLAIM_EVIDENCE' }),
          note: 'Check the synthetic service date.',
        }, role);
      };
      const scoped = (team) => store.alerts({ team, batch: ids[0] });
      await update('reviewer', 'ESCALATE', 'PRICING');
      const [late] = (await scoped('Pricing')).rows;
      assert.equal(late.claim, held.id);
      assert.equal(late.team, 'Pricing');
      assert.equal((await scoped('Reviewer')).total, 10);
      assert.equal((await store.alerts({ team: 'Reviewer', batch: ids[0], page: '1' })).rows.length, 0);
      await update('pricing', 'ASSIGN', 'BENEFITS');
      await update('benefits', 'NOTE', 'BENEFITS');
      assert.equal((await scoped('Pricing')).total, 0);
      assert.deepEqual((await scoped('Benefits')).rows, [{ ...late, team: 'Benefits' }]);
      await page.goto(root + '/operations?alerts=0&alertTeam=Benefits');
      await count(1).waitFor();
      await panel.getByRole('button', { name: /Review overdue.*Benefits.*specialist note/ }).tap();
      await page.waitForURL((u) => u.searchParams.get('claim') === held.id);
      await update('benefits', 'RETURN', 'REVIEWER');
      assert.equal((await scoped('Benefits')).total, 0);
      assert.equal((await scoped('Reviewer')).total, 11);
      console.log('Overdue review followed escalation, transfer, note and return without resetting age.');
      for (const row of rows)
        await store.command({ action: 'approve', id: row.id, version: row.version }, 'reviewer');
      await store.operate({
        action: 'group',
        batch: ids[0],
        total: 12500,
        items: [{ id: rows[0].id, version: rows[0].version + 1 }],
      });
      await store.command(
        { action: 'reserve', id: rows[1].id, version: rows[1].version + 1 },
        'finance',
      );
      const reservationRow = async (row) =>
        (await store.overview()).rows.find((c) => c.id === row.id);
      assert.equal((await reservationRow(rows[1])).reservationIssue, undefined);
      const savedActor = await lab.db.query(
        "SELECT actor_id FROM local_events WHERE claim_id=$1 AND action='RESERVE'", [rows[1].id],
      );
      const setActor = (actor) => lab.db.query(
        "UPDATE local_events SET actor_id=$2 WHERE claim_id=$1 AND action='RESERVE'",
        [rows[1].id, actor],
      );
      const checkFinanceQueue = async (reason) => {
        const target = new URLSearchParams({ team: 'finance', status: 'On hold', search: rows[1].id });
        await page.goto(root + '/?' + target);
        const list = page.locator('.live-list');
        await list.getByRole('heading', { name: 'On hold 1', exact: true }).waitFor();
        const entry = list.locator('tbody tr');
        await entry.getByText(/Payment paused/).waitFor();
        assert.equal(await entry.getByText(/Review payment/).count(), 0);
        assert.equal(await list.locator('option:checked').filter({ hasText: 'Finance · 1' }).count(), 1);
        await checkPhonePanel(page, list, 6);
        await entry.getByRole('button', { name: reason }).tap();
        const dialog = page.getByRole('dialog', { name: 'Review reason' });
        await dialog.getByRole('link', { name: 'Review payment evidence' }).tap();
        await page.getByRole('region', { name: 'Finance evidence review' }).waitFor();
        const params = new URL(page.url()).searchParams;
        assert.equal(params.get('claim'), rows[1].id);
        assert.equal(params.get('run'), ids[1]);
        await page.getByRole('button', { name: 'Back to review queue' }).tap();
        await entry.getByRole('button', { name: reason }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('team'), 'finance');
        await page.getByRole('button', { name: /^Approved/ }).tap();
        await list.getByText('No matching claims.').waitFor();
      };
      const checkPayment = async (issue, total) => {
        await page.goto(root + '/operations?tab=Reports');
        const panel = page.getByRole('region', { name: 'Payment evidence', exact: true });
        const filter = panel.getByLabel('Filter payment evidence');
        await filter.selectOption(issue);
        await panel.getByText('Showing 1 of ' + total + ' claim').waitFor();
        assert.equal(await panel.locator('.op-line').count(), 1);
        assert.equal(await page.getByRole('button', { name: 'Download daily CSV' }).count(), 0);
        await checkPhonePanel(page, panel);
        await panel.getByRole('link', { name: 'Check payment' }).tap();
        const params = new URL(page.url()).searchParams;
        assert.equal(params.get('claim'), rows[1].id);
        assert.equal(params.get('run'), ids[1]);
        const review = page.getByRole('region', { name: 'Finance evidence review' });
        await review.waitFor({ timeout: 10000 });
        await checkPhonePanel(page, review);
        return review;
      };
      await setActor(null);
      const noActor = await reservationRow(rows[1]);
      assert.equal(noActor.missingPaymentActor, true);
      assert.equal(noActor.missingBatchApproval, undefined);
      assert.equal(noActor.reservationIssue, true);
      await checkFinanceQueue(/Posting identity missing/);
      const actorReview = await checkPayment('Approval or reservation actor ID missing', 1);
      await actorReview.locator('.op-line').filter({ hasText: 'Reservation' })
        .getByText('Actor ID missing').waitFor();
      await actorReview.locator('.op-line').filter({ hasText: 'Approval' })
        .getByText('Actor ID recorded').waitFor();
      const financeAlerts = () => store.alerts({ team: 'Finance', batch: ids[1] });
      const checkActors = async (actions, title, fromRun = false) => {
        const alerts = await financeAlerts();
        assert.equal(alerts.total, 1);
        assert.equal(alerts.rows[0].kind, 'Approval audit conflict');
        assert.equal(alerts.rows[0].claim, rows[1].id);
        assert.deepEqual(alerts.rows[0].missingActors, actions);
        const source = fromRun
          ? root + '/runs?batch=' + ids[1] + '&claim=' + rows[1].id
          : root + '/operations?alerts=0&alertTeam=Finance';
        const alert = panel.getByRole('button', { name: new RegExp(title) });
        if (fromRun) {
          // Exercise the deep link before its slow batch request has finished.
          const gate = Promise.withResolvers();
          const path = '**/api/local-runs?batch=*';
          const waitForPanel = async route => {
            await gate.promise;
            await route.fallback();
          };
          await page.route(path, waitForPanel);
          try {
            await page.goto(source);
            await page.getByRole('button', { name: 'Run tools' }).tap();
            await panel.locator('summary').tap();
            // Verify the requested team has rendered before the batch can change the panel.
            const [response] = await Promise.all([
              page.waitForResponse(r => {
                const url = new URL(r.url());
                return url.pathname === '/api/local-alerts' && url.searchParams.get('team') === 'Finance';
              }),
              panel.getByLabel('Suggested team').selectOption('Finance'),
            ]);
            assert.equal(response.status(), 200);
            const entry = (await response.json()).rows.find(row => row.claim === rows[1].id &&
              row.batch === ids[1] && row.kind === 'Approval audit conflict');
            assert.deepEqual(entry?.missingActors, actions);
            await alert.waitFor({ timeout: 8000 });
          } finally {
            gate.resolve();
            await page.unroute(path, waitForPanel);
          }
          await page.getByRole('button', { name: 'Audit trail', exact: true }).waitFor();
          assert.equal(await panel.getByLabel('Suggested team').inputValue(), 'Finance');
          assert.equal(await panel.evaluate(el => el.open), true);
        } else await page.goto(source);
        await alert.waitFor({ timeout: 8000 });
        await checkPhonePanel(page, panel);
        await alert.tap();
        await page.waitForURL(root + '/operations?tab=Payments&run=' + ids[1] + '&claim=' + rows[1].id);
        const review = page.getByRole('region', { name: 'Finance evidence review' });
        await review.waitFor({ timeout: 8000 });
        assert.equal(await review.getByText('Actor ID missing', { exact: true }).count(), actions.length);
        for (const action of actions) {
          await review.locator('.op-line').filter({ hasText: action === 'APPROVE' ? 'Approval' : 'Reservation' })
            .getByText('Actor ID missing').waitFor();
        }
        const back = page.getByRole('button', { name: fromRun ? 'Back to run' : 'Back to alerts' });
        await Promise.all([
          page.waitForURL(source),
          fromRun ? back.press('Enter') : back.tap(),
        ]);
        if (fromRun) await page.getByRole('button', { name: 'Run tools' }).waitFor();
        if (!fromRun) await alert.waitFor({ timeout: 8000 });
        assert.deepEqual(await financeAlerts(), alerts);
      };
      await checkActors(['RESERVE'], 'Reservation actor ID missing');
      const approval = await lab.db.query(
        "SELECT actor_id FROM local_events WHERE claim_id=$1 AND action='APPROVE'", [rows[1].id],
      );
      const setApproval = (actor) => lab.db.query(
        "UPDATE local_events SET actor_id=$2 WHERE claim_id=$1 AND action='APPROVE'",
        [rows[1].id, actor],
      );
      await setApproval(null);
      await checkActors(['APPROVE', 'RESERVE'], 'Approval and reservation actor IDs missing');
      await setActor(savedActor.rows[0].actor_id);
      await checkActors(['APPROVE'], 'Approval actor ID missing', true);
      // An alert can remain on screen after an independently verified recovery.
      await page.goto(root + '/operations?alerts=0&alertTeam=Finance');
      const stale = panel.getByRole('button', { name: /Approval actor ID missing/ });
      await stale.waitFor();
      await setApproval(approval.rows[0].actor_id);
      assert.equal((await financeAlerts()).total, 0);
      await stale.tap();
      await page.getByText(/latest records no longer flag a missing actor ID/).waitFor();
      assert.equal(await page.getByRole('region', { name: 'Finance evidence review' }).count(), 0);
      await page.getByRole('button', { name: 'Back to alerts' }).tap();
      await count(0).waitFor();
      assert.equal(await stale.count(), 0);
      console.log('Verified missing approval and reservation actors, scoped Finance navigation and recovery.');
      assert.equal((await reservationRow(rows[1])).missingPaymentActor, undefined);
      const duplicate = (await store.list(undefined, ids[0]))[0].claims.find(
        (c) => c.scenario === 'possible-duplicate',
      );
      for (const [index, action] of ['resolve', 'approve'].entries()) {
        await store.command(
          { action, id: duplicate.id, version: duplicate.version + index },
          'reviewer',
        );
      }
      const changeDecision = (ref) =>
        lab.db.query(
          "UPDATE local_events SET evidence_ref=$1 WHERE action='RESOLVE' AND claim_id=$2",
          [ref, duplicate.id],
        );
      await changeDecision(rows[0].receipt);
      for (const ext of ['', '.csv']) {
        const response = await fetch(api + '/api/registered-report' + ext + '?batch=' + ids[0]);
        assert.equal(response.status, 409);
        assert.deepEqual(await response.json(), { error: 'unverified_totals' });
      }
      await page.goto(root + '/operations?alerts=0&alertTeam=Operations');
      const warning = panel.getByRole('button', { name: /Duplicate evidence mismatch/ });
      await warning.waitFor();
      await checkPhonePanel(page, panel);
      await warning.tap();
      await page.getByRole('heading', { name: 'Check duplicate evidence', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('claim'), duplicate.id);
      assert.equal(new URL(page.url()).pathname, '/runs');
      await page.getByText(/Comparison unavailable/).waitFor();
      const openActions = async () => {
        await page.getByRole('button', { name: 'Claim actions', exact: true }).tap();
        await page.getByRole('dialog', { name: 'Claim actions' }).waitFor();
      };
      await openActions();
      assert.equal(await page.getByRole('button', { name: 'Reserve funds' }).count(), 0);
      await changeDecision(duplicate.receipt);
      await page.reload();
      await openActions();
      await page.getByRole('button', { name: 'Reserve funds' }).waitFor();
      console.log('Verified duplicate alert navigation, blocked report and export, and recovery.');
      await lab.db.query(
        "UPDATE local_events SET evidence_ref=(SELECT trace FROM local_reservation_groups WHERE batch_id=$1) WHERE claim_id=$2 AND action='RESERVE'",
        [ids[0], rows[1].id],
      );
      const finance = await store.alerts({ team: 'Finance' });
      assert.equal(finance.total, 2);
      for (const row of rows) {
        const alert = finance.rows.find((a) => a.claim === row.id);
        const overview = await reservationRow(row);
        assert.equal(overview.reservationIssue, true);
        assert.equal(overview.missingBatchApproval, row === rows[1] ? true : undefined);
        assert.equal(overview.missingPaymentActor, undefined);
        assert.equal(alert.kind, 'Reservation mismatch');
        assert.equal(alert.missingApproval, row === rows[1] ? true : undefined);
        await assert.rejects(
          store.command({ action: 'initiate', id: row.id, version: row.version + 2 }, 'finance'),
          /INVALID_GROUP_TRACE/,
        );
      }
      await page.goto(root + '/operations?alerts=0&alertTeam=Finance');
      await count(2).waitFor();
      await panel.getByRole('button', { name: /Reservation mismatch/ }).tap();
      await page
        .getByText(/The approval list, payment events or audit record do not agree/)
        .waitFor();
      await page.getByRole('button', { name: 'Back to alerts' }).tap();
      await panel.getByRole('button', { name: /Batch approval missing/ }).tap();
      await page.getByText(/The original batch approval list is missing/).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('claim'), rows[1].id);
      await page.getByRole('link', { name: 'Review reservation details' }).tap();
      await page.getByText('Approval list unavailable', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('run'), ids[1]);
      await checkFinanceQueue(/Batch approval missing/);
      const batchReview = await checkPayment('Batch approval list missing', 2);
      await batchReview.getByText('Batch approval list missing.').waitFor();
      await batchReview.getByText(/Reservation trace .*Batch unverified/).waitFor();
      assert.deepEqual(await store.alerts({ team: 'Finance' }), finance);
      console.log('Verified blocked payments for both missing and conflicting approval evidence.');

      // Simulate delayed publication in this disposable run only.
      const facility = batch.claims.find((c) => c.scenario === 'facility');
      const invalid = batch.claims.find((c) => c.scenario === 'bad-isa');
      const pause = async (id, kind) => {
        const { rows: [doc] } = await lab.db.query(
          'UPDATE local_documents SET sha256=NULL,sent_at=NULL WHERE claim_id=$1 AND kind=$2 RETURNING id',
          [id, kind],
        );
        await lab.db.query(
          "DELETE FROM audit_events WHERE entity='local_document' AND action='LOCAL_PUBLICATION' AND entity_id=$1",
          [doc.id],
        );
      };
      await pause(facility.id, '999');
      await pause(facility.id, '277CA');
      await pause(invalid.id, 'TA1');
      const delivery = async () => (await scoped('Operations')).rows.filter((a) => a.kind === 'Delivery overdue');
      const pending = await delivery();
      assert.equal(pending.length, 2);
      assert.deepEqual(pending.find((a) => a.claim === facility.id).delivery, ['999', '277CA']);
      assert.deepEqual(pending.find((a) => a.claim === invalid.id).delivery, ['TA1']);
      await page.goto(root + '/operations?alerts=0&alertTeam=Operations');
      const pair = panel.getByRole('button', { name: /Delivery overdue.*Awaiting publication · 999 and 277CA/ });
      await pair.waitFor();
      await checkPhonePanel(page, panel);
      await pair.tap();
      await page.waitForURL((u) => u.searchParams.get('claim') === facility.id);
      await worker.tick();
      assert.deepEqual(await delivery(), []);
      console.log('Overdue intake documents grouped by claim, mobile navigation and worker recovery passed.');
      console.log(
        'Verified 44 mixed alerts, team and run filters, phone pagination and read-only claim navigation.',
      );
    } finally {
      await browser.close();
      await web?.close();
      server.closeAllConnections();
      server.close();
      await receipts.close();
    }
  }),
);
