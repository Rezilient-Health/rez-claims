import samples from './wakemed837.json';
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { EdiProfile } from '@rez-claims/contracts';
import { claimServices, generatedPair, reviewEnvelope, segmentLinks, tokenize, type ExamplePosition } from '@rez-claims/x12/examples';
import { explain, fieldUsage, segmentName, position } from './ediFields.js';

const formats = ['837P','837I','835'] as const;
type Format = typeof formats[number];
function example(format: Format) {
  const pair = generatedPair(format === '837P' ? '837P' : '837I');
  return tokenize(new TextEncoder().encode(format === '835' ? pair.remit : pair.claim));
}

export function readTest(bytes: Uint8Array) {
  const file = tokenize(bytes);
  const rows = file.segments;
  if (rows.length > 3000 || rows[0]?.[15] !== 'T' || rows.filter(s => s[0] === 'ISA').length !== 1 ||
      rows.some(r => r.length > 100 || r.some(v => v.length > 512))) throw Error();
  const tx = rows.filter(r => r[0] === 'ST');
  if (!tx.length || tx.some(r => !['837','835'].includes(r[1]!) || r[1] !== tx[0]?.[1])) throw Error();
  // Omit authorization, security and bank details even for test files.
  for (const r of rows) {
    const mask = r[0] === 'ISA' ? [2,4] : r[0] === 'BPR' ? [7,9,10,11,13,15] : [];
    for (const n of mask) if (r[n]?.trim()) r[n] = '[hidden]';
  }
  return file;
}

// One tab stop for each representation. The raw segment never includes absent fields.
function moveField(event: KeyboardEvent<HTMLDivElement>, previous: string, next: string) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
  const index = buttons.findIndex(button => button === event.target);
  if (index < 0) return;
  const last = buttons.length - 1;
  const target = event.key === 'Home' ? 0 : event.key === 'End' ? last :
    event.key === previous ? Math.max(0, index - 1) :
    event.key === next ? Math.min(last, index + 1) : undefined;
  if (target === undefined) return;
  event.preventDefault();
  const button = buttons[target]!;
  button.focus({ preventScroll: true });
  button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  button.click();
}

export function EdiInspector({ profile, identify, evidence }: {
  profile?: EdiProfile;
  identify?: () => void;
  evidence?: {
    source: ReturnType<typeof tokenize>;
    point: Pick<ExamplePosition, 'segment' | 'element' | 'tag'> & { format?: string };
    sourceLabel?: string;
    segmentEvidence?: (segment: number) => ReactNode;
    control?: number;
    projection?: true;
  };
}) {
  const [format, select] = useState<Format>(profile?.professional ? '837P' : profile?.institutional ? '837I' : '835');
  const [sample,setSample]=useState<typeof samples[number]>();
  const [file, setFile] = useState<ReturnType<typeof tokenize>>();
  const [readState, setReadState] = useState<'ready' | 'reading' | 'invalid'>('ready');
  const [query, search] = useState('');
  const [index, jump] = useState(evidence ? evidence.point.segment - 1 : 0);
  const [field, inspect] = useState(evidence?.point.element ?? 6);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = list.current;
    const current = panel?.querySelector('button[aria-pressed=true]');
    if (!panel || !current) return;
    const bounds = panel.getBoundingClientRect();
    const rect = current.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom)
      panel.scrollTop += rect.top - bounds.top - (bounds.height - rect.height) / 2;
  }, [index, query]);
  const slots = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(false);
  function focusField() {
    const target = slots.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]') ??
      slots.current?.parentElement?.querySelector<HTMLButtonElement>('.x12-fields button[aria-pressed=true]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    focusField();
  }, [index, field, query]);
  function navigate(segment: number, element: number, clear = true) {
    if (segment === index && element === field && !(clear && query)) {
      focusField();
      return;
    }
    pendingFocus.current = true;
    jump(segment);
    inspect(element);
    if (clear) search('');
  }
  const id = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const { segments, element, component, repetition, terminator } = evidence?.source ?? file ?? example(format);
  const outbound = segments.find(s => s[0] === 'ST')?.[1] === '835';
  const projection = evidence?.projection;
  const envelope = projection ? undefined : reviewEnvelope(segments, index);
  const context = envelope ?? segmentLinks(segments, index, outbound);
  const services = context.claim === undefined ? [] : claimServices(segments, context.claim, outbound);
  // Include omitted trailing positions only in the field index. Never pad
  // or rewrite the received segment, its separators or the raw file view.
  function positions(r: string[]) {
    const fields = r.slice(1).map((_, i) => i + 1);
    if (!projection) {
      for (const n of fieldUsage(r, 0, outbound).missing) if (n >= r.length) fields.push(n);
    }
    return fields;
  }
  const row = segments[index]!;
  const fields = positions(row);
  const rawStop = field > 0 && field < row.length ? field : 1;
  const fieldStop = fields.includes(field) ? field : fields[0];
  const value = row[field] ?? '';
  const detail = explain(row,field,outbound,profile);
  const { usage, missing } = fieldUsage(row, field, outbound);
  const observed = detail.id === 'ISA06' || detail.id === 'ISA08' ? value.trimEnd() : value;
  function label(r: string[]) {
    const role = ['NM1','N1','REF'].includes(r[0]) && explain(r,1,outbound,profile).decoded;
    return role || segmentName(r[0]);
  }
  const needle = query.trim().toLowerCase();
  const matches = segments.flatMap((r,i) => {
    if (!needle || r[0].toLowerCase() === needle) return [{ i, at: 1 }];
    // A reference can itself contain a field name. Prefer the actual position
    // in this segment, even when that position is an omitted required field.
    const slots = positions(r);
    const exact = slots.find(n => position(r[0], n).toLowerCase() === needle);
    const at = exact ?? (label(r).toLowerCase().includes(needle) || r[0].toLowerCase().includes(needle)
      ? 1 : slots.find(n => r[n]?.toLowerCase().includes(needle) ||
        (position(r[0],n) + ' ' + explain(r,n,outbound,profile).title).toLowerCase().includes(needle)));
    return at === undefined ? [] : [{ i, at }];
  });
  const selectedMatch = matches.findIndex(m => m.i === index && m.at === field);
  function stepMatch(reverse: boolean) {
    const start = selectedMatch < 0 ? (reverse ? matches.length - 1 : 0)
      : (selectedMatch + (reverse ? -1 : 1) + matches.length) % matches.length;
    const match = matches[start];
    if (match) {
      jump(match.i);
      inspect(match.at);
    }
  }
  const [cursor, setCursor] = useState<number>();
  const tabStop = matches.find(match => match.i === (cursor ?? index))?.i ?? matches[0]?.i;
  function reset() {
    id.current++;
    pendingFocus.current = false;
    setCursor(undefined);
    jump(0);
    inspect(6);
    search('');
    setReadState('ready');
    setFile(undefined);
    setSample(undefined);
  }
  async function open(input: HTMLInputElement) {
    const f = input.files?.[0];
    if (!f) return;
    input.value = '';
    reset();
    const token = id.current;
    setReadState('reading');
    try {
      if (f.size > 524288) throw Error();
      const parsed = readTest(new Uint8Array(await f.arrayBuffer()));
      if (id.current === token) {
        setFile(parsed);
        setReadState('ready');
      }
    } catch {
      if (id.current === token) setReadState('invalid');
    }
  }
  const composite = value.includes(component) && detail.id !== 'ISA16';
  const controls = !evidence && <><div className="edi-tabs">
      {formats.map(f => <button key={f} className="claim-button" aria-pressed={readState === 'ready' && !file && f === format}
        onClick={() => { reset(); select(f); }}>{f}</button>)}
      <button className="claim-button" onClick={() => picker.current?.click()}>Open test file</button>
      <input hidden ref={picker} type="file" accept=".edi,.x12,.txt,.837,.835" onChange={e => void open(e.target)} />
      {file && <button className="claim-button" onClick={reset}>Clear file</button>}
    </div>
    <div className="wm-test-picker">
      <label>WakeMed test claims
        <select value={sample?.name ?? ''} onChange={e=>{
          const next=samples.find(s=>s.name===e.target.value);
          reset();
          if(next){
            setSample(next);
            setFile(readTest(new TextEncoder().encode(next.text)));
            jump(next.text.split('~').findIndex(s=>s.startsWith('CLM*')));
            inspect(1);
          }
        }}>
          <option value="">Choose a synthetic 837</option>
          {samples.map(s=><option key={s.name} value={s.name}>{s.form} · {s.title}</option>)}
        </select>
      </label>
      {sample && <>
        <div><strong>{sample.groupName} · {sample.group} · {sample.reference}</strong><p>{sample.check}</p></div>
        <a className="claim-button" download={sample.name+'.837'} href={'data:text/plain;charset=utf-8,'+encodeURIComponent(sample.text)}>Download 837</a>
      </>}
    </div></>;
  if (!evidence && readState !== 'ready') {
    return <section className="x12-viewer" aria-label="X12 field explorer">
      {controls}
      {readState === 'reading'
        ? <p role="status">Reading the test file locally…</p>
        : <p role="alert">Unable to inspect this file. Choose one synthetic 837 or 835 test interchange up to 512 KB and 3,000 segments, or select an example above.</p>}
    </section>;
  }
  return <section className="x12-viewer" aria-label="X12 field explorer">
    {controls}
    {evidence?.segmentEvidence?.(index + 1)}
    <p>{evidence?.sourceLabel ?? <>{evidence ? evidence.point.format + ' · Generated evidence' : file ? 'Local test file' : 'Abbreviated ' + format + ' example'} · {outbound ? 'Rezilient → ' + (profile?.partner || 'partner') : (profile?.partner || 'Partner') + ' → Rezilient'}</>} · {segments.length} segments</p>
    {!envelope ? <p>Demo fields only · Envelope checks apply to complete test files.</p> : envelope.message
      ? <p role="alert">Envelope needs review · {envelope.message}</p>
      : <p>Envelope counts and controls match · {envelope.transactions} {envelope.transactions === 1 ? 'transaction' : 'transactions'}</p>}
    {evidence ? <div className="x12-shortcuts">
      {evidence.control !== undefined && <button type="button" className="claim-button"
        disabled={!query && index === evidence.control && field === 2}
        onClick={() => { navigate(evidence.control!, 2); }}>
        Transaction {segments[evidence.control]?.[2]} · ST02
      </button>}
      <button type="button" className="claim-button"
      disabled={!query && index === evidence.point.segment - 1 && field === evidence.point.element}
      onClick={() => {
      navigate(evidence.point.segment - 1, evidence.point.element);
    }}>Return to {position(evidence.point.tag,evidence.point.element)}</button></div> : <p>Synthetic data only. Files stay in this browser view. Select a segment, then a field to translate it. Empty positions are shown as ∅.</p>}
    <div className="x12-layout">
      <div>
        <label>Find a segment or field
          <input type="search" placeholder="ISA06, payer, CLM…" autoComplete="off" value={query} onChange={e => search(e.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || !needle || event.nativeEvent.isComposing) return;
              event.preventDefault();
              stepMatch(event.shiftKey);
            }} />
        </label>
        <div ref={list} className="x12-list" aria-label="Segments" role="toolbar" aria-orientation="vertical"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setCursor(undefined);
          }}>
          {!matches.length && <p>No matching segments</p>}
          {matches.map(({i,at}, offset) => {
            const r = segments[i]!;
            return <button type="button" key={i} aria-pressed={index === i}
              tabIndex={i === tabStop ? 0 : -1}
              onFocus={() => setCursor(i)}
              onKeyDown={event => {
                if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                const last = matches.length - 1;
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? last :
                  event.key === 'ArrowDown' ? Math.min(last, offset + 1) :
                  event.key === 'ArrowUp' ? Math.max(0, offset - 1) : undefined;
                if (next === undefined) return;
                event.preventDefault();
                const target = list.current?.children[next] as HTMLButtonElement | undefined;
                target?.focus();
              }}
              onClick={event => {
                if (event.detail === 0) navigate(i, at, false);
                else { jump(i); inspect(at); }
              }}>
              <span>{i+1}</span><strong>{r[0]}</strong><span>{label(r)}</span>
              <code>{r.join(element).slice(0,65)}</code>
            </button>;
          })}
        </div>
        {needle && matches.length > 0 && <div className="x12-results" role="group" aria-label="Search results">
          <span aria-live="polite">{selectedMatch < 0 ? matches.length === 1 ? '1 matching segment' : matches.length + ' matching segments' :
            'Match ' + (selectedMatch + 1) + ' of ' + matches.length}</span>
          {matches.length > 1 && <button type="button" onClick={() => stepMatch(true)}>Previous</button>}
          <button type="button" disabled={matches.length === 1 && selectedMatch === 0} onClick={() => stepMatch(false)}>{matches.length === 1 ? 'Show match' : 'Next'}</button>
        </div>}
      </div>
      <div className="x12-inspect" key={index}>
        <strong>{index+1} · {row[0]} · {segmentName(row[0])}</strong>
        {context.transaction !== undefined && <div role="group" className="x12-context" aria-label="Selected segment context">
          {([['Transaction', context.transaction], ['Claim', context.claim], ['Service', context.service]] as const)
            .map(([name, at]) => at === undefined ? null : <button type="button" key={name}
              disabled={at === index && !query} onClick={() => { navigate(at, at === context.transaction && !projection ? 2 : 1); }}>
              {name} · {segments[at]![0]} {at + 1}
            </button>)}
        </div>}
        {services.length > 0 && <label className="x12-services">
          <span>Claim services</span>
          <select value="" onChange={event => {
            const target = services[Number(event.currentTarget.value)];
            if (event.currentTarget.value && target) navigate(target.segment, target.field);
          }}>
            <option value="" disabled>Jump to service ({services.length})</option>
            {services.map(({segment, field}, n) => {
              const service = segments[segment]!;
              const code = service[field]?.split(component)[1] || service[field];
              return <option key={segment} value={n}>
                {n + 1} · {service[0] === 'LX' ? 'Line ' : ''}{code || 'Missing value'} · {position(service[0], field)} · Segment {segment + 1}
              </option>;
            })}
          </select>
        </label>}
        <div className="x12-slots" ref={slots} role="toolbar" aria-label="Segment values"
          onKeyDown={event => moveField(event, 'ArrowLeft', 'ArrowRight')}>
          <b>{row[0]}</b>
          {row.slice(1).map((v,k) => <span key={k}>{element}<button
            type="button" tabIndex={rawStop === k+1 ? 0 : -1}
            aria-label={position(row[0],k+1) + ' ' + (v.trim() || 'Empty')} aria-pressed={field === k+1}
            onClick={() => inspect(k+1)}>{v.trim() || '∅'}</button></span>)}
          <b>{terminator}</b>
        </div>
        <div className="x12-detail" aria-live="polite">
          <strong>{detail.id} · {detail.title}</strong>
          <p>{field >= row.length ? 'Not present in this segment' : value.trim() || (value ? 'Blank padding' : 'Empty position')}{detail.decoded && ' · ' + detail.decoded}</p>
          {!projection && <small>{usage}</small>}
          {!projection && !!missing.length && <b className="x12-missing">Missing from this segment · {missing.map(n => position(row[0], n)).join(', ')}</b>}
          {detail.hint && <p>{detail.hint}</p>}
          {composite && value.split(component).map((v,i) =>
            <p key={i}>{detail.id}-{i+1} · {['SV101','SV202','SVC01'].includes(detail.id)
              ? (i === 0 ? 'Qualifier' : i === 1 ? 'Procedure' : i <= 5 ? 'Modifier' : 'Description') : 'Component'} · {v || 'Empty'}</p>)}
          {detail.key && <>
            <p>{detail.binding} · Template value · {detail.expected || 'Not configured'}</p>
            {detail.expected && <b className={observed === detail.expected ? '' : 'x12-missing'}>
              {observed === detail.expected ? 'Matches draft identifier' : 'Differs from draft identifier'}
            </b>}
            {identify && <button className="claim-button" onClick={identify}>View identifiers</button>}
          </>}
        </div>
        <div className="x12-fields" role="toolbar" aria-label="Field descriptions" aria-orientation="vertical"
          onKeyDown={event => moveField(event, 'ArrowUp', 'ArrowDown')}>
          {fields.map(n => <button key={n} type="button" tabIndex={fieldStop === n ? 0 : -1} aria-pressed={field === n}
            onClick={() => inspect(n)}><b>{position(row[0],n)}</b>
            <span>{explain(row,n,outbound,profile).title}</span><code>{n >= row.length ? 'Not present' : row[n].trim() || '∅'}</code></button>)}
        </div>
      </div>
    </div>
    <p>Element {element} · Component {component} · Repetition {repetition} · Segment end {terminator}</p>
    <details className="edi-result"><summary>View all segments</summary>
      <pre>{segments.map(r => r.join(element) + terminator).join('\n')}</pre>
    </details>
  </section>;
}
