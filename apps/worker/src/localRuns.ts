import type { IntakeStage } from '@rez-claims/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { referenceTemplate, scenarios } from '@rez-claims/contracts';
import {
  controlExamples,
  createLocalClaims,
  localProposal,
  createReceiptStore,
  fixture,
  createScheduleStore,
  createRosterStore,
} from '@rez-claims/db';
import { InboundReceiptPoller, type ClaimFileExchangePort } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter, SyntheticApiExchange } from '@rez-claims/integrations';
import { decode } from './fixtureDecoder.js';
import { registerPendingExamples, verifyTestControls } from './claimArchive.js';
import { verifyMixedArchives } from './mixedReceipt.js';
export { decode } from './fixtureDecoder.js';

const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const worker = randomUUID();
export { fixture };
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
  const intake = await LocalFolderExchangeAdapter.create(root);
  const receipts = createReceiptStore(url);
  type Evidence = { sha256: string; size: bigint };
  async function verifyArchive(evidence: Evidence | null | undefined, storage = archive) {
    if (!evidence) throw Error('LOCAL_ARCHIVE_MISMATCH');
    const bytes = await storage.readVerifiedArchive(evidence.sha256);
    if (!bytes || BigInt(bytes.length) !== evidence.size) throw Error('LOCAL_ARCHIVE_MISMATCH');
  }
  let replies: LocalFolderExchangeAdapter | undefined;
  try {
    await verifyTestControls(receipts, intake);
    await verifyMixedArchives(receipts, archive);
    for await (const { evidence } of receipts.localArchiveEvidence()) await verifyArchive(evidence);
    if (lab) {
      replies = await LocalFolderExchangeAdapter.create(join(root, 'responses'));
      for await (const evidence of receipts.labResponseEvidence())
        await verifyArchive(evidence, replies);
      for await (const evidence of receipts.pendingLabReplies())
        await verifyArchive(evidence, replies);
    }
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
    schedules = createScheduleStore(url, 'synthetic-fixtures'),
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
      readInbound: (key, revision) => files.readInbound(key, revision),
      archive: (key, bytes) => files.archive(key, bytes),
    },
    receipts,
  );
  async function prepare(batch: string, progress: { stage: IntakeStage }, correction?: string) {
    current = batch;
    const expected = scenarios.map((scenario) => {
      const key = batch + '-' + scenario + '.json';
      const bytes = Buffer.from(fixture(batch, scenario, correction));
      return { scenario, key, bytes, sha256: digest(bytes) };
    });
    if (!lab) {
      try {
        for (const { key, bytes } of expected) await archive.publishFixture(key, bytes);
      } catch {
        throw new Error('LOCAL_ARCHIVE_FAILED');
      }
    }
    progress.stage = 'LIST_INPUT';
    const status = await poller.poll(Date.now());
    if (status.firstFailure) progress.stage = status.firstFailure;
    if (status.failed || status.verificationFailures) throw new Error('LOCAL_ARCHIVE_FAILED');
    progress.stage = 'LINK_CLAIM';
    const sources = expected.map(({ key, sha256 }) => ({ source_hash: digest(key), sha256 }));
    if (!(await receipts.batchReceived(sources))) return;
    for (const { scenario, sha256: sha } of expected) {
      progress.stage = 'READ_ARCHIVE';
      const copy = await archive.readVerifiedArchive(sha);
      if (!copy) throw new Error('LOCAL_ARCHIVE_FAILED');
      progress.stage = 'LINK_CLAIM';
      await claims.receive(batch, scenario, sha, (receipt) => decode(copy, receipt));
    }
    progress.stage = 'PRICE_BATCH';
    await priceBatch(claims, batch, rosters, schedules);
  }
  return {
    // Read-only proposal. Only a separate signed administrator action can record it.
    async pendingReply(claimId: string) {
      if (!replies || !claimId) return null;
      for await (const evidence of receipts.pendingLabReplies(claimId)) {
        await verifyArchive(evidence, replies);
        return { receiptId: evidence.receiptId, command: evidence.command };
      }
      return null;
    },
    async tick() {
      if (!lab) {
        const exercise = await receipts.exerciseStatus();
        if (exercise.state === 'queued') {
          let staged = false;
          try {
            for (const sample of controlExamples()) await intake.publishFixture(sample.key, sample.bytes);
            staged = true;
          } catch {
            // Preserve any existing file. The sandbox operator can retry after inspection.
          }
          await receipts.finishExercise(exercise.attempt, staged ? 'staged' : 'blocked');
        }
        await registerPendingExamples(receipts, intake);
        await claims.scheduledTick();
      }
      for (const b of await (lab ? claims.pending() : claims.runnableLocalBatch())) {
        const progress: { stage: IntakeStage } = { stage: 'REPLAY_CHECK' };
        try {
          const correction = await claims.replayScenario(b.id, b.replay_of);
          progress.stage = 'SOURCE_CHECK';
          await prepare(b.id, progress, correction);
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
          await verifyArchive(evidenceByClaim.get(d.claim_id));
          await claims.verifyOutbound(d);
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
