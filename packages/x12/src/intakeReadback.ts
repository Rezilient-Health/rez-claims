import { inspectEnvelope, tokenize } from './envelope.js';
import type { IntakeEnvelope, IntakeItem, Reply } from './intakeResponse.js';

// Read the wire format without calling the writer. Compare against separately loaded evidence.
export function verifyTestReply(bytes: Uint8Array, e: IntakeEnvelope, expected: Reply) {
  function check(value: unknown): asserts value {
    if (!value) throw Error('TEST_RESPONSE_MISMATCH');
  }
  const ta = expected.kind === 'TA1';
  const functional = expected.kind === '999';
  const guide = functional ? '005010X231A1' : '005010X214';
  const parsed = ta ? tokenize(bytes) : inspectEnvelope(bytes, { usage: 'T', versions: [guide] });
  const { segments } = parsed;
  check(
    parsed.component === ':' &&
      parsed.element === '*' &&
      parsed.terminator === '~' &&
      parsed.repetition === '^',
  );
  let offset = 0;
  function take(...parts: string[]) {
    const s = segments[offset++];
    check(s && s.length === parts.length && s.every((v, i) => v === parts[i]));
  }
  const day = e.generated.slice(0, 8);
  const time = e.generated.slice(8);
  take(
    'ISA',
    '00',
    '          ',
    '00',
    '          ',
    'ZZ',
    e.receiver.padEnd(15),
    'ZZ',
    e.sender.padEnd(15),
    day.slice(2),
    time,
    '^',
    '00501',
    e.control,
    '0',
    'T',
    ':',
  );
  if (ta) {
    check(['000', '001', '025'].includes(expected.reason));
    take('TA1', e.original, e.date, e.time, expected.reason === '000' ? 'A' : 'R', expected.reason);
    take('IEA', '0', e.control);
  } else {
    const group = String(+e.control);
    take('GS', functional ? 'FA' : 'HN', e.receiverGs, e.senderGs, day, time, group, 'X', guide);
    take('ST', functional ? '999' : '277', '0001', guide);
    if (functional) {
      const { group: id, transactions, guide: version } = expected.source;
      take('AK1', 'HC', id, version);
      const rejected = transactions.filter((t) => t.missingChargeAt !== undefined).length;
      for (const t of transactions) {
        take('AK2', '837', t.control, version);
        if (t.missingChargeAt === undefined) take('IK5', 'A');
        else {
          take('IK3', 'CLM', String(t.missingChargeAt), '2300', '8');
          take('IK4', '2', '782', '1');
          take('IK5', 'R', '5');
        }
      }
      const size = transactions.length;
      take(
        'AK9',
        !rejected ? 'A' : rejected === size ? 'R' : 'P',
        String(size),
        String(size),
        String(size - rejected),
      );
    } else {
      const amount = (value: number) => (value / 100).toFixed(2);
      function summary(items: readonly IntakeItem[], provider: boolean) {
        let accepted = 0,
          paid = 0,
          total = 0;
        for (const item of items) {
          total += item.cents;
          if (item.status === 'accepted') {
            accepted++;
            paid += item.cents;
          }
        }
        take('STC', 'A1:19:PR', provider ? '' : day, 'WQ', amount(total));
        if (accepted) take('QTY', provider ? 'QA' : '90', String(accepted));
        if (items.length > accepted)
          take('QTY', provider ? 'QC' : 'AA', String(items.length - accepted));
        if (accepted) take('AMT', 'YU', amount(paid));
        if (items.length > accepted) take('AMT', 'YY', amount(total - paid));
      }
      take('BHT', '0085', '08', e.control, day, time, 'TH');
      take('HL', '1', '', '20', '1');
      take('NM1', 'PR', '2', 'TEST PAYER', '', '', '', '', '46', e.receiverGs);
      take('TRN', '1', e.control);
      take('DTP', '050', 'D8', '20' + e.date);
      take('DTP', '009', 'D8', day);
      take('HL', '2', '1', '21', '1');
      take('NM1', '41', '2', 'TEST SUBMITTER', '', '', '', '', '46', e.senderGs);
      take('TRN', '2', expected.batch);
      summary(expected.claims, false);
      let id = 2;
      const seen = new Set<string>();
      for (const npi of new Set(expected.claims.map((c) => c.provider))) {
        const parent = String(++id);
        take('HL', parent, '2', '19', '1');
        take('NM1', '85', '2', 'TEST PROVIDER', '', '', '', '', 'XX', npi);
        take('TRN', '1', e.control + '-' + parent);
        const claims = expected.claims.filter((c) => c.provider === npi);
        summary(claims, true);
        for (const item of claims) {
          check(!seen.has(item.reference));
          seen.add(item.reference);
          take('HL', String(++id), parent, 'PT');
          if (item.status === 'identifier') take('NM1', 'QC', '1', 'EXAMPLE', 'TEST');
          else take('NM1', 'QC', '1', 'EXAMPLE', 'TEST', '', '', '', 'MI', item.member);
          take('TRN', '2', item.reference);
          const codes = { accepted: 'A2:20:PR', 'wrong-payer': 'A3:116', identifier: 'A6:755:IL' };
          take(
            'STC',
            codes[item.status],
            day,
            item.status === 'accepted' ? 'WQ' : 'U',
            amount(item.cents),
          );
          take('DTP', '472', 'RD8', item.start + '-' + item.end);
        }
      }
      check(seen.size > 0);
    }
    take('SE', String(offset - 1), '0001');
    take('GE', '1', group);
    take('IEA', '1', e.control);
  }
  check(segments.length === offset);
  return { kind: expected.kind, control: e.control, releaseAllowed: false } as const;
}
