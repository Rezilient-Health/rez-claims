import { partnerChecks } from '@rez-claims/domain/review-readiness';
import { readFile } from 'node:fs/promises';
const money = (n) => '$' + (n / 100).toFixed(2);
const escape = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const field = (label, value) => '<div><dt>' + label + '</dt><dd>' + escape(value) + '</dd></div>';

const actions = {
  APPROVE: 'Claim approved',
  RESERVE: 'Funds reserved',
  INITIATE: 'Payment initiated',
  SETTLE: 'Payment settled',
  REMITTANCE_SENT: '835 published',
  '999_ACCEPTED': '835 acknowledged',
  RECONCILE: 'Payment reconciled',
};
function comparison(trigger, row, artifacts) {
  const key = trigger.toLowerCase() + '-' + row.type;
  const input = JSON.parse(artifacts.get(key + '-input.json'));
  const source = input.companion.lines[0];
  const doc = JSON.parse(artifacts.get(key + '-835.json'));
  const result = doc.lines[0];
  return `<article>
    <h3>${row.type === '837P' ? 'Professional' : 'Facility'} <small>${row.type}</small></h3>
    <p>Service date · ${escape(source.serviceDate)}</p>
    <div class="pair">
      <section><h4>Submitted 837</h4><dl>
        ${field('Service', source.code + ' × ' + source.units)}
        ${field('Billed', money(source.billedCents))}
        ${field(
          'Claim',
          input.envelope
            .split('~')
            .find((s) => s.startsWith('CLM*'))
            .split('*')[1],
        )}
      </dl><a href="${key}-input.json">Open 837</a></section>
      <section><h4>835 remittance</h4><dl>
        ${field('Service', result.code + ' × ' + result.units)}
        ${field('Adjustment', money(result.adjustment))}
        ${field('Paid', money(doc.amount))}
      </dl><a href="${key}-835.json">Open 835</a></section>
    </div>
    <h4 class="intake">837 intake responses</h4>
    <p>File syntax and claim intake accepted. Payment approval is a separate step.</p>
    <div class="pair">
      <a href="${key}-999.json">Open intake 999</a>
      <a href="${key}-277CA.json">Open 277CA</a>
    </div>
    <p class="balance">${money(source.billedCents)} billed − ${money(result.adjustment)} adjusted = <b>${money(doc.amount)} paid</b></p>
    <details><summary>Payment and delivery evidence</summary><dl>
      ${field('837 controls · ISA / GS / ST', [row.controls.interchange, row.controls.group, row.controls.transaction].join(' / '))}
      ${field('837 counts · groups / transactions / ST–SE segments', [row.controls.groups, row.controls.transactions, row.controls.segments].join(' / '))}
      ${field('837 claims / service lines', row.controls.claims + ' / ' + row.controls.lines)}
      ${field('835 service lines', doc.lines.length)}
      ${field('Claim on 835', doc.claim)}
      ${field('Receipt', row.receipt)}
      ${['999', '277CA'].map((kind) => field('Intake ' + kind + ' document', row.intake[kind].documentId) + field('Intake ' + kind + ' SHA-256', row.intake[kind].sha256)).join('')}
      ${field('835 document', doc.documentId)}
      ${field('Payment trace', doc.trace)}
      ${field('Settlement reference', row.bankReference)}
      ${field('Clearinghouse response to the 835', row.response === '999_ACCEPTED' ? '999 accepted' : row.response)}
      ${field('Payment', row.payment === 'RECONCILED' ? 'Reconciled' : row.payment)}
      ${field('837 SHA-256', row.sourceSha256)}
      ${field('835 SHA-256', row.outputSha256)}
    </dl>
    <h4>Recorded payment sequence · UTC</h4>
    <ol>${row.timeline
      .map(
        (e) => `<li><strong>${escape(actions[e.action])}</strong> · ${escape(e.actor)}
    <br><small>Revision ${e.revision} · ${escape(e.at)}</small></li>`,
      )
      .join('')}</ol>
    </details>
  </article>`;
}

export async function renderReview(packet, artifacts) {
  const logo = await readFile(
    new URL('../apps/web/public/logoWhite.svg', import.meta.url),
    'base64',
  );
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Rezilient Claims · Synthetic remittance review</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#eff5fa;color:#052144;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
header{background:#001d3e;color:white}
header div,main{max-width:1140px;margin:auto;padding:18px clamp(14px,3vw,32px)}
header div,.pair,.cases,nav{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
header div{justify-content:space-between}
h1,h2,h3,h4,p,dl{margin:0 0 10px}
h1{font-size:clamp(26px,4vw,36px);letter-spacing:-.04em}
h2{margin-top:30px;font-size:22px}
h3{font-size:19px}h4{font-size:16px}
small,dt,p{color:#4d6681}
.cases,.pair{align-items:stretch}
article,section{min-width:0;padding:16px;border-radius:14px}
article{flex:1 1 430px;background:white;border:1px solid #d6e1eb}
section{flex:1 1 172px;background:#f1f6fc;display:flex;flex-direction:column}
dt{font-size:14px}dd{margin:0 0 8px;font-weight:600}
a,summary{min-height:44px;color:#174ed0;font-weight:650;cursor:pointer}
a{display:inline-flex;align-items:center;justify-content:center;padding:8px 14px;background:white;border:1px solid #afc9ff;border-radius:8px;text-decoration:none}
a:hover,summary:hover{text-decoration:underline}
section a{margin-top:auto}
.intake{margin-top:16px}
summary{padding:10px 0}
ol{padding-left:24px}li{margin-bottom:10px}
.balance{padding:14px 0;margin:0;border-bottom:1px solid #deebf6;color:#052144}
nav{margin-top:18px;gap:8px}
@media print{article{break-inside:avoid}nav,a{display:none}}
</style></head><body>
<header><div><img width="124" src="data:image/svg+xml;base64,${logo}" alt="Rezilient"><b>Claims · Synthetic review</b></div></header>
<main><h1>Remittance review</h1>
<p>Compare the same two sample claims under two release settings. Each run stands alone. No funds moved and no files were sent to FinThrive.</p>
<nav><a href="#initiation">At initiation</a><a href="#settlement">At settlement</a><a href="manifest.json">View manifest</a><a href="worksheet.csv" download>Blank comparison worksheet</a></nav>
${packet
  .map(
    ({ trigger, rows }) => `
<h2 id="${trigger.toLowerCase()}">${trigger === 'INITIATION' ? 'Release at payment initiation' : 'Release after bank settlement'}</h2>
<p>${money(rows.reduce((sum, r) => sum + r.billed, 0))} billed · ${money(rows.reduce((sum, r) => sum + r.adjusted, 0))} adjusted · ${money(rows.reduce((sum, r) => sum + r.paid, 0))} paid</p>
<div class="cases">${rows.map((row) => comparison(trigger, row, artifacts)).join('')}</div>`,
  )
  .join('')}
<h2>Partner review</h2>
<p>Use a copy of the feedback sheet to track each claim type and release setting. Keep notes in the review ticket. A reviewed item records feedback only.</p>
<a href="feedback.csv" download>Download feedback sheet</a>
<p style="margin-top:22px">These JSON fixtures use synthetic rates. Contract approval, production release timing and partner acceptance remain open.</p>
<details><summary>Partner acceptance pending · View requirements</summary><ul>${partnerChecks.map((item) => '<li>' + escape(item) + '</li>').join('')}</ul></details></main></body></html>`;
}
