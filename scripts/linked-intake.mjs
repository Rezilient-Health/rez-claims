// This test sender is independent of the remittance fixture and its approved amounts.
import { testFiles, route } from './submission-fixtures.mjs';
import {
  compareDelivery,
  encodeTestReply,
  indexClaimArchive,
  inspectTestSubmissions,
  verifyTestReply,
} from '@rez-claims/x12';

const provider = '0000000006';
const services = [
  [
    'SYN-A',
    [
      ['99283', 100, 'SYN-L1'],
      ['71046', 70, 'SYN-L2'],
    ],
  ],
  ['SYN-B', [['71046', 70, 'SYN-L2']]],
  ['SYN-HOLD', [['99999', 50, 'SYN-L3']]],
  ['SYN-REJECT', [['71046', 70, 'SYN-L4']]],
];
export function mixed837(form, control) {
  if (!['837P', '837I'].includes(form) || !/^[0-9]{9}$/.test(control)) throw Error('TEST_ONLY');
  const facility = form === '837I';
  const source = testFiles.find((f) => f.name === (facility ? 'outpatient' : 'office')).text;
  const [isa, gs, st, ...body] = source.replace('XX*SYN-PROVIDER', 'XX*' + provider).split('~');
  const header = body.slice(
    0,
    body.findIndex((s) => s.startsWith('CLM*')),
  );
  const transactions = services.flatMap(([ref, lines], index) => {
    const tx = String(index + 1).padStart(4, '0');
    const total = lines.reduce((sum, line) => sum + line[1], 0);
    const rows = [
      ...header.map((s) =>
        s.startsWith('BHT*')
          ? 'BHT*0019*00*' + ref + '*20261218*1200*CH'
          : ref === 'SYN-REJECT'
            ? s.replace('****MI*SYN-SUB', '')
            : s,
      ),
      'CLM*' + ref + '*' + total + '***' + (facility ? '13:A' : '11:B') + ':1*Y*A*Y*Y',
      ...(facility ? ['DTP*434*RD8*20261208-20261208', 'CL1*1*1*01'] : []),
      ...lines.flatMap(([code, amount, line], i) => [
        'LX*' + (i + 1),
        (facility ? 'SV2*0450*' : 'SV1*') +
          'HC:' +
          code +
          '*' +
          amount +
          '*UN*1' +
          (facility ? '' : '***1'),
        'DTP*472*D8*20261208',
        'REF*6R*' + line,
      ]),
    ];
    return [st.replace('*0001*', '*' + tx + '*'), ...rows, 'SE*' + (rows.length + 2) + '*' + tx];
  });
  return Buffer.from(
    [
      isa.replace(isa.split('*')[13], control),
      gs,
      ...transactions,
      'GE*4*1',
      'IEA*1*' + control,
      '',
    ].join('~'),
  );
}

export function reviewIntake(bytes, receipt, form, batch, timing, milestone) {
  if (
    !['INITIATION', 'SETTLEMENT'].includes(timing) ||
    !['INITIATED', 'SETTLED'].includes(milestone)
  )
    throw Error('TEST_MILESTONE');
  const { interchange, entries } = indexClaimArchive(bytes, receipt, route);
  if (
    entries.length !== 4 ||
    entries.some((e) => e.format !== form) ||
    !bytes.equals(mixed837(form, interchange))
  )
    throw Error('SOURCE_MISMATCH');
  const claims = inspectTestSubmissions(bytes);
  const approved = new Map(batch.claims.map((c) => [c.reference, c]));
  if (approved.size !== batch.claims.length || claims.length !== entries.length)
    throw Error('INVENTORY_MISMATCH');
  const due = timing === 'INITIATION' || milestone === 'SETTLED';
  const decisions = claims.map((c, i) => {
    if (
      c.transaction !== i + 1 ||
      c.issues.length ||
      c.billingNpi !== provider ||
      c.group !== 'SYN-GROUP'
    )
      throw Error('INTAKE_MISMATCH');
    const common = {
      reference: c.reference,
      transaction: entries[i].transaction,
      billed: c.cents,
    };
    if (!c.subscriber) return { ...common, status: 'REJECTED_IDENTIFIER' };
    if (c.lines.some((l) => l.code === '99999')) return { ...common, status: 'HOLD_MISSING_RATE' };
    const allocation = approved.get(c.reference);
    if (
      !allocation ||
      allocation.form !== form ||
      allocation.payee !== 'SYN-PROVIDER' ||
      allocation.billed !== c.cents ||
      allocation.lines.length !== c.lines.length ||
      allocation.lines.some((l, j) => {
        const source = c.lines[j];
        return (
          l.reference !== source.control ||
          l.procedure !== source.code ||
          l.billed !== source.cents ||
          String(l.units) !== source.units ||
          source.unitBasis !== 'UN' ||
          source.modifiers.length ||
          (l.revenue ?? '') !== source.revenue ||
          l.date.replaceAll('-', '') !== source.dates.join()
        );
      })
    )
      throw Error('ALLOCATION_MISMATCH');
    approved.delete(c.reference);
    return {
      ...common,
      status: due ? 'DUE' : 'AWAITING_SETTLEMENT',
      paid: allocation.paid,
    };
  });
  if (approved.size || batch.amount !== decisions.reduce((sum, d) => sum + (d.paid ?? 0), 0))
    throw Error('INVENTORY_MISMATCH');
  return { decisions, replies: intakeReplies(interchange, entries, claims) };
}

// Independent test sender resubmits only the transaction rejected for a missing ID.
// Never replay the accepted or held sibling transactions in this envelope.
export function corrected837(form, control, sourceId) {
  // A test-only BHT03 ties the sender's correction to a single source run.
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(sourceId))
    throw Error('INVALID_SOURCE');
  const reference = 'C' + Buffer.from(sourceId.replaceAll('-', ''), 'hex').toString('base64url');
  const rows = mixed837(form, control).toString().split('~');
  const start = rows.findIndex((r) => r.startsWith('ST*837*0004*'));
  const transaction = rows
    .slice(start, rows.indexOf('GE*4*1'))
    .map((r) =>
      r.startsWith('BHT*')
        ? r.replace('*SYN-REJECT*', '*' + reference + '*')
        : r === 'NM1*IL*1*EXAMPLE*JORDAN'
          ? r + '****MI*SYN-SUB'
          : r,
    );
  return Buffer.from(
    [...rows.slice(0, 2), ...transaction, 'GE*1*1', 'IEA*1*' + control, ''].join('~'),
  );
}

export function reviewCorrection(bytes, receipt, form, rejected, sourceId) {
  const { interchange, entries } = indexClaimArchive(bytes, receipt, route);
  const claims = inspectTestSubmissions(bytes);
  const [claim] = claims;
  if (
    !bytes.equals(corrected837(form, interchange, sourceId)) ||
    entries.length !== 1 ||
    claims.length !== 1 ||
    rejected.status !== 'REJECTED_IDENTIFIER' ||
    rejected.reference !== claim.reference ||
    rejected.billed !== claim.cents ||
    entries[0].format !== form ||
    rejected.transaction !== entries[0].transaction ||
    claim.issues.length ||
    !claim.subscriber ||
    claim.group !== 'SYN-GROUP' ||
    claim.billingNpi !== provider
  )
    throw Error('CORRECTION_MISMATCH');
  return { interchange, replies: intakeReplies(interchange, entries, claims) };
}

function intakeReplies(interchange, entries, claims) {
  return [
    { kind: 'TA1', reason: '000' },
    {
      kind: '999',
      source: {
        group: '1',
        guide: entries[0].version,
        transactions: entries.map((e) => ({ control: e.transaction })),
      },
    },
    {
      kind: '277CA',
      batch: 'SYN-' + interchange,
      claims: claims.map((c) => ({
        reference: c.reference,
        provider,
        member: c.subscriber ? 'SYN-SUB' : '',
        start: '20261208',
        end: '20261208',
        cents: c.cents,
        status: c.subscriber ? 'accepted' : 'identifier',
      })),
    },
  ].map((request, i) => testReply(interchange, request, senderControl(interchange, -1 - i)));
}

function testReply(interchange, request, control) {
  const address = {
    sender: 'SYN-PARTNER',
    receiver: 'SYN-REZ',
    senderGs: 'SYN-INBOX',
    receiverGs: 'SYN-CLAIMS',
    original: interchange,
    date: '261218',
    time: '1200',
    generated: '202612181201',
    control,
  };
  return {
    kind: request.kind,
    bytes: Buffer.from(encodeTestReply(address, request)),
    check: (actual) => verifyTestReply(actual, address, request),
  };
}

// A separate file from the same sender, distinct from every mixed-file claim.
// Only ISA13 and IEA02 change between its rejection and its resubmission.
export function sender837(form, control, sourceId) {
  return Buffer.from(
    corrected837(form, control, sourceId)
      .toString()
      .replace('CLM*SYN-REJECT*', 'CLM*SYN-SEPARATE*')
      .replace('REF*6R*SYN-L4', 'REF*6R*SYN-L5'),
  );
}

// Reserve the five controls preceding the original in this isolated test run.
// One negative TA1, one fresh sender control and three acceptance replies.
export function senderControl(original, distance = 4) {
  return String(((Number(original) - 1 - distance + 999999999) % 999999999) + 1).padStart(9, '0');
}

export function reviewSenderFile(bytes, receipt, form, id, previous, retry) {
  const { interchange, entries } = indexClaimArchive(bytes, receipt, route);
  const comparison = compareDelivery(previous, { control: interchange, sha256: receipt.sha256 });
  if (
    !bytes.equals(sender837(form, interchange, id)) ||
    entries.length !== 1 ||
    entries[0].format !== form ||
    comparison !== (retry ? 'DISTINCT' : 'REUSED_CONTROL')
  )
    throw Error('SENDER_FILE_MISMATCH');
  if (!retry) {
    return {
      interchange,
      replies: [
        testReply(interchange, { kind: 'TA1', reason: '025' }, senderControl(interchange, 5)),
      ],
      status: 'REUSED_CONTROL',
      next: 'REQUEST_NEW_CONTROL',
    };
  }
  if (interchange !== senderControl(previous.control)) throw Error('UNEXPECTED_SENDER_CONTROL');
  const claims = inspectTestSubmissions(bytes);
  const [claim] = claims;
  if (
    claims.length !== 1 ||
    claim.issues.length ||
    claim.reference !== 'SYN-SEPARATE' ||
    !claim.subscriber ||
    claim.group !== 'SYN-GROUP' ||
    claim.billingNpi !== provider
  )
    throw Error('SENDER_CLAIM_MISMATCH');
  return {
    interchange,
    replies: intakeReplies(interchange, entries, claims),
    status: 'INTAKE_ACCEPTED',
    next: 'VERIFY_ELIGIBILITY',
  };
}
