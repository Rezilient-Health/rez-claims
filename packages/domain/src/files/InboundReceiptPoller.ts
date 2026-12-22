import type { IntakeStage } from '@rez-claims/contracts';
import { createHash } from 'node:crypto';
import type { ClaimFileExchangePort } from './ClaimFileExchangePort.js';
import type { ReceiptStorePort } from './ReceiptStorePort.js';

interface Observation {
  size: number;
  modified: number;
  revision: string | undefined;
  sha256?: string;
  recorded: boolean;
}

function digest(value: string | Uint8Array) {
  return createHash('sha256').update(value).digest('hex');
}

/** One sequential poll at a time. Durable replay protection belongs to the receipt store. */
export class InboundReceiptPoller {
  private previous = new Map<string, Observation>();

  constructor(
    private readonly files: Pick<ClaimFileExchangePort, 'listInbound' | 'readInbound' | 'archive'>,
    private readonly receipts: ReceiptStorePort,
  ) {}

  async poll(now: number) {
    const previous = this.previous;
    // A missing object or failed listing breaks a sequence of consecutive observations.
    this.previous = new Map();
    const result = {
      recorded: 0,
      replayed: 0,
      failed: 0,
      verificationFailures: 0,
      firstFailure: null as IntakeStage | null,
    };
    const listing = await this.files.listInbound();
    const keys = new Set<string>();
    for (const { key, size, modifiedAt, revision } of listing) {
      if (
        !key ||
        keys.has(key) ||
        !Number.isSafeInteger(size) ||
        size < 0 ||
        !Number.isFinite(modifiedAt.getTime()) ||
        revision === ''
      )
        throw Error('INVALID_INBOUND_LIST');
      keys.add(key);
    }
    for (const { key, size, modifiedAt, revision } of listing) {
      const sourceHash = digest(key);
      const prior = previous.get(sourceHash);
      const modified = modifiedAt.getTime();
      // A same-size replacement starts a new observation sequence. Only an
      // unchanged object can inherit either stability or a completed receipt.
      const unchanged =
        prior?.size === size && prior.modified === modified && prior.revision === revision;
      if (revision !== undefined && unchanged && prior.recorded) {
        this.previous.set(sourceHash, prior);
        continue;
      }
      const current: Observation = { size, modified, revision, recorded: false };
      this.previous.set(sourceHash, current);
      const fresh = now - modified <= 60_000;
      if (revision !== undefined && !unchanged && fresh) continue;

      let stage: IntakeStage = 'READ_INPUT';
      try {
        const bytes = await this.files.readInbound(key, revision);
        // A transport error leaves the listing intact for an identical revision.
        // A partial read contradicts the listing and needs a new observation.
        if (bytes.byteLength !== size) {
          this.previous.delete(sourceHash);
          throw Error('INPUT_SIZE_CHANGED');
        }
        const sha256 = digest(bytes);
        // Without a revision, timestamps and sizes cannot identify a replacement.
        // Retain just the digest between polls and never cache bytes or source names.
        if (revision === undefined) {
          current.sha256 = sha256;
          if (unchanged && prior.sha256 === sha256) {
            if (prior.recorded) {
              current.recorded = true;
              continue;
            }
          } else if (fresh) continue;
        }
        const archiveRef = sha256 + '.bin';
        stage = 'WRITE_ARCHIVE';
        const stored = await this.files.archive(archiveRef, bytes);
        if (stored.sha256 !== sha256 || stored.size !== size || stored.key !== archiveRef) {
          result.firstFailure ??= 'VERIFY_ARCHIVE';
          result.verificationFailures++;
          continue;
        }
        stage = 'SAVE_RECEIPT';
        const outcome = await this.receipts.record({ sourceHash, sha256, size, archiveRef });
        if (outcome !== 'recorded' && outcome !== 'replayed') throw Error('INVALID_RECEIPT_RESULT');
        current.recorded = true;
        result[outcome]++;
      } catch {
        // The next poll retries failed files without blocking unrelated receipts.
        result.firstFailure ??= stage;
        result.failed++;
      }
    }
    return result;
  }
}
