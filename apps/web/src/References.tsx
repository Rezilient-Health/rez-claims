import { immediateCommand, useWorkspaceEvidence, useWorkspaceSubmit, saveDirectoryChange } from './commandAccess.js';
import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Reference, ReferenceDraft, referenceRows, referenceTemplate } from '@rez-claims/contracts';
const base = Reference.parse(referenceTemplate);
const pretty = (r: Reference) => JSON.stringify(r, null, 2);
const key = ['local-references'];
export function References({ value, choose }: { value: string; choose: (value: string) => void }) {
  const submitAction = useWorkspaceSubmit();
  const client = useQueryClient();
  const [text, set] = useState(pretty(base));
  const [compare, setCompare] = useState('');
  const { read: readEvidence } = useWorkspaceEvidence();
  const versions = useQuery({
    queryKey: key,
    queryFn: async () => {
      const r = await readEvidence('/api/local-references');
      if (!r.ok) throw Error();
      return Reference.array().parse(await r.json());
    },
  });
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (input: Reference) => {
      const r = await saveDirectoryChange(submitAction, 'local-references', input);
      if (!r.ok)
        throw Error(
          r.status === 409 ? 'Use a new version for changed data.' : 'Unable to save the draft.',
        );
    },
    onSuccess: async (_, input) => {
      await client.invalidateQueries({ queryKey: key });
      choose(input.version);
    },
  });
  const catalog = versions.data ?? [];
  const baseline = catalog.find((r) => r.version === compare) ?? base;
  const before = referenceRows(baseline);
  let parsed;
  try {
    parsed = ReferenceDraft.safeParse(JSON.parse(text));
  } catch {
    parsed = null;
  }
  const candidate = parsed?.data;
  const after = candidate ? referenceRows(candidate) : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changes = keys.filter((k) => before[k] !== after[k]);
  const runOptions = useMemo(() => versions.data?.map(r => {
    const blocked = !ReferenceDraft.safeParse(r).success;
    return (
      <option key={r.version} value={r.version} disabled={blocked}>
        {r.version}{blocked && ' · Compare only'}
      </option>
    );
  }), [versions.data]);
  function update(raw: string) {
    save.reset();
    set(raw);
  }
  return (
    <details className="panel lab rate-comparison">
      <summary>Reference data · {value || 'Built-in fixtures'}</summary>
      <p>
        Preview synthetic fee schedules in cents and dated roster CSVs together. Saving a version
        selects it for the next local run. Existing runs and S3 fixtures stay unchanged.
      </p>
      <div className="run-controls">
        <label>
          New local run
          <select value={value} onChange={(e) => choose(e.target.value)}>
            <option value="">Built-in fixtures</option>
            {runOptions}
          </select>
        </label>
        <label>
          Compare against
          <select value={compare} onChange={(e) => setCompare(e.target.value)}>
            <option value="">Built-in fixtures</option>
            {catalog.map(r => <option key={r.version}>{r.version}</option>)}
          </select>
        </label>
        <button className="link" onClick={() => update(pretty(baseline))}>
          Load comparison version
        </button>
        <a
          className="link"
          download="synthetic-reference.json"
          href={'data:application/json;charset=utf-8,' + encodeURIComponent(pretty(baseline))}
        >
          Download template
        </a>
      </div>
      {versions.isError && <p role="alert">Unable to load saved versions.</p>}
      <label>
        Import synthetic JSON only · 128 KiB maximum
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) update(file.size > 131072 ? '' : await file.text());
          }}
        />
      </label>
      <label>
        Draft JSON
        <textarea
          spellCheck={false}
          value={text}
          onChange={(e) => update(e.target.value)}
          rows={10}
        />
      </label>
      {candidate ? (
        <>
          <p>
            {candidate.version} · {candidate.entries.length} rates · {changes.length}{' '}
            {changes.length === 1 ? 'change' : 'changes'}
          </p>
          <div className="table-window">
            <table>
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Before</th>
                  <th>Draft</th>
                </tr>
              </thead>
              <tbody>
                {[...changes, ...keys.filter((k) => before[k] === after[k])].map((k) => (
                  <tr key={k} className={before[k] !== after[k] ? 'different' : ''}>
                    <th>{k}</th>
                    <td data-field="Before">{before[k] ?? 'Added'}</td>
                    <td data-field="Draft">{after[k] ?? 'Removed'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            className="run-button"
            disabled={save.isPending}
            onClick={() => save.mutate(candidate)}
          >
            Save synthetic version
          </button>
        </>
      ) : (
        <p role="alert">
          {parsed?.error?.issues[0]?.message ?? 'Check JSON format and file size.'}
        </p>
      )}
      {save.isError && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <p role="status">Version saved and selected.</p>}
    </details>
  );
}
