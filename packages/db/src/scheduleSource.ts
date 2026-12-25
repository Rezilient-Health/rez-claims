import { createHash, verify, type KeyObject } from 'node:crypto';
import type { Schedule } from '@rez-claims/contracts';

export type SourceProof = { source: Uint8Array; signature: Uint8Array };
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

// The host pins the source key. An attestation covers normalized terms and the
// original file digest. It cannot act as an approval to use those terms.
export function verifySource(schedule: Schedule, key: KeyObject, proof?: SourceProof) {
  if (
    key.type !== 'public' ||
    key.asymmetricKeyType !== 'ed25519' ||
    !proof?.source?.length ||
    proof.signature?.length !== 64
  )
    throw Error('SOURCE_PROOF_REQUIRED');
  if (digest(proof.source) !== schedule.sourceSha256) throw Error('SOURCE_CHANGED');
  return verifyAttestation(schedule, key, proof.signature);
}

export function verifyAttestation(schedule: Schedule, key: KeyObject, bytes: Uint8Array) {
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519' || bytes.length !== 64)
    throw Error('SOURCE_PROOF_REQUIRED');
  const signature = Buffer.from(bytes);
  const message = Buffer.from('rez-claims/proposal/v1\n' + JSON.stringify(schedule));
  if (!verify(null, message, key, signature)) throw Error('INVALID_SOURCE_SIGNATURE');
  // The normalized proposal has no site dimension. Overlapping entries must
  // be disambiguated by the source owner, never by file order.
  const groups = new Map<string, Schedule['entries']>();
  for (const row of schedule.entries) {
    const group = JSON.stringify([
      row.setting,
      row.codeSystem,
      row.modifiers,
      row.codeStart.length,
    ]);
    const rows = groups.get(group) ?? [];
    rows.push(row);
    groups.set(group, rows);
  }
  for (const rows of groups.values()) {
    rows.sort((a, b) => (a.codeStart < b.codeStart ? -1 : a.codeStart > b.codeStart ? 1 : 0));
    for (let i = 1; i < rows.length; i++) {
      const prior = rows[i - 1]!,
        next = rows[i]!;
      if (next.codeStart <= prior.codeEnd)
        throw Error(
          next.codeStart === prior.codeStart && next.codeEnd === prior.codeEnd
            ? 'DUPLICATE_TERM'
            : 'OVERLAPPING_TERMS',
        );
    }
  }
  return { key_digest: digest(key.export({ format: 'der', type: 'spki' })), signature };
}
