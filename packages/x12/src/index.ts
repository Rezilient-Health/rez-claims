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
export function inspectFixtureBatch(bytes: Uint8Array) {
  const { segments, component, repetition } = inspectEnvelope(bytes, {
    usage: 'T',
    versions: ['FIXTURE'],
  });
  // Generated examples have fixed partners and a frozen interchange clock.
  // Delimiters come from tokenization and ISA15 was checked by inspectEnvelope.
  const isa = segments[0]!;
  const fixed = [
    '00', ' '.repeat(10), '00', ' '.repeat(10),
    'ZZ', 'SYN'.padEnd(15), 'ZZ', 'TEST'.padEnd(15), '261216', '1200',
  ];
  if (
    fixed.some((field, i) => isa[i + 1] !== field) ||
    isa[12] !== '00501' ||
    !/^\d{9}$/.test(isa[13]!) ||
    isa[14] !== '0'
  )
    throw Error('UNSUPPORTED_FIXTURE_837');
  // The generated dialect carries only one GS control and the version.
  // Reject additional evidence instead of silently dropping it when binding claims.
  for (const fields of segments) {
    if (fields[0] === 'GS') {
      if (fields.length !== 9 || fields.slice(1, 6).some(Boolean) || !/^\d+$/.test(fields[6]!) || fields[7])
        throw Error('UNSUPPORTED_FIXTURE_837');
    } else if (['SE', 'GE', 'IEA'].includes(fields[0]!) && fields.length !== 3)
      throw Error('UNSUPPORTED_FIXTURE_837');
  }
  const interchange = isa[13]!;
  const claims = [];
  const jobs = new Set<string>();
  const groups = new Set<string>();
  let cursor = 1;
  // Envelope inspection already checked every enclosing pair and count.
  while (segments[cursor]![0] === 'GS') {
    const group = segments[cursor++]![6]!;
    if (groups.has(group)) throw Error('AMBIGUOUS_FIXTURE_GROUP');
    groups.add(group);
    const controls = new Set<string>();
    while (segments[cursor]![0] === 'ST') {
      const st = segments[cursor++]!;
      const transaction = st[2]!;
      if (
        st[1] !== '837' ||
        !/^\d+$/.test(transaction) ||
        st[3] !== 'FIXTURE' ||
        st.length !== 4 ||
        segments[cursor]![0] !== 'CLM'
      )
        throw Error('UNSUPPORTED_FIXTURE_837');
      if (controls.has(transaction)) throw Error('AMBIGUOUS_FIXTURE_TRANSACTION');
      controls.add(transaction);
      while (segments[cursor]![0] === 'CLM') {
        const claimSegment = cursor + 1;
        const clm = segments[cursor++]!;
        const claimReference = clm[1];
        if (
          clm.length !== 3 ||
          !claimReference?.trim() ||
          claimReference.includes(component) ||
          claimReference.includes(repetition) ||
          !/^(0|[1-9]\d*)$/.test(clm[2]!) ||
          !Number.isSafeInteger(Number(clm[2]))
        )
          throw Error('UNSUPPORTED_FIXTURE_837');
        // I8 keys jobs by receipt + ST02 + CLM01, even across different groups.
        const key = JSON.stringify([transaction, claimReference]);
        if (jobs.has(key)) throw Error('AMBIGUOUS_FIXTURE_JOB');
        jobs.add(key);
        const lines = [];
        while (segments[cursor]![0] === 'LX') {
          const row = segments[cursor++]!;
          const lineNo: number = lines.length + 1;
          if (row.length !== 2 || row[1] !== String(lineNo)) throw Error('INVALID_FIXTURE_LINE');
          lines.push({ lineNo, sourceSegment: cursor });
        }
        if (!lines.length) throw Error('INVALID_FIXTURE_LINE');
        claims.push({
          source: { interchange, group, transaction, version: st[3], claimSegment },
          claimReference,
          billedCents: Number(clm[2]),
          lines,
        });
      }
      if (segments[cursor++]![0] !== 'SE') throw Error('UNSUPPORTED_FIXTURE_837');
    }
    cursor++; // GE
  }
  return claims;
}

// Existing posting paths accept just one claim and must never truncate a batch.
export function inspectFixture837(bytes: Uint8Array) {
  const claims = inspectFixtureBatch(bytes);
  if (claims.length !== 1) throw Error('UNSUPPORTED_FIXTURE_837');
  return claims[0]!;
}
