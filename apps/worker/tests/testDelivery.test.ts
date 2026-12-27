import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { buildTestRemittance } from '@rez-claims/x12';
import { publishTest835, testDeliveryStatus, trackTest835 } from '@rez-claims/worker';

for (const form of ['837P', '837I'] as const)
  test(form + ' release, pickup, response, retry and late evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'claims-remit-'));
    try {
      const files = await LocalFolderExchangeAdapter.create(root);
      const payee = 'SYN-P1',
        control = '000000101',
        trace = 'SYN-T1',
        revision = 'SYN-V1';
      const amounts = { billed: 10000, paid: 7500, responsibility: 0 };
      const batch = {
        payee,
        control,
        trace,
        amount: 7500,
        claims: [
          {
            payee,
            form,
            ...amounts,
            reference: 'SYN-C',
            control: 'SYN-R',
            lines: [
              {
                ...amounts,
                reference: 'SYN-L',
                contractual: 2500,
                units: 1,
                procedure: '99213',
                modifiers: ['25', 'GT'],
                date: '2026-12-08',
                ...(form === '837I' && { revenue: '0450' }),
              },
            ],
          },
        ],
      };
      const profile = {
        enabled: true as const,
        revision,
        payee,
        form,
        payment: { revision, claims: structuredClone(batch.claims), trace, control, cents: 7500 },
      };
      const bytes = buildTestRemittance(batch, profile);
      assert.match(new TextDecoder().decode(bytes), /SVC\*HC:99213:25:GT\*/);
      const reordered = structuredClone(batch);
      reordered.claims[0]!.lines[0]!.modifiers.reverse();
      await assert.rejects(publishTest835(files, reordered, profile), /ALLOCATION_MISMATCH/);
      const changed = structuredClone(batch);
      changed.claims[0]!.lines[0]!.units = 2;
      await assert.rejects(publishTest835(files, changed, profile), /ALLOCATION_MISMATCH/);
      assert.deepEqual(await readdir(join(root, 'archive')), []);
      const digest = createHash('sha256').update(bytes).digest('hex');
      const release = {
        role: 'finance',
        employee: 'SYN-F',
        revision,
        confirmed: true,
        digest,
        route: 'local-test',
        timing: 'SETTLEMENT',
        milestone: 'SETTLED',
      } as const;
      await assert.rejects(publishTest835(files, batch, profile), /RELEASE_HELD/);
      for (const patch of [
        { revoked: true },
        { digest: 'bad' },
        { revision: 'SYN-V2' },
        { milestone: 'INITIATED' as const },
      ]) {
        await assert.rejects(
          publishTest835(files, batch, profile, { ...release, ...patch }),
          /RELEASE_HELD/,
        );
      }
      assert.deepEqual(await readdir(join(root, 'outbound')), []);
      const approved =
        form === '837P'
          ? release
          : { ...release, timing: 'INITIATION' as const, milestone: 'INITIATED' as const };
      const send = () => publishTest835(files, batch, profile, approved);
      const race = await Promise.allSettled([send(), send()]);
      assert.ok(race.some((r) => r.status === 'fulfilled'));
      for (const result of race)
        if (result.status === 'rejected') assert.match(result.reason.message, /VERIFY_PUBLICATION/);
      const receipt = await send();
      const clock = { sent: 1, due: 6 };
      const event = { key: receipt.key, digest, trace, at: 3 };
      const ack = { ...event, at: 7, response: form === '837P' ? '999_ACCEPTED' : 'TA1_REJECTED' };
      const track = (change?: Parameters<typeof trackTest835>[3]) => trackTest835(files, receipt, 10, change);
      await assert.rejects(track(event), /DELIVERY/);
      assert.equal((await track(clock)).status, 'Awaiting pickup');
      await assert.rejects(track({ ...clock, due: 9 }), /CONFLICT/);
      await assert.rejects(track(ack), /DELIVERY/);
      await assert.rejects(track({ ...event, trace: 'SYN-OTHER' }), /DELIVERY/);
      assert.equal(testDeliveryStatus(receipt, 1, 6, 10, ack, ack).status, 'Verify exchange evidence');
      const contradictory = { ...ack, rejected: true };
      await assert.rejects(track(contradictory), /DELIVERY/);
      await assert.rejects(trackTest835(files, { ...receipt, employee: 'SYN-OTHER' }, 10), /PUBLICATION/);
      let traceReads = 0;
      const reread = { ...batch, get trace() { return traceReads++ ? 'SYN-OTHER' : trace; } };
      assert.deepEqual(await publishTest835(files, reread, profile, approved), receipt);
      assert.deepEqual(await readdir(join(root, 'outbound')), [receipt.key]);
      assert.deepEqual(await readFile(join(root, 'outbound', receipt.key)), Buffer.from(bytes));
      assert.deepEqual(
        JSON.parse(await readFile(join(root, 'archive', 'approval-' + control + '.json'), 'utf8')),
        receipt,
      );
      await assert.rejects(
        publishTest835(files, batch, profile, { ...approved, employee: 'SYN-X' }),
        /OBJECT_CONTENT_CONFLICT/,
      );
      const reissue = async (control: string, trace: string) => {
        const next = { ...batch, control, trace };
        const config = { ...profile, payment: { ...profile.payment, control, trace } };
        const digest = createHash('sha256').update(buildTestRemittance(next, config)).digest('hex');
        return publishTest835(files, next, config, { ...approved, digest });
      };
      // A restored outbound file can outlive both private indexes.
      const indexes = [join(root, 'archive', 'approval-' + control + '.json'),
        join(root, 'archive', 'trace-' + createHash('sha256').update(trace).digest('hex') + '.json')];
      const outbound = join(root, 'outbound', receipt.key);
      const stored = await readFile(indexes[0]!);
      try {
        await writeFile(outbound, 'damaged');
        await assert.rejects(reissue('000000108', 'SYN-T8'), /VERIFY_PUBLICATION/);
        await writeFile(outbound, bytes);
        for (const path of indexes) await rm(path);
        await assert.rejects(reissue('000000108', trace), /VERIFY_PUBLICATION/);
        assert.deepEqual(await readdir(join(root, 'outbound')), [receipt.key]);
        for (const patch of [{ role: 'claims' }, { confirmed: false }, { employee: '' },
          { revision: '' }, { timing: 'SETTLEMENT', milestone: 'INITIATED' }]) {
          const damaged = { ...receipt, ...patch };
          for (const path of indexes) await writeFile(path, JSON.stringify(damaged));
          await assert.rejects(reissue('000000108', 'SYN-T8'), /VERIFY_PUBLICATION/);
          const at = { ...receipt, at: 2 };
          assert.deepEqual(testDeliveryStatus(damaged as typeof receipt, 1, 3, 4, at,
            { ...at, response: '999_ACCEPTED' }), { status: 'Verify exchange evidence', late: true });
        }
      } finally {
        await writeFile(outbound, bytes);
        for (const path of indexes) await writeFile(path, stored);
      }
      // Matching indexes alone cannot substitute for the original release.
      const archivePath = join(root, 'archive', digest + '.bin');
      try {
        await writeFile(archivePath, 'missing original');
        await assert.rejects(reissue('000000109', 'SYN-T9'), /VERIFY_PUBLICATION/);
        assert.deepEqual(await readdir(join(root, 'outbound')), [receipt.key]);
      } finally {
        await writeFile(archivePath, bytes);
      }
      const attempts = await Promise.allSettled([
        reissue('000000102', 'SYN-T2'),
        reissue('000000103', 'SYN-T2'),
      ]);
      assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
      const winner = attempts.find((a) => a.status === 'fulfilled');
      assert.ok(winner?.status === 'fulfilled');
      await rm(join(root, 'outbound', winner.value.key));
      await assert.rejects(reissue('000000104', trace), /OBJECT_CONTENT_CONFLICT/);
      await assert.rejects(reissue(control, 'SYN-T3'), /OBJECT_CONTENT_CONFLICT/);
      const winnerControl = winner.value.key.slice(5, 14);
      await rm(join(root, 'archive', 'approval-' + winnerControl + '.json'));
      await assert.rejects(reissue(winnerControl, 'SYN-T2'), /VERIFY_PUBLICATION/);
      // Pickup removed the outbound bytes. The surviving trace still binds
      // this control even if the control receipt is missing after restore.
      const beforeConflict = (await readdir(join(root, 'archive'))).sort();
      await assert.rejects(reissue(winnerControl, 'SYN-T4'), /OBJECT_CONTENT_CONFLICT/);
      assert.deepEqual((await readdir(join(root, 'archive'))).sort(), beforeConflict);
      assert.deepEqual(await readdir(join(root, 'outbound')), [receipt.key]);
      // A legacy approval remains authoritative even after pickup and index loss.
      await rm(join(root, 'outbound', receipt.key));
      assert.equal((await track()).status, 'Awaiting pickup');
      assert.equal((await track(event)).status, 'Awaiting acknowledgment');
      await assert.rejects(track(contradictory), /DELIVERY/);
      await assert.rejects(track({ ...ack, at: 2 }), /DELIVERY/);
      await assert.rejects(track({ ...ack, response: 'UNKNOWN' }), /DELIVERY/);
      const history = await track(ack);
      assert.equal(history.status, form === '837P' ? 'Acknowledged' : 'Rejected');
      assert.equal(history.late, true);
      assert.deepEqual(history.reply, ack);
      assert.deepEqual(await track(ack), history);
      assert.deepEqual(await trackTest835(await LocalFolderExchangeAdapter.create(root), receipt, 10), history);
      await assert.rejects(track({ ...ack, at: 8 }), /CONFLICT/);
      const pickupPath = join(root, 'archive', 'delivery-' + control + '-pickup.json');
      const savedPickup = await readFile(pickupPath);
      await rm(pickupPath);
      await assert.rejects(track(event), /VERIFY_DELIVERY/);
      await assert.rejects(track(), /VERIFY_DELIVERY/);
      await writeFile(pickupPath, savedPickup);
      assert.deepEqual(await track(), history);
      assert.deepEqual(await readdir(join(root, 'outbound')), []);
      await rm(
        join(
          root,
          'archive',
          'trace-' + createHash('sha256').update(trace).digest('hex') + '.json',
        ),
      );
      await assert.rejects(track(), /VERIFY_DELIVERY/);
      await assert.rejects(reissue('000000105', trace), /OBJECT_CONTENT_CONFLICT/);
      // A legacy approval can be the last surviving trace after pickup.
      const proofPath = join(root, 'archive', 'approval-' + control + '.json');
      const proof = await readFile(proofPath, 'utf8');
      try {
        // After pickup a partial restore can leave only delivery history.
        // Neither a retry nor a new control may republish this payment.
        await rm(proofPath);
        const remaining = (await readdir(join(root, 'archive'))).sort();
        await assert.rejects(send(), /VERIFY_PUBLICATION/);
        await assert.rejects(reissue('000000108', trace), /VERIFY_PUBLICATION/);
        assert.deepEqual((await readdir(join(root, 'archive'))).sort(), remaining);
        assert.deepEqual(await readdir(join(root, 'outbound')), []);
        await writeFile(proofPath, proof.slice(0, -1) + ',"tr\\u0061ce":"SYN-OTHER"}');
        await assert.rejects(reissue('000000106', trace), /VERIFY_PUBLICATION/);
        await writeFile(proofPath, JSON.stringify({ ...receipt, trace: 'SYN-OTHER' }));
        await assert.rejects(reissue('000000107', trace), /VERIFY_PUBLICATION/);
        assert.deepEqual(await readdir(join(root, 'outbound')), []);
      } finally {
        await writeFile(proofPath, proof);
      }
      const reopened = await LocalFolderExchangeAdapter.create(root);
      await assert.rejects(
        publishTest835(reopened, batch, profile, approved),
        /VERIFY_PUBLICATION/,
      );
      assert.deepEqual(await readdir(join(root, 'outbound')), []);
      const pickup = { ...receipt, at: 3 };
      const reply = { ...pickup, at: 7, response: '999_ACCEPTED' };
      const check = (response = reply) => testDeliveryStatus(receipt, 1, 6, 10, pickup, response);
      assert.deepEqual(testDeliveryStatus(receipt, 1, 6, 10), {
        status: 'Awaiting pickup',
        late: true,
      });
      assert.equal(testDeliveryStatus(receipt, 1, 6, 5, pickup).status, 'Awaiting acknowledgment');
      assert.equal(
        testDeliveryStatus(receipt, 1, 6, 10, undefined, reply).status,
        'Verify exchange evidence',
      );
      assert.deepEqual(check(), { status: 'Acknowledged', late: true });
      for (const response of ['999_REJECTED', 'TA1_REJECTED'])
        assert.equal(check({ ...reply, response }).status, 'Rejected');
      assert.deepEqual(check({ ...reply, at: 6 }), { status: 'Acknowledged', late: false });
      assert.deepEqual(check({ ...reply, at: 4, response: '999_REJECTED' }),
        { status: 'Rejected', late: false });
      for (const invalid of [
        { ...reply, at: 4, trace: 'wrong' },
        { ...reply, at: 4, response: 'unknown' },
        { ...reply, at: 2 },
        { ...reply, at: Number.NaN },
      ]) {
        assert.deepEqual(check(invalid), { status: 'Verify exchange evidence', late: true });
      }
      assert.deepEqual(testDeliveryStatus(receipt, 1, 6, 5, pickup, reply),
        { status: 'Verify exchange evidence', late: false });
      for (const patch of [
        { digest: 'wrong' },
        { trace: 'wrong' },
        { at: 2 },
        { at: 11 },
        { response: 'unknown' },
      ]) {
        assert.equal(check({ ...reply, ...patch }).status, 'Verify exchange evidence');
      }
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
