import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPreview } from '@rez-claims/api';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyDemoHistory } from './demo-history.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'demo-journal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const preview = createPreview(dir);
  const saved = () => readFileSync(join(dir, 'review-history.json'));
  const apply = (action) => {
    const c = preview.list().find((row) => row.id === 'WM-10472');
    assert.ok(preview.update({ id: c.id, revision: c.history.length, action }));
  };
  apply('Resolve hold');
  return { saved, active: preview.list, apply };
}

test('read-only handoff distinguishes persisted fixture steps and detects rollback of both copies', async (t) => {
  const { saved, active, apply } = fixture(t);
  const original = saved();
  const first = await verifyDemoHistory(undefined, saved, active);
  assert.equal(first.verified, true);
  assert.equal(first.savedActions, 1);
  assert.ok(first.savedGeneratedSteps > 0);
  assert.equal(first.unsavedFixtureSteps, 0);
  assert.deepEqual(saved(), original);
  const older = active();
  apply('Approve claim');
  const next = await verifyDemoHistory(undefined, saved, active);
  assert.equal(next.savedActions, 2);
  assert.deepEqual(await verifyDemoHistory(next.sha256, saved, active), next);
  assert.deepEqual(
    await verifyDemoHistory(
      next.sha256,
      () => original,
      () => older,
    ),
    { verified: false, step: 'fingerprint' },
  );
});
test('detects concurrent writes and equal-length changes to evidence or available decisions', async (t) => {
  const { saved, active, apply } = fixture(t);
  for (const change of [
    (c) => (c.history.at(-1).transition.reason = 'changed'),
    (c) => (c.flowActions = []),
    (c) => (c.status = 'Reviewed'),
  ]) {
    const live = active();
    change(live.find((c) => c.id === 'WM-10472'));
    assert.deepEqual(await verifyDemoHistory(undefined, saved, () => live), {
      verified: false,
      step: 'preview_mismatch',
    });
  }
  const changed = await verifyDemoHistory(undefined, saved, () => {
    apply('Approve claim');
    return active();
  });
  assert.deepEqual(changed, { verified: false, step: 'journal_changed' });
});
test('bad journals, missing volumes and service errors fail without printing claim material', async (t) => {
  const { saved, active } = fixture(t);
  const fail = () => {
    throw Error('sensitive');
  };
  const invalid = JSON.parse(saved());
  invalid.at(-1).revision++;
  for (const [read, queue, step] of [
    [fail, active, 'journal_read'],
    [saved, fail, 'preview_read'],
    [() => Buffer.from('sensitive'), active, 'journal_replay'],
    [() => Buffer.from(JSON.stringify(invalid)), active, 'journal_replay'],
  ])
    assert.deepEqual(await verifyDemoHistory(undefined, read, queue), { verified: false, step });
});

test('a saved human confirmation cannot be attributed to generated fixture history', async (t) => {
  const { saved, active } = fixture(t);
  const events = JSON.parse(saved());
  events.at(-1).generated = true;
  const live = active();
  live.find((c) => c.id === 'WM-10472').history.at(-1).generated = true;
  assert.deepEqual(
    await verifyDemoHistory(
      undefined,
      () => Buffer.from(JSON.stringify(events)),
      () => live,
    ),
    { verified: false, step: 'fixture_provenance' },
  );
});
