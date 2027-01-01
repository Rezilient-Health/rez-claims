import assert from 'node:assert/strict';
import {
  compareLocalClose,
  ledgerMatches,
  localFundingExample,
  paymentRegister,
  postingPosition,
  remittanceLinesAgree,
} from '@rez-claims/contracts';
import { prepareTestRemittance } from '@rez-claims/x12';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { inspectTestPosting, publishTest835, trackTest835 } from '@rez-claims/worker';
import { createHash, randomUUID } from 'node:crypto';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { verifyStripeSchedule } from './stripe-schedule-drill.mjs';
import { checkTestTransport } from './payment-s3-rehearsal.mjs';

const env = {
  CLAIMS_PAYMENT_REGISTRY: 'sandbox',
  CLAIMS_MANAGED_TEST: 'on',
  CLAIMS_ENV: 'local',
  CLAIMS_DATA_MODE: 'synthetic',
};
const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
assert.equal(await paymentRuntime({}, undefined, undefined, () => assert.fail()), undefined);
for (const invalid of [
  { CLAIMS_PAYMENT_REGISTRY: 'live' },
  { CLAIMS_MANAGED_TEST: '' },
  { CLAIMS_ENV: 'production' },
  { CLAIMS_DATA_MODE: 'live' },
  { CLAIMS_LOCAL_ROLE: 'sandbox' },
  { CLAIMS_DIRECT_TEST: 'on' },
  { CLAIMS_STRIPE_REHEARSAL: 'test' },
]) {
  await assert.rejects(
    paymentRuntime({ ...env, ...invalid }, 'unused', scope, () => assert.fail()),
    /INVALID_PAYMENT_CONFIGURATION/,
  );
}

// Test-only mapping from the abbreviated local companions to the paid X12 profile.
// Independent expected amounts come from the synthetic fee schedule, never the receipt.
const cases = {
  professional: {
    form: '837P',
    code: 'VISIT',
    billed: 30000,
    paid: 12500,
    adjustment: 17500,
    procedure: 'VISIT',
    control: '000000101',
    billing: 'PB',
  },
  facility: {
    form: '837I',
    code: 'SITE',
    billed: 60000,
    paid: 40000,
    adjustment: 20000,
    procedure: 'SITE1',
    revenue: '0450',
    control: '000000102',
    billing: 'HB',
  },
};
const alias = (id) => 'SYN-' + id.replaceAll('-', '').toUpperCase();
// The local claim reference exceeds the test profile length. Keep a separate
// bounded alias for the original CLM01, independent of the payment trace.
const claimAlias = (value) =>
  'SYN-' + createHash('sha256').update(value).digest('hex').slice(0, 32).toUpperCase();
async function releaseOutput(claim, receipt, timing, files, employee) {
  const expected = cases[claim.scenario];
  assert.equal(claim.submission.type, expected.form);
  assert.equal(receipt.claim_id, claim.id);
  assert.equal(receipt.amount, expected.paid);
  assert.ok(remittanceLinesAgree(claim));
  const doc = claim.documents.find((d) => d.kind === '835');
  const { summary } = doc;
  assert.ok(doc.sent && doc.sha256);
  assert.equal(summary.lines.length, 1);
  const [line] = summary.lines;
  assert.equal(line.code, expected.code);
  const payee = localFundingExample.payee;
  const trace = alias(receipt.claim_id);
  const control = expected.control;
  const revision = 'SYN-FIXTURE-1';
  const mapping = {
    reference: 'SYN-L1',
    procedure: expected.procedure,
    ...(expected.revenue && { revenue: expected.revenue }),
    responsibility: 0,
  };
  const keys = {
    reference: claimAlias(claim.submission.claimReference),
    control: alias(claim.id),
    payee,
    responsibility: 0,
  };
  const approved = {
    ...keys,
    form: expected.form,
    billed: expected.billed,
    paid: expected.paid,
    lines: [
      {
        ...mapping,
        date: '2026-04-10',
        units: 1,
        billed: expected.billed,
        paid: expected.paid,
        contractual: expected.adjustment,
      },
    ],
  };
  const profile = {
    enabled: true,
    revision,
    form: expected.form,
    payee,
    payment: { revision, trace, control, cents: receipt.amount, claims: [approved] },
  };
  const batch = {
    control,
    trace: alias(summary.trace),
    payee,
    amount: summary.amount,
    claims: [
      {
        ...keys,
        reference: claimAlias(summary.claim),
        form: claim.submission.type,
        billed: claim.submission.billedCents,
        paid: summary.amount,
        lines: [
          {
            ...mapping,
            date: claim.submission.lines[0].serviceDate,
            units: Number(line.units),
            billed: line.billed,
            paid: line.paid,
            contractual: line.adjustment,
          },
        ],
      },
    ],
  };
  const { bytes } = prepareTestRemittance(batch, profile);
  assert.ok(
    Buffer.from(bytes)
      .toString()
      .includes('TRN*1*' + trace + '~'),
  );
  assert.throws(
    () => prepareTestRemittance({ ...batch, amount: batch.amount + 1 }, profile),
    /PAYMENT_EVIDENCE/,
  );
  const swapped = structuredClone(batch);
  swapped.claims[0].reference = 'SYN-OTHER';
  assert.throws(() => prepareTestRemittance(swapped, profile), /ALLOCATION_MISMATCH/);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const release = {
    route: 'local-test',
    timing,
    milestone: claim.payment,
    confirmed: true,
    revision,
    digest,
    role: 'finance',
    employee: alias(employee),
  };
  assert.equal(claim.payment, timing === 'INITIATION' ? 'INITIATED' : 'SETTLED');
  await assert.rejects(publishTest835(files, batch, profile), /RELEASE_HELD/);
  const sent = await publishTest835(files, batch, profile, release);
  assert.deepEqual(await publishTest835(files, batch, profile, release), sent);
  assert.equal(await files.outboundDigest(sent.key), digest);
  await checkTestTransport(files, sent);
  const track = (event) => trackTest835(files, sent, 10, event);
  assert.equal((await track({ sent: 1, due: 6 })).status, 'Awaiting pickup');
  const pickup = { key: sent.key, digest, trace, at: 3 };
  assert.equal((await track(pickup)).status, 'Awaiting acknowledgment');
  return { batch, profile, sent, pickup, doc };
}

async function acknowledge(files, { sent, pickup }) {
  const reply = { ...pickup, at: 7, response: '999_ACCEPTED' };
  const ack = await trackTest835(files, sent, 10, reply);
  assert.equal(ack.status, 'Acknowledged');
  assert.equal(ack.late, true);
  assert.deepEqual(await trackTest835(files, sent, 10, reply), ack);
  return ack;
}

async function verifyPosting(files, { batch, profile, sent }, posting, employee) {
  const { revision, digest, trace } = sent;
  const employer = scope.organization;
  const grant = {
    enabled: true,
    role: 'finance',
    employee: alias(employee),
    revision,
    digest,
    employer,
  };
  const check = (report) => inspectTestPosting(files, batch, profile, grant, report);
  assert.equal((await check()).lines[0].outcome, 'MISSING');
  const service =
    posting.billing === 'PB' ? { procedure: 'VISIT' } : { procedure: 'SITE1', revenue: '0450' };
  const line = posting.lines[0];
  const report = {
    billing: posting.billing,
    payee: localFundingExample.payee,
    trace: alias(posting.trace),
    interchange: batch.control,
    revision,
    digest,
    employer,
    source: alias(posting.source),
    observedAt: posting.observedAt,
    confirmed: true,
    rows: [
      {
        claim: claimAlias(posting.claimReference),
        control: alias(posting.trace),
        line: 'SYN-L1',
        event: alias(line.event),
        service: { ...service, modifiers: [], date: '2026-04-10', units: 1 },
        posted: line.posted,
        co45: line.adjustment,
        pr3: 0,
      },
    ],
  };
  assert.equal(trace, report.trace);
  assert.equal((await check(report)).matched, true);
  const wrong = structuredClone(report);
  wrong.rows[0].claim = 'SYN-OTHER';
  await assert.rejects(check(wrong), /OBJECT_CONTENT_CONFLICT/);
  wrong.source = alias(randomUUID());
  wrong.rows[0].event = alias(randomUUID());
  const unmatched = await check(wrong);
  assert.equal(unmatched.matched, false);
  assert.equal(unmatched.unlinked.length, 1);
  assert.equal(unmatched.lines[0].outcome, 'MISSING');
  return { report, grant };
}

for (const trigger of ['INITIATION', 'SETTLEMENT'])
  await browserSandbox((lab) =>
    stage(
      lab,
      1,
      async ({ ids: [account], rows: [professional], store, worker }) => {
        const config = { ...scope, accounts: [account] };
        const open = () => paymentRuntime(env, lab.url, scope, () => config);
        for (const override of [
          { group: 'SYN-OTHER' },
          { organization: 'SYN-OTHER' },
          { accounts: [randomUUID()] },
          { accounts: [account, account] },
          { endpoint: 'unsupported' },
        ])
          await assert.rejects(paymentRuntime(env, lab.url, scope, () => ({ ...config, ...override })));
        const admin = {
          role: 'admin',
          employeeId: randomUUID(),
          workspaceKey: randomUUID(),
          expiresAt: Date.now() + 180000,
        };
        const finance = {
          ...admin,
          role: 'finance',
          employeeId: randomUUID(),
          workspaceKey: randomUUID(),
        };
        let registry = await open();
        let local = createLocalClaims(lab.url, undefined, false, registry);
        let api = await operatorLab(local);
        const close = async () => {
          api.close();
          await local.close();
          await registry.close();
        };
        const list = () => registry.access(admin, async () => true);
        async function setup(index) {
          for (const action of ['connect', 'test', 'verify', 'select']) {
            const row = (await list())[index];
            const actor = action === 'verify' ? finance : admin;
            await registry.access(actor, async () => true, {
              action,
              account,
              connection: row.id,
              profileRevision: row.profileRevision,
              revision: row.revision,
              confirmed: true,
              ...(action === 'verify' && {
                fundingVerified: true,
                payeeVerified: true,
                payoutVerified: true,
              }),
            });
          }
          return (await list())[index].id;
        }
        const snapshot = async () => (await store.list(undefined, account))[0];
        const claims = async () => (await snapshot()).claims;
        const current = async (id) => (await claims()).find((c) => c.id === id);
        async function checkLedger(entries, reserved, inFlight, paid, returned) {
          const run = await snapshot();
          assert.ok(ledgerMatches(run));
          const b = run.ledger.balances;
          assert.deepEqual(
            [run.ledger.entries, b.available, b.reserved, b.inFlight, b.netPaid, b.returned],
            [entries, 500000 - reserved - paid - returned, reserved, inFlight, paid, returned],
          );
        }
        const reserve = async ({ id, version }) => {
          await api.run('reviewer', { id, version, action: 'approve' });
          await api.run('finance', { id, version: version + 1, action: 'reserve' });
        };
        try {
          const facility = (await claims()).find((c) => c.scenario === 'facility');
          const original = await setup(0);
          await reserve(professional);
          const alternate = await setup(1);
          const different = { ...config, group: 'SYN-OTHER' };
          await assert.rejects(
            paymentRuntime(env, lab.url, different, () => different),
            /BANK_MISMATCH/,
          );
          await reserve(facility);
          await checkLedger(3, 52500, 0, 0, 0);
          const stripeTotals = new Map();
          for (const { id, version } of [professional, facility]) {
            const reserved = await current(id);
            stripeTotals.set(id, await verifyStripeSchedule(reserved, cases[reserved.scenario]));
            await api.run('finance', { action: 'initiate', id, version: version + 2 });
            await assert.rejects(api.run('finance', { action: 'initiate', id, version: version + 2 }));
          }
          await checkLedger(5, 52500, 52500, 0, 0);
          await worker.tick();
          for (const { id } of [professional, facility]) {
            const files = (await current(id)).documents.filter((d) => d.kind === '835');
            assert.equal(files.length, trigger === 'INITIATION' ? 1 : 0);
            if (files.length) assert.equal(files[0].sent, true);
          }
          await close();
          registry = await open();
          local = createLocalClaims(lab.url, undefined, false, registry);
          api = await operatorLab(local);
          assert.deepEqual(
            (await list()).map((row) => row.current),
            [false, true],
          );
          const receipts = await lab.db.query('SELECT * FROM sandbox_bank_receipts ORDER BY amount');
          assert.deepEqual(
            receipts.rows.map((r) => [r.connection, r.amount]),
            [
              [original, 12500],
              [alternate, 40000],
            ],
          );
          const folder = join(lab.root, 'test-835');
          const files = await LocalFolderExchangeAdapter.create(folder);
          const outputs = new Map();
          for (const r of receipts.rows) {
            const claim = (await claims()).find((c) => c.id === r.claim_id);
            assert.equal(claim.payment, 'INITIATED');
            assert.equal(claim.bankDispatch.reference, r.reference);
            if (trigger === 'INITIATION')
              outputs.set(claim.id, await releaseOutput(claim, r, trigger, files, finance.employeeId));
            await api.run('finance', {
              action: 'settle',
              id: claim.id,
              version: claim.version,
              confirmedCents: r.amount,
              bankReference: r.reference,
            });
          }
          assert.equal(await registry.resolve(account, alternate, 'payout').availableCents(), 447500);
          await worker.tick();
          await worker.tick();
          const reports = [];
          for (const receipt of receipts.rows) {
            const id = receipt.claim_id;
            const settled = await current(id);
            if (trigger === 'SETTLEMENT')
              outputs.set(
                id,
                await releaseOutput(settled, receipt, trigger, files, finance.employeeId),
              );
            const output = outputs.get(id);
            const { doc } = output;
            assert.equal(doc.summary.amount, stripeTotals.get(id));
            assert.deepEqual(
              settled.documents.find((d) => d.kind === '835'),
              doc,
            );
            assert.equal(settled.remit, 'SENT');
            await assert.rejects(
              api.run('finance', { action: 'reconcile', id, version: settled.version }),
            );
            const ack = await acknowledge(files, output);
            await api.run('admin', {
              action: 'acknowledge',
              id,
              version: settled.version,
              documentId: doc.id,
              response: ack.reply.response,
            });
            const acknowledged = await current(id);
            assert.equal(acknowledged.payment, 'SETTLED');
            await api.run('finance', { action: 'reconcile', id, version: acknowledged.version });
            const paid = await current(id);
            const expected = cases[settled.scenario];
            const posting = {
              batch: account,
              trace: id,
              claimReference: settled.submission.claimReference,
              billing: expected.billing,
              bankReference: receipt.reference,
              document: doc.id,
              epicImport: { reference: randomUUID(), at: doc.sentAt, status: 'ACCEPTED' },
              cashRelease: { reference: randomUUID(), at: new Date().toISOString() },
              digest: doc.sha256,
              source: randomUUID(),
              observedAt: new Date().toISOString(),
              confirmed: true,
              lines: [
                {
                  event: randomUUID(),
                  line: 1,
                  posted: expected.paid,
                  adjustment: expected.adjustment,
                },
              ],
            };
            const evidence = await verifyPosting(files, output, posting, finance.employeeId);
            const path = join(folder, 'archive', 'posting-' + evidence.report.source + '.json');
            const sha256 = createHash('sha256')
              .update(await readFile(path))
              .digest('hex');
            const grant = {
              enabled: true,
              role: 'finance',
              employee: finance.employeeId,
              batch: account,
              claim: id,
              version: paid.version,
              reviewedAt: new Date().toISOString(),
            };
            const run = await snapshot();
            assert.equal(compareLocalClose(run, grant).route, 'REQUEST_POSTING');
            assert.equal(compareLocalClose(run, grant, posting).route, 'FINANCE_SIGN_OFF');
            const rejected = { ...posting.epicImport, status: 'REJECTED' };
            for (const [stage, patch] of [
              ['IMPORT_PENDING', { epicImport: undefined, cashRelease: undefined }],
              ['IMPORT_REJECTED', { epicImport: rejected, cashRelease: undefined, lines: [] }],
              ['RELEASE_PENDING', { cashRelease: undefined }],
            ]) {
              const report = { ...posting, ...patch };
              const gap = compareLocalClose(run, grant, report);
              assert.equal(gap.stage, stage);
              assert.equal(gap.route, 'FINANCE_DISPUTE');
              const position = postingPosition(run, [{ grant, posting: report }]);
              assert.equal(position.totals.posted, null);
              assert.equal(position.followUp.matched, 0);
              assert.equal(position.followUp.discrepancies, 1);
            }
            for (const patch of [
              { epicImport: rejected },
              { epicImport: undefined },
              { cashRelease: { ...posting.cashRelease, reference: posting.epicImport.reference } },
              { cashRelease: { ...posting.cashRelease, reference: posting.lines[0].event } },
              { epicImport: { ...posting.epicImport, reference: posting.bankReference } },
              { cashRelease: { ...posting.cashRelease, at: '2000-01-01T00:00:00Z' } },
              { epicImport: { ...posting.epicImport, at: '2099-01-01T00:00:00Z' } },
            ]) assert.throws(() => compareLocalClose(run, grant, { ...posting, ...patch }),
              /INVALID_POSTING|POSTING_MISMATCH/);
            assert.equal(
              compareLocalClose(run, grant, {
                ...posting,
                lines: [{ ...posting.lines[0], posted: expected.paid - 1 }],
              }).route,
              'FINANCE_DISPUTE',
            );
            reports.push({ grant, posting, evidence, sha256 });
          }
          await checkLedger(7, 0, 0, 52500, 0);
          const position = postingPosition(
            await snapshot(),
            reports.map(({ grant, posting }) => ({ grant, posting })),
          ).totals;
          assert.deepEqual(
            [
              position.billed,
              position.adjusted,
              position.paid,
              position.remitted,
              position.posted,
              position.discrepancies,
            ],
            [90000, 37500, 52500, 52500, 52500, 0],
          );
          const {
            rows: [returned],
          } = await lab.db.query(
            'INSERT INTO sandbox_bank_returns(claim_id) VALUES ($1) RETURNING reference',
            [professional.id],
          );
          const claim = (await claims()).find((c) => c.id === professional.id);
          const reversal = {
            action: 'return_payment',
            id: claim.id,
            version: claim.version,
            reference: returned.reference,
          };
          await local.operate(reversal, finance);
          await local.operate(reversal, finance);
          assert.equal(await registry.resolve(account, original, 'payout').availableCents(), 460000);
          assert.equal(
            (await claims())
              .find((c) => c.id === claim.id)
              .events.filter((e) => e.action === 'PAYMENT_RETURNED').length,
            1,
          );
          const reversed = await current(claim.id);
          const review = {
            action: 'review_return',
            id: claim.id,
            version: reversed.version,
            settlementReference: receipts.rows[0].reference,
            returnReference: returned.reference,
            amount: 12500,
          };
          await assert.rejects(
            local.operate({ ...review, amount: 12501 }, finance),
            /BANK_EVIDENCE_MISMATCH/,
          );
          await local.operate(review, finance);
          await close();
          registry = await open();
          local = createLocalClaims(lab.url, undefined, false, registry);
          api = await operatorLab(local);
          await worker.tick();
          const restored = await current(claim.id);
          assert.deepEqual(restored.documents, claim.documents);
          const archive = await LocalFolderExchangeAdapter.create(folder);
          for (const { sent } of outputs.values()) {
            assert.ok(await archive.readVerifiedArchive(sent.digest));
            assert.equal((await trackTest835(archive, sent, 10)).status, 'Acknowledged');
          }
          await checkLedger(8, 0, 0, 40000, 12500);
          const run = await snapshot();
          const row = paymentRegister(run).rows.find((r) => r.trace === claim.id);
          assert.deepEqual(
            [row.verification, row.paidCents, row.returnedCents, row.outstandingCents],
            ['Return reviewed · Unpaid', 0, 12500, 12500],
          );
          // A bank return is not an Epic reversal. Require a distinct later observation
          // and bind it back to the original archived PB comparison, not the HB one.
          const { grant, posting, evidence, sha256 } = reports[0];
          const { report } = evidence;
          const { batch, profile } = outputs.get(claim.id);
          const prior = { source: report.source, sha256 };
          const update = {
            ...report,
            source: alias(randomUUID()),
            observedAt: new Date().toISOString(),
            rows: [
              {
                ...report.rows[0],
                posted: 0,
                event: alias(randomUUID()),
                workqueue: alias(randomUUID()),
                reversedEvent: report.rows[0].event,
              },
            ],
          };
          const inspect = (originalReport) =>
            inspectTestPosting(archive, batch, profile, { ...evidence.grant, originalReport }, update);
          await assert.rejects(
            inspect({ ...prior, sha256: reports[1].sha256 }),
            /POSTING_ARCHIVE_MISMATCH/,
          );
          const reversalCheck = await inspect(prior);
          assert.equal(reversalCheck.matched, false);
          assert.equal(reversalCheck.lines[0].decision, 'posting/REVERSED');
          assert.equal(reversalCheck.lines[0].originalPosting.posted, 12500);
          // A disputed reversal is evidence only. The register owns the unpaid balance.
          assert.equal(reversalCheck.lines[0].observedCents, 0);
          assert.equal(reversalCheck.lines[0].posted, null);
          assert.equal(reversalCheck.lines[0].outstanding, null);
          assert.equal(reversalCheck.lines[0].differences, null);
          // The returned amount is at the bank but remains unavailable for reuse.
          const balances = run.ledger.balances;
          assert.equal(
            balances.available + balances.returned,
            await registry.resolve(account, original, 'payout').availableCents(),
          );
          assert.equal(
            compareLocalClose(run, reports[1].grant, reports[1].posting).route,
            'FINANCE_SIGN_OFF',
          );
          assert.throws(() => compareLocalClose(run, grant, posting), /REFRESH_CLAIM/);
          const followup = compareLocalClose(
            run,
            { ...grant, version: restored.version, reviewedAt: new Date().toISOString() },
            posting,
          );
          assert.equal(followup.ticket, 'RP-1802');
          assert.match(followup.reason, /bank return/);
          for (const action of ['reserve', 'initiate', 'reconcile'])
            await assert.rejects(
              api.run('finance', { action, id: claim.id, version: restored.version }),
            );
          assert.deepEqual(
            (await lab.db.query('SELECT * FROM sandbox_bank_receipts ORDER BY amount')).rows,
            receipts.rows,
          );
          await assert.rejects(lab.db.query('DELETE FROM sandbox_bank_receipts'), /immutable/);
          console.log(
            trigger,
            'Managed bank switch, balanced PB/HB test 835s, posting comparison and return recovery passed.',
          );
        } finally {
          await close();
        }
      },
      trigger,
    ),
  );
