import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview } from '@rez-claims/api';
import { presentationActions } from './presentation-actions.mjs';
import { phoneWidths } from './phone-layout.mjs';

const browser = await chromium.launch();
const root = 'http://127.0.0.1:4311/demo';
try {
  for (const width of phoneWidths) {
    const dir = await mkdtemp(join(tmpdir(), 'claims-phone-'));
    const page = await browser.newPage({
      viewport: { width, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    page.setDefaultTimeout(8000);
    try {
      const demo = createPreview(dir);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/preview', async (route) => {
        const req = route.request();
        if (req.method() === 'POST') assert.ok(demo.update(req.postDataJSON()));
        await route.fulfill({ json: demo.list() });
      });
      const tap = async (target, label) => {
        await target.waitFor();
        await target.scrollIntoViewIfNeeded();
        const issues = await target.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return [
            ...(document.documentElement.scrollWidth > innerWidth ? ['page overflow'] : []),
            ...(rect.height < 44 || rect.width < 44
              ? ['small control ' + rect.width + 'x' + rect.height]
              : []),
            ...(rect.left < 0 || rect.right > innerWidth ? ['clipped control'] : []),
            ...[
              ...document.querySelectorAll(
                '.flow-detail,.next-step,.bank,.flow-lines>div,.pipe-grid,.pipe-detail,[role=dialog],dialog[open]',
              ),
            ]
              .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
              .map((n) => 'overflow ' + n.className),
          ];
        });
        assert.deepEqual(issues, [], width + 'px ' + label + ' ' + issues.join(', '));
        await target.tap();
      };
      await page.goto(root + '/queue');
      await tap(page.getByRole('link', { name: 'WM-10481', exact: true }), 'Open claim');
      await tap(page.getByRole('button', { name: /View steps/ }), 'View stages');
      assert.equal(await page.locator('#flow-stages li:visible').count(), 14);
      await tap(page.getByRole('button', { name: /Hide steps/ }), 'Hide stages');
      for (const action of presentationActions)
        await tap(page.getByRole('button', { name: action, exact: true }), action);
      await tap(page.getByRole('link', { name: 'View payments' }), 'View payments');
      assert.equal(demo.list().find((c) => c.id === 'WM-10481').stage, 'complete');
      const row = page.locator('.pipeline li').filter({ hasText: 'WM-10481' });
      await tap(row.getByRole('button', { name: 'Review 835' }), 'Review 835');
      const dialog = page.getByRole('dialog');
      await dialog
        .getByText(/WM-10481/)
        .first()
        .waitFor();
      await tap(dialog.getByRole('button', { name: 'Close' }), 'Close 835');
      await page.goto(root + '/pipeline');
      await tap(row.getByRole('button', { name: 'Review 837' }), 'Review 837');
      await dialog
        .getByText(/WM-10481/)
        .first()
        .waitFor();
      await tap(dialog.getByRole('button', { name: 'Close' }), 'Close 837');
      assert.deepEqual(errors, []);
      console.log(width + 'px touch workflow passed for all 18 actions and both documents');
    } finally {
      await page.close();
      await rm(dir, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
