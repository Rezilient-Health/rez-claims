import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exercise } from './synthetic-exchange.mjs';
import { fake } from './fake-s3.mjs';
import {
  exercise835,
  recordCollision,
  recordResend,
  verifyResend,
  recordCorrection,
  verifyCorrection,
  verify835,
  verifyResponses,
  followUp835,
} from './remittance-exchange.mjs';
import { collect835 } from './partner-835.mjs';
import { createHash } from 'node:crypto';
import { exampleRemittance } from '@rez-claims/x12/examples';
import {
  sender837,
  senderControl,
  corrected837,
  mixed837,
  reviewIntake,
} from './linked-intake.mjs';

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
    let delivery;
    await assert.rejects(
      exercise835(client, {}, '837I', (port, form) =>
        collect835({ ...port, reply: (b) => port.reply(Buffer.from(change(b.toString()))) }, form),
      ),
      (err) => {
        assert.match(err.message, error);
        delivery = err.delivery;
        return true;
      },
    );
    assert.equal(client.keys.size, 4);
    const reader = inspectStore(client);
    assert.equal((await verify835(reader, {}, delivery.id, delivery.digest)).status, 'REVIEW_REQUIRED');
    const corrected = await followUp835(reader, {}, delivery);
    assert.equal((await verifyResponses(reader, {}, corrected)).status, 'ACCEPTED');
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
        assert.match(
          input.Prefix,
          /^rez-claims-demo\/(?:exchange\/outbound\/[a-f0-9-]{36}(?:-correction-0004|-collision|-resend)?\.|processing\/[a-f0-9-]{36}\/response-|exchange\/inbound\/[a-f0-9-]{36}\.)$/,
        );
        const matches = [...client.keys.keys()].filter((k) => k.startsWith(input.Prefix));
        return {
          Contents: matches.map((Key) => ({ Key })),
          IsTruncated: matches.length > input.MaxKeys,
        };
      }
      if (constructor.name === 'PutObjectCommand' || input.IfMatch)
        return client.send({ input, constructor });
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

for (const form of ['837I', '837P']) {
  test(
    form + ' delayed pickup and 999 reuse the original delivery and preserve deadlines',
    async (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: 100000 });
      const store = fake(),
        client = inspectStore(store);
      const ref = await exercise835(store, {}, form, async () => {}, {
        timing: 'SETTLEMENT',
        milestone: 'SETTLED',
      });
      const check = (receipt) => verifyResponses(client, {}, receipt, { replyWindowMs: 1000 });
      const original = new Map(store.keys);
      assert.equal((await check(ref)).timing, 'PENDING');
      const picked = await followUp835(client, {}, ref, (port) => port.pickup());
      assert.equal((await check(picked)).status, 'AWAITING_999');
      await assert.rejects(check(ref), /RESPONSE_INVENTORY_MISMATCH/);
      t.mock.timers.tick(1000);
      assert.equal((await check(picked)).timing, 'PENDING');
      t.mock.timers.tick(1);
      assert.equal((await check(picked)).timing, 'OVERDUE');
      const accepted = await followUp835(client, {}, picked);
      assert.equal((await check(accepted)).timing, 'LATE');
      const repeated = await followUp835(client, {}, accepted);
      const result = await check(repeated);
      assert.equal(result.status, 'ACCEPTED');
      assert.deepEqual(
        result.history.map((r) => r.event),
        ['PICKED_UP', 'ACCEPTED', 'DUPLICATE'],
      );
      const conflict = await followUp835(client, {}, repeated, (port, f) => collect835(port, f, 'R'));
      assert.equal((await check(conflict)).status, 'CONFLICT');
      assert.equal((await check(await followUp835(client, {}, conflict))).status, 'CONFLICT');
      for (const [key, data] of original) assert.deepEqual(store.keys.get(key), data);
      assert.equal([...store.keys.keys()].filter((k) => k.endsWith('.835')).length, 2);
    },
  );
}

test('quarantine malformed and misrouted replies, retain rejection evidence and block stale writers', async () => {
  const store = fake(),
    client = inspectStore(store);
  const ref = await exercise835(store, {}, '837P', (port) => port.pickup());
  const alter = (fn) => (port, f) =>
    collect835({ ...port, reply: (b) => port.reply(Buffer.from(fn(b.toString()))) }, f);
  const malformed = await followUp835(
    client,
    {},
    ref,
    alter((s) => s.slice(0, -1)),
  );
  const wrong = await followUp835(
    client,
    {},
    malformed,
    alter((s) => s.replace('AK1*HP*1', 'AK1*HP*2')),
  );
  assert.equal((await verifyResponses(client, {}, wrong)).status, 'REVIEW_REQUIRED');
  const count = store.keys.size;
  await assert.rejects(followUp835(client, {}, malformed), /INVENTORY_MISMATCH/);
  assert.equal(store.keys.size, count);
  const rejected = await followUp835(client, {}, wrong, (port, f) => collect835(port, f, 'R'));
  const result = await verifyResponses(client, {}, rejected);
  assert.equal(result.status, 'REJECTED');
  assert.deepEqual(
    result.history.map((row) => row.event),
    ['MALFORMED', 'UNMATCHED', 'REJECTED'],
  );
  assert.equal(
    (await verifyResponses(client, {}, await followUp835(client, {}, rejected))).status,
    'CONFLICT',
  );
  await assert.rejects(
    verifyResponses(client, {}, { ...rejected, receipts: rejected.receipts.toReversed() }),
    /CHECKSUM_MISMATCH/,
  );
  store.keys.get('rez-claims-demo/exchange/inbound/' + ref.id + '.response-1.999')[0] ^= 1;
  await assert.rejects(verifyResponses(client, {}, rejected), /CHECKSUM_MISMATCH/);
});

test('no follow-up for a deferred file or an unrecorded inbound object', async () => {
  const store = fake(),
    client = inspectStore(store);
  const held = await exercise835(store, {}, '837I', undefined, {
    timing: 'SETTLEMENT',
    milestone: 'INITIATED',
  });
  await assert.rejects(followUp835(client, {}, held), /NO_RELEASE/);
  const ref = await exercise835(store, {}, '837I', (port) => port.pickup());
  store.keys.set(
    'rez-claims-demo/exchange/inbound/' + ref.id + '.response-1.999',
    Buffer.from('partial'),
  );
  await assert.rejects(followUp835(client, {}, ref), /INVENTORY_MISMATCH/);
});

test('a later rejection invalidates a standalone acceptance check', async () => {
  const store = fake(),
    client = inspectStore(store);
  const ref = await exercise835(store, {}, '837P');
  const conflict = await followUp835(client, {}, ref, (port, f) => collect835(port, f, 'R'));
  await assert.rejects(verify835(client, {}, ref.id, ref.digest), /INVENTORY_MISMATCH/);
  assert.equal((await verifyResponses(client, {}, conflict)).status, 'CONFLICT');
});

for (const form of ['837P', '837I']) {
  test(
    form +
      ' verified 277CA correction isolates one rejected claim without paying its siblings again',
    async () => {
      const store = fake(),
        reader = inspectStore(store);
      const source = await exercise835(store, {}, form, undefined, {
        timing: 'SETTLEMENT',
        milestone: form === '837I' ? 'INITIATED' : 'SETTLED',
      });
      const prior = JSON.parse(store.keys.get(source.manifest));
      const original = new Map([...store.keys].map(([k, v]) => [k, Buffer.from(v)]));
      const control = String(((Number(prior.control) + 10) % 999999999) + 1).padStart(9, '0');
      const bytes = corrected837(form, control, source.id);
      for (const invalid of [
        mixed837(form, control),
        corrected837(form, control, '00000000-0000-0000-0000-000000000000'),
        corrected837(form, prior.intake.original, source.id),
        corrected837(form, prior.control, source.id),
        Buffer.from(bytes.toString().replace('SYN-SUB', 'SYN-BAD')),
        Buffer.from(bytes.toString().replace('SYN-REJECT', 'SYN-OTHER')),
        Buffer.from(bytes.toString().replace('71046', '71047')),
      ]) {
        await assert.rejects(recordCorrection(reader, {}, source, invalid), /CORRECTION|MISMATCH/);
        assert.deepEqual(store.keys, original);
      }
      const ref = await recordCorrection(reader, {}, source, bytes);
      const result = await verifyCorrection(reader, {}, ref);
      assert.equal(result.status, 'INTAKE_ACCEPTED');
      assert.equal(result.next, 'VERIFY_ELIGIBILITY');
      assert.equal(result.interchange, control);
      assert.equal(result.rejected.reference, 'SYN-REJECT');
      assert.equal(result.rejected.status, 'REJECTED_IDENTIFIER');
      for (const [key, value] of original) assert.deepEqual(store.keys.get(key), value);
      assert.equal(store.keys.size, original.size + 6);
      await assert.rejects(recordCorrection(reader, {}, source, bytes));
      assert.equal(store.keys.size, original.size + 6);
      assert.equal((await verify835(reader, {}, source.id, source.digest)).status, source.status);
      for (const [key, value] of store.keys) {
        if (!key.includes('correction') && !key.endsWith('.277CA')) continue;
        value[0] ^= 1;
        await assert.rejects(verifyCorrection(reader, {}, ref), /CHECKSUM_MISMATCH/);
        value[0] ^= 1;
      }
      store.keys.set(
        'rez-claims-demo/exchange/outbound/' + source.id + '-correction-0004.835',
        Buffer.from('unexpected'),
      );
      await assert.rejects(verifyCorrection(reader, {}, ref), /CORRECTION_INVENTORY_MISMATCH/);
    },
  );
}

for (const form of ['837P', '837I']) {
  test(
    form + ' rejects only the reused envelope and requires a linked unchanged resend',
    async () => {
      const store = fake();
      const reader = inspectStore(store);
      const source = await exercise835(store, {}, form, undefined, {
        timing: 'SETTLEMENT',
        milestone: form === '837I' ? 'INITIATED' : 'SETTLED',
      });
      const prior = JSON.parse(store.keys.get(source.manifest));
      const original = prior.intake.original;
      const before = new Map([...store.keys].map(([k, v]) => [k, Buffer.from(v)]));
      const collision = sender837(form, original, source.id);
      const control = senderControl(original);
      const corrected = sender837(form, control, source.id);
      await assert.rejects(recordCollision(reader, {}, source, mixed837(form, original)));
      await assert.rejects(recordCollision(reader, {}, source, corrected));
      await assert.rejects(recordResend(reader, {}, source, corrected));
      assert.deepEqual(store.keys, before);
      const rejected = await recordCollision(reader, {}, source, collision);
      const root = 'rez-claims-demo/exchange/outbound/' + source.id;
      const ta1 = store.keys.get(root + '-collision.TA1');
      assert.ok(ta1.toString().includes('TA1*' + original + '*261218*1200*R*025~'));
      assert.equal(store.keys.size, before.size + 4);
      ta1[0] ^= 1;
      await assert.rejects(recordResend(reader, {}, rejected, corrected), /CHECKSUM_MISMATCH/);
      ta1[0] ^= 1;
      for (const invalid of [
        collision,
        corrected837(form, control, source.id),
        sender837(form, prior.control, source.id),
        sender837(form, control, '00000000-0000-0000-0000-000000000000'),
        Buffer.from(corrected.toString().replace('71046', '71047')),
      ])
        await assert.rejects(recordResend(reader, {}, rejected, invalid));
      assert.equal(store.keys.size, before.size + 4);
      const ref = await recordResend(reader, {}, rejected, corrected);
      const decision = await verifyResend(reader, {}, ref);
      assert.equal(decision.parent, rejected.collision);
      assert.equal(decision.next, 'VERIFY_ELIGIBILITY');
      assert.equal(decision.status, 'INTAKE_ACCEPTED');
      assert.equal(decision.interchange, control);
      assert.equal(store.keys.size, before.size + 10);
      for (const [key, value] of before) assert.deepEqual(store.keys.get(key), value);
      await assert.rejects(recordResend(reader, {}, rejected, corrected));
      await assert.rejects(recordCollision(reader, {}, source, collision));
      for (const [key, file] of store.keys) {
        if (before.has(key)) continue;
        file[0] ^= 1;
        await assert.rejects(verifyResend(reader, {}, ref), /CHECKSUM_MISMATCH/);
        file[0] ^= 1;
      }
      for (const extra of ['-collision.999', '-collision.277CA', '-resend.835']) {
        store.keys.set(root + extra, Buffer.from('unexpected'));
        await assert.rejects(verifyResend(reader, {}, ref), /CORRECTION_INVENTORY_MISMATCH/);
        store.keys.delete(root + extra);
      }
    },
  );
}

test('sender control allocation wraps without zero or overlap with the original responses', () => {
  for (const original of ['000000001', '000000004', '999999999']) {
    const range = Array.from({ length: 10 }, (_, i) => senderControl(original, i - 4));
    assert.equal(new Set(range).size, 10);
    assert.ok(range.every((c) => /^\d{9}$/.test(c) && Number(c) > 0));
    assert.equal(range[4], original);
  }
});
