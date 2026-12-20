import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { planNote } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids }) => {
    const receipts = createReceiptStore(lab.url);
    const claims = await Promise.all(
      ids.map(async (id) =>
        (await store.list(undefined, id))[0].claims.find((c) => c.scenario === 'zero-pay'),
      ),
    );
    const [claim, second] = claims;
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
        await store.command(
          {
            action: 'review_update',
            operation: step === 'REQUEST' ? 'ASSIGN' : 'NOTE',
            id: c.id,
            version: c.version++,
            owner: 'REVIEWER',
            note: planNote(step),
            planCheck: { step, confirmed: true, ...(step === 'DRAFT' && { reference }) },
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
          const open = async (i) =>
            page.goto(origin + '/runs?batch=' + ids[i] + '&claim=' + claims[i].id);
          await open(0);
          await button('Create plan change request').click();
          await page.getByText('View linked request').waitFor();
          const [proposal] = (await store.planLibrary()).events;
          const link = {
            action: 'link',
            claim: second.id,
            target: proposal.id,
            revision: second.version,
          };
          await assert.rejects(store.planChange({ ...link, revision: 0 }, 'reviewer'));
          await assert.rejects(store.planChange(link, 'finance'));
          await open(1);
          await button('Link existing change request').click();
          await page.getByText('View linked request').click();
          await page.getByText('Linked claims · 2').waitFor();
          const publish = { action: 'publish', target: proposal.id, confirmed: true };
          await assert.rejects(store.planChange(publish, 'benefits'));
          const publishButton = button('Publish for comparison');
          assert.ok(await publishButton.isDisabled());
          for (const width of [1440, 320]) {
            await page.setViewportSize({ width, height: 850 });
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
            if (process.env.PLAN_MANAGER_SHOTS)
              await page
                .getByRole('region', { name: 'Plan manager' })
                .screenshot({ path: process.env.PLAN_MANAGER_SHOTS + width + '.png' });
          }
          await page.getByLabel(/I checked the source, effective dates/).check();
          await publishButton.click();
          await page.getByText(/Decision recorded/).waitFor();
          await assert.rejects(store.planChange(publish, 'sandbox'));
          for (const c of claims) {
            const result = await store.planFinding(c.id, 'reviewer');
            assert.equal(result.status, 'Matched');
            assert.equal(result.version, 1);
            assert.equal(result.revision, c.version);
          }
          await page.setViewportSize({ width: 1440, height: 900 });
          await open(0);
          await page.getByText(/Plan lookup · Matched/).waitFor();
          const next = {
            action: 'propose',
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
          const draft = await store.planChange(next, 'benefits');
          await store.planChange({ action: 'reject', confirmed: true, target: draft.id }, 'sandbox');
          assert.equal((await store.planFinding(claim.id, 'reviewer')).version, 1);
          await assert.rejects(
            lab.db.query('DELETE FROM local_plan_events WHERE id=$1', [proposal.id]),
            /immutable/,
          );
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
