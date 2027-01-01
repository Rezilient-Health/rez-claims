import { inspectEnvelope } from './envelope.js';

// Read-only 5010 test profile. No fixture sidecar, partner acceptance or pricing.
const guides = { '005010X222A1': '837P', '005010X223A2': '837I', '005010X224A2': '837D' } as const;
type Form = (typeof guides)[keyof typeof guides];
type Clinicians = { rendering?: string; attending?: string };
type Line = Clinicians & {
  control?: string;
  number: string;
  code: string;
  modifiers: string[];
  revenue: string;
  cents: number;
  units: string;
  unitBasis: string;
  dates: string[];
  pos: string;
};
export type Submission = Clinicians & {
  billingNpi?: string;
  payToAddressPresent?: boolean;
  // Read only inside the verified archive comparison. Excluded from serialization.
  billingTaxId?: string;
  form: Form;
  transaction: number;
  ordinal: number;
  reference: string;
  facility: string;
  frequency: string;
  prior: string[];
  authorization: boolean;
  drugDetail: boolean;
  dependent: boolean;
  order: string;
  group: string;
  otherCoverage: boolean;
  cents: number;
  provider: boolean;
  subscriber: boolean;
  patient: boolean;
  statement: string[];
  lines: Line[];
  issues: string[];
};
function money(s = '') {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(s)) return -1;
  const [d, f = ''] = s.split('.');
  return Number(d) * 100 + Number(f.padEnd(2, '0'));
}
function interval(format: string | undefined, value = '') {
  const parts = value.split('-');
  if (!((format === 'D8' && parts.length === 1) || (format === 'RD8' && parts.length === 2)))
    return [];
  if (
    parts.some((v) => {
      if (!/^\d{8}$/.test(v)) return true;
      const date = new Date(v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6) + 'T00:00:00Z');
      return (
        !Number.isFinite(date.valueOf()) ||
        date.toISOString().slice(0, 10).replaceAll('-', '') !== v
      );
    }) ||
    parts[0]! > parts.at(-1)!
  )
    return [];
  return parts;
}

export function inspectTestSubmissions(bytes: Uint8Array, expectedPayer?: string,
  binding?: { ordinal: number; payer: string; member: string }) {
  // Optional isolated profile check. Never copy the payer identifier to a submission.
  let payToAddressPresent = false;
  let payerMatched = false;
  let memberMatch = false, routeMatch = false, memberSeen = false, routeSeen = false;
  const { segments, component } = inspectEnvelope(bytes, {
    usage: 'T',
    versions: Object.keys(guides),
  });
  const results: Submission[] = [];
  const serviceSeen = new Set<Line>();
  let form: Form | undefined, claim: Submission | undefined, line: Line | undefined;
  let inClaimEntity = false;
  let billingNpi: string | undefined;
  let taxId: string | undefined, billingParty = false;
  let transaction = 0,
    start = 0,
    guide = '',
    level = '',
    billing = '',
    insured = '',
    provider = false,
    subscriber = false,
    patient = false,
    group = '',
    order = '';
  const ids = new Set<string>();
  for (const s of segments) {
    const [tag, a = '', b = '', c = '', d = '', e = ''] = s;
    if (tag === 'GS') {
      if (a !== 'HC') throw Error('INVALID_GROUP');
      guide = s[8]!;
    }
    if (tag === 'ST') {
      if (a !== '837' || c !== guide || !Object.hasOwn(guides, c)) throw Error('INVALID_837');
      form = guides[c as keyof typeof guides];
      transaction++;
      start = results.length;
      ids.clear();
      level = billing = insured = group = order = '';
      taxId = billingNpi = undefined;
      payToAddressPresent = false;
      billingParty = false;
      provider = subscriber = patient = false;
    }
    if (expectedPayer !== undefined && insured && !payerMatched && (tag === 'HL' || tag === 'SE'))
      throw Error('PAYER_UNVERIFIED');
    if (tag === 'SE') {
      if (start === results.length) throw Error('EMPTY_837');
      form = claim = line = undefined;
    }
    if (!form) continue;
    if (tag === 'HL') {
      claim = line = undefined;
      if (!a || ids.has(a)) throw Error('INVALID_HIERARCHY');
      ids.add(a);
      level = c;
      if (c === '20' && !b) {
        billing = a;
        taxId = billingNpi = undefined;
        payToAddressPresent = false;
        billingParty = false;
        insured = '';
        provider = subscriber = patient = false;
        group = order = '';
      } else if (c === '22' && billing && b === billing) {
        insured = a;
        memberMatch = routeMatch = memberSeen = routeSeen = false;
        payerMatched = false;
        subscriber = patient = false;
        group = order = '';
      } else if (c === '23' && insured && b === insured) patient = false;
      else throw Error('INVALID_HIERARCHY');
    }
    // Check the assigned subscriber and payer only for this claim. Never retain the raw identifiers.
    if (binding && tag === 'NM1' && level === '22' && !claim) {
      if (a === 'IL') {
        memberMatch = !memberSeen && s[8] === 'MI' && !!binding.member && s[9] === binding.member;
        memberSeen = true;
      }
      if (a === 'PR') {
        routeMatch = !routeSeen && memberMatch && s[8] === 'PI' && !!binding.payer && s[9] === binding.payer;
        routeSeen = true;
      }
    }
    if (expectedPayer !== undefined && tag === 'NM1' && a === 'IL' && level === '22' && subscriber)
      throw Error('PAYER_UNVERIFIED');
    if (expectedPayer !== undefined && tag === 'NM1' && a === 'PR') {
      // Only the subscriber payer before a claim or dependent can identify this route.
      if (claim || level !== '22' || !subscriber || payerMatched || s[8] !== 'PI' ||
          !expectedPayer || s[9] !== expectedPayer)
        throw Error('PAYER_UNVERIFIED');
      payerMatched = true;
    }
    if (!claim && level === '20' && tag === 'REF' && a === 'EI' && billingParty) {
      taxId = taxId === undefined && /^\d{9}$/.test(b) ? b : '';
    }
    // Keep only presence within this billing hierarchy. Never capture address text.
    if (tag === 'NM1' && a === '87') {
      if (level !== '20') throw Error('INVALID_HIERARCHY');
      payToAddressPresent = true;
    }
    if (!claim && tag === 'NM1') {
      billingParty = level === '20' && a === '85';
      if (level === '20' && a === '85') {
        billingNpi = billingNpi === undefined && s[8] === 'XX' ? s[9]?.trim() ?? '' : '';
        provider = !!billingNpi;
      }
      if (level === '22' && a === 'IL') subscriber = !!s[9]?.trim();
      if (level === '23' && a === 'QC') patient = !!c.trim() && !!d.trim();
    }
    if (!claim && tag === 'SBR' && level === '22') {
      if (order || group) throw Error('AMBIGUOUS_SUBSCRIBER');
      order = a;
      group = c;
    }
    if (tag === 'CLM') {
      inClaimEntity = false;
      if (expectedPayer !== undefined && !payerMatched) throw Error('PAYER_UNVERIFIED');
      if (!['22', '23'].includes(level)) throw Error('INVALID_HIERARCHY');
      const [facility = '', qualifier, frequency = '', ...extra] = e.split(component);
      line = undefined;
      claim = {
        form,
        transaction,
        ordinal: results.length + 1,
        reference: a,
        facility,
        frequency,
        prior: [],
        authorization: false,
        drugDetail: false,
        dependent: level === '23',
        order,
        group,
        otherCoverage: false,
        cents: money(b),
        provider,
        ...(billingNpi && { billingNpi }),
        ...(payToAddressPresent && { payToAddressPresent }),
        subscriber,
        patient: level === '22' ? subscriber : patient,
        statement: [],
        lines: [],
        issues: [],
      };
      if (
        !a.trim() ||
        !/^\d{2}$/.test(facility) ||
        qualifier !== (form === '837I' ? 'A' : 'B') ||
        !frequency ||
        extra.some((value) => value.trim().length > 0)
      )
        claim.issues.push('CLAIM_HEADER');
      if (billingNpi && taxId)
        Object.defineProperty(claim, 'billingTaxId', { value:taxId, enumerable:false });
      if (binding?.ordinal === claim.ordinal && (!memberMatch || !routeMatch))
        claim.issues.push('ASSIGNMENT_CONFLICT');
      results.push(claim);
    }
    if (!claim) continue;
    if (tag === 'NM1') inClaimEntity = true;
    if (tag === 'NM1' && (a === '82' || a === '71')) {
      const scope = line ?? claim;
      const key = a === '82' ? 'rendering' : 'attending';
      // LX opens a line, but an override needs its corresponding service.
      if ((line && !serviceSeen.has(line)) ||
          (key === 'attending' && (form !== '837I' || line)) ||
          (!line && claim.otherCoverage) || scope[key] !== undefined ||
          s[8] !== 'XX' || !/^\d{10}$/.test(s[9] ?? '')) {
        claim.issues.push('PROVIDER_SCOPE');
        scope[key] = '';
      } else scope[key] = s[9]!;
    }
    if (tag === 'REF' && a === 'G1' && !line) {
      claim.authorization = true;
      if (!b.trim()) claim.issues.push('AUTH_REFERENCE');
    }
    // Product detail must never be inferred to be an ordinary per-unit service.
    if (tag === 'LIN' || tag === 'CTP' || (tag === 'SV2' && /^(025[0-9]|0636)$/.test(a)))
      claim.drugDetail = true;
    if (tag === 'SBR') claim.otherCoverage = true;
    if (tag === 'REF' && a === 'F8') {
      // Only the claim header can identify the original. Entity, coverage and service loops cannot.
      if (line || claim.otherCoverage || inClaimEntity) claim.issues.push('MISPLACED_ORIGINAL_CONTROL');
      else claim.prior.push(b.trim());
    }
    // The medical profile binds 472 and 6R to an existing service, never
    // to a later SV1/SV2. A statement period belongs to the claim header.
    if (form !== '837D' && (
      (((tag === 'DTP' && a === '472') || (tag === 'REF' && a === '6R')) &&
        (!line || !serviceSeen.has(line))) ||
      (tag === 'DTP' && a === '434' && line)
    )) {
      claim.issues.push('MISPLACED_SERVICE_EVIDENCE');
      continue;
    }
    if (tag === 'DTP' && a === '434' && !line) {
      if (claim.statement.length) claim.issues.push('MULTIPLE_STATEMENTS');
      claim.statement = interval(b, c);
      if (!claim.statement.length) claim.issues.push('INVALID_STATEMENT');
    }
    if (tag === 'LX') {
      line = {
        number: a,
        code: '',
        modifiers: [],
        revenue: '',
        cents: -1,
        units: '',
        unitBasis: '',
        dates: [],
        pos: '',
      };
      claim.lines.push(line);
    }
    if (['SV1', 'SV2', 'SV3'].includes(tag!)) {
      if (
        !line ||
        serviceSeen.has(line) ||
        tag !== ({ '837P': 'SV1', '837I': 'SV2', '837D': 'SV3' } as const)[form]
      ) {
        claim.issues.push('SERVICE_SHAPE');
        continue;
      }
      serviceSeen.add(line);
      const institutional = form === '837I';
      const [qualifier, code = '', ...mods] = (institutional ? b : a).split(component);
      line.code = code;
      // Never shift a modifier over an empty position or interpret a description as one.
      while (mods.at(-1) === '') mods.pop();
      if (mods.length > 4 || mods.some(m => !/^[A-Z0-9]{2}$/.test(m)) ||
          new Set(mods).size !== mods.length) claim.issues.push('MODIFIER_SHAPE');
      line.modifiers = mods.slice(0, 4);
      line.revenue = institutional ? a : '';
      line.cents = money(institutional ? c : b);
      line.unitBasis = institutional ? d : c;
      if (!line.unitBasis.trim()) claim.issues.push('UNIT_BASIS');
      line.units = institutional ? e : d;
      if (form === '837P') line.pos = e || claim.facility;
      if (
        ((qualifier !== 'HC' || !code.trim()) && !(institutional && !b)) ||
        (institutional && !/^\d{4}$/.test(a))
      )
        claim.issues.push('SERVICE_CODE');
    }
    if (tag === 'REF' && a === '6R' && line) {
      // Repeating even the same control makes a line unsafe to pair.
      line.control = line.control === undefined ? b.trim() : '';
    }
    if (tag === 'DTP' && a === '472' && line) {
      if (line.dates.length) claim.issues.push('MULTIPLE_DATES');
      line.dates = interval(b, c);
      if (!line.dates.length) claim.issues.push('INVALID_SERVICE_DATE');
    }
  }
  const seen = new Map<string, Submission>();
  const corrections = new Map<string, Submission>();
  for (const item of results) {
    const first = seen.get(item.reference);
    if (first) {
      first.issues.push('REPEATED_REFERENCE');
      item.issues.push('REPEATED_REFERENCE');
    }
    seen.set(item.reference, item);
    if (item.form === '837D') continue;
    // A supplied 6R must identify one service within this claim. Empty also
    // represents a repeated segment on one line. Absence is a separate case.
    const controls = new Set<string>();
    for (const { control } of item.lines) {
      if (control === undefined) continue;
      if (!control || controls.has(control)) {
        item.issues.push('AMBIGUOUS_SERVICE_CONTROL');
        break;
      }
      controls.add(control);
    }
    // Check the whole archive before routing any ordinal. Assigning history to
    // just one sibling cannot settle competing instructions for an original.
    if (item.frequency === '7' || item.frequency === '8') {
      for (const control of new Set(item.prior)) {
        if (!control) continue;
        const key = JSON.stringify([item.group, item.form, control]);
        const earlier = corrections.get(key);
        if (earlier) {
          for (const conflict of [earlier, item])
            if (!conflict.issues.includes('REUSED_ORIGINAL_CONTROL'))
              conflict.issues.push('REUSED_ORIGINAL_CONTROL');
        } else corrections.set(key, item);
      }
    }
    if (item.form === '837I' && !item.statement.length) item.issues.push('STATEMENT_PERIOD');
    if (
      !item.lines.length ||
      item.lines.some(
        (l, i) =>
          (!l.code && !l.revenue) ||
          !l.dates.length ||
          l.number !== String(i + 1) ||
          l.cents < 0 ||
          !/^\d+(?:\.\d+)?$/.test(l.units) ||
          Number(l.units) <= 0 ||
          (item.statement.length &&
            (l.dates[0]! < item.statement[0]! || l.dates.at(-1)! > item.statement.at(-1)!)),
      )
    )
      item.issues.push('LINE_EVIDENCE');
    if (item.cents < 0 || item.lines.reduce((sum, l) => sum + l.cents, 0) !== item.cents)
      item.issues.push('CHARGE_TOTAL');
  }
  return results;
}
