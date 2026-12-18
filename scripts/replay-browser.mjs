import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checkPhonePanel } from './phone-layout.mjs';

// Called only with the disposable store and preview created by isolated-operations.
export async function verifyReplays(store) {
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
      const sibling = batch.claims.find((c) => c.scenario === 'zero-pay');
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
    console.log(
      'Corrected and still-held replays linked matching claims. Siblings isolated, duplicate blocked, originals unchanged.',
    );
  } finally {
    await browser.close();
  }
}
