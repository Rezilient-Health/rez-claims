import { immediateCommand, useWorkspaceSubmit, saveDirectoryChange } from './commandAccess.js';
import { DraftPricing } from './DraftPricing.js';
import { DraftDates } from './ScheduleDates.js';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ambiguousRates,
  parseRateCsv,
  rateCsv,
  Reference,
  ReferenceDraft,
  referenceRows,
  referenceTemplate,
  parseRoster,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
const original = Reference.parse(referenceTemplate);
const kinds = ['rates', 'members', 'employers', 'providers'] as const;
type Kind = (typeof kinds)[number];
const titles = {
  rates: 'Fee schedule',
  members: 'Members',
  employers: 'Employers',
  providers: 'Providers',
};
const file = (r: Reference, k: Kind) => (k === 'rates' ? rateCsv(r) : r.roster[k]);
export function ReferenceAdmin({
  batch,
  catalog,
  admin,
  start,
}: {
  batch: string | undefined;
  catalog: Reference[];
  admin: boolean;
  start: (version: string) => void;
}) {
  const submitAction = useWorkspaceSubmit();
  const client = useQueryClient();
  const [base, select] = useState(original);
  const [draft, set] = useState(original);
  const [kind, view] = useState<Kind>('rates');
  const [errors, setErrors] = useState<Partial<Record<Kind, string>>>({});
  const failed = kinds.filter((k) => errors[k]);
  function clearFailure(k: Kind) {
    setErrors((prev) => ({ ...prev, [k]: undefined }));
  }
  const [search, find] = useState('');
  const [date, asOf] = useState('2026-12-01');
  const [selected, choose] = useState('');
  const [uploading, busy] = useState(false);
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (input: Reference) => {
      const res = await saveDirectoryChange(submitAction, 'local-references', input);
      if (!res.ok)
        throw Error(
          res.status === 409
            ? 'Choose an unused version ID.'
            : 'Could not save. Check the file size and admin role.',
        );
    },
    onSuccess: async (_, input) => {
      await client.invalidateQueries({ queryKey: ['local-references'] });
      load(input, input.version);
    },
  });
  function update(patch: Partial<Reference>) {
    save.reset();
    set({ ...draft, ...patch });
  }
  function load(input: Reference, value: string) {
    select(input);
    choose(value);
    set(input);
    find('');
    setErrors({});
  }
  const parsed = ReferenceDraft.safeParse(draft);
  const ties = useMemo(() => ambiguousRates(draft.entries), [draft.entries]);
  const before = referenceRows(base);
  const records = parseRoster(draft.roster);
  const after = referenceRows(draft);
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (k) => before[k] !== after[k],
  );
  const saved = catalog.find(r => r.version === selected);
  const runnable = saved && ReferenceDraft.safeParse(saved).success;
  const locked = save.isPending || uploading;
  const visible = (value: string) => value.toUpperCase().includes(search.trim().toUpperCase());
  const rows =
    kind === 'rates' ? [] : records[kind].filter((r) => visible(Object.values(r).join(' ')));
  const rates = draft.entries.filter((e) =>
    visible([e.id, e.setting, e.codeStart, e.codeEnd, ties.get(e.id)?.code, ...e.modifiers].join(' ')),
  );
  const active = (r: { start: string; end: string }) => r.start <= date && date <= r.end;
  return (
    <>
      <section className="panel">
        <div className="tools">
          <h2>Reference library</h2>
          <select
            aria-label="Source version"
            value={selected}
            disabled={locked}
            onChange={(e) => {
              const value = e.target.value;
              if (
                (changed.length || draft.version !== base.version) &&
                !confirm('Discard the draft and load another version?')
              )
                return;
              save.reset();
              load(catalog.find((r) => r.version === value) ?? original, value);
            }}
          >
            <option value="">Built-in fixtures</option>
            {catalog.map((r) => (
              <option key={r.version}>{r.version}</option>
            ))}
          </select>
          {admin && selected && (
            <button className="link" disabled={locked || !runnable} onClick={() => start(selected)}>
              Run saved version
            </button>
          )}
        </div>
        {selected && !runnable && (
          <p role="alert">{saved
            ? 'Comparison only. Correct unsupported rate ranges and save a new version before running.'
            : 'The selected version is unavailable. Reload the library and select a verified version.'}</p>
        )}
        <p>
          Generated test data only. A version bundles rates and dated rosters. Existing runs retain
          their inputs.
        </p>
        <div className="tools">
          {kinds.map((k) => (
            <button
              className={kind === k ? 'run-button' : 'link'}
              key={k}
              disabled={locked}
              onClick={() => {
                view(k);
                find('');
              }}
            >
              {titles[k]} · {k === 'rates' ? draft.entries.length : records[k].length}
            </button>
          ))}
        </div>
        <div className="op-fields">
          <label>
            Find a record
            <input
              type="search"
              value={search}
              placeholder="Code or synthetic ID"
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <label>
            Service date
            <input type="date" required value={date} onChange={(e) => asOf(e.target.value)} />
          </label>
        </div>
        {kind === 'rates' && parsed.success && ties.size > 0 && (
          <div className="op-line reference-import-error" role="status">
            <strong>Overlapping rates · {ties.size} entries</strong>
            <span>Matching services with equally specific rates stay on hold. Review the codes below or import a corrected schedule.</span>
          </div>
        )}
        <div className="scroll">
          {kind === 'rates' ? (
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Setting</th>
                  <th>Modifier</th>
                  <th>Rate</th>
                  <th>Period</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((e) => (
                  <tr key={e.id}>
                    <td data-field="Code">
                      {e.codeStart}
                      {e.codeEnd !== e.codeStart ? ' – ' + e.codeEnd : ''}
                      <small>{e.id}</small>
                      {parsed.success && ties.has(e.id) && (
                        <small>Code {ties.get(e.id)?.code} also matches {ties.get(e.id)?.other}</small>
                      )}
                    </td>
                    <td data-field="Setting">{e.setting}</td>
                    <td data-field="Modifier">{e.modifiers.join(', ') || '—'}</td>
                    <td data-field="Rate">
                      {e.rateCents !== null
                        ? money(e.rateCents) + ' per unit'
                        : (e.percentBps ?? 0) / 100 + '%'}
                    </td>
                    <td data-field="Period">
                      {date && draft.effectiveFrom <= date && draft.effectiveThrough >= date
                        ? 'In effect'
                        : 'Outside period'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Details</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>On service date</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td data-field="Record">
                      {'member' in r ? r.member : 'provider' in r ? r.provider : r.employer}
                    </td>
                    <td data-field="Details">
                      {'member' in r
                        ? r.employer + ' · Engaged ' + r.engaged + ' · Raleigh ' + r.raleigh
                        : 'provider' in r
                          ? 'NPI ' + r.npi
                          : 'Employer'}
                    </td>
                    <td data-field="Start">{r.start}</td>
                    <td data-field="End">{r.end}</td>
                    <td data-field="On service date">
                      {!active(r)
                        ? 'Outside period'
                        : records.verifiedThrough && date > records.verifiedThrough
                          ? 'Request updated roster'
                        : 'member' in r &&
                            (r.engaged !== 'Y' ||
                              r.raleigh !== 'Y' ||
                              !records.employers.some(
                                (e) => e.employer === r.employer && active(e),
                              ))
                          ? 'Review coverage'
                          : 'Active'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {!(kind === 'rates' ? rates : rows).length && <p>No matching records.</p>}
        <div className="tools">
          <a
            download={'synthetic-' + kind + '.csv'}
            href={'data:text/csv;charset=utf-8,' + encodeURIComponent(file(draft, kind))}
          >
            Download {titles[kind]} CSV
          </a>
        </div>
      </section>
      {admin && (
        <section className="panel">
          <h2>Prepare a version</h2>
          <p>
            Import synthetic CSVs with the downloaded headers. Rate amounts use integer cents or
            basis points. Save under a new SYN-LAB- identifier.
          </p>
          <fieldset className="op-fields" disabled={locked} style={{ border: 0 }}>
            <label>
              Draft version
              <input
                value={draft.version}
                onChange={(e) => update({ version: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Import {titles[kind]} CSV
              <input
                key={kind}
                type="file"
                accept=".csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  busy(true);
                  save.reset();
                  try {
                    if (f.size > 131072) throw Error('Use a file under 128 KiB.');
                    const text = await f.text();
                    if (kind === 'rates') update({ entries: parseRateCsv(text) });
                    else {
                      const roster = { ...draft.roster, [kind]: text };
                      const check = Reference.safeParse({ ...original, roster });
                      if (!check.success)
                        throw Error(
                          'Check headers, dates, employer links and synthetic identifiers.',
                        );
                      update({ roster });
                    }
                    clearFailure(kind);
                  } catch (e) {
                    const message = e instanceof Error ? e.message : 'Invalid file.';
                    setErrors((prev) => ({ ...prev, [kind]: message }));
                  } finally {
                    busy(false);
                  }
                }}
              />
            </label>
            <label>
              Effective from
              <input
                type="date"
                value={draft.effectiveFrom}
                onChange={(e) => update({ effectiveFrom: e.target.value })}
              />
            </label>
            <label>
              Effective through
              <input
                type="date"
                value={draft.effectiveThrough}
                onChange={(e) => update({ effectiveThrough: e.target.value })}
              />
            </label>
            <label>
              Roster verified through
              <input type="date" value={draft.roster.verifiedThrough ?? ''}
                onChange={(e) => {
                  const roster = { ...draft.roster };
                  if (e.target.value) roster.verifiedThrough = e.target.value;
                  else delete roster.verifiedThrough;
                  update({ roster });
                }} />
            </label>
          </fieldset>
          {parsed.success && !failed.length && !uploading && (
            <DraftDates batch={batch} source={base} draft={parsed.data} />
          )}
          {batch && parsed.success && !failed.length && !uploading && (
            <DraftPricing key={batch} batch={batch} source={base} draft={parsed.data} />
          )}
          {failed.map((k) => (
            <div key={k} className="op-line reference-import-error">
              <div role="alert">
                <strong>{titles[k]} import failed</strong>
                <p>{errors[k]} The draft was not changed. Upload a corrected file or keep the prior data.</p>
              </div>
              <button type="button" className="run-button" disabled={locked}
                onClick={() => clearFailure(k)}>
                Keep previous {titles[k].toLowerCase()}
              </button>
            </div>
          ))}
          {!parsed.success && (
            <p role="alert">{parsed.error.issues.some((issue) => issue.path[0] === 'entries')
              ? 'Import a corrected fee schedule with exact codes or matching numeric ranges.'
              : 'Check version ID and effective dates.'}</p>
          )}
          <div className="op-line">
            <strong>
              {changed.length} {changed.length === 1 ? 'change' : 'changes'} from {base.version}
            </strong>
            <button
              className="run-button"
              disabled={
                locked ||
                !parsed.success ||
                failed.length > 0 ||
                draft.version === base.version ||
                catalog.some((v) => v.version === draft.version)
              }
              onClick={() => save.mutate(draft)}
            >
              Save test version
            </button>
          </div>
          {changed.map((k) => (
            <div className="op-line" key={k}>
              <strong>{k}</strong>
              <span>
                {before[k] ?? 'New'} → {after[k] ?? 'Removed'}
              </span>
            </div>
          ))}
          {save.isError && <p role="alert">{save.error.message}</p>}
          {save.isSuccess && <p role="status">Saved. Use Run saved version to test it.</p>}
        </section>
      )}
    </>
  );
}
