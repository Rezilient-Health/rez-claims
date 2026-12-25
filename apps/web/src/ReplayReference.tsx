import { ReferenceDraft, type LocalRuns, type Reference } from '@rez-claims/contracts';
import { compareWrittenRate, previewZeroRate } from '@rez-claims/domain/schedule-preview';
import { money } from './demoModel.js';
import { useMemo, useState } from 'react';
import { Autocomplete, TextField } from '@mui/material';

const baseline = 'Baseline references';


export function ReplayReference({
  versions, lines, failed, disabled, label, replay, correction,
}: {
  versions?: Reference[];
  correction?: { claim: LocalRuns[number]['claims'][number]; current: string | null } | undefined;
  lines?: { serviceDate: string }[];
  failed: boolean;
  disabled: boolean;
  label: string;
  replay: (version?: string) => void;
}) {
  const initial = correction ? '' : baseline;
  const [choice, choose] = useState<string | null>(initial || null);
  const [query, search] = useState(initial);
  const eligible = useMemo(() => (versions ?? []).filter(v =>
    v.version !== correction?.current && ReferenceDraft.safeParse(v).success
  ), [versions, correction?.current]);
  const selected = eligible.find(v => v.version === choice);
  const outside = selected && lines?.find(({ serviceDate }) =>
    serviceDate < selected.effectiveFrom || serviceDate > selected.effectiveThrough);
  const preview = correction && selected && !outside && !failed
    ? previewZeroRate(correction.claim, selected) : undefined;
  const record = correction?.claim.updates.at(-1)?.support_record;
  const dispute = record?.step === 'RATE_DISPUTE' ? record : undefined;
  const amount = dispute?.reply?.balances?.allowed;
  const discrepancy = dispute && selected && (amount && dispute.pricing
    ? compareWrittenRate(selected, dispute.serviceDate, dispute.pricing.code, amount)
    : 'Reload the written allowance before comparing schedules.');
  const valid = !discrepancy && (!correction || (preview && !preview.holds.size && preview.total !== null && preview.total > 0)) && choice === query && (choice === baseline || (selected && !outside && !failed));
  return (
    <div className="replay-picker">
      <Autocomplete
        size="small"
        openOnFocus
        selectOnFocus
        clearOnBlur={false}
        options={[...(correction ? [] : [baseline]), ...eligible.map(v => v.version)]}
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
        {correction && !selected && <p>Choose a different schedule to compare against the recorded $0.00. If none applies, keep the hold and request a corrected entry from Pricing.</p>}
        {dispute && amount && <p>Written allowance · {money(amount)} · {dispute.reply?.source}</p>}

        {preview && <>
          {preview.lines.map((line, i) => <p key={i}>
            {line.code} · {line.entryId ?? 'No unique entry'} · {line.paid === null ? 'Unpriced' : money(line.paid)}
          </p>)}
          <strong>{discrepancy || (valid ? 'Preview only. Replay verifies eligibility and pricing.' :
            'This schedule does not clear the pricing hold.')}</strong>
        </>}
        {failed && <p>Named versions unavailable. Refresh to try again.</p>}
        {selected ? (
          <>
            <small>Fee schedule · {selected.effectiveFrom} – {selected.effectiveThrough}</small>
            {(!preview || !correction) && <p>{outside ? 'Service date ' + outside.serviceDate + ' is outside this schedule. Choose another version.'
              : lines?.length ? 'All submitted service dates fall within this schedule. Rates and eligibility are checked during replay.'
              : 'No submitted service dates available for comparison.'}</p>}
          </>
        ) : choice === baseline ? 'Use the built-in fee schedule and eligibility roster.' : 'Select a reference version from the list.'}
      </div>
    </div>
  );
}
