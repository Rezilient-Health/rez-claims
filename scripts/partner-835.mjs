// Isolated partner endpoint. Only the read and reply capabilities for one
// delivery are passed in. No access to the publishing ledger or payment API.
import { inspectEnvelope } from '@rez-claims/x12';
import { checkTest835Output, exampleRemittance } from '@rez-claims/x12/examples';

const guide = '005010X231A1';
export async function collect835({ pickup, reply }, form, disposition = 'A') {
  if (!['837I', '837P'].includes(form) || !['A','R'].includes(disposition))
    throw Error('INVALID_PARTNER_SCENARIO');
  const bytes = await pickup();
  const { segments } = inspectEnvelope(bytes, { usage: 'T', versions: ['005010X221A1'] });
  const [isa, gs, st] = segments;
  if (isa[6].trim() !== 'SYN-REZ' || isa[8].trim() !== 'SYN-PARTNER' ||
      gs[2] !== 'SYN-CLAIMS' || gs[3] !== 'SYN-INBOX' || st[1] !== '835')
    throw Error('UNEXPECTED_DESTINATION');
  // Independent fixture allocation, never inferred from CLP/SVC amounts.
  const { batch } = exampleRemittance(form);
  batch.control = isa[13];
  const lines = checkTest835Output(bytes, batch);
  const ack = [
    ['ISA','00',' '.repeat(10),'00',' '.repeat(10),'ZZ',isa[8],'ZZ',isa[6],
      '261218','1201','^','00501',isa[13],'0','T',':'].join('*'),
    'GS*FA*SYN-INBOX*SYN-CLAIMS*20261218*1201*1*X*' + guide,
    'ST*999*0001*' + guide,
    'AK1*HP*' + gs[6] + '*' + gs[8],
    'AK2*835*' + st[2],
    'IK5*' + disposition,
    'AK9*' + disposition + '*1*1*' + (disposition === 'A' ? '1' : '0'),
    'SE*6*0001','GE*1*1','IEA*1*' + isa[13],'',
  ];
  await reply(Buffer.from(ack.join('~')));
  return { claims: batch.claims.length, services: lines.length, cents: batch.amount };
}
