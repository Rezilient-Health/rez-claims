import type { IntakeStage } from '@rez-claims/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { referenceTemplate, parseCanonicalClaim, scenarios } from '@rez-claims/contracts';
import {
  createLocalClaims,
  localProposal,
  createReceiptStore,
  fixture,
  createScheduleStore,
  createRosterStore,
} from '@rez-claims/db';
import { InboundReceiptPoller, type ClaimFileExchangePort } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter, SyntheticApiExchange } from '@rez-claims/integrations';
import { inspectFixture837, inspectFixtureBatch } from '@rez-claims/x12';

const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const worker = randomUUID();
export { fixture };
function readFixture(bytes: Buffer) {
  let payload;
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw Error('INVALID_FIXTURE_PAYLOAD');
  }
  if (typeof payload?.envelope !== 'string') throw Error('INVALID_FIXTURE_PAYLOAD');
  return payload;
}
export function decode(bytes: Buffer, receiptId: string, raw = bytes) {
  const payload = readFixture(bytes);
  const envelope = Buffer.from(payload.envelope);
  // Local JSON archives include the companion. Exchange archives hold only the envelope.
  if (!raw.equals(bytes) && !raw.equals(envelope)) throw Error('FIXTURE_ARCHIVE_MISMATCH');
  let parsed;
  try {
    parsed = inspectFixture837(envelope);
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_ISA') return null;
    throw error;
  }
  return bindClaim(parsed, payload.companion, receiptId, digest(raw));
}
function bindClaim(
  parsed: ReturnType<typeof inspectFixture837>,
  companion: unknown,
  receiptId: string,
  sha256: string,
) {
  if (!companion || typeof companion !== 'object') throw Error('INVALID_FIXTURE_COMPANION');
  const claim = parseCanonicalClaim({
    ...companion,
    claimReference: parsed.claimReference,
    billedCents: parsed.billedCents,
    source: { ...parsed.source, receiptId, sha256 },
  });
  if (
    claim.lines.length !== parsed.lines.length ||
    claim.lines.some(
      (line, index) =>
        line.lineNo !== parsed.lines[index]!.lineNo ||
        line.sourceSegment !== parsed.lines[index]!.sourceSegment,
    ) ||
    claim.lines.reduce((sum, line) => sum + line.billedCents, 0) !== claim.billedCents
  )
    throw Error('FIXTURE_LINE_MISMATCH');
  return claim;
}
export async function priceBatch(
  claims: ReturnType<typeof createLocalClaims>,
  batch: string,
  rosters: ReturnType<typeof createRosterStore>,
  schedules: ReturnType<typeof createScheduleStore>,
) {
  const input = await claims.reference(batch);
  const draft = localProposal(input);
  const rosterId = await rosters.load(input?.roster ?? referenceTemplate.roster);
  await claims.process(batch, worker, rosterId, await schedules.importProposal(draft));
}
export async function localRuns(
  url: string,
  root: string,
  lab?:
    | ((storage: LocalFolderExchangeAdapter) => ClaimFileExchangePort)
    | {
        port: number;
        token: string;
        paths: ConstructorParameters<typeof SyntheticApiExchange>[0];
      },
) {
  if (
    lab &&
    !/^postgresql:\/\/claims_local:claims_local_only@127\.0\.0\.1:54329\/claims_drill_[a-f0-9]{32}$/.test(
      url,
    )
  )
    throw Error('ISOLATED_DATABASE_REQUIRED');
  const directory = join(root, 'rehearsal');
  const archive = await LocalFolderExchangeAdapter.create(directory);
  // Verify before scheduling, intake, or resuming any pending publication.
  const receipts = createReceiptStore(url);
  type Evidence = { sha256: string; size: bigint };
  async function verifyArchive(evidence: Evidence | null | undefined) {
    if (!evidence) throw Error('LOCAL_ARCHIVE_MISMATCH');
    const bytes = await archive.readVerifiedArchive(evidence.sha256);
    if (!bytes || BigInt(bytes.length) !== evidence.size) throw Error('LOCAL_ARCHIVE_MISMATCH');
  }
  try {
    for await (const { evidence } of receipts.localArchiveEvidence()) await verifyArchive(evidence);
    // Remote transports have independent pickup semantics and no retained local copy.
    if (!lab) {
      for await (const doc of receipts.localPublicationEvidence()) {
        const actual = await archive.outboundDigest(doc.id + '.json');
        if (actual === null ? doc.sent : actual !== doc.digest)
          throw Error('LOCAL_PUBLICATION_MISMATCH');
      }
    }
  } catch (error) {
    await receipts.close();
    if (
      error instanceof Error &&
      ['LOCAL_PUBLICATION_MISMATCH', 'LOCAL_OUTBOUND_READ_FAILED'].includes(error.message)
    )
      throw Error('LOCAL_PUBLICATION_PREFLIGHT_FAILED');
    if (
      error instanceof Error &&
      ['ARCHIVE_READ_FAILED', 'INVALID_ARCHIVE_DIGEST', 'LOCAL_ARCHIVE_MISMATCH'].includes(
        error.message,
      )
    )
      throw Error('LOCAL_ARCHIVE_PREFLIGHT_FAILED');
    throw error;
  }
  const files =
    typeof lab === 'function'
      ? lab(archive)
      : lab
        ? new SyntheticApiExchange(lab.paths, lab.port, lab.token, archive)
        : archive;
  const claims = createLocalClaims(url),
    schedules = createScheduleStore(url),
    rosters = createRosterStore(url);
  // Scope consecutive observations to the active batch, including after a restart.
  let current = '';
  const poller = new InboundReceiptPoller(
    {
      listInbound: async () => {
        const keys = scenarios.map((scenario) => current + '-' + scenario + '.json');
        if (!lab) return archive.listExpectedInbound(keys);
        const expected = new Set(keys);
        return (await files.listInbound()).filter((file) => expected.has(file.key));
      },
      readInbound: (key) => files.readInbound(key),
      archive: (key, bytes) => files.archive(key, bytes),
    },
    receipts,
  );
  async function prepare(batch: string, progress: { stage: IntakeStage }, correction?: string) {
    current = batch;
    if (!lab)
      for (const scenario of scenarios) {
        const key = batch + '-' + scenario + '.json';
        const data = fixture(batch, scenario, correction);
        try {
          await writeFile(join(directory, 'inbound', key), data, { flag: 'wx', mode: 0o600 });
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
          if (digest(await files.readInbound(key)) !== digest(data))
            throw new Error('LOCAL_ARCHIVE_FAILED');
        }
      }
    progress.stage = 'LIST_INPUT';
    const status = await poller.poll(Date.now());
    if (status.firstFailure) progress.stage = status.firstFailure;
    if (status.failed || status.verificationFailures) throw new Error('LOCAL_ARCHIVE_FAILED');
    for (const scenario of scenarios) {
      const sha = digest(fixture(batch, scenario, correction));
      progress.stage = 'READ_ARCHIVE';
      const copy = await archive.readVerifiedArchive(sha);
      if (!copy) return; // Wait for the normal stable-file check.
      progress.stage = 'LINK_CLAIM';
      await claims.receive(batch, scenario, sha, (receipt) => decode(copy, receipt));
    }
    progress.stage = 'PRICE_BATCH';
    await priceBatch(claims, batch, rosters, schedules);
  }
  return {
    async tick() {
      if (!lab) await claims.scheduledTick();
      for (const b of await claims.pending()) {
        const progress: { stage: IntakeStage } = { stage: 'SOURCE_CHECK' };
        try {
          await prepare(
            b.id,
            progress,
            b.replay_of ? await claims.replayScenario(b.replay_of) : undefined,
          );
        } catch (error) {
          await claims.block(
            b.id,
            error instanceof Error && error.message === 'LOCAL_ARCHIVE_FAILED'
              ? 'ARCHIVE_FAILED'
              : 'WORKER_FAILED',
            progress.stage,
          );
        }
      }
      const page = await claims.localDeliveryPage();
      const evidenceByClaim = new Map<string, Evidence | null>();
      const ids = [...new Set(page.map((d) => d.claim_id))];
      for await (const row of receipts.localArchiveEvidence(ids))
        evidenceByClaim.set(row.id, row.evidence);
      for (const d of page) {
        try {
          await claims.verifyOutbound(d);
          await verifyArchive(evidenceByClaim.get(d.claim_id));
          const bytes = Buffer.from(JSON.stringify(d.payload));
          const result = await files.publishOutbound(d.id + '.json', bytes, d.kind);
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

// Read-only. The entire generated JSON file, including companion evidence, is archived.
// Bind by absolute segment and controls so companion array order never assigns a person.
export function decodeSyntheticBatch(
  bytes: Buffer,
  receipt: { receiptId: string; sha256: string },
) {
  const { receiptId, sha256 } = receipt;
  if (digest(bytes) !== sha256) throw Error('FIXTURE_ARCHIVE_MISMATCH');
  const { envelope, companions } = readFixture(bytes);
  const parsed = inspectFixtureBatch(Buffer.from(envelope));
  if (!Array.isArray(companions) || companions.length !== parsed.length)
    throw Error('INVALID_FIXTURE_COMPANION');
  const bySegment = new Map(companions.map((c) => [c?.claimSegment, c]));
  return parsed.map((row) => {
    const entry = bySegment.get(row.source.claimSegment);
    if (
      !entry ||
      entry.group !== row.source.group ||
      entry.transaction !== row.source.transaction ||
      entry.claimReference !== row.claimReference
    )
      throw Error('INVALID_FIXTURE_COMPANION');
    return bindClaim(row, entry.companion, receiptId, sha256);
  });
}
