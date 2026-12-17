import { createHash } from 'node:crypto';
import type { ClaimFileExchangePort, StoredObject } from './ClaimFileExchangePort.js';

type Delivery = { id: string; interchange: string; group: string; transaction: string };
interface Journal {
  prepare(
    input: Delivery & { sha256: string; size: number },
  ): Promise<{ key: string; delivered: boolean }>;
  confirm(id: string, stored: StoredObject): Promise<void>;
}

// Transport probe only. No claim input, X12 serialization or release policy.
export async function publishSyntheticProbe(
  files: Pick<ClaimFileExchangePort, 'publishOutbound'>,
  journal: Journal,
  id: string,
) {
  const data = { id, interchange: 'SYN-I-' + id, group: 'SYN-G-' + id, transaction: 'SYN-T-' + id };
  const bytes = Buffer.from('SYNTHETIC TRANSPORT PROBE\n' + JSON.stringify(data) + '\n');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const { key, delivered } = await journal.prepare({ ...data, sha256, size: bytes.length });
  if (!delivered) {
    const stored = await files.publishOutbound(key, bytes);
    if (stored.key !== key || stored.sha256 !== sha256 || stored.size !== bytes.length)
      throw new Error('DELIVERY_MISMATCH');
    await journal.confirm(id, stored);
  }
  return data;
}
