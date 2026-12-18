// One fixed-width ISA interchange, printable single-byte characters and optional CR/LF between segments.
const separators = new Set([3, 6, 17, 20, 31, 34, 50, 53, 69, 76, 81, 83, 89, 99, 101, 103]);
export function tokenize(bytes: Uint8Array) {
  if (bytes.length < 106 || bytes.some((b) => b > 126 || (b < 32 && b !== 10 && b !== 13)))
    throw new Error('INVALID_X12_BYTES');
  const text = new TextDecoder().decode(bytes);
  if (!text.startsWith('ISA') || /[\r\n]/.test(text.slice(0, 106))) throw new Error('INVALID_ISA');
  const element = text[3]!,
    repetition = text[82]!,
    component = text[104]!,
    terminator = text[105]!;
  const delimiters = [element, repetition, component, terminator];
  if (new Set(delimiters).size !== 4 || delimiters.some((d) => /[A-Za-z0-9 ]/.test(d)))
    throw new Error('INVALID_SEPARATORS');
  for (let i = 3; i < 104; i++) {
    if (separators.has(i) ? text[i] !== element : i !== 82 && delimiters.includes(text[i]!))
      throw new Error('INVALID_ISA_WIDTH');
  }
  const raw = text.replace(/[\r\n]+$/, '').split(terminator);
  if (raw.pop() !== '') throw new Error('TRUNCATED_INTERCHANGE');
  const segments = raw.map((seg) => {
    const clean = seg.replace(/^[\r\n]+/, '');
    const fields = clean.split(element);
    if (/[\r\n]/.test(clean) || !/^[A-Z][A-Z0-9]{1,2}$/.test(fields[0]!))
      throw new Error('INVALID_SEGMENT');
    return fields;
  });
  return { element, repetition, component, terminator, segments };
}

type Profile = { usage: 'T' | 'P'; versions: readonly string[] };
function pair(a: string | undefined, b: string | undefined) {
  if (!a?.trim() || a !== b) throw new Error('CONTROL_MISMATCH');
}
function count(value: string | undefined, actual: number) {
  if (!actual || !value || !/^\d+$/.test(value) || Number(value) !== actual)
    throw new Error('COUNT_MISMATCH');
}

// Structural checks only. The caller supplies the reviewed version list. No release or intake decision.
export function inspectEnvelope(bytes: Uint8Array, profile: Profile) {
  const result = tokenize(bytes);
  const { segments } = result;
  const isa = segments[0]!;
  if (isa[15] !== profile.usage) throw new Error('USAGE_MISMATCH');
  let cursor = 1,
    groups = 0,
    transactions = 0;
  function take(tag: string) {
    const s = segments[cursor++];
    if (s?.[0] !== tag) throw new Error('ENVELOPE_ORDER');
    return s;
  }
  while (segments[cursor]?.[0] === 'GS') {
    const gs = take('GS');
    if (!gs[8]?.trim() || !profile.versions.includes(gs[8])) throw new Error('UNSUPPORTED_VERSION');
    let sets = 0;
    while (segments[cursor]?.[0] === 'ST') {
      const start = cursor;
      const st = take('ST');
      if (!st[1]?.trim() || (st[3] && st[3] !== gs[8])) throw new Error('INVALID_TRANSACTION');
      while (
        cursor < segments.length &&
        !['ISA', 'IEA', 'GS', 'GE', 'ST', 'SE'].includes(segments[cursor]![0]!)
      )
        cursor++;
      const se = take('SE');
      pair(st[2], se[2]);
      count(se[1], cursor - start);
      sets++;
      transactions++;
    }
    const ge = take('GE');
    pair(gs[6], ge[2]);
    count(ge[1], sets);
    groups++;
  }
  const iea = take('IEA');
  pair(isa[13], iea[2]);
  count(iea[1], groups);
  if (cursor !== segments.length) throw new Error('TRAILING_SEGMENTS');
  return { ...result, groups, transactions };
}

export function compareDelivery(
  previous: { sha256: string; control: string },
  incoming: { sha256: string; control: string },
) {
  if (previous.sha256 === incoming.sha256) return 'REPEATED_BYTES';
  return previous.control === incoming.control ? 'REUSED_CONTROL' : 'DISTINCT';
}

// Only for the generated FIXTURE dialect. Its CLM amount is already in cents.
// Refuse partial reads until the caller supports multiple claim results.
export function inspectFixture837(bytes: Uint8Array) {
  const { segments, groups, transactions } = inspectEnvelope(bytes, {
    usage: 'T',
    versions: ['FIXTURE'],
  });
  const [isa, gs, st, clm] = segments;
  const service = segments.slice(4, -3);
  if (
    groups !== 1 ||
    transactions !== 1 ||
    st?.[1] !== '837' ||
    st[3] !== 'FIXTURE' ||
    clm?.[0] !== 'CLM' ||
    clm.length !== 3 ||
    !clm[1]?.trim() ||
    !/^(0|[1-9]\d*)$/.test(clm[2]!) ||
    !Number.isSafeInteger(Number(clm[2])) ||
    !service.length
  )
    throw Error('UNSUPPORTED_FIXTURE_837');
  const lines = service.map((row, index) => {
    if (row.length !== 2 || row[0] !== 'LX' || row[1] !== String(index + 1))
      throw Error('INVALID_FIXTURE_LINE');
    return { lineNo: index + 1, sourceSegment: index + 5 };
  });
  return {
    source: {
      interchange: isa![13]!,
      group: gs![6]!,
      transaction: st[2]!,
      version: st[3],
      claimSegment: 4,
    },
    claimReference: clm[1],
    billedCents: Number(clm[2]),
    lines,
  };
}
