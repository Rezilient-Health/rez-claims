import { useState } from 'react';
import { type ScheduleReview, type ScheduleRow } from '@rez-claims/contracts';
import {
  checkExpected,
  simulateSchedule,
  type SampleLine,
} from '@rez-claims/domain/schedule-preview';
import { money } from './demoModel.js';

const blank: SampleLine = {
  section: 'Professional',
  code: '',
  modifier: '',
  setting: 'Non-facility',
  row: 0,
  units: '1',
  billed: '300.00',
};
function fromRow(row?: ScheduleRow): SampleLine {
  if (!row || row.section === 'Notes') return blank;
  return {
    ...blank,
    section: row.section,
    code: row.fields[0] ?? '',
    modifier: row.section === 'Professional' ? (row.fields[1] ?? '') : '',
    row: row.row,
  };
}
export function ScheduleSimulator({
  report,
  selected,
}: {
  report: ScheduleReview;
  selected?: ScheduleRow;
}) {
  const [sample, set] = useState(() => fromRow(selected));
  const [expected, expect] = useState('');
  const patch = (changes: Partial<SampleLine>) => set({ ...sample, ...changes });
  const result = simulateSchedule(report.rows, sample);
  const professional = sample.section === 'Professional';
  const byCode = professional || sample.section === 'ASP';
  const ref = report.sources[byCode ? 0 : 1]!;
  return (
    <section className="schedule-simulator" aria-label="Private rate simulator">
      <h3>Test a proposed rate</h3>
      <p>
        Use fictional charges only. This checks a single source row without applying effective
        dates, benefits or payment rules.
      </p>
      <div className="op-fields">
        <label>
          Schedule section
          <select
            value={sample.section}
            onChange={(e) => {
              expect('');
              set({ ...blank, section: e.target.value as SampleLine['section'] });
            }}
          >
            <option>Professional</option>
            <option>ASP</option>
            <option value="OP">Outpatient</option>
            <option value="IP">Inpatient</option>
          </select>
        </label>
        {byCode ? (
          <label>
            Procedure code
            <input
              autoComplete="off"
              value={sample.code}
              placeholder="Five characters"
              maxLength={5}
              onChange={(e) => patch({ code: e.target.value.toUpperCase() })}
            />
          </label>
        ) : (
          <label>
            Facility service
            <select value={sample.row} onChange={(e) => patch({ row: Number(e.target.value) })}>
              <option value={0}>Select a row</option>
              {report.rows
                .filter((row) => row.section === sample.section)
                .map((row) => (
                  <option key={row.row} value={row.row}>
                    {row.row} · {row.fields[2]}
                  </option>
                ))}
            </select>
          </label>
        )}
        {professional && (
          <>
            <label>
              Procedure modifier
              <input
                autoComplete="off"
                placeholder="Optional"
                maxLength={2}
                value={sample.modifier}
                onChange={(e) => patch({ modifier: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Rate column
              <select
                value={sample.setting}
                onChange={(e) => patch({ setting: e.target.value as SampleLine['setting'] })}
              >
                <option>Non-facility</option>
                <option>Facility</option>
              </select>
            </label>
          </>
        )}
        <label>
          Sample units
          <input
            autoComplete="off"
            inputMode="numeric"
            value={sample.units}
            maxLength={6}
            onChange={(e) => patch({ units: e.target.value })}
          />
        </label>
        <label>
          Sample charges ($)
          <input
            autoComplete="off"
            inputMode="decimal"
            value={sample.billed}
            maxLength={15}
            onChange={(e) => patch({ billed: e.target.value })}
          />
        </label>
      </div>
      <div className="op-fields">
        <label>
          Expected allowance ($) · optional
          <input
            value={expected}
            inputMode="decimal"
            autoComplete="off"
            maxLength={15}
            onChange={(e) => expect(e.target.value)}
          />
        </label>
      </div>
      <div aria-live="polite" className="schedule-outcome">
        {expected && (
          <p>
            <strong>Independent check</strong> · {checkExpected(expected, result)}
          </p>
        )}
        {result.kind === 'review' ? (
          <p>
            <strong>Review required</strong> · {result.reason}
          </p>
        ) : (
          <>
            <p>
              <strong>Illustrative allowance</strong> ·{' '}
              {professional ? sample.setting : result.method} · {result.rate} × {sample.units} ·
              Billed {money(result.billedCents)}
            </p>
            {professional ? (
              <div className="op-grid">
                <div>
                  Round each unit first <b>{money(result.perUnitCents)}</b>
                </div>
                <div>
                  Round the line total <b>{money(result.perLineCents)}</b>
                </div>
              </div>
            ) : (
              <p>
                One {result.method === 'Per Visit' ? 'visit' : 'case'} ·{' '}
                {money(result.perLineCents)}
              </p>
            )}
            <small>Half-up examples only. No payable amount is set.</small>
            {result.warnings.map((w) => (
              <p className="schedule-warning" key={w}>
                {w}
              </p>
            ))}
          </>
        )}
        <small>
          Workbook {ref.slice(0, 12)} · {result.sources.length} source rows
        </small>
        {result.sources.slice(0, 6).map((r, i) => (
          <p key={i}>
            {r.sheet} · Row {r.row} · {r.fields[byCode ? (professional ? 2 : 1) : 2]}{' '}
            {professional && ' · ' + (r.fields[1] || 'No modifier')}
          </p>
        ))}
      </div>
    </section>
  );
}
