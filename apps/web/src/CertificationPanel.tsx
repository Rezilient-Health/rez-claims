import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Certification,
  CertificationLog,
  certificationCases,
  certificationPreparation,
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
      {query.isError ? (
        <p role="alert">History could not be verified. Reload before recording evidence.</p>
      ) : stream ? (
        <RecordPanel
          key={[format, stream.log.length, settingsRevision].join('-')}
          {...{ draft, format, stream, older, settingsRevision, settings }}
        />
      ) : (
        <p>Checking history…</p>
      )}
    </section>
  );
}

function RecordPanel({
  draft,
  format,
  stream,
  older,
  settingsRevision,
  settings,
}: {
  settings: Overview['settings'];
  settingsRevision: number;
  draft: EdiVersion;
  format: Format;
  stream: ReturnType<typeof certificationStream>;
  older: boolean;
}) {
  const submit = useWorkspaceSubmit(),
    client = useQueryClient();
  const { log, previous, stale, last, state, nextCase } = stream;
  const preparation = certificationPreparation(draft.profile, format, settings);
  const plan = stale ? undefined : log.slice().reverse().find(x => x.entry.action === 'prepare')?.entry;
  const [retesting, retest] = useState(false);
  const accepted = state.response === 'Accepted';
  const [action, choose] = useState(
    !last ? 'prepare' : state.complete && !state.response ? 'response' : 'test',
  );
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
            {format} · Test v{draft.version} · {state.passed} of 7 passed
          </strong>
          <p>
            {stale
              ? 'Settings changed or were unverified. Record a new test plan for this direction.'
              : !last
                ? 'Record the test plan first.'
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
        Settings revision {settingsRevision} · Test evidence only. Live exchange and Epic posting
        require separate approval.
      </p>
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
          {certificationCases.map((c) => (
            <div className="edi-comparison" key={c}>
              <strong>{c}</strong>
              <span>{state.results.get(c) ?? 'Pending'}</span>
            </div>
          ))}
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
          onClick={() => { retest(!retesting); choose('test'); setError(''); mutation.reset(); }}
          disabled={mutation.isPending}>
          {retesting ? 'Cancel retest' : 'Start a retest'}
        </button>
      )}
      {!older && (!accepted || retesting) && (
        <form
          onChange={(e) => {
            const box = e.currentTarget.querySelector<HTMLInputElement>('[name=confirmed]');
            if (box && e.target !== box) box.checked = false;
          }}
          className="edi-examples"
          onSubmit={(event) => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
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
                        defaultValue={state.response ? '' : nextCase ?? ''}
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
                    <select required name="result" defaultValue="">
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
                  <label>
                    Evidence ID
                    <input required name="reference" maxLength={40} />
                  </label>
                </>
              )}
              <label>
                {action === 'prepare' ? 'Agreed test date' : 'Evidence date'}
                <input
                  required
                  name="date"
                  type="date"
                  min={action === 'prepare' ? undefined : last?.date}
                  max={action === 'prepare' ? undefined : new Date().toISOString().slice(0, 10)}
                />
              </label>
            </div>
            <label className="cert-confirm" key={'confirm-' + action}>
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
          </fieldset>
        </form>
      )}
    </>
  );
}
