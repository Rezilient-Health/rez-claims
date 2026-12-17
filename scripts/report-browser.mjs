import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = 'http://127.0.0.1:4311';
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto(root + '/operations?tab=Reports');
  const lab = p.getByRole('region', { name: 'Audience preview' });
  await lab.getByText('Net paid $30.00', { exact: true }).waitFor();
  const exportText = async (name) => {
    const link = lab.getByRole('link', { name });
    const href = await link.getAttribute('href');
    assert.ok(href.startsWith('/api/sample-report.csv?'));
    const q = new URL(href, root).searchParams;
    const [download] = await Promise.all([p.waitForEvent('download'), link.click()]);
    assert.equal(
      download.suggestedFilename(),
      'synthetic-' +
        ['group', 'audience', 'site', 'basis', 'from', 'through'].map((k) => q.get(k)).join('-') +
        '.csv',
    );
    const csv = await readFile(await download.path(), 'utf8');
    await download.delete();
    return csv;
  };
  assert.doesNotMatch(
    await exportText('Download employer sample CSV'),
    /SYN-P1|person,|encounter,/,
  );
  await lab.getByLabel('Report location').selectOption('north');
  await lab.getByText('Sample benchmark less allowed $45.00').waitFor();
  await lab.getByLabel('Preview audience').selectOption('carrier');
  await lab.getByText('SYN-P1 · SYN-C1').waitFor();
  const carrierFile = await exportText('Download carrier sample CSV');
  assert.match(carrierFile, /SYN-P1/);
  assert.doesNotMatch(carrierFile, /SYN-P2|SYN-P3/);
  await lab.getByLabel('Report group').selectOption('SYN-B');
  await lab.getByText('SYN-P3 · SYN-C4').waitFor();
  assert.doesNotMatch(await exportText('Download carrier sample CSV'), /SYN-P1/);
  await lab.getByLabel('Period start').fill('2027-01-01');
  await lab.getByRole('alert').waitFor();
  assert.equal(await lab.getByRole('link').count(), 0);

  await lab.getByLabel('Period start').fill('2026-01-21');
  await lab.getByLabel('Period end').fill('2026-01-21');
  await lab.getByLabel('Date basis').selectOption('payment');
  await lab.getByText('Net paid $100.00', { exact: true }).waitFor();
  const scoped = await exportText('Download carrier sample CSV');
  assert.match(scoped, /SYN-B,payment,2026-01-21,2026-01-21,north/);
  const path = await lab
    .getByRole('link', { name: 'Download carrier sample CSV' })
    .getAttribute('href');
  const logout = await p.request.post(root + '/api/session', {
    headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': 'logout' },
  });
  assert.ok(logout.ok());
  assert.equal((await p.request.get(root + path)).status(), 401);
  console.log(
    'Employer summary, carrier detail, date and group filters, browser downloads and signed-out link denial passed.',
  );
} finally {
  await browser.close();
}
