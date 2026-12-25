import { interruptInsert } from './interrupt-insert.mjs';
import { serviceDigest } from './service-clock-backup.mjs';
import { randomUUID } from 'node:crypto';
import { createServiceDesk, missedFeed, serviceMonitor } from '@rez-claims/db';
import { serviceFixture } from './service-clock-drill.mjs';
import assert from 'node:assert/strict';

// Two employers use the same source reference and timestamp. Decisions remain independent.
export async function checkServiceIsolation({ db, url }) {
  const { primary, policy, item } = serviceFixture();
  const desks = [];
  function host(employer) {
    const grant = { ...primary, employer };
    let active = grant;
    const desk = createServiceDesk(url, async () => active);
    desks.push(desk);
    const expected = { employer, source: 'SYN-DAILY', due: item.opened };
    const receipt = { ...expected, receipt: randomUUID(), digest: 'a'.repeat(64), verified: true };
    const feed = resolved => missedFeed(expected, resolved ? [receipt] : [], Date.now());
    const signal = feed(false);
    const bind = (read) => serviceMonitor(desk, grant, { ...policy, employer }, read);
    const review = bind(async () => [signal]);
    return { review, bind, signal, feed, switchEmployer: employer => (active = { ...grant, employer }), revoke: () => (active = null) };
  }
  const a = host('SYN-LEFT'),
    b = host('SYN-RIGHT');
  const count = async () =>
    Number(
      (
        await db.query(
          "SELECT count(*) FROM local_service_log WHERE employer IN ('SYN-LEFT','SYN-RIGHT')",
        )
      ).rows[0].count,
    );
  try {
    const [[left], [right]] = await Promise.all([a.review(), b.review()]);
    assert.notEqual(left.key, right.key);
    const command = ({ employer, key, revision, feed }, step = 'acknowledge', base = 0) => ({
      employer,
      key,
      revision,
      step,
      base,
      confirmed: true,
      evidence: employer,
      alertDigest: feed.digest,
    });
    await assert.rejects(b.review(command(left)), /SERVICE_CHANGED/);
    // The browser session remains valid while the underlying employer grant changes.
    // Block the journal insert after the paired audit insert and read both boards under load.
    const before = await serviceDigest(db);
    const interrupted = host(left.employer);
    await assert.rejects(interruptInsert(db, 'local_service_log',
      () => interrupted.review(command(left), async () => true),
      async () => {
        interrupted.switchEmployer(right.employer);
        await Promise.all(Array.from({ length: 12 }, async (_, i) => {
          const [row] = await (i % 2 ? a : b).review();
          assert.equal(row.key, i % 2 ? left.key : right.key);
          assert.deepEqual(row.history, []);
        }));
      }), /SERVICE_DENIED/);
    assert.equal(await serviceDigest(db), before);
    await assert.rejects(interrupted.review(), /SERVICE_DENIED/);
    const compete = async (host, row) => {
      const outcomes = await Promise.allSettled(
        Array.from({ length: 6 }, () => host.review(command(row))),
      );
      assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
      for (const r of outcomes)
        if (r.status === 'rejected') assert.match(r.reason.message, /SERVICE_CHANGED/);
    };
    await Promise.all([compete(a, left), compete(b, right)]);
    assert.equal(await count(), 2);
    // Hold each recheck open until the test can change the authoritative source.
    function delayed(host) {
      let reads = 0;
      const entered = Promise.withResolvers(),
        release = Promise.withResolvers();
      const action = host.bind(async () => {
        if (++reads === 2) {
          entered.resolve();
          await release.promise;
        }
        return [host.signal];
      });
      return { action, entered: entered.promise, release: release.resolve };
    }
    Object.assign(a.signal, a.feed(true));
    Object.assign(b.signal, b.feed(true));
    const first = delayed(a),
      second = delayed(b);
    const rejected = [
      assert.rejects(first.action(command({ ...left, feed: a.signal.feed }, 'close', 1)), /SERVICE_CHANGED/),
      assert.rejects(second.action(command({ ...right, feed: b.signal.feed }, 'close', 1)), /SERVICE_DENIED/),
    ];
    await Promise.all([first.entered, second.entered]);
    Object.assign(a.signal, a.feed(false));
    b.revoke();
    first.release();
    second.release();
    await Promise.all(rejected);
    assert.equal(await count(), 2);
    const [row] = await a.review();
    assert.equal(row.history[0].evidence, left.employer);
    assert.equal(row.resolved, false);
    await assert.rejects(b.review(), /SERVICE_DENIED/);
    let deniedReads = 0;
    const forbidden = b.bind(async () => {
      deniedReads++;
      return [];
    });
    await assert.rejects(forbidden(), /SERVICE_DENIED/);
    assert.equal(deniedReads, 0);
    let misroutedReads = 0;
    await assert.rejects(
      a.bind(async () => {
        misroutedReads++;
        return [a.signal];
      })(command(right)),
      /SERVICE_CHANGED/,
    );
    assert.equal(misroutedReads, 0);

    // Revoke while successful and failing reads overlap. Neither may expose
    // stale employer data or the underlying source error after revocation.
    const entered = Promise.withResolvers(),
      release = Promise.withResolvers();
    let started = 0;
    const reads = Array.from({ length: 12 }, (_, i) =>
      assert.rejects(
        a.bind(async () => {
          if (++started === 12) entered.resolve();
          await release.promise;
          if (i % 2) throw Error('PRIVATE_SOURCE_FAILURE');
          return [a.signal];
        })(),
        /SERVICE_DENIED/,
      ),
    );
    await entered.promise;
    a.revoke();
    release.resolve();
    await Promise.all(reads);
    assert.equal(await count(), 2);
    console.log(
      'Two employer queues, twelve competing actions, delayed source withdrawal and revoked access verified.',
    );
  } finally {
    await Promise.all(desks.map((d) => d.close()));
  }
}
