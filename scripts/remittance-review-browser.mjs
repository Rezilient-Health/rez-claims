import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

export async function reviewInBrowser(folder, packet) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ offline: true, hasTouch: true });
    await page.goto(pathToFileURL(join(folder, 'review.html')).href);
    assert.ok(await page.locator('img').evaluate((img) => img.naturalWidth > 0));
    const worksheet = page.getByRole('link', { name: 'Blank comparison worksheet' });
    const [download] = await Promise.all([page.waitForEvent('download'), worksheet.click()]);
    assert.equal(download.suggestedFilename(), 'worksheet.csv');
    assert.equal(await download.failure(), null);
    const [feedback] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Download feedback sheet' }).tap(),
    ]);
    assert.equal(feedback.suggestedFilename(), 'feedback.csv');
    assert.deepEqual(await readFile(await feedback.path()), await readFile(join(folder, 'feedback.csv')));
    const rows = packet.flatMap((run) => run.rows);
    await page.getByText(/Partner acceptance pending/).tap();
    await page.getByText(/Verify dedicated S3 paths/).waitFor();
    const cards = page.locator('article');
    assert.equal(await cards.count(), 4);
    for (const width of [320, 390, 430, 820, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      for (const [i, row] of rows.entries()) {
        const card = cards.nth(i);
        await card.locator('summary').tap();
        const text = await card.innerText();
        assert.ok(text.includes((row.type === '837P' ? '000000001' : '000000002') + ' / 9 / 01'));
        assert.ok(text.includes('1 / 1 / 4') && text.includes('835 service lines'));
        assert.ok(
          text.includes(row.claim) && text.includes(row.trace) && text.includes(row.bankReference),
        );
        assert.ok(text.includes('$' + (row.paid / 100).toFixed(2) + ' paid'));
        assert.ok(text.includes('Clearinghouse response to the 835'));
        for (const kind of ['999', '277CA']) {
          assert.ok(
            text.includes(row.intake[kind].documentId) && text.includes(row.intake[kind].sha256),
          );
        }
        const sequence = await card.locator('ol li strong').allTextContents();
        assert.equal(sequence.length, 7);
        assert.equal(sequence[3], i < 2 ? '835 published' : 'Payment settled');
        assert.equal(sequence[4], i < 2 ? 'Payment settled' : '835 published');
        assert.ok(text.includes('simulated approver') && text.includes(row.timeline[6].at));
        const prefix = packet[Math.floor(i / 2)].trigger.toLowerCase() + '-' + row.type;
        assert.deepEqual(
          await card.locator('a').evaluateAll((links) => links.map((a) => a.getAttribute('href'))),
          [
            prefix + '-input.json',
            prefix + '-835.json',
            prefix + '-999.json',
            prefix + '-277CA.json',
          ],
        );
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [...document.querySelectorAll('a,summary')].every(
                (el) => el.getBoundingClientRect().height >= 44,
              ),
          ),
        );
        await card.locator('summary').tap();
      }
    }
    await page.getByRole('link', { name: 'At settlement' }).tap();
    assert.ok(page.url().endsWith('#settlement'));
    console.log('Offline review passed for all four cases at five widths.');
  } finally {
    await browser.close();
  }
}
