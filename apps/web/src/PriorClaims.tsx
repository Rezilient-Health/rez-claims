import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PriorResults, priorNotes, type LocalCommand, type LocalRuns } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';
import './priorClaims.css';

type Claim = LocalRuns[number]['claims'][number];
type Snapshot = PriorResults['current'];
export function canComparePrior(claim: Claim | undefined, role: string | undefined) {
  return !!claim?.personId && claim.claim === 'HELD' && !claim.escalated &&
    (!claim.owner || claim.owner === 'REVIEWER') && (role === 'reviewer' || role === 'sandbox') &&
    claim.payment === 'NONE' && claim.remit === 'NONE' &&
    ((claim.scenario === 'zero-pay' && claim.reasons.includes('ZERO_PAY_REVIEW')) ||
     (claim.scenario === 'possible-duplicate' && !!claim.duplicateOf && claim.reasons.includes('POTENTIAL_DUPLICATE')));
}

const findings = {
  RELATED: 'Possibly related',
  DISTINCT: 'Appears separate',
  UNCERTAIN: 'More evidence needed',
};

export function PriorPair({ current, prior }: { current: Snapshot; prior: Snapshot }) {
  return (
    <div className="prior-pair">
      {[current, prior].map((item, index) => (
        <div key={item.id}>
          <strong>{index ? 'Earlier claim' : 'Current claim'} · {money(item.billed)} billed</strong>
          <p>{item.reference}</p>
          <p>Received {new Date(item.received).toLocaleString()}</p>
          <p>Billing NPI {item.provider} · Payer {item.payer}</p>
          {item.services.map((line, i) => <div key={i}>{line}</div>)}
          <p>{human(item.state)} · Payment {human(item.payment)}</p>
          <Link className="claim-button" to={'/operations/intake?receipt=' + item.receipt}>
            {index ? 'View earlier 837' : 'View current 837'}
          </Link>
        </div>
      ))}
    </div>
  );
}

type ReviewProps = {
  claim: Claim;
  disabled: boolean;
  send: (command: LocalCommand) => void;
};

function Reassessment({ claim, disabled, send, entry }: ReviewProps & { entry: Claim['updates'][number] }) {
  const [active, open] = useState(false);
  const [finding, choose] = useState<keyof typeof findings | ''>('');
  const { comparison, latestPrior, revision } = entry;
  if (!comparison || !latestPrior || entry.reassessedBy || entry.comparisonStatus !== 'HISTORICAL') return null;
  const { prior, current } = comparison;
  return (
    <section className="prior-change" aria-label="Earlier claim status changed">
      <strong>Earlier claim changed · {prior.id.slice(0, 8)}</strong>
      <p>Previous finding · {findings[comparison.finding]}</p>
      <div className="prior-pair">
        <div><b>When compared</b><p>{human(prior.state)} · Payment {human(prior.payment)}</p></div>
        <div><b>Now</b><p>{human(latestPrior.state)} · Payment {human(latestPrior.payment)}</p></div>
      </div>
      <button className="claim-button" aria-expanded={active} onClick={() => {
        choose(''); open(!active);
      }}>{active ? 'Cancel reassessment' : 'Reassess comparison'}</button>
      {active && <>
        <PriorPair current={{ ...current, state: claim.claim, payment: claim.payment }}
          prior={{ ...prior, ...latestPrior }} />
        <label>Updated finding
          <select value={finding} onChange={(e) => choose(e.target.value as typeof finding)}>
            <option value="">Choose a finding</option>
            {Object.entries(findings).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <p>Saving keeps both findings in history. The claim stays on hold.</p>
        <button className="run-button" disabled={!finding || disabled} onClick={() => {
          if (finding) send({
            action: 'review_update', id: claim.id, version: claim.version,
            operation: claim.owner ? 'NOTE' : 'ASSIGN', owner: 'REVIEWER',
            note: priorNotes[finding],
            prior: { id: prior.id, version: latestPrior.version, finding, reassesses: revision },
          });
        }}>Save reassessment</button>
      </>}
    </section>
  );
}

export function PriorClaims({ claim, disabled, send, focusChanges }: ReviewProps & { focusChanges?: boolean }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusChanges || !panel.current) return;
    const target = panel.current.querySelector<HTMLButtonElement>('.prior-change button');
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    }
  }, [focusChanges]);
  const [active, open] = useState(false);
  const [search, filter] = useState('');
  const [selected, select] = useState('');
  const [finding, choose] = useState<keyof typeof findings | ''>('');
  const { read } = useWorkspaceEvidence();
  const query = useQuery({
    queryKey: ['operations', 'prior-claims', claim.id, claim.version, search],
    enabled: active,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const response = await read('/api/prior-claims', {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify({ id: claim.id, search }),
      });
      if (!response.ok) throw Error('Comparison unavailable');
      const result = PriorResults.parse(await response.json());
      if (result.current.id !== claim.id || result.current.version !== claim.version ||
          result.current.source !== claim.submission?.source.sha256) throw Error('Refresh claim');
      return result;
    },
  });
  const saved = claim.updates.filter((u) => u.comparison && !u.reassessedBy).length;
  const result = query.isError ? undefined : query.data;
  const prior = result?.candidates.find((item) => item.id + '/' + item.version === selected);
  return (
    <section ref={panel} className="prior-search" aria-label="Prior claim review">
      {claim.reassessmentPending && claim.updates.map((entry) => (
        <Reassessment key={entry.revision + '/' + entry.latestPrior?.version} entry={entry}
          claim={claim} disabled={disabled} send={send} />
      ))}
      <button className="claim-button" aria-expanded={active} onClick={() => open(!active)}>
        {active ? 'Close comparison' : 'Compare prior claims'}
      </button>
      {saved > 0 && <p role="status">Saved comparisons · {saved}. The claim remains on hold.</p>}
      {active && <>
        <p>Search earlier submissions for this patient, including completed claims. Saved comparisons stay in History.</p>
        <label>Claim ID or 837 reference
          <input type="search" maxLength={80} value={search} onChange={(e) => {
            filter(e.target.value); select(''); choose('');
          }} />
        </label>
        {query.isFetching ? <p role="status">Checking prior claims…</p> : query.isError ?
          <p role="alert">Could not verify this history. Refresh the claim and try again.</p> :
          result && (result.candidates.length ? <>
            {result.withheld && <p role="status">Some submissions need intake verification. Only verified records are available to compare.</p>}
            <label>Earlier submission
              <select value={selected} onChange={(e) => { select(e.target.value); choose(''); }}>
                <option value="">Select a claim</option>
                {result.candidates.map((item) => (
                  <option key={item.id} value={item.id + '/' + item.version}>
                    {item.id.slice(0, 8)} · {new Date(item.received).toLocaleString()} · {human(item.state)} · {money(item.billed)}
                  </option>
                ))}
              </select>
            </label>
            {result.more && <p>More matches are available. Refine your search to find older claims.</p>}
            {prior && <>
              <PriorPair current={result.current} prior={prior} />
              <label>Reviewer finding
                <select value={finding} onChange={(e) => choose(e.target.value as typeof finding)}>
                  <option value="">Choose a finding</option>
                  {Object.entries(findings).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                </select>
              </label>
              <p>Saving records the comparison for the reviewer team. The hold stays in place. A separate decision is required for resolution.</p>
              <button className="run-button" disabled={!finding || disabled} onClick={() => {
                if (finding) send({
                  action: 'review_update', id: claim.id, version: claim.version,
                  operation: claim.owner ? 'NOTE' : 'ASSIGN', owner: 'REVIEWER',
                  note: priorNotes[finding], prior: { id: prior.id, version: prior.version, finding },
                });
              }}>Confirm comparison</button>
            </>}
          </> : <p role="status">No matching earlier claims left to compare.</p>)}
      </>}
    </section>
  );
}
