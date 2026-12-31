import { setTimeout } from 'node:timers/promises';
import type { InboundReceiptPoller } from '@rez-claims/domain';

export async function runIntake(
  poller: InboundReceiptPoller,
  signal: AbortSignal,
  processRuns?: () => Promise<void>,
  heartbeat?: () => Promise<void>,
) {
  let degraded = false;
  while (!signal.aborted) {
    let failure = 'inbound_poll_failed';
    try {
      const result = await poller.poll(Date.now());
      if (result.verificationFailures) console.error('{"event":"archive_verification_failed"}');
      if (result.failed)
        console.error(
          JSON.stringify({
            event: 'receipt_write_or_transport_failed',
            firstFailure: result.firstFailure,
          }),
        );
      if (result.replayed)
        console.info(
          JSON.stringify({ event: 'receipt_replay_verified', replayed: result.replayed }),
        );
      if (result.recorded) {
        console.info(
          JSON.stringify({ event: 'receipt_poll_completed', recorded: result.recorded }),
        );
      }
      if (result.failed || result.verificationFailures) {
        degraded = true;
      } else {
        failure = 'local_processing_failed';
        await processRuns?.();
        failure = 'worker_heartbeat_failed';
        await heartbeat?.();
        if (degraded) console.info('{"event":"worker_poll_recovered"}');
        degraded = false;
      }
    } catch {
      degraded = true;
      console.error(JSON.stringify({ event: failure }));
    }
    try {
      await setTimeout(5000, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
export { decode as decodeSynthetic837, decodeSyntheticBatch } from './fixtureDecoder.js';
export { indexMixedReceipt, inspectMixedResponses, previewMixedReceipt } from './mixedReceipt.js';
export { verifyLabResponse } from './labResponse.js';
export { inspectEmployerRoute, inspectEnrollment, inspectPayee, inspectParticipation, preflight837, register837, reviewTest837, planTest837 } from './claimArchive.js';
export {managedTick} from './managedTick.js';
export { publishTest835, testDeliveryStatus, trackTest835 } from './testDelivery.js';
export { inspectTestPosting } from './posting.js';
export { inspectProfileArchive } from './profileInspection.js';
export { inspectComponents } from './claimArchive.js';
export { previewContract } from './contractPreview.js';
export { draftIntakeResponse, intakeReviewDigest, intakePolicyDigest } from './intakeDraft.js';
export { draftReviewed835, reviewDigest } from './dispositionDraft.js';
