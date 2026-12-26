import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Certification,
  CertificationLog,
  certificationCases,
  certificationPreparation,
  certificationFollowUp,
  type Overview,
  certificationStream,
  ediKey,
  formats,
  type EdiVersion,
} from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';

const path = '/api/edi-certification';
const refs = {
  enrollment: 'Enrollment',
  contact: 'Partner contact',
  owner: 'Test owner',
  guide: 'Companion guide',
  pair: 'Test file pair',
  criteria: 'Test criteria',
};
type Format = Certification['format'];
export function CertificationPanel({
  draft,
  older,
  settingsRevision,
  settings,
}: {
  settings: Overview['settings'];
  draft: EdiVersion;
  older: boolean;
  settingsRevision: number;
}) {
  const { read, confirm } = useWorkspaceEvidence();
  const enabled = (['837P', '837I', '835'] as Format[]).filter((f) => draft.profile[formats[f]]);
  const [compare, setCompare] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const [format, select] = useState(enabled[0]!);
  const query = useQuery({
    queryKey: [path],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const r = await read(path, { signal });
      if (!r.ok) throw Error();
      const data = CertificationLog.parse(await r.json());
      await confirm(signal);
      return data;
    },
  });
  const directions = enabled.map(f => ({
    format: f,
    stream: query.data && !query.isError
      ? certificationStream(query.data, draft, f, settingsRevision)
      : undefined,
  }));
  const stream = directions.find(d => d.format === format)?.stream;
  return (
    <section className="edi-examples" aria-label="Partner certification">
      <div className="edi-tabs cert-directions">
        {directions.map(({ format: f, stream: progress }) => (
          <button
            key={f}
            className="claim-button"
            aria-label={f + (f === '835' ? ' · Outbound' : ' · Inbound')}
            aria-describedby={progress && !older ? 'cert-' + f : undefined}
            aria-pressed={format === f}
            onClick={() => select(f)}
          >
            <span>{f} · {f === '835' ? 'Outbound' : 'Inbound'}</span>
            {progress && !older && <small id={'cert-' + f}>{progress.summary}</small>}
          </button>
        ))}
      </div>
      {!older && stream && <details className="edi-result cert-handoff" open={compare}
        onToggle={event => setCompare(event.currentTarget.open)}>
        <summary>Compare test plans</summary>
        {compare && <>
          <p>Test v{draft.version} · Settings {settingsRevision} · Synthetic references only. Live exchange and Epic posting require separate approval.</p>
          <div className="cert-matrix">
            {directions.map(({format: f, stream: item}) => {
              if (!item) return null;
              const { plan, last } = item;
              const gaps = certificationPreparation(draft.profile, f, settings).gaps;
              return <article key={f} aria-label={f + ' test plan'}>
                <h4>{f} · {f === '835' ? 'Outbound' : 'Inbound'}</h4>
                <strong>{item.summary}</strong>
                <p>{certificationFollowUp(item, today)}</p>
                {plan && <dl>
                  <div><dt>Agreed date</dt><dd>{plan.date}</dd></div>
                  {Object.entries(refs).map(([key, label]) =>
                    <div key={key}><dt>{label}</dt><dd>{plan[key as keyof typeof refs]}</dd></div>)}
                  {last?.action === 'response' && item.state.response && <div>
                    <dt>Written reply</dt><dd>{last.reference} · {last.date}</dd>
                  </div>}
                </dl>}
                <p className="cert-open">{gaps.length
                  ? 'Review settings · ' + gaps.map(([section]) => section).join(', ')
                  : 'Saved fields complete · Verify connectivity separately'}</p>
              </article>;
            })}
          </div>
        </>}
      </details>}
      {query.isError ? (
        <p role="alert">History could not be verified. Reload before recording evidence.</p>
      ) : stream ? (
        <RecordPanel
          key={[format, stream.log.length, settingsRevision].join('-')}
          {...{ draft, format, stream, older, settingsRevision, settings, today }}
        />
      ) : (
        <p>Checking history…</p>
      )}
    </section>
  );
}

type Scenario = (typeof certificationCases)[number];

function testChecks(format: Format): Record<Scenario, string> {
  const outbound = format === '835';
  return {
    Acceptance: outbound
      ? 'Match the 835 trace and amount to the test payment and partner reply.'
      : 'Match the archived ' + format + ' controls to the expected file and claim responses.',
    Rejection: 'Confirm the expected rejection reason and verify that processing stopped.',
    'Missing file': outbound
      ? 'Check the missed pickup alert against the agreed outbound window.'
      : 'Check the missing delivery alert against the agreed inbound window.',
    Duplicate: outbound
      ? 'Verify the repeated remittance did not create another posting.'
      : 'Verify the repeated submission did not create another payable claim.',
    Correction: outbound
      ? 'Link the corrected 835 to the original trace and compare the adjustments.'
      : 'Link the corrected claim to the original and compare the changed services.',
    Pickup: outbound
      ? 'Verify FinThrive pickup separately from acknowledgment and Epic posting.'
      : 'Match the FinThrive delivery to the archived receipt and pickup time.',
    Replay: 'Trace the replay to its original file and check for duplicate processing.',
  };
}

function RecordPanel({
  draft,
  format,
  stream,
  today,
  older,
  settingsRevision,
  settings,
}: {
  settings: Overview['settings'];
  settingsRevision: number;
  draft: EdiVersion;
  format: Format;
  today: string;
  stream: ReturnType<typeof certificationStream>;
  older: boolean;
}) {
  const submit = useWorkspaceSubmit(),
    client = useQueryClient();
  const { log, previous, stale, last, state, nextCase } = stream;
  const preparation = certificationPreparation(draft.profile, format, settings);
  const { plan } = stream;
  const scheduled = plan && plan.date > today;
  const [retesting, retest] = useState(false);
  const accepted = state.response === 'Accepted';
  const [action, choose] = useState(
    !last ? 'prepare' : state.complete && !state.response ? 'response' : 'test',
  );
  const initialScenario = state.missingPair ? 'Correction' : state.response ? '' : nextCase ?? '';
  const [scenario, setScenario] = useState<Scenario | ''>(initialScenario);
  const [error, setError] = useState('');
  const mutation = useMutation({
    retry: false,
    mutationFn: async (entry: Certification) => {
      const r = await submit(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(entry),
      });
      if (!r.ok)
        throw Error(
          r.status === 409
            ? 'The template, settings or evidence changed. Reload before continuing.'
            : r.status === 400
              ? 'Use a new evidence ID and a date from the last entry through today.'
              : 'Save unverified. Reload to check history.',
        );
      return CertificationLog.parse(await r.json());
    },
    onSuccess: (data) => client.setQueryData([path], data),
  });
  const p = draft.profile;
  return (
    <>
      <div className="edi-summary">
        <div>
          <strong>
            {format} · Test v{draft.version} · {older ? 'Historical evidence' : state.passed + ' of ' + certificationCases.length + ' passed'}
          </strong>
          <p>
            {older
              ? 'Open the latest template to review current results or record a plan.'
              : stream.conflict
              ? 'Evidence ID reused. Record a new plan with independent evidence.'
              : stale
              ? 'Settings changed or were unverified. Record a new test plan for this direction.'
              : !last
                ? 'Record the test plan first.'
                : scheduled
                  ? 'Evidence opens on ' + plan.date + ' UTC. Reload on that date or record a revised plan.'
                : state.missingPair
                  ? 'Retest Correction with both record IDs. Earlier results and replies remain in history.'
                : state.response === 'Declined'
                  ? 'Written test response · Declined. Review the reply and record a retest.'
                : state.response
                  ? 'Written test response · ' + state.response
                  : state.complete
                    ? 'Written response pending.'
                    : 'Record each result and retest failures.'}
          </p>
        </div>
        <span>{p.guides[format]}</span>
      </div>
      <p>
        {older ? 'Read only' : 'Settings revision ' + settingsRevision} · Test evidence only. Live exchange and Epic posting
        require separate approval.
      </p>
      {!older && state.response && last?.action === 'response' && (
        <div className="cert-reply">
          <strong>Written evidence · {last.reference} · {last.date}</strong>
          {accepted && preparation.gaps.length > 0 &&
            <p>Configuration still needs review. Check {preparation.gaps.map(([section]) => section).join(', ')} before scheduling the exchange.</p>}
        </div>
      )}
      {!older && (
        <details className="edi-result cert-preparation">
          <summary>
            Saved configuration · {preparation.gaps.length
              ? preparation.gaps.length + (preparation.gaps.length === 1 ? ' section to review' : ' sections to review')
              : 'Fields complete'}
          </summary>
          <p>Test responses do not confirm these settings. Saving changes requires a new plan.</p>
          {preparation.gaps.map(([section, items]) => (
            <div key={section}>
              <strong>{section}</strong>
              <p>{items.join(' · ')}</p>
            </div>
          ))}
          <div>
            <strong>Integration routes · {format === '835' ? 'Outbound' : 'Inbound'}</strong>
            <p>File via {settings.connections[format === '835' ? 'remit' : 'inbound'].transport}
              {preparation.reply && <> · Reply via {settings.connections[format === '835' ? 'response' : 'outbound'].transport}</>}
            </p>
            <p>{preparation.route}</p>
            {preparation.reply && <p>Reply · {preparation.reply}</p>}
          </div>
        </details>
      )}
      {plan?.action === 'prepare' && !older && (
        <p className="cert-plan">Test owner · {plan.owner} · Agreed date · {plan.date}</p>
      )}
      {previous && (
        <details className="edi-result">
          <summary>Results and history · {log.length}</summary>
          {!older && !stale && last && <>
            <h4>Current plan · {format}</h4>
            {certificationCases.map(c => {
              const proof = state.evidence.get(c);
              return <div className="edi-comparison cert-case" key={c}>
                <strong>{c}</strong>
                <span>{c === 'Correction' && state.missingPair ? 'Retest needed'
                  : proof ? proof.result + ' · ' + proof.date : 'Pending'}</span>
                {proof && <span>{proof.reference}</span>}
                {proof?.original && <span>Original · {proof.original} → Corrected · {proof.corrected}</span>}
              </div>;
            })}
          </>}
          <h4>All recorded entries · {format}</h4>
          {log
            .slice()
            .reverse()
            .map(({ entry: e, actor, at }) => (
              <div key={e.base}>
                <strong>
                  {e.date} ·{' '}
                  {e.action === 'prepare'
                    ? 'Test plan'
                    : (e.action === 'test' ? e.scenario : 'Written response') + ' · ' + e.result}
                </strong>
                <p>
                  {e.action === 'prepare'
                    ? Object.entries(refs)
                        .map(([k, label]) => label + ' · ' + e[k as keyof typeof refs])
                        .join(' / ')
                    : e.reference}
                </p>
                {e.action === 'test' && e.scenario === 'Correction' && (
                  <p>{e.original ? 'Original · ' + e.original + ' → Corrected · ' + e.corrected
                    : 'No record pair attached'}</p>
                )}
                <p>
                  Settings {e.settingsRevision ?? 'unverified'} · {actor} ·{' '}
                  {new Date(at).toLocaleString()}
                </p>
              </div>
            ))}
        </details>
      )}
      {!older && accepted && (
        <button type="button" className="claim-button" aria-expanded={retesting}
          onClick={() => { retest(!retesting); setScenario(initialScenario); choose('test'); setError(''); mutation.reset(); }}
          disabled={mutation.isPending}>
          {retesting ? 'Cancel retest' : 'Start a retest'}
        </button>
      )}
      {!older && (!accepted || retesting) && (
        <form
          onChange={(e) => {
            const box = e.currentTarget.querySelector<HTMLInputElement>('[name=confirmed]');
            if (box && e.target !== box) {
              box.checked = false;
              setError('');
            }
          }}
          className="edi-examples"
          onSubmit={(event) => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
            if (data.original === '' && data.corrected === '') {
              delete data.original;
              delete data.corrected;
            }
            if (data.scenario === 'Correction' &&
                (data.result === 'Pass' || data.original || data.corrected) &&
                (!data.original || !data.corrected ||
                  new Set([data.original, data.corrected, data.reference]).size !== 3))
              return setError('Enter separate IDs for the original, correction and test result.');
            const parsed = Certification.safeParse({
              ...data,
              action,
              confirmed: data.confirmed === 'on',
              format,
              key: ediKey(p),
              version: draft.version,
              settingsRevision,
              base: log.length,
            });
            if (!parsed.success) return setError('Check the date, references and confirmation.');
            if (parsed.data.action !== 'prepare' && stream.references.has(parsed.data.reference))
              return setError('This evidence ID was already recorded. Use a new ID for this result or reply.');
            setError('');
            mutation.mutate(parsed.data);
          }}
        >
          <fieldset disabled={mutation.isPending}>
            {accepted && <p>Saving a new result or plan moves the accepted response to history. A new written response will be required.</p>}
            {last && (
              <label>
                Record type
                <select
                  value={action}
                  onChange={(e) => {
                    choose(e.target.value);
                    setScenario(initialScenario);
                    setError('');
                    mutation.reset();
                  }}
                >
                  <option value="test">Test result</option>
                  {last.action === 'test' && <option value="response">Written response</option>}
                  <option value="prepare">New test plan · reset results</option>
                </select>
              </label>
            )}
            {scheduled && action !== 'prepare' ? null : <>
            <p>
              Use synthetic reference IDs such as SYN-GUIDE. Keep names and files outside this
              record.
            </p>
            <div className="edi-fields" key={action}>
              {action === 'prepare' ? (
                Object.entries(refs).map(([k, label]) => (
                  <label key={k}>
                    {label}
                    <input
                      name={k}
                      required
                      pattern="SYN-[A-Z0-9][A-Z0-9\\-]{0,35}"
                      maxLength={40}
                    />
                  </label>
                ))
              ) : (
                <>
                  {action === 'test' && (
                    <label>
                      Scenario
                      <select
                        name="scenario"
                        required
                        value={scenario}
                        onChange={(event) => {
                          setScenario(certificationCases.find(c => c === event.target.value) ?? '');
                          setError('');
                          mutation.reset();
                        }}
                      >
                        <option value="">Choose a scenario</option>
                        {certificationCases.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Result
                    <select key={scenario} required name="result" defaultValue="">
                      <option value="">Choose a result</option>
                      {(action === 'test'
                        ? ['Pass', 'Fail']
                        : state.complete
                          ? ['Accepted', 'Declined']
                          : ['Declined']
                      ).map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  {action === 'test' && scenario === 'Correction' && <>
                    <label>Original {format === '835' ? 'trace' : 'claim'} ID
                      <input name="original" placeholder="SYN-ORIGINAL" maxLength={40} />
                    </label>
                    <label>Corrected {format === '835' ? 'trace' : 'claim'} ID
                      <input name="corrected" placeholder="SYN-CORRECTED" maxLength={40} />
                    </label>
                  </>}
                  <label>
                    Evidence ID
                    <input key={scenario} required name="reference" maxLength={40} />
                  </label>
                </>
              )}
              <label>
                {action === 'prepare' ? 'Agreed test date' : 'Evidence date'}
                <input
                  required
                  key={scenario}
                  name="date"
                  type="date"
                  min={action === 'prepare' ? undefined : last?.date}
                  max={action === 'prepare' ? undefined : today}
                />
              </label>
            </div>
            {action !== 'prepare' && <p>Use a new evidence ID for each result and written reply across all directions and revisions.</p>}
            {action === 'test' && scenario && plan?.action === 'prepare' && (
              <p className="cert-plan" role="status">
                <strong>{format} · {scenario} · {plan.criteria}</strong><br />
                {testChecks(format)[scenario]}
                {scenario === 'Correction' && ' A pass requires both record IDs. If the correction is missing, record a failure with just the evidence ID.'}
              </p>
            )}
            <label className="cert-confirm" key={'confirm-' + action + scenario}>
              <input type="checkbox" name="confirmed" required />I checked these references for{' '}
              {format} v{draft.version}.
            </label>
            {(error || mutation.isError) && <p role="alert">{error || mutation.error?.message}</p>}
            <button className="claim-button primary">
              {action === 'prepare'
                ? 'Record test plan'
                : action === 'test'
                  ? 'Record test result'
                  : 'Record written response'}
            </button>
            </>}
          </fieldset>
        </form>
      )}
    </>
  );
}
