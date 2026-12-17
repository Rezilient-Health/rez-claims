import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapLabEmployee } from '@rez-claims/domain/employee-mapping';

test('synthetic group grants one exact employee role', () => {
  for (const [group, role] of Object.entries({
    review: 'reviewer',
    pricing: 'pricing',
    benefits: 'benefits',
    finance: 'finance',
    admin: 'admin',
    audit: 'observer',
  })) {
    const id = 'lab-' + group;
    assert.equal(mapLabEmployee('employee', [id, id]).role, role);
    for (const kind of [null, 'partner', 'sandbox', undefined])
      assert.equal(mapLabEmployee(kind, [id]).role, null);
  }
});
test('missing, malformed, unknown and conflicting claims scopes deny access', () => {
  for (const groups of [
    null,
    [],
    'lab-admin',
    [['lab-admin']],
    ['constructor'],
    ['lab-review', 'lab-admin'],
    ['lab-admin', 'unknown'],
    ['lab-admin '],
    ['sandbox'],
    ['admin'],
  ])
    assert.equal(mapLabEmployee('employee', groups).role, null);
});
