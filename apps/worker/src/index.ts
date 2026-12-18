import { setTimeout } from 'node:timers/promises';
import type { InboundReceiptPoller } from '@rez-claims/domain';

export async function runIntake(
  poller: InboundReceiptPoller,
  signal: AbortSignal,
  healthy?: () => Promise<void>,
) {
  while (!signal.aborted) {
    try {
      const result = await poller.poll(Date.now());
      if (result.verificationFailures) console.error('{"event":"archive_verification_failed"}');
      if (result.failed) console.error('{"event":"receipt_write_or_transport_failed"}');
      if (!result.failed && !result.verificationFailures) await healthy?.();
      if (result.recorded) {
        console.info(
          JSON.stringify({ event: 'receipt_poll_completed', recorded: result.recorded }),
        );
      }
    } catch {
      console.error('{"event":"inbound_poll_failed"}');
    }
    try {
      await setTimeout(5000, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
export { decode as decodeSynthetic837, decodeSyntheticBatch } from './fixtureDecoder.js';
export { indexMixedReceipt, previewMixedReceipt } from './mixedReceipt.js';
