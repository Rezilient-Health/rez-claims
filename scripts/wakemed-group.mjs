// Fixed, synthetic control numbers make repeat imports identifiable as replays.
import { testFiles } from './submission-fixtures.mjs';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const scenarios = [
  ['office','Office visit','Check the professional schedule for 99213.'],
  ['outpatient','ED visit','Compare revenue 0450 and 99283 with the outpatient schedule.'],
  ['dependent','Dependent visit','Check the dependent separately from the subscriber.'],
  ['multiple','Two services','Check two units of 99213 and one unit of 71046.'],
  ['remote','Telehealth','Verify place of service 10 and modifier 95.'],
  ['lab','Missing rate','Hold for a rate review if 80053 has no matching entry.'],
  ['unidentified','Missing ID','Route the missing identifier to intake review.'],
  ['mismatch','Total mismatch','Compare the $99 claim total with the $100.25 service line.'],
  ['room','Inpatient room','Check the stay dates and revenue code 0120.'],
  ['P-replace','Replacement','Match REF*F8 to the test payer control for the office visit.'],
  ['I-void','Void','Match REF*F8 to the test payer control for the emergency visit.'],
];
function makeSample(base,n,prior=n,number=71000+n) {
  const control=String(number).padStart(9,'0');
  const reference='SYN-WM-'+n;
  const text=base.text.replaceAll(/SYN-\d{9}/g,reference)
    .replaceAll(base.text.split('*')[13],control)
    .replace('SYN-PROVIDER','0000000006')
    .replace('MI*SYN-SUB~','MI*SYN-WM-M'+prior+'~')
    .replace('SYN-ORIGINAL','SYN-PCN-'+prior)
    .replace('TEST PLAN','TEST WAKEMED PLAN')
    .replace('TEST SUBMITTER','TEST FINTHRIVE')
    .replace('TEST RECEIVER','TEST REZILIENT');
  return {form:base.form,reference,text};
}
export const samples = scenarios.map(([name,title,check],i)=>{
  const base=testFiles.find(f=>f.name===(name==='lab'?'office':name));
  const prior=name==='P-replace'?101:name==='I-void'?102:101+i;
  const data=makeSample(base,101+i,prior,71001+i);
  if(name==='lab') data.text=data.text.replace('HC:99213','HC:80053');
  return {name,title,check,...data};
});
samples.push({...samples[0],name:'replay',title:'Exact replay',check:'Same bytes as the office visit. Link the earlier receipt and stop duplicate processing.'});
samples.push({...samples[1],name:'collision',title:'Reused ISA13',check:'Different file, same ISA13 as the office visit. Hold for Integration.',
  text:samples[1].text.replaceAll('000071002','000071001').replaceAll('SYN-WM-102','SYN-WM-112'),reference:'SYN-WM-112'});
export const wakeMed = { organization:'SYN-TEST', group:'SYN-GROUP', groupName:'WakeMed' };
const extras = {
  'institutional-dependent':'Hospital dependent',
  'institutional-secondary':'Hospital secondary payer',
  authorization:'Prior authorization',
  anesthesia:'Anesthesia time',
  air:'Air transport',
  ground:'Ground transport',
  lab:'Lab service',
  'unmapped-basis':'Unsupported unit basis',
  range:'Service date range',
  'no-charge':'Zero billed charge',
  'missing-biller':'Missing billing provider',
  secondary:'Secondary payer',
  inpatient:'Inpatient admission',
  first:'First interim bill',
  continuing:'Continuing interim bill',
  last:'Final interim bill',
  additional:'Late charges',
  informational:'Informational bill',
  'other-facility':'Unsupported facility',
  'unknown-frequency':'Unsupported frequency',
  'P-replace-missing':'Replacement without original ID',
  'P-void':'Void professional claim',
  'P-void-missing':'Void without original ID',
  'I-replace':'Replace facility claim',
  'I-replace-missing':'Replacement without original ID',
  'I-void-missing':'Void without original ID',
  siblings:'Original and incomplete correction',
  collision:'Duplicate claim reference',
  'drug-detail':'Drug detail',
  'duplicate-line-control':'Duplicate line ID',
  'facility-duplicate-line-control':'Duplicate facility line ID',
};
export const variants = {lab:'lab-service',collision:'same-reference'};
for (const [source,title] of Object.entries(extras)) {
  const base=testFiles.find(f=>f.name===source);
  const n=100+samples.length;
  const prior=source.startsWith('P-')?101:source.startsWith('I-')?102:n;
  const checks=base.expected.map(keys=>keys.map(key=>key.split('/')[1]).join(', '));
  samples.push({name:variants[source]??source,title,check:'Review '+checks.join(' and then ')+' checks before processing.',...makeSample(base,n,prior)});
}
for(const [name,title,check] of [
  ['possible-duplicate','Possible duplicate','Compare with SYN-WM-101 before clearing the hold.'],
  ['unknown-provider','Unmatched provider','Check the billing NPI against the dated roster.'],
  ['ineligible','Coverage ended','Use a coverage end date before the visit. Verify the service date.'],
  ['below-rate','Below schedule','Compare the $5 charge against the $10 test rate.'],
  ['zero-pay','Zero allowed','Use the zero-rate schedule for this positive charge. Hold for policy review.'],
  ['multi-unit','Two units','Verify two units on a single service line.'],
]){
  const n=100+samples.length;
  const reference='SYN-WM-'+n;
  let text=samples[0].text.replaceAll('000071001',String(71000+n).padStart(9,'0')).replaceAll('SYN-WM-101',reference);
  if(name!=='possible-duplicate') text=text.replace('SYN-WM-M101','SYN-WM-M'+n);
  if(name==='unknown-provider') text=text.replace('XX*0000000006','XX*1234567893');
  if(name==='below-rate') text=text.replaceAll('100.25','5.00');
  if(name==='multi-unit') text=text.replace('*UN*1*','*UN*2*');
  samples.push({name,title,check,form:'837P',reference,text});
}
for(const sample of samples) Object.assign(sample,wakeMed);
export const target=new URL('../apps/web/src/wakemed837.json',import.meta.url);
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  writeFileSync(target,JSON.stringify(samples,null,2)+'\n');
