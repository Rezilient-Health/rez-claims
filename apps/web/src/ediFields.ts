import type { EdiProfile } from '@rez-claims/contracts';

// Field order starts at element 01. Names describe the observed context, not requiredness.
const layout: Record<string, string> = {
  ISA: 'Interchange header|Authorization qualifier|Authorization data|Security qualifier|Security data|Sender qualifier|Sender interchange ID|Receiver qualifier|Receiver interchange ID|Interchange date|Interchange time|Repetition separator|Interchange version|Interchange control number|Acknowledgment requested|Usage indicator|Component separator',
  GS: 'Functional group|Group code|Sender application ID|Receiver application ID|Group date|Group time|Group control number|Responsible agency|Implementation guide',
  ST: 'Transaction header|Transaction type|Transaction control number|Implementation guide',
  SE: 'Transaction trailer|Segment count including ST and SE|Transaction control number',
  GE: 'Group trailer|Transaction count|Group control number',
  IEA: 'Interchange trailer|Group count|Interchange control number',
  BHT: 'Transaction context|Hierarchy code|Purpose code|Originator reference|Creation date|Creation time|Transaction type',
  HL: 'Hierarchy level|Level ID|Parent level ID|Level type|Child indicator',
  SBR: 'Subscriber coverage|Payer sequence|Relationship to subscriber|Group or policy number|Group name|Insurance type|Coordination of benefits|Response code|Employment status|Filing indicator',
  PAT: 'Patient relationship|Relationship to subscriber|Location|Employment status|Student status|Date format|Date|Weight unit|Weight|Pregnancy indicator',
  NM1: 'Party identity|Entity role|Entity type|Last name or organization|First name|Middle name|Prefix|Suffix|Identifier qualifier|Party identifier',
  N1: 'Organization|Entity role|Organization name|Identifier qualifier|Organization identifier',
  N3: 'Street address|Address line 1|Address line 2',
  N4: 'Location|City|State or province|Postal code|Country code',
  DMG: 'Demographics|Date format|Birth date|Sex code',
  PER: 'Contact|Contact function|Contact name|Channel|Contact value|Channel|Contact value|Channel|Contact value',
  CLM: 'Claim|Claim reference|Total billed charge|Filing indicator|Claim type|Facility and frequency|Provider signature|Assignment code|Benefits assignment|Release of information|Patient signature',
  LX: 'Service line|Line number',
  SV1: 'Professional service|Procedure and modifiers|Line charge|Unit type|Units|Place of service|Service type|Diagnosis pointers',
  SV2: 'Institutional service|Revenue code|Procedure and modifiers|Line charge|Unit type|Units|Noncovered charges',
  DTP: 'Date or period|Date type|Date format|Date or range',
  DTM: 'Date or time|Date type|Date|Time',
  REF: 'Reference|Reference type|Reference value|Description',
  BPR: 'Payment information|Handling code|Payment amount|Credit or debit|Payment method|Payment format|Sender bank qualifier|Sender bank ID|Sender account type|Sender account|Originating company ID|Company supplement|Receiver bank qualifier|Receiver bank ID|Receiver account type|Receiver account|Payment date',
  TRN: 'Payment trace|Trace type|Trace number|Originating company ID|Additional reference',
  CLP: 'Claim payment|Claim reference|Claim status|Total charge|Claim payment|Patient responsibility|Filing indicator|Payer claim number|Facility type|Claim frequency',
  SVC: 'Service payment|Adjudicated procedure|Line charge|Line payment|Revenue code|Paid units|Original procedure|Original units',
  CAS: 'Adjustment|Adjustment group|' + Array(6).fill('Reason code|Adjustment amount|Quantity').join('|'),
  AMT: 'Amount|Amount type|Amount',
  LQ: 'Remark|Code list|Remark code',
};
export const segmentName = (tag: string) => layout[tag]?.split('|')[0] || 'Other segment';
export const position = (tag: string, n: number) => tag + String(n).padStart(2, '0');
const roles: Record<string,string> = { PR: 'Payer', PE: 'Payee', IL: 'Subscriber', QC: 'Patient', '85': 'Billing provider', '82': 'Rendering provider', '41': 'Submitter', '40': 'Receiver', '77': 'Service location' };
const refs: Record<string,string> = { '2U':'Payer ID', '6R':'Service line reference', EI:'Employer identification number', '1L':'Group or policy number', F8:'Original reference' };

const tips: Record<string,string> = {
  ISA01:'00 means no authorization information is present.',
  ISA02:'Fixed width of ten characters. Spaces fill this slot when ISA01 is 00.',
  ISA03:'00 means no security information is present.',
  ISA04:'Fixed width of ten characters. Spaces fill this slot when ISA03 is 00.',
  ISA05:'Identifies the sender ID scheme. ZZ means mutually defined.',
  ISA06:'Trading partner sending this interchange. Space padded to 15 characters.',
  ISA07:'Identifies the receiver ID scheme. ZZ means mutually defined.',
  ISA08:'Trading partner receiving this interchange. Space padded to 15 characters.',
  ISA09:'Interchange creation date in YYMMDD format.',
  ISA10:'Interchange creation time in HHMM format.',
  ISA11:'Separates repeated values in the same element.',
  ISA13:'Nine digits. Must match IEA02 in the trailer.',
  ISA14:'Requests an interchange acknowledgment. 1 requests one and 0 does not.',
  ISA15:'T marks a test interchange. P marks production.',
  ISA16:'Separates parts of a composite value, such as the procedure qualifier and code.',
  GS02:'Application sending this group of transactions.',
  GS03:'Application receiving this group of transactions.',
  GS06:'Control number repeated in GE02.',
  GS08:'Identifies the implementation guide for the group.',
  ST02:'Transaction control number repeated in SE02.',
  CLM01:'Submitter claim reference. Compare with CLP01 on the 835.',
  CLP01:'Submitter claim reference carried from CLM01 on the 837.',
  CLM02:'Total amount billed for this claim. Compare with CLP03 on the 835.',
  CLP03:'Total reported charges for the claim. Compare with CLM02.',
  CLP04:'Amount paid on this claim. Compare with the service payments.',
  CLP05:'Patient share reported on the claim. Compare with PR adjustments.',
  BPR02:'Total reported payment for this transaction. A remittance alone does not prove settlement.',
  TRN02:'Trace used to associate a payment with the remittance.',
  SV104:'Submitted professional units. Compare with the original units in SVC07.',
  SV205:'Submitted institutional units. Compare with the original units in SVC07.',
  SVC05:'Units paid on this service. They may differ from the submitted quantity.',
  SVC07:'Original units reported on the 835. Compare with SV104 or SV205 on the 837.',
  DTM02:'For a service date, compare this date with DTP03 on the submitted line.',
  SVC02:'Billed charge for the service. Compare with SV102 or SV203.',
  SVC03:'Payment reported for this service after adjustments.',
  SV102:'Professional service charge. Compare with SVC02.',
  SV203:'Institutional service charge. Compare with SVC02.',
  DTP03:'Interpret the date using DTP02. D8 indicates YYYYMMDD.',
  SBR03:'Group or policy reference. This is distinct from a person identifier.',
};
const codes: Record<string,Record<string,string>> = {
  GS01:{HC:'Health care claim',HP:'Health care payment or advice'},
  ST01:{'837':'Health care claim','835':'Payment and remittance advice'},
  NM101:roles,N101:roles,NM102:{'1':'Person','2':'Organization'},
  N103:{XX:'National provider identifier'},
  NM108:{PI:'Payer identification',MI:'Member identification',XX:'National provider identifier'},
  PAT01:{'19':'Child'},SBR02:{'18':'Self'},HL03:{'20':'Billing provider','22':'Subscriber','23':'Dependent'},
  REF01:refs, DTP01:{'472':'Service date'},DTM01:{'472':'Service date'},
  BPR03:{C:'Credit', D:'Debit'},
  BPR01:{I:'Remittance information only'},BPR04:{NON:'Nonpayment data',ACH:'Automated clearing house'},
  CAS01:{CO:'Contractual obligation', PR:'Patient responsibility', OA:'Other adjustment'},
  CLP02:{'1':'Processed as primary','4':'Denied','22':'Reversal of previous payment'},
};
export function explain(row: string[], n: number, outbound: boolean, profile?: EdiProfile) {
  const [tag, qualifier] = row;
  const id = position(tag,n);
  const party = Object.hasOwn(roles, qualifier) && (tag === 'NM1' || tag === 'N1') && roles[qualifier];
  const sender = outbound ? 'rez' : 'partner', receiver = outbound ? 'partner' : 'rez';
  const bindings: Record<string,keyof EdiProfile> = {
    ISA05:sender+'Qualifier' as keyof EdiProfile, ISA06:sender+'Isa' as keyof EdiProfile,
    ISA07:receiver+'Qualifier' as keyof EdiProfile, ISA08:receiver+'Isa' as keyof EdiProfile,
    GS02:sender+'Gs' as keyof EdiProfile, GS03:receiver+'Gs' as keyof EdiProfile,
  };
  if (id === 'NM109' && qualifier === 'PR' && row[8] === 'PI' || id === 'REF02' && qualifier === '2U') bindings[id]='payerId';
  const key = profile && bindings[id];
  const title = (id === 'REF02' && Object.hasOwn(refs, qualifier) && refs[qualifier]) || layout[tag]?.split('|')[n];
  const decoded = (Object.hasOwn(codes[id] ?? {},row[n]) && codes[id]?.[row[n]]) || (tag === 'CAS' && n % 3 === 2 && ['3','45'].includes(row[n]) &&
    ({'3':'Copayment','45':'Charge above the applicable allowance'} as Record<string,string>)[row[n]]);
  return { id, title: (party && n > 1 ? party + ' · ' : '') + (title || 'Unmapped field'),
    hint: tips[id] || (title ? '' : 'Check the applicable implementation and partner guides for this position.'),
    decoded, key, binding: key && profile ? (key === 'payerId' ? 'Payer' : key.startsWith('rez') ? 'Rezilient' : profile.partner || 'Partner') : '',
    expected: key && profile ? String(profile[key]) : undefined };
}

// Scope these labels to envelope.ts and pair.ts. A partner guide may add
// requirements, and an unknown position must never default to optional.
const envelopeFields: Record<string, number[]> = {
  ISA: [13, 15], GS: [6, 8], ST: [1, 2], SE: [1, 2], GE: [1, 2], IEA: [1, 2],
};
const comparisonFields: Record<string, number[]> = {
  CLM: [1, 2], LX: [1], SV1: [1, 2, 3, 4], SV2: [1, 2, 3, 4, 5],
  CLP: [1, 3, 4, 5], BPR: [2], TRN: [1, 2], SVC: [1, 2, 3], CAS: [1, 2, 3],
};
export function fieldUsage(row: string[], field: number, outbound: boolean) {
  const [tag = '', role] = row;
  const envelope = envelopeFields[tag];
  let required = envelope ?? comparisonFields[tag] ?? [];
  if (tag === 'NM1' && ['IL','QC',...(outbound ? [] : ['85','PR'])].includes(role ?? ''))
    required = [1, 2, 8, 9];
  if (tag === 'N1' && outbound && role === 'PE') required = [1, 3, 4];
  if (tag === 'REF' && (role === '6R' || (outbound && role === '2U'))) required = [1, 2];
  if (tag === 'DTP' && !outbound && role === '472') required = [1, 2, 3];
  if (tag === 'DTM' && outbound && role === '472') required = [1, 2];
  if (outbound && tag === 'LX') required = [];
  const optional = (tag === 'ST' && field === 3) ||
    (outbound && tag === 'SVC' && [4, 5, 7].includes(field));
  const scope = envelope ? 'the test envelope' : 'the local 837 and 835 comparison';
  const usage = required.includes(field) ? 'Required for ' + scope :
    optional ? 'Optional for ' + scope : 'Check the partner guide for field requirements';
  const missing = required.filter(n => !row[n]?.trim());
  return { usage, missing };
}
