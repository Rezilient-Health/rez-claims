import { human } from './ReviewReason.js';
import { useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { QueueNavigation } from './queueNavigation.js';
import { activeRosterUpdate, RosterPeriods, providerPeriodsCsv, rosterNotes, rosterOutcome, type LocalCommand, type LocalRuns } from '@rez-claims/contracts';

export function ProviderReply({billingNpi, claim, disabled, submit, hasDraft, savedFinding, write}: {
  billingNpi: string;
  claim: LocalRuns[number]['claims'][number];
  disabled: boolean;
  hasDraft: boolean;
  savedFinding: boolean;
  write: () => void;
  submit: (command: Extract<LocalCommand,{action:'review_update'}>) => void;
}) {
  const { back } = useContext(QueueNavigation);
  const records = claim.updates.flatMap(u => u.roster_record ?? []);
  const last = activeRosterUpdate(claim.updates)?.roster_record;
  const received = last && claim.updates.find(u => u.roster_record?.version === last.version &&
    u.roster_record.step === 'RECEIVED');
  const stamp = (at:string) => new Date(at).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'});
  const method = (value?:string) => value === 'CSV' ? 'Provider CSV' :
    value === 'MANUAL' ? 'Entered by Benefits' : 'Earlier sample';
  const pending = last?.step === 'RECEIVED';
  const [ranges, setRanges] = useState([{start:'', end:''}]);
  function changeRange(index: number, field: 'start' | 'end', value: string) {
    setError('');
    setRanges(rows => rows.map((row, i) => i === index ? {...row, [field]:value} : row));
  }
  const [extract, setExtract] = useState<{start:string; end:string}[]>();
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const periods = RosterPeriods.safeParse(extract ?? ranges).data;
  const duplicate = periods && records.some(r => JSON.stringify(r.periods) === JSON.stringify(periods));
  const ready = periods && !duplicate && !reading && !error;
  async function load(file: File) {
    setReading(true);
    setError('');
    setExtract(undefined);
    try {
      if (file.size > 2048) throw Error();
      setExtract(RosterPeriods.parse(providerPeriodsCsv(await file.text(),billingNpi)));
    } catch {
      setError('Use a CSV with up to three distinct, valid periods for this billing NPI. Check the header and dates.');
    } finally {
      setReading(false);
    }
  }
  const [discard, allowDiscard] = useState(false);
  const [confirmed, confirm] = useState(false);
  const result = pending ? rosterOutcome(last.periods,last.date) : last?.result ?? 'PENDING';
  const save = () => submit({
    id:claim.id, version:claim.version, action:'review_update', operation:'NOTE', owner:'BENEFITS',
    rosterStep:pending ? {version:last.version,step:'CHECKED',confirmed:true}
      : {step:'RECEIVED',provider:billingNpi,periods:periods!,method:extract?'CSV':'MANUAL',confirmed:true}, note:rosterNotes[pending ? result : 'PENDING'],
  });
  return <section className="zero-decision provider-reply" aria-label="Provider roster response">
    {!last && records.length > 0 && <p>New referral · Prior findings are in Escalation and notes. Obtain a new dated roster before returning this claim.</p>}
    <strong>{pending ? 'Compare provider evidence' : last ? 'Roster reviewed' : 'Benefits · Provider roster'}</strong>
    {!last && <span>{savedFinding ? 'Specialist finding saved. ' : ''}
      Enter the provider’s effective dates or load a roster CSV.</span>}
    {last && <>
      <small>{method(last.method)}{received && ' · Received ' + stamp(received.at)}</small>
        <div className="provider-source">
          <strong>837 line {last.line} · {last.date}</strong>
          <span>Billing NPI · {last.provider}</span>
          <span>Original roster · No active match</span>
        </div>
        <strong>Updated roster · {last.provider}</strong>
        {last.periods.map(p => <span key={p.start+p.end}>{p.start} – {p.end}</span>)}
        <p>{rosterNotes[result]}</p>
        {pending && <>
        <label className="zero-confirm">
          <input type="checkbox" checked={confirmed} disabled={disabled}
            onChange={e=>confirm(e.target.checked)} />
          <span>I compared the provider and service date with the updated roster.</span>
        </label>
        <button className="run-button" disabled={disabled || !confirmed} onClick={save}>
          Confirm and save finding
        </button>
        </>}
    </>}
    {!pending && last?.result !== 'RECHECK_PROVIDER' && (
    <details className="roster-section" open={savedFinding || records.length > 0 || hasDraft}>
      <summary>Updated provider roster</summary>
      <div className="roster-body">
        <span>Billing NPI · {billingNpi}<br />Service date · {claim.submission?.lines[0]?.serviceDate}</span>
        {extract ? <>
          <small>Only the CSV periods below will be recorded.</small>
          {extract.map(p=><strong key={p.start+p.end}>{p.start} – {p.end}</strong>)}
          <button className="claim-button" disabled={disabled} onClick={()=>setExtract(undefined)}>Remove CSV</button>
        </> : <>
          {ranges.map(({start,end}, i) => (
            <div key={i} role="group" aria-label={'Period ' + (i+1)} className="roster-period">
              {ranges.length > 1 && <div className="period-heading">
                <strong>Period {i+1}</strong>
                <button type="button" className="claim-button" disabled={reading || disabled}
                  aria-label={'Remove period ' + (i+1)}
                  onClick={() => {setError(''); setRanges(rows => rows.filter((_, n) => n !== i));}}>
                  Remove
                </button>
              </div>}
              <div className="roster-dates">
                <label>Effective from<input type="date" value={start} disabled={reading || disabled}
                  onChange={e=>changeRange(i,'start',e.target.value)} /></label>
                <label>Through<input type="date" value={end} disabled={reading || disabled}
                  onChange={e=>changeRange(i,'end',e.target.value)} /></label>
              </div>
              {start && end && start > end && <span role="alert">The end date must be on or after the start date.</span>}
              {start && end && ranges.slice(0,i).some(r => r.start===start && r.end===end) &&
                <span role="alert">This period is already listed. Remove it or correct the dates.</span>}
            </div>
          ))}
          {ranges.length < 3 && <button type="button" className="claim-button"
            disabled={!periods || reading || disabled}
            onClick={() => {setError(''); setRanges(rows => [...rows,{start:'',end:''}]);}}>
            Add period
          </button>}
          <label className="claim-button roster-file">Load provider CSV
            <input type="file" accept=".csv,text/csv" disabled={reading || disabled}
              onChange={e=>{const file=e.target.files?.[0]; e.target.value=''; if(file) void load(file);}} />
          </label>
          <small>CSV header · provider,npi,start,end</small>
          {error && <span role="alert">{error}</span>}
        </>}
        {duplicate && <span role="alert">These dates were already reviewed. See Escalation and notes.</span>}
      {hasDraft && <label className="zero-confirm">
        <input type="checkbox" checked={discard} onChange={e=>allowDiscard(e.target.checked)} />
        <span>Discard my unsaved follow-up when receiving this roster.</span>
      </label>}
      <button className="run-button" disabled={!ready || disabled || (hasDraft && !discard)} onClick={save}>Record roster response</button>
      </div>
    </details>)}
      <details className="roster-section">
        <summary>Escalation and notes</summary>
        <div className="roster-body">
          {[...claim.updates].reverse().filter(u=>u.action === 'ESCALATE' || u.action === 'NOTE').map(u=>{
            const r = u.roster_record;
            return <div key={u.revision} className="roster-event">
              <strong>{r ? r.step === 'RECEIVED' ? 'Roster received' : 'Review confirmed'
                : u.action === 'ESCALATE' ? 'Referral to ' + human(u.owner) : 'Specialist note'}</strong>
              <small>{stamp(u.at)} · {u.acting_role === 'REVIEWER' ? 'Claims Review' : human(u.acting_role ?? u.owner)}</small>
              {r?.step === 'RECEIVED' ? <>
                <span>{method(r.method)} · NPI {r.provider}</span>
                {r.periods.map(p=><span key={p.start+p.end}>{p.start} – {p.end}</span>)}
              </> : <span>{u.note}</span>}
            </div>;
          })}
        </div>
      </details>
    {!pending && last?.result !== 'RECHECK_PROVIDER' && <>
      <button type="button" className="claim-button" disabled={disabled}
        onClick={write}>{hasDraft ? 'Resume follow-up' : 'Write follow-up'}</button>
      {!hasDraft && <Link className="claim-button" to={back}>Back to review queue</Link>}
    </>}
    <small>Synthetic data only. Payment stays on hold.</small>
  </section>;
}
