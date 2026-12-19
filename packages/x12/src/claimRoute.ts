import { createHash } from 'node:crypto';
import { inspectRouteEnvelope, type ClaimRoute } from './routeEnvelope.js';
export type { ClaimRoute };
// The receipt and reviewed route come from outside the file. Index only envelope
// fields. No payload logging, clinical interpretation, acceptance or payment.
export function indexClaimArchive(
  bytes: Uint8Array,
  receipt: { sha256: string; size: number },
  route: ClaimRoute,
) {
  if (receipt.size !== bytes.length || createHash('sha256').update(bytes).digest('hex') !== receipt.sha256)
    throw Error('CLAIM_ARCHIVE_MISMATCH');
  return { sha256: receipt.sha256, ...inspectRouteEnvelope(bytes, route) };
}
