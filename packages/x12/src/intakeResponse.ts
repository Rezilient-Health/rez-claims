// Restricted to synthetic 5010 reply drafts. The host verifies the archive, scope,
// revision, issuer, timing and human decision. No delivery capability here.
export type IntakeEnvelope = {
  sender: string;
  receiver: string;
  senderGs: string;
  receiverGs: string;
  original: string;
  date: string;
  time: string;
  control: string;
  generated: string;
};
export type SyntaxGroup = {
  group: string;
  guide: '005010X222A1' | '005010X223A2';
  transactions: readonly { control: string; missingChargeAt?: number }[];
};
export type IntakeItem = {
  reference: string;
  provider: string;
  member: string;
  start: string;
  end: string;
  status: 'accepted' | 'wrong-payer' | 'identifier';
  cents: number;
};
export type Reply =
  | { kind: 'TA1'; reason: '000' | '001' | '025' }
  | { kind: '999'; source: SyntaxGroup }
  | { kind: '277CA'; batch: string; claims: readonly IntakeItem[] };
const safe = (v: string) => typeof v === 'string' && /^SYN-[A-Z0-9-]{1,30}$/.test(v);
const requireField = (v: unknown) => {
  if (!v) throw Error('INVALID_TEST_ACKNOWLEDGMENT');
};
const date = (s: string) => {
  if (!/^20\d{6}$/.test(s)) return false;
  const d = new Date(s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6));
  return Number.isFinite(+d) && d.toISOString().slice(0, 10).replaceAll('-', '') === s;
};
function money(n: number) {
  requireField(Number.isSafeInteger(n) && n >= 0 && n <= 99999999999);
  return Math.floor(n / 100) + '.' + String(n % 100).padStart(2, '0');
}
function envelope(e: IntakeEnvelope) {
  requireField(
    [e.sender, e.receiver, e.senderGs, e.receiverGs].every((v) => safe(v) && v.length <= 15) &&
      e.sender !== e.receiver &&
      e.senderGs !== e.receiverGs &&
      /^\d{9}$/.test(e.original) &&
      /^\d{9}$/.test(e.control) &&
      Number(e.control) > 0 &&
      e.original !== e.control &&
      date('20' + e.date) &&
      /^(?:[01]\d|2[0-3])[0-5]\d$/.test(e.time) &&
      /^\d{8}(?:[01]\d|2[0-3])[0-5]\d$/.test(e.generated) &&
      date(e.generated.slice(0, 8)) &&
      e.generated >= '20' + e.date + e.time,
  );
  return [
    'ISA',
    '00',
    ' '.repeat(10),
    '00',
    ' '.repeat(10),
    'ZZ',
    e.receiver.padEnd(15),
    'ZZ',
    e.sender.padEnd(15),
    e.generated.slice(2, 8),
    e.generated.slice(8),
    '^',
    '00501',
    e.control,
    '0',
    'T',
    ':',
  ].join('*');
}
function syntax(g: SyntaxGroup) {
  requireField(
    /^[1-9]\d{0,8}$/.test(g.group) &&
      ['005010X222A1', '005010X223A2'].includes(g.guide) &&
      g.transactions.length > 0 &&
      new Set(g.transactions.map((t) => t.control)).size === g.transactions.length,
  );
  const segments = ['AK1*HC*' + g.group + '*' + g.guide];
  let accepted = 0;
  for (const t of g.transactions) {
    requireField(/^\d{4,9}$/.test(t.control));
    segments.push('AK2*837*' + t.control + '*' + g.guide);
    if (t.missingChargeAt !== undefined) {
      requireField(
        Number.isInteger(t.missingChargeAt) && t.missingChargeAt >= 2 && t.missingChargeAt <= 999999,
      );
      segments.push('IK3*CLM*' + t.missingChargeAt + '*2300*8', 'IK4*2*782*1', 'IK5*R*5');
    } else {
      accepted++;
      segments.push('IK5*A');
    }
  }
  const size = g.transactions.length;
  segments.push(['AK9', accepted === size ? 'A' : accepted ? 'P' : 'R', size, size, accepted].join('*'));
  return segments;
}
function totals(items: readonly IntakeItem[], level: 'receiver' | 'provider') {
  const out: string[] = [];
  for (const accepted of [true, false]) {
    const subset = items.filter((i) => (i.status === 'accepted') === accepted);
    if (!subset.length) continue;
    const qualifier = level === 'receiver' ? (accepted ? '90' : 'AA') : accepted ? 'QA' : 'QC';
    out.push('QTY*' + qualifier + '*' + subset.length);
  }
  for (const accepted of [true, false]) {
    const subset = items.filter((i) => (i.status === 'accepted') === accepted);
    if (subset.length)
      out.push('AMT*' + (accepted ? 'YU' : 'YY') + '*' + money(subset.reduce((n, i) => n + i.cents, 0)));
  }
  return out;
}
function claimReply(e: IntakeEnvelope, r: Extract<Reply, { kind: '277CA' }>) {
  const day = e.generated.slice(0, 8);
  const items = r.claims;
  requireField(
    safe(r.batch) &&
      items.length > 0 &&
      items.length <= 9999 &&
      new Set(items.map((i) => i.reference)).size === items.length,
  );
  const groups = new Map<string, IntakeItem[]>();
  for (const i of items) {
    requireField(
      safe(i.reference) &&
        (i.status === 'identifier' ? i.member === '' : safe(i.member)) &&
        /^00000000\d{2}$/.test(i.provider) &&
        date(i.start) &&
        date(i.end) &&
        i.start <= i.end &&
        ['accepted', 'wrong-payer', 'identifier'].includes(i.status),
    );
    if (!groups.has(i.provider)) groups.set(i.provider, []);
    groups.get(i.provider)!.push(i);
  }
  const receipt = (list: readonly IntakeItem[], when: string) =>
    'STC*A1:19:PR*' + when + '*WQ*' + money(list.reduce((n, i) => n + i.cents, 0));
  const body = [
    'BHT*0085*08*' + e.control + '*' + day + '*' + e.generated.slice(8) + '*TH',
    'HL*1**20*1',
    'NM1*PR*2*TEST PAYER*****46*' + e.receiverGs,
    'TRN*1*' + e.control,
    'DTP*050*D8*20' + e.date,
    'DTP*009*D8*' + day,
    'HL*2*1*21*1',
    'NM1*41*2*TEST SUBMITTER*****46*' + e.senderGs,
    'TRN*2*' + r.batch,
    receipt(items, day),
    ...totals(items, 'receiver'),
  ];
  let hl = 2;
  for (const [provider, list] of groups) {
    const parent = ++hl;
    body.push(
      'HL*' + parent + '*2*19*1',
      'NM1*85*2*TEST PROVIDER*****XX*' + provider,
      'TRN*1*' + e.control + '-' + parent,
      receipt(list, ''),
      ...totals(list, 'provider'),
    );
    for (const i of list) {
      const code =
        i.status === 'accepted' ? 'A2:20:PR' : i.status === 'wrong-payer' ? 'A3:116' : 'A6:755:IL';
      body.push(
        'HL*' + ++hl + '*' + parent + '*PT',
        'NM1*QC*1*EXAMPLE*TEST' + (i.member ? '****MI*' + i.member : ''),
        'TRN*2*' + i.reference,
        ['STC', code, day, i.status === 'accepted' ? 'WQ' : 'U', money(i.cents)].join('*'),
        'DTP*472*RD8*' + i.start + '-' + i.end,
      );
    }
  }
  return body;
}
export function encodeTestReply(e: IntakeEnvelope, r: Reply) {
  const isa = envelope(e);
  const bytes = (parts: string[]) => new TextEncoder().encode(parts.join('~') + '~');
  if (r.kind === 'TA1') {
    requireField(['000', '001', '025'].includes(r.reason));
    return bytes([
      isa,
      ['TA1', e.original, e.date, e.time, r.reason === '000' ? 'A' : 'R', r.reason].join('*'),
      'IEA*0*' + e.control,
    ]);
  }
  const [gs, st, guide] = r.kind === '999' ? ['FA', '999', '005010X231A1'] : ['HN', '277', '005010X214'];
  const body = r.kind === '999' ? syntax(r.source) : claimReply(e, r);
  const group = String(Number(e.control));
  return bytes([
    isa,
    [
      'GS',
      gs,
      e.receiverGs,
      e.senderGs,
      e.generated.slice(0, 8),
      e.generated.slice(8),
      group,
      'X',
      guide,
    ].join('*'),
    'ST*' + st + '*0001*' + guide,
    ...body,
    'SE*' + (body.length + 2) + '*0001',
    'GE*1*' + group,
    'IEA*1*' + e.control,
  ]);
}
