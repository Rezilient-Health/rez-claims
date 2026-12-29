import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.goto(root);
  await button('Employee session').click();
  await page.getByLabel('Employee role').selectOption('pricing');
  await button('Simulate sign-in').click();
  await page.locator('.employee-trigger').getByText('Pricing').waitFor();
  await page.goto(root + '/operations?tab=Access');
  const example = page.getByLabel('Directory example');
  await example.selectOption({ label: 'Employee · conflicting groups' });
  await page.getByText('Conflicting roles').waitFor();
  await example.selectOption({ label: 'Partner · file exchange only' });
  await page.getByText('Employee identity required').waitFor();
  await example.selectOption({ label: 'Employee · admin' });
  await page.getByText('Role granted · admin').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.getByLabel('Team view').inputValue(), 'Finance');
  await page.goto(root + '/operations?tab=Audit&view=Operations');
  await page.getByText('Audit access requires an admin or observer role.').waitFor();
  assert.equal(await page.locator('.operations-nav option[value="Audit"]').count(), 0);
  await page.goto(root + '/operations?tab=Employers');
  await page.getByText(/Employer setup requires administrator access/).waitFor();
  assert.equal((await page.request.get(root + '/api/employers')).status(), 403);
  await button('Employee session').click();
  await button('Sign out').click();
  await page.getByRole('heading', { name: 'Sign in to Operations' }).waitFor();
  assert.equal((await page.request.get(root + '/api/operations')).status(), 401);
  await page.goto(root + '/demo');
  await page.getByRole('navigation', { name: 'Demo pages' }).waitFor();
  await page.goto(root + '/operations');
  await button('Return to sandbox').click();
  await page.getByRole('navigation', { name: 'Operations' }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const phone = await browser.newPage({
    viewport: { width: 320, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  phone.setDefaultTimeout(8000);
  const session = async (role) => {
    const response = await phone.request.post(root + '/api/session', {
      headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': role },
    });
    assert.equal(response.status(), 200);
  };
  await session('admin');
  await phone.clock.install();
  await phone.goto(root + '/operations?tab=Reports');
  const totals = phone.getByRole('region', { name: 'Registered group payments' });
  await totals.waitFor({ timeout: 45000 });
  await phone.context().setOffline(true);
  await phone.waitForFunction(() => !navigator.onLine);
  await phone.clock.fastForward(30 * 60000 + 1000);
  await phone.getByText('Offline. Reconnect to verify employee access.').waitFor();
  assert.equal(await totals.count(), 0);
  assert.equal(await phone.locator('.employee-trigger').count(), 0);
  // The browser clock has advanced, while the local API is still on wall time.
  // A delayed response carrying the old expiry must not restore protected content.
  await phone.context().setOffline(false);
  await phone.getByText(/Session unavailable/).waitFor();
  assert.equal(await totals.count(), 0);
  await session('logout');
  await phone.getByRole('button', { name: 'Retry' }).tap();
  await phone.getByRole('heading', { name: 'Sign in to Operations' }).waitFor();
  assert.equal(await totals.count(), 0);
  await phone.getByRole('button', { name: 'Return to sandbox' }).tap();
  await totals.waitFor({ timeout: 45000 });
  await phone.close();
  console.log('Offline expiry, delayed session rejection and mobile recovery passed.');
  console.log('Employee session, sign-out, Demo isolation and sandbox reset passed.');
} finally {
  await browser.close();
}
