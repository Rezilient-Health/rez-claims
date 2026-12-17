import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { parseCanonicalClaim, scenarios, type Scenario } from '@rez-claims/contracts';
import {
  createLocalClaims,
  createReceiptStore,
  createScheduleStore,
  createRosterStore,
} from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { inspectEnvelope } from '@rez-claims/x12';

const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const worker = randomUUID();
const period = '2026-01-01,2026-12-31';
const bundle = {
  members:
    'member,employer,engaged,raleigh,start,end\n' +
    scenarios
      .map((s, i) => 'SYN-M' + i + ',SYN-E,' + (s === 'ineligible' ? 'N' : 'Y') + ',Y,' + period)
      .join('\n'),
  employers: 'employer,start,end\nSYN-E,' + period,
  providers: 'provider,npi,start,end\nSYN-P,0000000006,' + period,
};
const entries = [
  ['VISIT', 12500],
  ['LAB', 2500],
  ['SITE', 40000],
  ['ZERO', 0],
  ['VISIT', 15000],
].map(([code, rate], i) => ({
  id: 'SYN-' + i,
  setting: code === 'SITE' ? 'OUTPATIENT' : 'PROFESSIONAL',
  codeSystem: 'SYN',
  codeStart: code,
  codeEnd: code,
  modifiers: i === 4 ? ['SYNM'] : [],
  basis: 'PER_UNIT',
  rateCents: rate,
  percentBps: null,
}));
const proposal = {
  version: 'SYN-LOCAL-V1',
  status: 'PROPOSED',
  signedBy: null,
  sourceDocRef: 'SYN-FIXTURE',
  sourceSha256: digest(JSON.stringify(entries)),
  effectiveFrom: '2026-01-01',
  effectiveThrough: '2026-12-31',
  entries,
};

// Explicit fixture format. The companion fields stand in for licensed loop mappings.
export function fixture(batch: string, scenario: Scenario) {
  const i = scenarios.indexOf(scenario);
  const duplicate = scenario === 'exact-duplicate' || scenario === 'possible-duplicate';
  const control = String(scenario === 'reused-control' ? 1 : i + 1).padStart(9, '0');
  const reference = 'SYN-' + batch + '-' + (scenario === 'exact-duplicate' ? 0 : i);
  const isa = [
    'ISA',
    '00',
    ' '.repeat(10),
    '00',
    ' '.repeat(10),
    'ZZ',
    'SYN'.padEnd(15),
    'ZZ',
    'TEST'.padEnd(15),
    '261216',
    '1200',
    '^',
    '00501',
    control,
    '0',
    'T',
    ':',
  ].join('*');
  const facility = scenario === 'facility';
  const first = facility
    ? 'SITE'
    : scenario === 'zero-pay'
      ? 'ZERO'
      : scenario === 'unlisted'
        ? 'ABSENT'
        : 'VISIT';
  const codes = scenario === 'multi-line' ? [first, 'LAB'] : [first];
  const lines = codes.map((code, n) => ({
    lineNo: n + 1,
    sourceSegment: n + 5,
    code,
    codeSystem: 'SYN',
    modifiers: scenario === 'modifier' ? ['SYNM'] : [],
    revenueCode: facility ? 'SYN' : null,
    serviceDate: '2026-04-10',
    units: scenario === 'multi-unit' ? '2' : '1',
    billedCents: facility ? 60000 : scenario === 'below-rate' ? 5000 : n ? 5000 : 30000,
  }));
  const billedCents = lines.reduce((s, l) => s + l.billedCents, 0);
  const envelope = [
    scenario === 'bad-isa' ? isa.slice(1) : isa,
    'GS******9**FIXTURE',
    'ST*837*01*FIXTURE',
    'CLM*' + reference + '*' + billedCents,
    ...lines.map((l) => 'LX*' + l.lineNo),
    'SE*' + (3 + lines.length) + '*01',
    'GE*1*9',
    'IEA*1*' + control,
    '',
  ].join('~');
  return Buffer.from(
    JSON.stringify({
      envelope,
      companion: {
        type: facility ? '837I' : '837P',
        billType: facility ? '13X' : null,
        lines,
        memberId: 'SYN-M' + (duplicate ? 0 : i),
        payerId: 'SYN-P',
        filingIndicator: 'CI',
        billingNpi: scenario === 'unknown-provider' ? '1234567893' : '0000000006',
      },
    }),
  );
}
export function decode(bytes: Buffer, receiptId: string, raw = bytes) {
  const { envelope, companion } = JSON.parse(bytes.toString());
  let segments: string[][];
  try {
    segments = inspectEnvelope(Buffer.from(envelope), {
      usage: 'T',
      versions: ['FIXTURE'],
    }).segments;
  } catch {
    return null;
  }
  return parseCanonicalClaim({
    ...companion,
    claimReference: segments[3]![1],
    billedCents: Number(segments[3]![2]),
    source: {
      receiptId,
      sha256: digest(raw),
      interchange: segments[0]![13],
      group: segments[1]![6],
      transaction: segments[2]![2],
      version: 'FIXTURE',
      claimSegment: 4,
    },
  });
}
export async function priceBatch(
  claims: ReturnType<typeof createLocalClaims>,
  batch: string,
  rosters: ReturnType<typeof createRosterStore>,
  schedules: ReturnType<typeof createScheduleStore>,
) {
  const snapshot = await rosters.read(await rosters.load(bundle));
  if (!snapshot) throw new Error('MISSING_LOCAL_ROSTER');
  await claims.process(batch, worker, snapshot, await schedules.importProposal(proposal));
}
export async function localRuns(url: string, root: string) {
  const directory = join(root, 'rehearsal');
  const files = await LocalFolderExchangeAdapter.create(directory);
  const claims = createLocalClaims(url),
    receipts = createReceiptStore(url),
    schedules = createScheduleStore(url),
    rosters = createRosterStore(url);
  // Scope consecutive observations to the active batch, including after a restart.
  let current = '';
  const poller = new InboundReceiptPoller(
    {
      listInbound: async () =>
        (await files.listInbound()).filter((f) =>
          scenarios.some((s) => f.key === current + '-' + s + '.json'),
        ),
      readInbound: (key) => files.readInbound(key),
      archive: (key, bytes) => files.archive(key, bytes),
    },
    receipts,
  );
  async function prepare(batch: string) {
    current = batch;
    for (const scenario of scenarios) {
      const key = batch + '-' + scenario + '.json';
      const data = fixture(batch, scenario);
      try {
        await writeFile(join(directory, 'inbound', key), data, { flag: 'wx', mode: 0o600 });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        if (digest(await files.readInbound(key)) !== digest(data))
          throw new Error('LOCAL_ARCHIVE_FAILED');
      }
    }
    const status = await poller.poll(Date.now());
    if (status.failed || status.verificationFailures) throw new Error('LOCAL_ARCHIVE_FAILED');
    for (const scenario of scenarios) {
      const sha = digest(fixture(batch, scenario));
      const copy = await files.readVerifiedArchive(sha);
      if (!copy) return; // Wait for the normal stable-file check.
      await claims.receive(batch, scenario, sha, (receipt) => decode(copy, receipt));
    }
    await priceBatch(claims, batch, rosters, schedules);
  }
  return {
    async tick() {
      for (const b of await claims.pending()) {
        try {
          await prepare(b.id);
        } catch (error) {
          await claims.block(
            b.id,
            error instanceof Error && error.message === 'LOCAL_ARCHIVE_FAILED'
              ? 'ARCHIVE_FAILED'
              : 'WORKER_FAILED',
          );
        }
      }
      for (const d of await claims.unsent()) {
        try {
          const bytes = Buffer.from(JSON.stringify(d.payload));
          const result = await files.publishOutbound(d.id + '.json', bytes);
          if (result.sha256 !== digest(bytes) || result.size !== bytes.length)
            throw new Error('INVALID_LOCAL_DELIVERY');
          await claims.sent(d.id, result.sha256);
        } catch {
          await claims.publicationFailed(d.id);
        }
      }
    },
    close: () =>
      Promise.all([claims.close(), receipts.close(), schedules.close(), rosters.close()]),
  };
}
