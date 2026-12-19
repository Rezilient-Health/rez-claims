import { referenceTemplate } from '@rez-claims/contracts';
import { operatorLab } from './operator-lab.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checkPhonePanel } from './phone-layout.mjs';

// Called only with the disposable store and preview created by isolated-operations.
export async function verifyReplays(store, db, worker, stopPolling) {
  const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const source = randomUUID();
    const original = async () => (await store.list(undefined, source))[0];
    await store.command({ action: 'start', id: source, trigger: 'SETTLEMENT' });
    await page.goto(root + '/operations?tab=Tests&run=' + source);
    await page.getByText('14 of 14 passed', { exact: true }).waitFor({ timeout: 65000 });
    const before = await original();
    const find = (name) => before.claims.find((c) => c.scenario === name);
    const disallowed = randomUUID();
    const blocked = await page.request.post(root + '/api/local-runs', {
      headers: { 'x-synthetic-run': '1' },
      data: {
        action: 'start',
        id: disallowed,
        trigger: 'SETTLEMENT',
        replayOf: find('exact-duplicate').id,
      },
    });
    assert.equal(blocked.status(), 409);
    assert.deepEqual(await store.list(undefined, disallowed), []);
    await store.importReference({
      ...referenceTemplate, version: 'SYN-LAB-EXPIRED',
      effectiveFrom: '2020-01-01', effectiveThrough: '2020-12-31',
    });
    await store.importReference({ ...referenceTemplate, version: 'SYN-LAB-CURRENT' });
    await page.goto(root + '/operations?tab=Exceptions&claim=' + find('zero-pay').id);
    const cards = page.locator('.exception-case .evidence-card');
    await cards.first().waitFor();
    const positions = () => cards.evaluateAll((els) => els.map((el) => {
      const { top, width } = el.getBoundingClientRect();
      return { top, width };
    }));
    const closed = await positions();
    assert.equal(closed.length, 3);
    assert.ok(closed.every((card) => card.top === closed[0].top));
    await cards.nth(1).locator('summary').first().click();
    await cards.last().locator('summary').click();
    assert.equal(await page.locator('.exception-case .evidence-card[open]').count(), 1);
    const [history, files, replay] = await positions();
    assert.ok(replay.top < history.top && history.top === files.top);
    assert.ok(Math.abs(history.width - files.width) < 1 && replay.width > history.width * 2);
    const input = page.getByRole('combobox', { name: 'Replay reference' });
    const submit = page.getByRole('button', { name: 'Replay with references' });
    await input.fill('missing');
    await page.getByText('No matching reference version').waitFor();
    await input.press('Tab');
    assert.ok(await submit.isDisabled());
    await input.fill('expired');
    await page.getByRole('option', { name: 'SYN-LAB-EXPIRED' }).click();
    await page.getByText(/outside this schedule/).waitFor();
    assert.ok(await submit.isDisabled());
    await input.fill('current');
    await page.getByRole('option', { name: 'SYN-LAB-CURRENT' }).click();
    await page.getByText(/All submitted service dates/).waitFor();
    assert.ok(await submit.isEnabled());
    await checkPhonePanel(page, page.locator('.exception-case'));
    await submit.click();
    await page.waitForURL((url) => url.searchParams.get('tab') === 'Claims' && url.searchParams.has('run'));
    const replayId = new URL(page.url()).searchParams.get('run');
    await page.getByRole('region', { name: 'Replay comparison' })
      .getByRole('link', { name: 'Review remaining exception' }).waitFor({ timeout: 65000 });
    const [zeroRun] = await store.list(undefined, replayId);
    assert.equal(zeroRun.referenceVersion, 'SYN-LAB-CURRENT');
    assert.equal(zeroRun.replayOf, find('zero-pay').id);
    assert.equal(zeroRun.claims.find((c) => c.scenario === 'zero-pay').claim, 'HELD');
    assert.deepEqual(await original(), before);
    for (const scenario of ['bad-isa', 'unlisted']) {
      const sourceClaim = find(scenario);
      const corrected = scenario === 'bad-isa';
      await page.goto(root + '/operations?tab=Exceptions&claim=' + sourceClaim.id);
      await page.getByText('Reprocess in a fresh local run').click();
      await page
        .getByRole('button', {
          name: corrected ? 'Correct envelope and replay' : 'Replay with references',
        })
        .click();
      const comparison = page.getByRole('region', { name: 'Replay comparison' });
      const action = comparison.getByRole('link', {
        name: corrected ? 'Open replayed claim' : 'Review remaining exception',
      });
      await action.waitFor({ timeout: 65000 });
      const url = page.url();
      const run = new URL(url).searchParams.get('run');
      const [batch] = await store.list(undefined, run);
      assert.equal(batch.replayOf, sourceClaim.id);
      const replacement = batch.claims.find((c) => c.scenario === scenario);
      assert.notEqual(replacement.receipt, sourceClaim.receipt);
      assert.equal(replacement.claim, corrected ? 'REVIEW' : 'HELD');
      assert.ok((await comparison.innerText()).includes(sourceClaim.id.slice(0, 8)));
      assert.ok((await comparison.innerText()).includes(replacement.id.slice(0, 8)));
      await checkPhonePanel(page, comparison);
      await action.click();
      await page.waitForURL((u) => u.searchParams.get('claim') === replacement.id);
      assert.equal(new URL(page.url()).pathname, corrected ? '/runs' : '/operations');
      if (!corrected) await page.getByRole('link', { name: 'Compare with original' }).waitFor();
      await page.goto(url);
      await comparison.getByRole('link', { name: 'Original exception' }).click();
      await page.getByRole('link', { name: 'Compare replay ' + run.slice(0, 8) }).click();
      await action.waitFor();
      const replayEvents = async (search) =>
        (await store.audit({ search })).rows.filter((row) => row.action === 'REPLAY_STARTED');
      const originalEvents = await replayEvents(sourceClaim.id);
      assert.equal(originalEvents.length, 1);
      assert.deepEqual(await replayEvents(replacement.id), originalEvents);
      assert.equal(originalEvents[0].entity_id, run);
      assert.deepEqual(originalEvents[0].replay, {
        original: sourceClaim.id,
        replacement: replacement.id,
        originalVersion: null,
        replayVersion: null,
      });
      await page.goto(root + '/operations?tab=Audit&claim=' + replacement.id);
      const audit = page.locator('.audit-history');
      const record = audit.locator('.op-line').filter({ hasText: 'Replay started' });
      await record.getByText('Identifiers').click();
      assert.ok((await record.innerText()).includes(sourceClaim.id));
      assert.ok((await record.innerText()).includes(replacement.id));
      await checkPhonePanel(page, audit);
      await record.getByRole('link', { name: 'Compare replay' }).click();
      await action.waitFor();
      const sibling = batch.claims.find((c) => c.scenario === 'zero-pay');
      assert.deepEqual(await replayEvents(sibling.id), []);
      await page.goto(root + '/operations?tab=Exceptions&claim=' + sibling.id);
      await page.locator('.exception-step').waitFor();
      assert.equal(await page.getByRole('link', { name: 'Compare with original' }).count(), 0);
      await page.route(
        '**/api/operations',
        async (route) => {
          const response = await route.fetch();
          const data = await response.json();
          const row = data.rows.find((entry) => entry.id === replacement.id);
          if (corrected) row.receipt = sourceClaim.receipt;
          else data.rows.push({ ...row, id: randomUUID(), receipt: randomUUID() });
          await route.fulfill({ response, json: data });
        },
        { times: 1 },
      );
      await page.goto(url);
      await comparison.getByText(/unique replacement receipt/).waitFor();
      assert.equal(await action.count(), 0);
      assert.deepEqual(await original(), before);
    }
    const api = await operatorLab(store);
    try {
      const actor = await api.issue('admin');
      const observer = await api.issue('observer');
      const reviewer = await api.issue('reviewer');
      const referenceVersion = 'SYN-LAB-AUDIT';
      await store.importReference({ ...referenceTemplate, version: referenceVersion });
      const command = {
        action: 'start',
        id: randomUUID(),
        trigger: 'SETTLEMENT',
        replayOf: find('unlisted').id,
        referenceVersion,
      };
      for (let i = 0; i < 2; i++) assert.equal((await api.request(actor.jwt, command)).status, 200);
      const route = 'audit?search=' + command.replayOf;
      assert.equal((await api.request(reviewer.jwt, undefined, route)).status, 403);
      const events = (await (await api.request(observer.jwt, undefined, route)).json()).rows;
      const starts = events.filter((e) => e.action === 'REPLAY_STARTED');
      assert.equal(starts.length, 2);
      assert.equal(starts[0].entity_id, command.id);
      assert.equal(starts[0].employee_id, actor.employeeId);
      assert.equal(starts[0].employee_role, 'admin');
      assert.equal(starts[0].replay.original, command.replayOf);
      assert.equal(starts[0].replay.replayVersion, referenceVersion);
      assert.equal(starts[1].employee_id, null);
      const older = await store.audit({ search: command.replayOf, cursor: starts[0].id });
      assert.deepEqual(
        older.rows.map((r) => r.id),
        events.slice(1).map((r) => r.id),
      );
      assert.deepEqual(await original(), before);
      console.log(
        'Replay audit linked both claims, original actor, version, cursor and access checks passed.',
      );
    } finally {
      api.close();
    }
    // Pause the isolated worker before damaging one generated start event.
    await stopPolling();
    const id = randomUUID();
    await store.command({ action: 'start', id, trigger: 'SETTLEMENT', replayOf: find('unlisted').id });
    const change = async (from, to) => {
      const result = await db.query(
        "UPDATE audit_events SET action=$3 WHERE entity='local_batch' AND entity_id=$1 AND action=$2",
        [id, from, to],
      );
      assert.equal(result.rowCount, 1);
    };
    await change('REPLAY_STARTED', 'UNVERIFIED_START');
    for (let i = 0; i < 12 && (await store.pending()).length; i++) await worker.tick();
    await page.goto(root + '/operations?tab=Claims&run=' + id);
    const panel = page.getByRole('region', { name: 'Replay comparison' });
    await panel.getByText(/replay records disagree/).waitFor();
    assert.equal(await panel.getByRole('link', { name: 'Original exception' }).count(), 0);
    await checkPhonePanel(page, panel);
    await page.getByRole('link', { name: 'Inspect stopped run' }).click();
    const stopped = page.getByRole('alert').filter({ hasText: 'Reprocessing paused' });
    await stopped.waitFor();
    await checkPhonePanel(page, stopped);
    await stopped.getByRole('link', { name: 'Review run audit' }).click();
    await page.getByText('Stopped at replay check', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Search audit history').inputValue(), id);
    assert.equal(await page.getByText('Replay started', { exact: true }).count(), 0);
    await change('UNVERIFIED_START', 'REPLAY_STARTED');
    await page.reload();
    await page.getByRole('link', { name: 'Compare replay' }).click();
    await page.getByRole('link', { name: 'Inspect stopped run' }).click();
    const retry = page.waitForResponse((res) =>
      res.url().endsWith('/api/local-runs') && res.request().method() === 'POST',
    );
    await stopped.getByRole('button', { name: 'Retry run' }).click();
    assert.ok((await retry).ok());
    for (let i = 0; i < 12 && (await store.pending()).length; i++) await worker.tick();
    const [resumed] = await store.list(undefined, id);
    assert.equal(resumed.ready, true);
    assert.equal(resumed.claims.find((c) => c.scenario === 'unlisted').claim, 'HELD');
    assert.deepEqual(await original(), before);
    const replaceSource = async (sourceId) => {
      assert.equal((await db.query('UPDATE local_batches SET replay_of=$2 WHERE id=$1', [id, sourceId])).rowCount, 1);
    };
    const conflicts = async (team = 'Operations') =>
      (await store.alerts({ team, batch: id })).rows.filter((a) => a.kind === 'Replay evidence conflict');
    assert.deepEqual(await conflicts(), []);
    await replaceSource(find('unknown-provider').id);
    assert.deepEqual((await conflicts()).map((a) => [a.batch, a.claim]), [[id, null]]);
    assert.deepEqual(await conflicts('Engineering'), []);
    const alertsUrl = root + '/operations?alerts=0&alertTeam=Operations';
    await page.goto(alertsUrl);
    const openConflict = page.getByRole('button', { name: /Replay evidence conflict/ });
    await openConflict.click();
    await panel.getByText(/replay records disagree/).waitFor();
    assert.equal(await panel.getByRole('link', { name: 'Original exception' }).count(), 0);
    await panel.getByText(/Verify the original claim, run and scenario/).waitFor();
    await checkPhonePanel(page, panel);
    await page.getByRole('button', { name: 'Back to alerts' }).click();
    await page.waitForURL(alertsUrl);
    await openConflict.click();
    await panel.getByRole('link', { name: 'Review run audit' }).click();
    await page.getByText('Replay link unverified', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Compare replay' }).count(), 0);
    assert.equal(await page.getByLabel('Search audit history').inputValue(), id);
    await replaceSource(find('unlisted').id);
    assert.deepEqual(await conflicts(), []);
    await page.reload();
    await page.getByRole('link', { name: 'Compare replay' }).click();
    await panel.getByRole('link', { name: 'Review remaining exception' }).waitFor();
    console.log('Stopped replay opened the scoped audit and resumed after evidence recovery.');
    console.log(
      'Corrected and still-held replays linked matching claims. Siblings isolated, duplicate blocked, originals unchanged.',
    );
  } finally {
    await browser.close();
  }
}
