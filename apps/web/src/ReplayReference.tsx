import { useState } from 'react';
import { Autocomplete, TextField } from '@mui/material';

const baseline = 'Baseline references';
type Schedule = { version: string; effectiveFrom: string; effectiveThrough: string };

export function ReplayReference({
  versions, lines, failed, disabled, label, replay,
}: {
  versions?: Schedule[];
  lines?: { serviceDate: string }[];
  failed: boolean;
  disabled: boolean;
  label: string;
  replay: (version?: string) => void;
}) {
  const [choice, choose] = useState<string | null>(baseline);
  const [query, search] = useState(baseline);
  const selected = versions?.find((v) => v.version === choice);
  const outside = selected && lines?.find(({ serviceDate }) =>
    serviceDate < selected.effectiveFrom || serviceDate > selected.effectiveThrough);
  const valid = choice === query && (choice === baseline || (selected && !outside && !failed));
  return (
    <div className="replay-picker">
      <Autocomplete
        size="small"
        openOnFocus
        selectOnFocus
        clearOnBlur={false}
        options={[baseline, ...(versions ?? []).map((v) => v.version)]}
        loading={!versions && !failed}
        value={choice}
        inputValue={query}
        onInputChange={(_, text, reason) => {
          if (reason === 'input') choose(null);
          if (reason !== 'reset' || text) search(text);
        }}
        onChange={(_, value) => { choose(value); search(value ?? ''); }}
        noOptionsText="No matching reference version"
        renderInput={(params) => <TextField {...params} label="Replay reference" placeholder="Search by version" />}
      />
      <button className="run-button" disabled={disabled || !valid}
        onClick={() => replay(selected?.version)}>{label}</button>
      <div role="status">
        {failed && <p>Named versions unavailable. Refresh to try again.</p>}
        {selected ? (
          <>
            Fee schedule and roster · {selected.effectiveFrom} – {selected.effectiveThrough}
            <p>{outside ? 'Service date ' + outside.serviceDate + ' is outside this schedule. Choose another version.'
              : lines?.length ? 'All submitted service dates fall within this schedule. Rates and eligibility are checked during replay.'
              : 'No submitted service dates available for comparison.'}</p>
          </>
        ) : choice === baseline ? 'Use the built-in fee schedule and eligibility roster.' : 'Select a reference version from the list.'}
      </div>
    </div>
  );
}
