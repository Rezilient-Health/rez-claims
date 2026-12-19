import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareExamples, exampleIds } from '@rez-claims/x12/examples';

const profile = {
  ...exampleIds, environment: 'Test', professional: true, institutional: true, remittance: true,
  guides: { '837P': '005010X222A1', '837I': '005010X223A2', '835': '005010X221A1' },
} as const;
const statuses = (changes: Partial<Parameters<typeof compareExamples>[0]>) =>
  compareExamples({ ...profile, ...changes }).map(r => r.status);

test('fixed examples reverse the 835 address and compare each guide independently', () => {
  const result = compareExamples(profile);
  assert.deepEqual(result.map(r => r.status), ['Matched','Matched','Matched']);
  assert.deepEqual(result.map(r => r.checks.find(c => c.field === 'Sender ID')?.actual),
    ['SYN-PARTNER','SYN-PARTNER','SYN-REZ']);
  assert.deepEqual(statuses({ guides: { ...profile.guides, '837I': 'OTHER' } }), ['Matched','Mismatch','Matched']);
  assert.deepEqual(statuses({ professional: false, remittance: false }), ['Excluded','Matched','Excluded']);
  assert.deepEqual(statuses({ environment: 'Production' }), Array(3).fill('Mismatch'));
});

test('every missing or conflicting identifier prevents a match without changing the samples', () => {
  for (const field of Object.keys(exampleIds)) {
    assert.deepEqual(statuses({ [field]: '' }), Array(3).fill('Incomplete'));
    const changed = compareExamples({ ...profile, [field]: 'OTHER' });
    assert.deepEqual(changed.map(r => r.status), Array(3).fill('Mismatch'));
    for (const row of changed) assert.ok(!row.text.includes('OTHER'));
  }
});
