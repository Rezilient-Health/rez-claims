import assert from 'node:assert/strict';

export async function confirmEvidence(panel, inspected = false) {
  const next = panel.getByRole('button', { name: 'Confirm review and continue' });
  await next.waitFor();
  assert.ok(await next.isDisabled());
  const check = panel.getByRole('checkbox', { name: /I reviewed the evidence/ });
  if (!inspected) {
    assert.ok(await check.isDisabled());
    await panel.getByRole('button', { name: 'Show evidence', exact: true }).click();
  }
  assert.ok(!(await check.isChecked()));
  await check.check();
  await next.click();
  await panel.getByRole('button', { name: /Review confirmed/ }).waitFor();
}
