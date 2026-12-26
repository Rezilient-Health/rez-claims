import type { TestRemittance } from './testRemittance.js';
import { inspectRouteEnvelope } from './routeEnvelope.js';
import { checkEnvelopeSegments, tokenize } from './envelope.js';

// Fixed test envelopes independent of the profile under review.
// Truncated transaction bodies exercise routing only. Never submit these examples.
export const exampleIds = {
  partnerQualifier: 'ZZ', partnerIsa: 'SYN-PARTNER', partnerGs: 'SYN-INBOX',
  rezQualifier: 'ZZ', rezIsa: 'SYN-REZ', rezGs: 'SYN-CLAIMS', payerId: 'SYN-PLAN',
} as const;
const guides = { '837P': '005010X222A1', '837I': '005010X223A2', '835': '005010X221A1' };
type Format = keyof typeof guides;
type Profile = Record<keyof typeof exampleIds, string> & {
  professional: boolean; institutional: boolean; remittance: boolean;
  environment: 'Test' | 'Production'; guides: Record<Format, string>;
};

export { compareGeneratedPair, type ExamplePosition } from './pair.js';

type CommonScenario = 'balanced' | 'adjustment' | 'payment' | 'units' | 'date' | 'charge'
  | 'provider' | 'subscriber' | 'patient' | 'direction' | 'reversal' | 'reason';

export function generatedPair(kind: '837P' | '837I', scenario: CommonScenario | 'reference' = 'balanced') {
  const remit = sample('835', kind === '837I');
  return {
    claim: scenario === 'charge' ? sample(kind).replace(/(CLM[*][^*]+[*])\d+/, (_, prefix) => prefix + (kind === '837I' ? '171' : '101')) : sample(kind),
    remit: scenario === 'provider' ? remit.replace('SYN-PROVIDER', 'SYN-OTHER-PROVIDER')
      : scenario === 'subscriber' ? remit.replace(subscriber, subscriber.replace('SYN-SUB', 'SYN-OTHER-SUB'))
      : scenario === 'patient' ? remit.replace(patient(kind === '837I'), 'NM1*QC*1*EXAMPLE*CASEY****MI*SYN-OTHER-PATIENT')
      : scenario === 'direction' ? remit.replace('*C*NON~', '*D*NON~')
      : scenario === 'reversal' ? remit.replace(/(CLP[*]SYN-[PI][*])1[*]/, (_, prefix) => prefix + '22*')
      : scenario === 'reason' ? remit.replace('CAS*CO*45*25~', 'CAS*CO*97*25~')
      : scenario === 'adjustment' ? remit.replace('CAS*CO*45*25~', 'CAS*CO*45*24.99~')
      : scenario === 'units' ? remit.replace('*1**1~DTM', '*1**2~DTM')
      : scenario === 'date' ? remit.replace('DTM*472*20261208', 'DTM*472*20261209')
      : scenario === 'payment' ? remit.replace(/BPR\*I\*[^*]+/, 'BPR*I*0')
      : scenario === 'reference' ? remit.replace('CLP*SYN-', 'CLP*OTHER-') : remit,
  };
}

// Test identifiers only. The provider placeholder is deliberately not a real NPI.
const subscriber = 'NM1*IL*1*EXAMPLE*JORDAN****MI*SYN-SUB';
const patient = (dependent: boolean) => dependent
  ? 'NM1*QC*1*EXAMPLE*RILEY****MI*SYN-DEPENDENT'
  : 'NM1*QC*1*EXAMPLE*JORDAN****MI*SYN-SUB';

function sample(format: Format, hospital = false) {
  const outbound = format === '835';
  const facility = format === '837I' || hospital;
  const control = outbound ? (hospital ? '000000104' : '000000103') : facility ? '000000102' : '000000101';
  const ref = facility ? 'SYN-I' : 'SYN-P';
  const body = outbound
    ? ['BPR*I*' + (facility ? '120' : '75') + '*C*NON', 'TRN*1*TRACE-' + ref,
       'N1*PR*SAMPLE PLAN', 'REF*2U*SYN-PLAN', 'N1*PE*SAMPLE PROVIDER*XX*SYN-PROVIDER',
       facility ? 'CLP*SYN-I*1*170*120*10' : 'CLP*SYN-P*1*100*75*0',
       patient(facility), subscriber,
       facility ? 'SVC*HC:99283*100*65*0450*1**1' : 'SVC*HC:99213*100*75**1**1',
       'DTM*472*20261208', 'CAS*CO*45*25',
       ...(facility ? ['CAS*PR*3*10'] : []), 'REF*6R*' + ref + '-A',
       ...(facility ? ['SVC*HC:71046*70*55*0320*1**1', 'DTM*472*20261208', 'CAS*CO*45*15', 'REF*6R*SYN-I-B'] : [])]
    : ['BHT*0019*00*SYN-EXAMPLE*20261218*1200*CH',
       'NM1*41*2*SAMPLE SUBMITTER*****46*SYN-SUBMIT','NM1*40*2*SAMPLE RECEIVER*****46*SYN-RECEIVE',
       'HL*1**20*1','NM1*85*2*SAMPLE PROVIDER*****XX*SYN-PROVIDER',
       'HL*2*1*22*' + (facility ? '1' : '0'),
       facility ? 'SBR*P**SYN-GROUP' : 'SBR*P*18*SYN-GROUP',
       subscriber,'DMG*D8*19800101*U','NM1*PR*2*SAMPLE PLAN*****PI*SYN-PLAN',
       ...(facility ? ['HL*3*2*23*0','PAT*19',patient(true),'DMG*D8*20150101*U'] : []),
       facility ? 'CLM*SYN-I*170' : 'CLM*SYN-P*100',
       'LX*1', facility ? 'SV2*0450*HC:99283*100*UN*1' : 'SV1*HC:99213*100*UN*1',
       'DTP*472*D8*20261208', 'REF*6R*' + ref + '-A',
       ...(facility ? ['LX*2','SV2*0320*HC:71046*70*UN*1','DTP*472*D8*20261208','REF*6R*SYN-I-B'] : [])];
  return [
    ['ISA','00',' '.repeat(10),'00',' '.repeat(10),'ZZ',(outbound ? 'SYN-REZ' : 'SYN-PARTNER').padEnd(15),
      'ZZ',(outbound ? 'SYN-PARTNER' : 'SYN-REZ').padEnd(15),'261218','1200','^','00501',control,'0','T',':'].join('*'),
    'GS*' + (outbound ? 'HP*SYN-CLAIMS*SYN-INBOX' : 'HC*SYN-INBOX*SYN-CLAIMS') + '*20261218*1200*1*X*' + guides[format],
    outbound ? 'ST*835*0001' : 'ST*837*0001*' + guides[format], ...body,
    'SE*' + (body.length + 2) + '*0001', 'GE*1*1', 'IEA*1*' + control, '',
  ].join('~');
}

export function compareExamples(profile: Profile) {
  const partner = { qualifier: profile.partnerQualifier, interchangeId: profile.partnerIsa, applicationId: profile.partnerGs };
  const rez = { qualifier: profile.rezQualifier, interchangeId: profile.rezIsa, applicationId: profile.rezGs };
  return (['837P', '837I', '835'] as const).map((format) => {
    const outbound = format === '835';
    const enabled = outbound ? profile.remittance : format === '837P' ? profile.professional : profile.institutional;
    const text = sample(format);
    const bytes = new TextEncoder().encode(text);
    const { segments } = tokenize(bytes);
    const isa = segments[0]!, gs = segments[1]!;
    const payer = outbound ? segments.find(s => s[0] === 'REF' && s[1] === '2U')?.[2]
      : segments.find(s => s[0] === 'NM1' && s[1] === 'PR')?.[9];
    const sender = outbound ? rez : partner, receiver = outbound ? partner : rez;
    const compare = (field: string, expected: string, actual?: string) => ({
      field, expected, actual, status: !expected ? 'Missing' : expected === actual ? 'Match' : 'Different',
    });
    const checks = [
      compare('Usage', profile.environment === 'Test' ? 'T' : 'P', isa[15]),
      compare('Guide', profile.guides[format], gs[8]),
      compare('Sender qualifier', sender.qualifier, isa[5]),
      compare('Sender ID', sender.interchangeId, isa[6]?.trimEnd()),
      compare('Sender application', sender.applicationId, gs[2]),
      compare('Receiver qualifier', receiver.qualifier, isa[7]),
      compare('Receiver ID', receiver.interchangeId, isa[8]?.trimEnd()),
      compare('Receiver application', receiver.applicationId, gs[3]),
      compare('Payer ID', profile.payerId, payer),
    ];
    let status = 'Excluded';
    if (enabled) {
      try {
        inspectRouteEnvelope(bytes, {
          usage: profile.environment === 'Test' ? 'T' : 'P', direction: outbound ? 'outbound' : 'inbound',
          sender, receiver, interchangeVersion: '00501',
          guides: [{ group: outbound ? 'HP' : 'HC', version: profile.guides[format], format }],
        });
        status = 'Matched';
      } catch {
        status = 'Check envelope';
      }
      if (checks.some(c => c.status === 'Different')) status = 'Mismatch';
      else if (checks.some(c => c.status === 'Missing')) status = 'Incomplete';
    }
    return { format, outbound, status, checks: enabled ? checks : [], text: enabled ? text : '' };
  });
}

export { tokenize } from './envelope.js';

export { compareGeneratedBatch } from './pair.js';

export function generatedBatch(scenario: CommonScenario | 'duplicate' | 'missing' | 'zeroReason') {
  const professional = generatedPair('837P');
  const facility = generatedPair('837I', scenario === 'zeroReason' || scenario === 'duplicate' || scenario === 'missing' || scenario === 'payment' ? 'balanced' : scenario);
  const zero = professional.claim.replaceAll('SYN-P*100','SYN-Z*100').replace('SYN-P-A','SYN-Z-A')
    .replaceAll('000000101','000000105');
  const extract = (text: string) => text.slice(text.indexOf('CLP*'), text.indexOf('SE*')).split('~').slice(0,-1);
  const header = professional.remit.split('~').slice(0,8);
  header[0] = header[0]!.replace('000000103','000000106');
  header[3] = 'BPR*I*' + (scenario === 'payment' ? '194.99' : '195') + (scenario === 'direction' ? '*D*NON' : '*C*NON');
  header[4] = 'TRN*1*TRACE-SYN-BATCH';
  const segments = [...header, ...extract(facility.remit),
    'CLP*' + (scenario === 'duplicate' ? 'SYN-P' : scenario === 'missing' ? 'SYN-OTHER' : 'SYN-Z') + '*1*100*0*100',
    patient(false), subscriber, 'SVC*HC:99213*100*0****1','DTM*472*20261208',
    scenario === 'zeroReason' ? 'CAS*PR*3*100' : 'CAS*PR*1*100', 'REF*6R*SYN-Z-A', ...extract(professional.remit)];
  // One payee covers the batch. Challenge just the facility's billing provider.
  const institutional = scenario === 'provider'
    ? facility.claim.replace('SYN-PROVIDER', 'SYN-OTHER-PROVIDER') : facility.claim;
  return { claims: [professional.claim, institutional, zero],
    remit: [...segments, 'SE*' + (segments.length - 1) + '*0001', 'GE*1*1', 'IEA*1*000000106',''].join('~') };
}

// Fresh synthetic inputs for the generation tests and scenario inventory.
export function exampleRemittance(form: '837I' | '837P') {
  const payee = 'SYN-PROVIDER';
  const revision = 'SYN-V1';
  const line = {
    reference: 'SYN-L1',
    procedure: '99283',
    ...(form === '837I' && { revenue: '0450' }),
    date: '2026-12-08',
    units: 1,
    billed: 10000,
    paid: 6500,
    contractual: 2500,
    responsibility: 1000,
  };
  const other = {
    ...line,
    reference: 'SYN-L2',
    procedure: '71046',
    billed: 7000,
    paid: 5500,
    contractual: 1500,
    responsibility: 0,
  };
  const batch: TestRemittance = {
    payee,
    control: '000000145',
    trace: 'SYN-T1',
    amount: 17500,
    claims: [
      {
        payee,
        form,
        reference: 'SYN-A',
        control: 'SYN-C1',
        billed: 17000,
        paid: 12000,
        responsibility: 1000,
        lines: [line, other],
      },
      {
        payee,
        form,
        reference: 'SYN-B',
        control: 'SYN-C2',
        billed: 7000,
        paid: 5500,
        responsibility: 0,
        lines: [{ ...other }],
      },
    ],
  };
  const profile = {
    enabled: true as const,
    form,
    revision,
    payee,
    payment: {
      revision,
      claims: structuredClone(batch.claims),
      trace: 'SYN-T1',
      cents: 17500,
      control: '000000145',
    },
    approvedCopay: [{ revision, claim: 'SYN-A', control: 'SYN-C1', form, payee, service: structuredClone(line) }],
  };
  return { batch, profile };
}


// Position links only. Call directly for the in-memory Demo projection, which
// has no interchange. Received files must pass reviewEnvelope first.
export function segmentLinks(segments: string[][], selected: number, outbound: boolean) {
  let transaction: number | undefined;
  let claim: number | undefined;
  let service: number | undefined;
  for (let i = 0; i <= selected; i++) {
    const tag = segments[i]?.[0];
    if (tag === 'ST' || tag === 'SE') {
      transaction = tag === 'ST' ? i : undefined;
      claim = service = undefined;
    } else if (tag === 'HL' || tag === 'PLB' || (outbound && tag === 'LX')) {
      claim = service = undefined;
    } else if (tag === (outbound ? 'CLP' : 'CLM')) {
      claim = i;
      service = undefined;
    } else if (claim !== undefined && tag === (outbound ? 'SVC' : 'LX')) {
      service = i;
    }
  }
  return { transaction, claim, service };
}

// Use positions, never service codes or line numbers, as navigation keys.
// A companion-only 837 has LX markers without SV1/SV2 procedure fields.
export function claimServices(segments: string[][], claim: number, outbound: boolean) {
  const services: { segment: number; field: number }[] = [];
  if (segments[claim]?.[0] !== (outbound ? 'CLP' : 'CLM')) return services;
  for (let i = claim + 1; i < segments.length; i++) {
    const tag = segments[i]![0];
    if (['ISA','GS','ST','SE','GE','IEA','HL','PLB','CLP','CLM'].includes(tag!) ||
        (outbound && tag === 'LX')) break;
    if (outbound) {
      if (tag === 'SVC') services.push({ segment: i, field: 1 });
    } else if (tag === 'LX') {
      services.push({ segment: i, field: 1 });
    } else if (tag === 'SV1' || tag === 'SV2') {
      const last = services.at(-1);
      if (last && segments[last.segment]![0] === 'LX') {
        last.segment = i;
        last.field = tag === 'SV2' ? 2 : 1;
      }
    }
  }
  return services;
}

// Read-only structural evidence. Keep malformed test files inspectable without
// treating a segment from a neighboring transaction as a claim or service.
export function reviewEnvelope(segments: string[][], selected: number) {
  const outbound = segments.find((s) => s[0] === 'ST')?.[1] === '835';
  try {
    const { transactions } = checkEnvelopeSegments(segments, {
      usage: 'T',
      versions: outbound ? [guides['835']] : [guides['837P'], guides['837I'], 'FIXTURE'],
    });
    const { transaction, claim, service } = segmentLinks(segments, selected, outbound);
    return { transactions, transaction, claim, service };
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const message = reason === 'CONTROL_MISMATCH' ? 'Header and trailer control numbers differ.'
      : reason === 'COUNT_MISMATCH' ? 'A trailer count differs from the file contents.'
      : reason === 'UNSUPPORTED_VERSION' ? 'The group guide is outside this test profile.'
      : reason === 'INVALID_TRANSACTION' ? 'Check the transaction guide against its group.'
      : 'Check envelope order and missing or extra segments.';
    return { message };
  }
}

export { compareRemittanceGrouping } from './remittanceGrouping.js';

export { checkTest835Output } from './remittanceReadback.js';
