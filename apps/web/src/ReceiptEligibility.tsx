import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useWorkspaceSubmit } from './commandAccess.js';
import { label } from './ReviewReason.js';
import { money } from './demoModel.js';
import { SiteConfirmation, type SiteReview, type MixedEligibility, type SpecialistHold } from '@rez-claims/contracts';

const next: Record<MixedEligibility['outcome'], string> = {
  'Follow-up history unavailable': 'Admin must reconcile specialist requests and replies with the audit trail. This claim stays on hold until the records match.',
  'Site history unavailable': 'Admin must reconcile the site records with the audit trail before review can resume. This claim remains on hold.',
  'History unavailable': 'Admin must reconcile employer changes with the audit trail before coverage can be checked. This claim remains on hold.',
  'Missing identity': 'Verify the patient link before checking enrollment.',
  'Overlapping coverage': 'Confirm which enrollment applied on the service date.',
  'No coverage': 'Obtain enrollment evidence for the service date. Ask an Operations administrator to record verified coverage in Employers, then recheck this claim.',
  'Group or plan changed': 'Review the plan change across service dates before routing the claim.',
  'Group conflict': 'Compare the submitted group with the registered enrollment.',
  'Roster update required': 'Benefits must obtain a roster that covers this service date before review can continue.',
  'Roster unavailable': 'Verify the registered roster version in Reference data.',
  'Eligibility check failed': 'Verify the flagged roster checks against the service date.',
  'No dated route': 'Check the plan route and its effective dates with Admin.',
  'Check site': 'The current route differs from the recorded site. Verify the source again.',
  'Funding conflict': 'The sites use different funding accounts. Finance verifies the routes with Admin. Claims Review or Benefits can correct a site with documented evidence. The whole claim stays on hold.',
  'Rate review': 'Pricing must verify the flagged schedule entries. All allowances are withheld until every line passes.',
  'Rate comparison': 'Compare each proposed allowance with the source. Payment remains on hold.',
  'Site required': 'Confirm the health system and location before selecting a fee schedule.',
};

export function ReceiptHold({ review }: { review: SpecialistHold }) {
  return <section className="receipt-eligibility" aria-label="Specialist review">
    <small>{review.outcome === 'Funding conflict' ? 'Finance' : 'Pricing'} · Claim on hold</small>
    <strong>{review.outcome}</strong>
    <span>{next[review.outcome]}</span>
    {review.lines.map(line => <div key={line.lineNo}>
      <b>Line {line.lineNo} · {line.date}</b>
      {line.system && <span>{line.system} · {line.location}</span>}
      {line.schedule && <span>Schedule · {line.schedule}</span>}
      {line.hold && <strong>{label(line.hold)}</strong>}
    </div>)}
  </section>;
}

type Origin = { receipt: string; claim: string };

export function ReceiptEligibility({ review, receipt, claim, assigned }: Origin & { review: MixedEligibility; assigned?:boolean }) {
  return (
    <section className="receipt-eligibility" aria-label="Dated eligibility">
      <small>{assigned ? 'Original finding' : 'Current comparison · Next team'} · {review.owner}</small>
      <strong>{review.outcome}</strong>
      <span>{review.outcome === 'Roster update required' && review.lines.some(line => line.providerReview)
        ? 'Benefits must obtain an updated roster and verify provider participation for each flagged date.'
        : next[review.outcome]}</span>
      {review.lines.map(({lineNo, date, group, plan, roster, verifiedThrough, providerReview, enrollmentGap, evidence, issue, routes, site}) => (
        <div key={lineNo}>
          <b>Line {lineNo} · {date}</b>
          {enrollmentGap && <strong>
            {enrollmentGap.matches > 1
              ? `${enrollmentGap.matches} enrollments cover this date. Verify which applies.`
              : enrollmentGap.previousEnd && enrollmentGap.nextStart
                ? `Coverage ended ${enrollmentGap.previousEnd} and resumes ${enrollmentGap.nextStart}.`
                : enrollmentGap.previousEnd
                  ? `Coverage ended ${enrollmentGap.previousEnd}. Verify renewal.`
                  : enrollmentGap.nextStart
                    ? `Coverage starts ${enrollmentGap.nextStart}. Verify the effective date.`
                    : 'No enrollment recorded for this patient.'}
          </strong>}
          {group && <span>{group} · {plan}</span>}
          {roster && <span>Roster · {roster}</span>}
          {verifiedThrough && <span>Verified through {verifiedThrough}</span>}
          {providerReview && <span>Provider unmatched in the outdated roster.</span>}
          {issue && issue !== review.outcome && <strong>{issue}</strong>}
          {evidence && <>
            <ul>
              {([
                ['Coverage', evidence.covered],
                ['Employer', evidence.employerActive],
                ['Engagement', evidence.engaged],
                ['Raleigh', evidence.raleigh],
                ['Provider', evidence.providerListed],
              ] as const).map(([label, passed]) => (
                <li key={label} className={passed ? 'pass' : 'check'}>
                  {label} · {passed ? 'Passed' : 'Check'}
                </li>
              ))}
            </ul>
            <small>Dated routes · {routes}</small>
          </>}
          {site && <ServiceSite key={site.context} {...{site,receipt,claim,lineNo,date}} />}
        </div>
      ))}
    </section>
  );
}

function ServiceSite({site, receipt, claim, lineNo, date}: Origin & {site: SiteReview; lineNo: number; date: string}) {
  const submit = useWorkspaceSubmit();
  const cache = useQueryClient();
  const [editing, edit] = useState(false);
  const [index, select] = useState('');
  const [source, update] = useState('');
  const [checked, confirm] = useState(false);
  const latest = site.history.at(-1);
  const rate = site.comparison;
  const refresh = async () => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ['received-file', receipt] }),
      cache.invalidateQueries({ queryKey: ['mixed-queue'] }),
    ]);
  };
  const save = useMutation({
    retry: false,
    mutationFn: async (command: SiteConfirmation) => {
      const result = await submit('/api/service-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(command),
      });
      if (!result.ok || (await result.json()).recorded !== true) throw Error('Site confirmation unavailable');
    },
    onSuccess: refresh,
  });
  const choice = index ? site.choices[Number(index)] : undefined;
  const changed = choice && (!latest || site.needsRecheck || choice.system !== latest?.system ||
    choice.location !== latest.location || source !== latest.source);
  const command = SiteConfirmation.safeParse({
    action: latest ? 'correct_site' : 'confirm_site', receipt, claim, lineNo, date,
    ...choice, source, context: site.context, revision: site.history.length, confirmed: true,
  }).data;
  return <div className="receipt-site">
    {latest && <>
      <b>{latest.system} · {latest.location}</b>
      <small>Source · {latest.source}</small>
      {rate && <>
        <span>Contract {rate.contract} · Schedule {rate.schedule}</span>
        {rate.entry && <small>Entry · {rate.entry}</small>}
        {rate.amount !== null && <strong>Proposed allowance · {money(rate.amount)}</strong>}
        {rate.hold && <strong>{label(rate.hold)}</strong>}
      </>}
      <details>
        <summary>Site history · {site.history.length}</summary>
        {site.history.map((item, i) => <div key={item.event}>
          <b>{i ? 'Correction' : 'Confirmation'} · {item.actor}</b>
          <span>{new Date(item.at).toLocaleString()}</span>
          <span>{item.system} · {item.location} · {item.source}</span>
          <small>{item.contract} · {item.schedule}</small>
        </div>)}
      </details>
    </>}
    {site.canConfirm && !editing && <button type="button" className="claim-button"
      onClick={() => edit(true)}>{latest ? 'Correct service site' : 'Verify service site'}</button>}
    {site.canConfirm && editing && <fieldset disabled={save.isPending || save.isSuccess}>
      <legend>Service site · Line {lineNo}</legend>
      <label>Health system and location
        <select value={index} onChange={e => {select(e.target.value); confirm(false);}}>
          <option value="">Choose the documented site</option>
          {site.choices.map((c,i) => <option key={i} value={i}>{c.system} · {c.location}</option>)}
        </select>
      </label>
      <label>Encounter source ID
        <input value={source} maxLength={34} placeholder="SYN-DOC-1"
          onChange={e => {update(e.target.value.toUpperCase()); confirm(false);}} />
      </label>
      <small>Use a synthetic reference starting with SYN- followed by letters, digits or hyphens.</small>
      <label className="site-confirm">
        <input type="checkbox" checked={checked} disabled={!command || !changed}
          onChange={e => confirm(e.target.checked)} />
        <span>I verified this service site and date against the encounter record.</span>
      </label>
      <button type="button" className="run-button" disabled={!checked || !changed || !command || save.isError}
        onClick={() => command && save.mutate(command)}>{latest ? 'Save site correction' : 'Confirm service site'}</button>
      <button type="button" className="claim-button" onClick={() => {
        edit(false); select(''); update(''); confirm(false);
      }}>Cancel</button>
    </fieldset>}
    {save.isError && <>
      <span role="alert">Could not confirm the saved site. Refresh and check the latest history.</span>
      <button type="button" className="claim-button" onClick={async () => {
        await refresh(); save.reset(); confirm(false);
      }}>Refresh receipt</button>
    </>}
  </div>;
}
