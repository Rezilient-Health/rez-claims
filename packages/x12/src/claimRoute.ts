import { createHash } from 'node:crypto';
import { inspectEnvelope } from './envelope.js';

type Party = { qualifier: string; interchangeId: string; applicationId: string };
type Format = '837P' | '837I' | '835';
export type ClaimRoute = {
  usage: 'T' | 'P';
  direction: 'inbound' | 'outbound';
  sender: Party;
  receiver: Party;
  interchangeVersion: string;
  guides: readonly { group: string; version: string; format: Format }[];
};

function checkRoute(route: ClaimRoute) {
  const scalar = (value: string) => typeof value === 'string' && /^[!-~]+$/.test(value);
  if (!route || !['T', 'P'].includes(route.usage) ||
      !['inbound', 'outbound'].includes(route.direction) ||
      !scalar(route.interchangeVersion) || route.interchangeVersion.length !== 5 ||
      !Array.isArray(route.guides) || !route.guides.length)
    throw Error('INVALID_CLAIM_ROUTE');
  for (const party of [route.sender, route.receiver]) {
    if (!party || !scalar(party.qualifier) || party.qualifier.length !== 2 ||
        !scalar(party.interchangeId) || party.interchangeId.length > 15 ||
        !scalar(party.applicationId)) throw Error('INVALID_CLAIM_ROUTE');
  }
  const formats = new Map<string, Format>();
  for (const guide of route.guides) {
    if (!guide || !scalar(guide.group) || !scalar(guide.version) ||
        !(route.direction === 'inbound' ? ['837P', '837I'] : ['835']).includes(guide.format))
      throw Error('INVALID_CLAIM_ROUTE');
    const key = JSON.stringify([guide.group, guide.version]);
    if (formats.has(key)) throw Error('AMBIGUOUS_CLAIM_ROUTE');
    formats.set(key, guide.format);
  }
  return formats;
}

// The receipt and reviewed route come from outside the file. Index only envelope
// fields. No payload logging, clinical interpretation, acceptance or payment.
export function indexClaimArchive(
  bytes: Uint8Array,
  receipt: { sha256: string; size: number },
  route: ClaimRoute,
) {
  const formats = checkRoute(route);
  if (receipt.size !== bytes.length || createHash('sha256').update(bytes).digest('hex') !== receipt.sha256)
    throw Error('CLAIM_ARCHIVE_MISMATCH');
  const { segments, repetition, component } = inspectEnvelope(bytes, {
    usage: route.usage, versions: route.guides.map((g) => g.version),
  });
  const isa = segments[0]!;
  if (isa[5] !== route.sender.qualifier || isa[6] !== route.sender.interchangeId.padEnd(15) ||
      isa[7] !== route.receiver.qualifier || isa[8] !== route.receiver.interchangeId.padEnd(15) ||
      isa[12] !== route.interchangeVersion) throw Error('INTERCHANGE_ROUTE_MISMATCH');

  const groups = new Set<string>();
  const entries = [];
  const interchange = isa[13]!;
  if (!/^\d{9}$/.test(interchange)) throw Error('INVALID_INTERCHANGE_CONTROL');
  const valid = (value: string) => /^[!-~]+$/.test(value) &&
    !value.includes(component) && !value.includes(repetition);
  if (![isa[5]!, isa[6]!.trimEnd(), isa[7]!, isa[8]!.trimEnd(), isa[12]!].every(valid))
    throw Error('INTERCHANGE_ROUTE_MISMATCH');
  let cursor = 1;
  // inspectEnvelope already checked all nesting, trailer counts and paired controls.
  while (segments[cursor]![0] === 'GS') {
    const gs = segments[cursor++]!;
    const group = gs[6]!;
    const version = gs[8]!;
    const format = formats.get(JSON.stringify([gs[1], version]));
    if (!format || gs.length !== 9 || gs[2] !== route.sender.applicationId ||
        gs[3] !== route.receiver.applicationId || ![gs[1]!, gs[2]!, gs[3]!, version].every(valid))
      throw Error('GROUP_ROUTE_MISMATCH');
    if (!valid(group) || groups.has(group)) throw Error('INVALID_GROUP_CONTROL');
    groups.add(group);
    const controls = new Set<string>();
    while (segments[cursor]![0] === 'ST') {
      const start = cursor;
      const st = segments[cursor++]!;
      const transaction = st[2]!;
      if (st[1] !== format.slice(0, 3) || st.length > 4 || (st.length === 4 && st[3] !== version))
        throw Error('TRANSACTION_ROUTE_MISMATCH');
      if (!valid(transaction) || controls.has(transaction)) throw Error('INVALID_TRANSACTION_CONTROL');
      controls.add(transaction);
      while (segments[cursor]![0] !== 'SE') cursor++;
      if (cursor === start + 1) throw Error('EMPTY_TRANSACTION');
      if (segments[cursor++]!.length !== 3) throw Error('INVALID_TRAILER');
      entries.push({ group, transaction, version, format, firstSegment: start + 1, lastSegment: cursor });
    }
    if (segments[cursor++]!.length !== 3) throw Error('INVALID_TRAILER');
  }
  if (segments[cursor]!.length !== 3) throw Error('INVALID_TRAILER');
  return { sha256: receipt.sha256, interchange, groups: groups.size, entries };
}
