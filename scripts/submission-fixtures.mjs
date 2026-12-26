// Fictional test documents only. Never route these to a clearinghouse.
const versions = { P: '005010X222A1', I: '005010X223A2', D: '005010X224A2' };
const cases = [
  ['institutional-dependent', 'I', { dependent: true }, 'dependent outpatient'],
  ['institutional-secondary', 'I', { secondary: true }, 'coordination outpatient'],
  ['room', 'I', { facility: '11', room: true }, 'inpatient revenue'],
  ['authorization', 'I', { auth: true }, 'outpatient authorization'],
  ['anesthesia', 'P', { code: '00142', basis: 'MJ', units: 35 }, 'professional time'],
  ['air', 'P', { facility: '42', code: 'A0430' }, 'professional transport'],
  ['ground', 'P', { facility: '41', code: 'A0428' }, 'professional transport'],
  ['lab', 'P', { facility: '81', code: '80053' }, 'professional lab'],
  ['unmapped-basis', 'P', { basis: 'ZZ' }, 'professional basis'],
  ['office', 'P', {}, 'professional'],
  ['dependent', 'P', { dependent: true }, 'dependent professional'],
  ['remote', 'P', { facility: '10', modifier: '95' }, 'professional modifier telehealth'],
  ['multiple', 'P', { units: 2, extra: true }, 'professional units'],
  ['range', 'P', { span: true }, 'professional span'],
  ['no-charge', 'P', { amount: '0' }, 'professional zero'],
  ['unidentified', 'P', { missingMember: true }, 'identity professional'],
  ['missing-biller', 'P', { missingProvider: true }, 'provider professional'],
  ['mismatch', 'P', { badTotal: true }, 'repair professional'],
  ['secondary', 'P', { secondary: true }, 'coordination professional'],
  ['outpatient', 'I', {}, 'outpatient'],
  ['inpatient', 'I', { facility: '11' }, 'inpatient'],
  ['first', 'I', { facility: '11', freq: '2' }, 'interim'],
  ['continuing', 'I', { facility: '11', freq: '3' }, 'interim'],
  ['last', 'I', { facility: '11', freq: '4' }, 'interim'],
  ['additional', 'I', { freq: '5' }, 'late'],
  ['informational', 'I', { freq: '0' }, 'nonpayment'],
  ['other-facility', 'I', { facility: '85' }, 'unsupported'],
  ['unknown-frequency', 'P', { freq: '9' }, 'unsupported'],
  ['dental', 'D', {}, 'unsupported'],
  ...['P', 'I'].flatMap((form) =>
    ['7', '8'].flatMap((freq) => {
      const name = freq === '7' ? 'replace' : 'void';
      return [
        [form + '-' + name, form, { freq, prior: true }, name],
        [form + '-' + name + '-missing', form, { freq }, 'prior ' + name],
      ];
    }),
  ),
  ['siblings', 'P', { siblings: true }, 'professional', 'prior replace'],
  ['collision', 'P', { collision: true }, 'repair professional', 'repair professional'],
  ['drug-detail', 'P', { drug: true }, 'drug professional'],
  ['duplicate-line-control', 'P', { extra: true, reuse: true }, 'repair professional'],
  ['facility-duplicate-line-control', 'I', { extra: true, reuse: true }, 'repair outpatient'],
];
function claim(form, ref, opt) {
  const i = form === 'I',
    d = form === 'D',
    charge = opt.amount ?? '100.25',
    freq = opt.freq ?? '1';
  const place = opt.facility ?? (i ? '13' : d ? '41' : '11');
  const stay = place === '11' && i;
  return [
    'CLM*' +
      ref +
      '*' +
      (opt.badTotal ? '99' : opt.extra ? '150.25' : charge) +
      '***' +
      place +
      ':' +
      (i ? 'A' : 'B') +
      ':' +
      freq +
      '*Y*A*Y*Y',
    ...(i
      ? [
          'DTP*434*RD8*' + (stay ? '20261207' : '20261208') + '-20261208',
          ...(stay ? ['DTP*435*DT*202612071100'] : []),
          'CL1*1*1*01',
        ]
      : []),
    ...(opt.auth ? ['REF*G1*SYN-AUTH'] : []),
    ...(opt.prior ? ['REF*F8*SYN-ORIGINAL'] : []),
    ...(!d ? ['HI*ABK:Z0000'] : []),
    ...(opt.secondary
      ? [
          'SBR*P*18*SYN-OTHER',
          'AMT*D*40',
          'OI***Y***Y',
          'NM1*IL*1*EXAMPLE*JORDAN****MI*SYN-OTHER',
          'NM1*PR*2*TEST PRIMARY*****PI*SYN-FIRST',
        ]
      : []),
    'LX*1',
    i
      ? (opt.room ? 'SV2*0120**' : 'SV2*0450*HC:99283*') + charge + '*UN*1'
      : d
        ? 'SV3*AD:D0120*' + charge
        : 'SV1*HC:' +
          (opt.code ?? '99213') +
          (opt.modifier ? ':' + opt.modifier : '') +
          '*' +
          charge +
          '*' +
          (opt.basis ?? 'UN') +
          '*' +
          (opt.units ?? 1) +
          '***1',
    opt.span ? 'DTP*472*RD8*20261207-20261208' : 'DTP*472*D8*20261208',
    'REF*6R*' + ref + '-A',
    ...(opt.drug ? ['LIN**N4*00000000000', 'CTP****1*UN'] : []),
    ...(opt.extra
      ? ['LX*2', i ? 'SV2*0450*HC:99283*50*UN*1' : 'SV1*HC:71046*50*UN*1***1',
         'DTP*472*D8*20261208', 'REF*6R*' + ref + (opt.reuse ? '-A' : '-B')]
      : []),
  ];
}
export const testFiles = cases.map(([name, form, opt, ...expected], index) => {
  const guide = versions[form],
    control = String(901 + index).padStart(9, '0'),
    ref = 'SYN-' + control;
  const body = [
    'BHT*0019*00*' + ref + '*20261218*1200*CH',
    'NM1*41*2*TEST SUBMITTER*****46*SYN-SUBMIT',
    'PER*IC*TEST CONTACT*TE*2025550100',
    'NM1*40*2*TEST RECEIVER*****46*SYN-RECEIVE',
    'HL*1**20*1',
    'NM1*85*2*TEST PROVIDER' + (opt.missingProvider ? '' : '*****XX*SYN-PROVIDER'),
    'N3*1 TEST STREET',
    'N4*RALEIGH*NC*276010000',
    'REF*EI*000000000',
    'HL*2*1*22*' + (opt.dependent ? '1' : '0'),
    'SBR*' + (opt.secondary ? 'S' : 'P') + '*' + (opt.dependent ? '' : '18') + '*SYN-GROUP******CI',
    'NM1*IL*1*EXAMPLE*JORDAN' + (opt.missingMember ? '' : '****MI*SYN-SUB'),
    'N3*2 TEST STREET',
    'N4*RALEIGH*NC*27601',
    'DMG*D8*19800101*U',
    'NM1*PR*2*TEST PLAN*****PI*SYN-PLAN',
    ...(opt.dependent
      ? [
          'HL*3*2*23*0',
          'PAT*19',
          'NM1*QC*1*EXAMPLE*RILEY',
          'N3*2 TEST STREET',
          'N4*RALEIGH*NC*27601',
          'DMG*D8*20150101*U',
        ]
      : []),
    ...claim(form, ref, opt),
    ...(opt.siblings
      ? claim(form, ref + 'B', { freq: '7' })
      : opt.collision
        ? claim(form, ref, {})
        : []),
  ];
  const text = [
    [
      'ISA',
      '00',
      ' '.repeat(10),
      '00',
      ' '.repeat(10),
      'ZZ',
      'SYN-PARTNER'.padEnd(15),
      'ZZ',
      'SYN-REZ'.padEnd(15),
      '261218',
      '1200',
      '^',
      '00501',
      control,
      '0',
      'T',
      ':',
    ].join('*'),
    'GS*HC*SYN-INBOX*SYN-CLAIMS*20261218*1200*1*X*' + guide,
    'ST*837*0001*' + guide,
    ...body,
    'SE*' + (body.length + 2) + '*0001',
    'GE*1*1',
    'IEA*1*' + control,
    '',
  ].join('~');
  return {
    name,
    form: '837' + form,
    text,
    expected: expected.map((row) => row.split(' ').map((k) => 'submission/' + k)),
  };
});

export const route = {
  direction: 'inbound',
  usage: 'T',
  interchangeVersion: '00501',
  sender: { qualifier: 'ZZ', interchangeId: 'SYN-PARTNER', applicationId: 'SYN-INBOX' },
  receiver: { qualifier: 'ZZ', interchangeId: 'SYN-REZ', applicationId: 'SYN-CLAIMS' },
  guides: ['P', 'I'].map((type) => ({
    group: 'HC',
    version: versions[type],
    format: '837' + type,
  })),
};
