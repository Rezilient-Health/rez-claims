import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { buildTestRemittance } from '@rez-claims/x12';
import { inspectTestPosting } from '@rez-claims/worker';

for (const form of ['837I', '837P'] as const)
  test(form + ' requires independent posting on every service', async () => {
    const root = await mkdtemp(join(tmpdir(), 'claims-posting-'));
    try {
      const files = await LocalFolderExchangeAdapter.create(root);
      const payee = 'SYN-P',
        revision = 'SYN-V',
        trace = 'SYN-T',
        control = '000000111',
        employer = 'SYN-G';
      const claims = ['A', 'B'].map((id) => ({
        form,
        payee,
        reference: 'SYN-' + id,
        control: 'SYN-R' + id,
        billed: 20000,
        paid: 14000,
        responsibility: 1000,
        lines: [1, 2].map((n) => ({
          reference: 'SYN-L' + n,
          procedure: '99213',
          modifiers: n === 1 ? ['25', 'GT'] : [],
          ...(form === '837I' ? { revenue: '0450' } : {}),
          units: 1,
          date: '2026-12-08',
          billed: 10000,
          paid: 7000,
          contractual: 2500,
          responsibility: 500,
        })),
      }));
      const batch = { claims, control, trace, payee, amount: 28000 };
      const rows = claims.flatMap((c) =>
        c.lines.map((l) => ({
          claim: c.reference,
          control: c.control,
          line: l.reference,
          event: c.reference + '-' + l.reference,
          service: {
            procedure: '99213',
            modifiers: l.reference === 'SYN-L1' ? ['25', 'GT'] : [],
            ...(form === '837I' ? { revenue: '0450' } : {}),
            date: '2026-12-08',
            units: 1,
          },
          posted: 7000,
          co45: 2500,
          pr3: 500,
        })),
      );
      const profile = {
        enabled: true as const,
        form,
        payee,
        revision,
        payment: { trace, control, revision, claims: structuredClone(claims), cents: 28000 },
        approvedCopay: claims.flatMap((c) => c.lines.map((line) => ({
          claim: c.reference, control: c.control, form, payee, revision, service: structuredClone(line),
        }))),
      };
      const bytes = buildTestRemittance(batch, profile);
      const digest = createHash('sha256').update(bytes).digest('hex');
      const scope = {
        enabled: true,
        role: 'finance',
        employee: 'SYN-F',
        revision,
        digest,
        employer,
      };
      const report = {
        billing: form === '837I' ? 'HB' : 'PB',
        payee,
        trace,
        interchange: control,
        revision,
        digest,
        employer,
        rows,
        source: 'SYN-FULL',
        observedAt: '2026-12-21T14:12:11Z',
        confirmed: true,
      };
      const check = (evidence?: unknown) =>
        inspectTestPosting(files, batch, profile, scope, evidence);
      await assert.rejects(check(report), /POSTING_SOURCE/);
      await files.archive(digest + '.bin', bytes);
      for (const grant of [
        undefined,
        { ...scope, enabled: false },
        { ...scope, role: 'reviewer' },
        { ...scope, digest: '0'.repeat(64) },
      ])
        await assert.rejects(
          inspectTestPosting(files, batch, profile, grant, report),
          /POSTING_DISABLED|POSTING_SOURCE/,
        );
      assert.ok(
        (await check()).lines.every((l) => l.outcome === 'MISSING' && l.outstanding === null),
      );
      assert.equal((await check()).variances, null);
      const full = await check(report);
      assert.deepEqual(full.lines[0]?.differences, { payment: 0, co45: 0, pr3: 0 });
      assert.equal(full.lines[0]?.decision, 'posting/FULL');
      assert.ok(full.matched);
      const segments = new TextDecoder().decode(bytes).split('~');
      for (const [i, detail] of full.lines.entries()) {
        const refs = detail.segments;
        const row = rows[i]!;
        assert.deepEqual(detail.serviceDifferences, []);
        assert.equal(segments[refs.trace - 1], 'TRN*1*' + trace);
        assert.equal(segments[refs.claim - 1]?.split('*')[1], row.claim);
        assert.equal(segments[refs.claim - 1]?.split('*')[7], row.control);
        assert.equal(segments[refs.line - 1], 'REF*6R*' + row.line);
        assert.equal(segments[refs.service - 1]?.split('*')[3], '70.00');
        assert.equal(segments[refs.date - 1], 'DTM*472*20261208');
        assert.equal(segments[refs.co45! - 1], 'CAS*CO*45*25.00');
        assert.equal(segments[refs.pr3! - 1], 'CAS*PR*3*5.00');
      }
      assert.notEqual(full.lines[0]!.segments.line, full.lines[2]!.segments.line);
      assert.equal(full.billing, report.billing);
      assert.equal(full.lines[0]?.allowed, 7500);
      assert.deepEqual(await check(report), full);
      const shuffled = await check({ ...report, source: 'SYN-SHUFFLED', rows: [...rows].reverse() });
      assert.deepEqual(shuffled.lines, full.lines);
      const first = rows[0]!;
      const change = (patch: object) => [{ ...first, ...patch }, ...rows.slice(1)];
      await assert.rejects(
        check({ ...report, rows: change({ posted: 5 }) }),
        /OBJECT_CONTENT_CONFLICT/,
      );
      for (const patch of [
        { billing: form === '837P' ? 'HB' : 'PB' },
        { interchange: '123456789' },
        { trace: 'SYN-X' },
        { payee: 'SYN-X' },
        { revision: 'SYN-X' },
        { employer: 'SYN-X' },
        { confirmed: false },
        { rows: change({ posted: -1 }) },
        { rows: [...rows, first] },
        { rows: change({ event: rows[1]!.event }) },
        { rows: change({ reversedEvent: first.event, workqueue: 'SYN-W', posted: 0 }) },
      ])
        await assert.rejects(
          check({ ...report, ...patch }),
          /POSTING_SCOPE|INVALID_POSTING_REPORT|DUPLICATE_POSTING|INVALID_REVERSAL/,
        );
      // A remittance identifier cannot also prove independent Epic posting.
      for (const id of [scope.employee, trace, payee, employer, revision, rows[3]!.claim, rows[3]!.control, rows[3]!.line]) {
        await assert.rejects(check({ ...report, source: id }), /POSTING_IDENTITY/);
        await assert.rejects(
          check({ ...report, source: 'SYN-NEW', rows: change({ event: id }) }),
          /POSTING_IDENTITY/,
        );
      }
      await assert.rejects(check({
        ...report, source: 'SYN-NEW', rows: change({ workqueue: scope.employee }),
      }), /POSTING_IDENTITY/);
      await assert.rejects(check({ ...report, source: first.event }), /POSTING_IDENTITY/);
      await assert.rejects(check({
        ...report, source: 'SYN-NEW',
        rows: change({ posted: 0, reversedEvent: trace, workqueue: 'SYN-W' }),
      }), /POSTING_IDENTITY/);
      for (const [index, service] of [
        undefined,
        { ...first.service, modifiers: ['GT', '25'] },
        { ...first.service, procedure: '99214' },
        { ...first.service, revenue: '0123' },
        { ...first.service, date: '2026-12-07' },
        { ...first.service, units: 2 },
      ].entries()) {
        const result = await check({ ...report, source: 'SYN-SERVICE-' + index, rows: change({ service }) });
        assert.equal(result.matched, false);
        const line = result.lines[0]!;
        assert.equal(line.outcome, 'UNMATCHED');
        assert.equal(line.posted, null);
        assert.equal(line.outstanding, null);
        assert.equal(line.observedCents, 7000);
        assert.equal(line.observedCo45, 2500);
        assert.equal(line.observedPr3, 500);
        assert.equal(line.differences, null);
        assert.equal(result.variances, null);
        assert.deepEqual(line.observedService, service ?? null);
        assert.deepEqual(line.serviceDifferences,
          [['service'], ['modifiers'], ['procedure'], ['revenue'], ['date'], ['units']][index]);
        assert.equal(result.lines[1]?.outcome, 'FULL');
      }
      for (const workqueue of [first.claim, first.control, first.line, trace, payee, revision, employer, first.event, rows[2]!.event, 'SYN-QUEUE-REPORT'])
        await assert.rejects(check({
          ...report, source: 'SYN-QUEUE-REPORT', rows: change({ workqueue }),
        }), /POSTING_IDENTITY/);
      const variants: [object, string][] = [
        [{ posted: 6000 }, 'PARTIAL'],
        [{ posted: 0 }, 'ZERO'],
        [{ posted: 7100 }, 'VARIANCE'],
        [{ co45: 2400, pr3: 600 }, 'VARIANCE'],
        [{ workqueue: 'SYN-W' }, 'UNMATCHED'],
        [{ posted: 0, reversedEvent: 'SYN-OLD', workqueue: 'SYN-W' }, 'REVERSED'],
        [{ control: 'SYN-X' }, 'MISSING'],
      ];
      for (const [i, [patch, outcome]] of variants.entries()) {
        const result = await check({ ...report, source: 'SYN-OBS-' + i, rows: change(patch) });
        assert.equal(result.matched, false);
        assert.equal(result.lines[0]?.outcome, outcome);
        assert.equal(result.lines[1]?.outcome, 'FULL');
        assert.equal(result.lines[0]?.decision, 'posting/' + outcome);
        if (outcome === 'REVERSED' || outcome === 'UNMATCHED') {
          const line = result.lines[0]!;
          assert.equal(line.observedCents, outcome === 'REVERSED' ? 0 : 7000);
          assert.equal(line.posted, null);
          assert.equal(line.outstanding, null);
          assert.equal(line.differences, null);
          assert.equal(result.variances, null);
        }
        if (outcome === 'ZERO') assert.equal(result.lines[0]!.outstanding, 7000);
        if (outcome === 'MISSING') {
          assert.deepEqual(result.unmatched, [first.event]);
          assert.equal(result.unlinked[0]?.control, 'SYN-X');
          assert.equal(result.unlinked[0]?.decision, 'posting/UNMATCHED');
          assert.equal(result.variances, null);
        }
      }
      for (const posted of [0, 6000, 7100]) {
        const disputed = await check({
          ...report, source: 'SYN-WORK-' + posted, rows: change({ workqueue: 'SYN-W', posted }),
        });
        assert.equal(disputed.lines[0]!.decision, 'posting/UNMATCHED');
        assert.equal(disputed.lines[0]!.observedCents, posted);
        assert.equal(disputed.lines[0]!.outstanding, null);
        assert.equal(disputed.variances, null);
      }
      const offset = await check({ ...report, source: 'SYN-OFFSET', rows: [
        { ...first, co45: 2400, pr3: 600 },
        { ...rows[1], co45: 2600, pr3: 400 },
        { ...rows[2], posted: 6999 },
        { ...rows[3], posted: 7001 },
      ] });
      assert.equal(offset.matched, false);
      assert.equal(offset.lines[0]?.outstanding, 0);
      assert.deepEqual(offset.lines[0]?.differences, { payment: 0, co45: -100, pr3: 100 });
      assert.deepEqual(offset.variances, {
        payment: { above: 1, below: 1 },
        co45: { above: 100, below: 100 },
        pr3: { above: 100, below: 100 },
      });
      const extra = { ...first, event: 'SYN-EXTRA', control: 'SYN-UNLINKED', workqueue: 'SYN-WQ' };
      const orphan = await check({ ...report, source: 'SYN-ORPHAN', rows: [...rows, extra] });
      assert.equal(orphan.matched, false);
      assert.equal(orphan.variances, null);
      assert.deepEqual(orphan.unlinked, [{ ...extra, decision: 'posting/UNMATCHED' }]);
      const stored = JSON.parse(
        await readFile(join(root, 'archive', 'posting-SYN-FULL.json'), 'utf8'),
      );
      assert.deepEqual(stored.data, report);
      assert.ok(!('differences' in stored.result.lines[0]));
      assert.ok(!('variances' in stored.result));
      const sha256 = createHash('sha256')
        .update(await readFile(join(root, 'archive', 'posting-SYN-FULL.json')))
        .digest('hex');
      const originalReport = { source: report.source, sha256 };
      const reverse = {
        ...report,
        source: 'SYN-REVERSE',
        observedAt: '2026-12-21T15:12:11Z',
        rows: change({
          event: 'SYN-REVERSE-EVENT',
          posted: 0,
          reversedEvent: first.event,
          workqueue: 'SYN-W',
        }),
      };
      const inspect = (evidence: unknown, original = originalReport) =>
        inspectTestPosting(files, batch, profile, { ...scope, originalReport: original }, evidence);
      // A restored report can have a current digest but contradict its
      // preserved Finance comparison. Do not attach that amount to a reversal.
      const inconsistent = structuredClone(stored);
      inconsistent.data.source = inconsistent.result.source = 'SYN-INCONSISTENT';
      inconsistent.data.rows[0].posted--;
      const restored = Buffer.from(JSON.stringify(inconsistent));
      await files.archive('posting-SYN-INCONSISTENT.json', restored);
      await assert.rejects(inspect({ ...reverse, source: 'SYN-RECHECK' }, {
        source: inconsistent.data.source,
        sha256: createHash('sha256').update(restored).digest('hex'),
      }), /INVALID_REVERSAL_SOURCE/);
      const secondScope = { ...scope, employee: 'SYN-SECOND', originalReport };
      for (const source of [scope.employee, secondScope.employee])
        await assert.rejects(
          inspectTestPosting(files, batch, profile, secondScope, { ...reverse, source }),
          /POSTING_IDENTITY/,
        );
      await assert.rejects(
        inspect(reverse, { ...originalReport, sha256: '0'.repeat(64) }),
        /POSTING_ARCHIVE_MISMATCH/,
      );
      await assert.rejects(
        inspect({ ...reverse, observedAt: report.observedAt }),
        /INVALID_REVERSAL_SOURCE/,
      );
      await assert.rejects(
        inspect({ ...reverse, rows: [{ ...reverse.rows[0], line: 'SYN-WRONG' }] }),
        /INVALID_REVERSAL_SOURCE/,
      );
      await assert.rejects(
        inspect({ ...reverse, rows: [{ ...reverse.rows[0], reversedEvent: 'SYN-UNKNOWN' }] }),
        /INVALID_REVERSAL_SOURCE/,
      );
      await assert.rejects(
        inspect({ ...reverse, rows: [{ ...reverse.rows[0], event: rows[2]!.event }] }),
        /INVALID_REVERSAL_SOURCE/,
      );
      await assert.rejects(
        inspect({ ...reverse, observedAt: report.observedAt.replace('Z', '.0000Z') }),
        /INVALID_REVERSAL_SOURCE/,
      );
      const precise = await inspect({
        ...reverse, source: 'SYN-LATER', observedAt: report.observedAt.replace('Z', '.0001Z'),
      });
      assert.equal(precise.lines[0]?.originalPosting?.posted, first.posted);
      assert.equal(precise.lines[0]?.decision, 'posting/REVERSED');
      assert.equal(precise.matched, false);
      // Unchanged observations can carry forward. A correction needs a new event,
      // even on a different service from the one being reversed.
      for (const patch of [
        { posted: 6999 },
        { co45: 2499, pr3: 501 },
        { workqueue: 'SYN-W' },
        { event: rows[3]!.event },
        { line: 'SYN-OTHER' },
      ])
        await assert.rejects(
          inspect({
            ...reverse,
            source: 'SYN-MUTATED',
            rows: [reverse.rows[0], { ...rows[1], ...patch }],
          }),
          /INVALID_REVERSAL_SOURCE/,
        );
      await assert.rejects(inspect({
        ...reverse, rows: [{ ...reverse.rows[0], event: originalReport.source }],
      }), /POSTING_IDENTITY/);
      await assert.rejects(inspect({
        ...reverse, source: rows[3]!.event, rows: [reverse.rows[0]],
      }), /POSTING_IDENTITY/);
      const corrected = await inspect({
        ...reverse,
        source: 'SYN-CORRECTED',
        rows: [reverse.rows[0], { ...rows[1], posted: 6999, event: 'SYN-NEW' }],
      });
      assert.equal(corrected.lines[1]?.outcome, 'PARTIAL');
      await assert.rejects(inspect({
        ...reverse,
        rows: [{ ...reverse.rows[0], service: rows[1]!.service }],
      }), /INVALID_REVERSAL_SOURCE/);
      // A positive observation with an open workqueue is not a verified posting.
      const disputed = { ...report, source: 'SYN-DISPUTED', rows: change({ workqueue: 'SYN-HOLD' }) };
      const pending = await check(disputed);
      assert.equal(pending.lines[0]?.posted, null);
      const proof = await readFile(join(root, 'archive', 'posting-SYN-DISPUTED.json'));
      await assert.rejects(
        inspect({ ...reverse, source: 'SYN-ATTEMPT' }, {
          source: disputed.source,
          sha256: createHash('sha256').update(proof).digest('hex'),
        }),
        /INVALID_REVERSAL_SOURCE/,
      );
      const reversed = await inspect(reverse);
      assert.equal(reversed.matched, false);
      assert.equal(reversed.lines[0]?.differences, null);
      assert.equal(reversed.variances, null);
      assert.equal(reversed.lines[0]!.outcome, 'REVERSED');
      assert.deepEqual(reversed.lines[0]!.originalPosting, {
        source: report.source,
        event: first.event,
        posted: 7000,
      });
      assert.deepEqual(await inspect(reverse), reversed);
      assert.equal(stored.result.scope.employee, 'SYN-F');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
