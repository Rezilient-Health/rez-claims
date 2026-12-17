import { scenarios, type Scenario } from '@rez-claims/contracts';
// Explicit fixture format. The companion fields stand in for licensed loop mappings.
export function fixture(batch: string, scenario: Scenario, correction?: string) {
  const i = scenarios.indexOf(scenario);
  const duplicate = scenario === 'exact-duplicate' || scenario === 'possible-duplicate';
  const control = String(
    scenario === 'reused-control' && correction !== scenario ? 1 : i + 1,
  ).padStart(9, '0');
  const reference = 'SYN-' + batch + '-' + (scenario === 'exact-duplicate' ? 0 : i);
  const isa = [
    'ISA',
    '00',
    ' '.repeat(10),
    '00',
    ' '.repeat(10),
    'ZZ',
    'SYN'.padEnd(15),
    'ZZ',
    'TEST'.padEnd(15),
    '261216',
    '1200',
    '^',
    '00501',
    control,
    '0',
    'T',
    ':',
  ].join('*');
  const facility = scenario === 'facility';
  const first = facility
    ? 'SITE'
    : scenario === 'zero-pay'
      ? 'ZERO'
      : scenario === 'unlisted'
        ? 'ABSENT'
        : 'VISIT';
  const codes = scenario === 'multi-line' ? [first, 'LAB'] : [first];
  const lines = codes.map((code, n) => ({
    lineNo: n + 1,
    sourceSegment: n + 5,
    code,
    codeSystem: 'SYN',
    modifiers: scenario === 'modifier' ? ['SYNM'] : [],
    revenueCode: facility ? 'SYN' : null,
    serviceDate: '2026-04-10',
    units: scenario === 'multi-unit' ? '2' : '1',
    billedCents: facility ? 60000 : scenario === 'below-rate' ? 5000 : n ? 5000 : 30000,
  }));
  const billedCents = lines.reduce((s, l) => s + l.billedCents, 0);
  const envelope = [
    scenario === 'bad-isa' && correction !== scenario ? isa.slice(1) : isa,
    'GS******9**FIXTURE',
    'ST*837*01*FIXTURE',
    'CLM*' + reference + '*' + billedCents,
    ...lines.map((l) => 'LX*' + l.lineNo),
    'SE*' + (3 + lines.length) + '*01',
    'GE*1*9',
    'IEA*1*' + control,
    '',
  ].join('~');
  return Buffer.from(
    JSON.stringify({
      envelope,
      companion: {
        type: facility ? '837I' : '837P',
        billType: facility ? '13X' : null,
        lines,
        memberId: 'SYN-M' + (duplicate ? 0 : i),
        payerId: 'SYN-P',
        filingIndicator: 'CI',
        billingNpi: scenario === 'unknown-provider' ? '1234567893' : '0000000006',
      },
    }),
  );
}
