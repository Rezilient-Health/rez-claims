import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exercise } from './synthetic-exchange.mjs';
import { fake } from './fake-s3.mjs';
import { exercise835, verify835 } from './remittance-exchange.mjs';
import { collect835 } from './partner-835.mjs';
import { createHash } from 'node:crypto';
import { exampleRemittance } from '@rez-claims/x12/examples';
import { mixed837, reviewIntake } from './linked-intake.mjs';

test('fresh version-bound synthetic drop, archive, processing and pickup', async () => {
  const client = fake();
  const result = await exercise(client, {});
  assert.equal(client.keys.size, 5);
  assert.equal(client.reads.length, 5);
  assert.deepEqual(client.keys.get(result.inbound), client.keys.get(result.archive));
  assert.equal(JSON.parse(client.keys.get(result.output)).id, result.id);
  const manifest = JSON.parse(client.keys.get(result.processing + 'receipt.json'));
  assert.equal(manifest.index.sha256, manifest.sha256);
  assert.deepEqual(manifest.index.entries, [
    {
      group: '9',
      transaction: '01',
      version: 'FIXTURE',
      format: '837P',
      firstSegment: 3,
      lastSegment: 6,
    },
  ]);
  assert.ok(
    client.reads.indexOf(result.archive) < client.reads.indexOf(result.processing + 'receipt.json'),
  );
});
for (const fault of ['collision', 'changed', 'archive'])
  test('stop before processing on ' + fault, async () => {
    const client = fake(fault);
    await assert.rejects(
      exercise(client, {}),
      fault === 'archive' ? /INTAKE_FAILED/ : fault === 'changed' ? /SOURCE_CHANGED/ : /COLLISION/,
    );
    assert.ok(
      [...client.keys.keys()].every((k) => !k.includes('outbound') && !k.includes('processing')),
    );
    if (fault !== 'archive') assert.equal(client.reads.length, 0);
  });

for (const form of ['837P', '837I']) {
  test(form + ' partner verifies the versioned 835 and returns a matching 999', async () => {
    const client = fake();
    const result = await exercise835(client, {}, form);
    assert.equal(result.status, 'ACCEPTED');
    const report = JSON.parse(client.keys.get(result.manifest));
    assert.equal(report.pickedUp, true);
    assert.deepEqual(
      report.claims.map((c) => [c.cents, c.services]),
      [
        [12000, 2],
        [5500, 1],
      ],
    );
    assert.equal(report.cents, 17500);
    assert.equal(report.evidence.length, 3);
    const [archive, published, reply] = report.evidence;
    assert.equal(archive.sha256, published.sha256);
    assert.match(published.key, /exchange\/outbound\/.*\.835$/);
    assert.match(reply.key, /exchange\/inbound\/.*\.999$/);
    assert.ok(client.keys.get(published.key).includes('ST*835*'));
    assert.deepEqual(client.reads, [archive.key, published.key, reply.key, result.manifest]);
  });
}

for (const [status, partner] of [
  ['AWAITING_PICKUP', async () => {}],
  ['AWAITING_999', async (port) => port.pickup()],
  ['REJECTED', (port, form) => collect835(port, form, 'R')],
])
  test('separate publication from ' + status, async () => {
    const client = fake();
    const result = await exercise835(client, {}, '837P', partner);
    assert.equal(result.status, status);
    assert.equal(result.pickedUp, status !== 'AWAITING_PICKUP');
    assert.equal([...client.keys.keys()].filter((k) => k.includes('exchange/outbound/')).length, 1);
  });

for (const [fault, change, error] of [
  ['wrong group', (s) => s.replace('AK1*HP*1*', 'AK1*HP*2*'), /UNMATCHED_999/],
  ['wrong transaction', (s) => s.replace('AK2*835*0001', 'AK2*835*0002'), /UNMATCHED_999/],
  ['wrong sender', (s) => s.replace('SYN-PARTNER', 'SYN-INVALID'), /UNMATCHED_999/],
  ['wrong version reference', (s) => s.replaceAll(s.split('*')[13], '000000000'), /UNMATCHED_999/],
  ['contradiction', (s) => s.replace('IK5*A', 'IK5*R'), /INCONSISTENT_999/],
  ['truncation', (s) => s.slice(0, -1), /TRUNCATED_INTERCHANGE/],
])
  test('hold after ' + fault, async () => {
    const client = fake();
    await assert.rejects(
      exercise835(client, {}, '837I', (port, form) =>
        collect835({ ...port, reply: (b) => port.reply(Buffer.from(change(b.toString()))) }, form),
      ),
      error,
    );
    assert.equal(client.keys.size, 3);
  });
test('never overwrite a reply, infer pickup or acknowledge changed services', async () => {
  await assert.rejects(
    exercise835(fake(), {}, '837P', (port) => port.reply(Buffer.from('999'))),
    /INVALID_REPLY/,
  );
  await assert.rejects(
    exercise835(fake(), {}, '837P', async (port, form) => {
      await collect835(port, form);
      await collect835(port, form);
    }),
    /INVALID_TEST_KEY/,
  );
  for (const fault of ['collision', 'pickup', 'archive'])
    await assert.rejects(
      exercise835(fake(fault), {}, '837P'),
      /COLLISION|INTERRUPTED|CHECKSUM_MISMATCH/,
    );
  const client = fake();
  await assert.rejects(
    exercise835(client, {}, '837P', (port, form) =>
      collect835(
        {
          ...port,
          pickup: async () => Buffer.from((await port.pickup()).toString().replace('65.00', '65.01')),
        },
        form,
      ),
    ),
    /OUTPUT_MISMATCH/,
  );
  assert.equal(client.keys.size, 2);
});

test('independent readback pins archived files and checks retained digest', async () => {
  const client = fake();
  const { id, digest } = await exercise835(client, {}, '837I');
  const reader = inspectStore(client);
  assert.deepEqual(await verify835(reader, {}, id, digest), {
    id,
    form: '837I',
    claims: 2,
    cents: 17500,
    status: 'ACCEPTED',
  });
  await assert.rejects(verify835(reader, {}, id, '0'.repeat(64)), /CHECKSUM_MISMATCH/);
  await assert.rejects(verify835(reader, {}, '../' + id, digest), /INVALID_TEST_REFERENCE/);
  for (const bytes of client.keys.values()) {
    bytes[0] ^= 1;
    await assert.rejects(verify835(reader, {}, id, digest), /CHECKSUM_MISMATCH/);
    bytes[0] ^= 1;
  }
});

function inspectStore(client) {
  return {
    send: async ({ input, constructor }) => {
      if (constructor.name === 'ListObjectsV2Command') {
        assert.match(input.Prefix, /^rez-claims-demo\/exchange\/outbound\/[a-f0-9-]{36}\.$/);
        const matches = [...client.keys.keys()].filter((k) => k.startsWith(input.Prefix));
        return {
          Contents: matches.map((Key) => ({ Key })),
          IsTruncated: matches.length > input.MaxKeys,
        };
      }
      assert.equal(constructor.name, 'GetObjectCommand');
      assert.equal(input.VersionId, input.Key.endsWith('.json') ? undefined : 'version');
      const bytes = client.keys.get(input.Key);
      return {
        VersionId: 'version',
        ContentLength: bytes.length,
        Body: { transformToByteArray: async () => bytes },
      };
    },
  };
}

for (const form of ['837P', '837I']) {
  for (const [timing, milestone, due] of [
    ['INITIATION', 'INITIATED', true],
    ['SETTLEMENT', 'INITIATED', false],
    ['SETTLEMENT', 'SETTLED', true],
  ])
    test(form + ' mixed file ' + timing + ' at ' + milestone, async () => {
      const store = fake();
      const reader = inspectStore(store);
      const { id, digest, manifest } = await exercise835(store, {}, form, undefined, {
        timing,
        milestone,
      });
      const report = JSON.parse(store.keys.get(manifest));
      const state = due ? 'DUE' : 'AWAITING_SETTLEMENT';
      assert.deepEqual(
        report.intake.decisions.map((d) => d.status),
        [state, state, 'HOLD_MISSING_RATE', 'REJECTED_IDENTIFIER'],
      );
      assert.deepEqual(await verify835(reader, {}, id, digest), {
        id,
        form,
        claims: due ? 2 : 0,
        cents: due ? 17500 : 0,
        status: due ? 'ACCEPTED' : 'NOT_DUE',
      });
      const prefix = 'rez-claims-demo/exchange/outbound/' + id + '.';
      const text = store.keys.get(prefix + '277CA').toString();
      assert.match(text, /TRN\*2\*SYN-REJECT~STC\*A6:755:IL/);
      assert.match(text, /TRN\*2\*SYN-HOLD~STC\*A2:20:PR/);
      assert.ok(store.keys.get(prefix + '999').includes('AK9*A*4*4*4'));
      if (due) {
        const paid = store.keys.get(prefix + '835').toString();
        assert.deepEqual(
          [...paid.matchAll(/CLP\*([^*]+)/g)].map((m) => m[1]),
          ['SYN-A', 'SYN-B'],
        );
      } else assert.equal([...store.keys.keys()].filter((k) => k.endsWith('.835')).length, 0);
      store.keys.set(prefix + 'extra.835', Buffer.from('unexpected'));
      await assert.rejects(verify835(reader, {}, id, digest), /OUTBOUND_INVENTORY_MISMATCH/);
      store.keys.delete(prefix + 'extra.835');
      for (const bytes of store.keys.values()) {
        bytes[0] ^= 1;
        await assert.rejects(verify835(reader, {}, id, digest), /CHECKSUM_MISMATCH/);
        bytes[0] ^= 1;
      }
    });
  test(form + ' missing, duplicate, extraneous and altered allocations stop release', () => {
    const raw = mixed837(form, '000004555');
    const receipt = { size: raw.length, sha256: createHash('sha256').update(raw).digest('hex') };
    for (const change of [
      (b) => b.claims.pop(),
      (b) => b.claims.push(b.claims[0]),
      (b) => b.claims.push({ ...b.claims[0], reference: 'SYN-HOLD' }),
      (b) => b.claims[1].lines[0].billed++,
      (b) => (b.claims[0].lines[0].procedure = '71046'),
      (b) => b.amount++,
    ]) {
      const { batch } = exampleRemittance(form);
      change(batch);
      assert.throws(
        () => reviewIntake(raw, receipt, form, batch, 'SETTLEMENT', 'SETTLED'),
        /INVENTORY_MISMATCH|ALLOCATION_MISMATCH/,
      );
    }
  });
}
