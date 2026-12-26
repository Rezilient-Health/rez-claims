import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReceivedFile, type Claim, type LocalRuns } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { EdiInspector, readTest } from './EdiInspector.js';
import { money, paymentRoute, totals, trace } from './demoModel.js';
import './ediTemplates.css';

export function useReceivedFile(id: string, enabled: boolean) {
  const { read, confirm } = useWorkspaceEvidence();
  return useQuery({
    queryKey: ['received-file', id],
    enabled,
    queryFn: async ({ signal }) => {
      const res = await read('/api/intake/' + id, { signal });
      if (!res.ok) throw Error('Unavailable');
      const detail = ReceivedFile.nullable().parse(await res.json());
      await confirm(signal);
      return detail;
    },
    retry: false,
    gcTime: 0,
  });
}

type Selection = { line?: number | undefined };

function Analysis({ title, children, line, action }: Selection & {
  title: string;
  children: ReactNode;
  action?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" className="claim-button" onClick={() => setOpen(true)}>
      {action ?? (line ? 'View line ' + line + ' in 837' : 'Analyze 837')}
    </button>
    {open && <dialog ref={dialog} className="edi-evidence edi-library" aria-label={title}
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => event.stopPropagation()}
      onClose={event => {
        // React forwards the native close event to the surrounding Pipeline drawer.
        event.stopPropagation();
        setOpen(false);
        // The receipt may have reflowed behind the modal at a new viewport width.
        const button = trigger.current;
        if (button && (document.activeElement === button || document.activeElement === document.body)) {
          button.focus({ preventScroll: true });
          const rect = button.getBoundingClientRect();
          if (!button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)))
            button.scrollIntoView({ block: 'center', inline: 'nearest' });
        }
      }}>
      <div className="popup-heading">
        <strong>{title}</strong>
        <button type="button" className="claim-button" onClick={() => dialog.current?.close()}>Close analysis</button>
      </div>
      {children}
    </dialog>}
  </>;
}

function Fields({ source, segment, label, control, projection, segmentEvidence }: {
  segmentEvidence?: (segment: number) => ReactNode;
  source: ReturnType<typeof readTest>; segment: number; label: string; control?: number; projection?: true;
}) {
  return <EdiInspector evidence={{ source, segmentEvidence, sourceLabel: label, control, projection, point: { segment, tag: source.segments[segment - 1]![0]!, element: 1 } }} />;
}

type SubmittedLine = NonNullable<LocalRuns[number]['claims'][number]['submission']>['lines'][number];
type ReceiptSelection = Selection & {
  file: ReceivedFile;
  segment?: number | undefined;
  recorded?: SubmittedLine | undefined;
};

function ServiceComparison({ original, recorded }: { original: SubmittedLine; recorded: SubmittedLine }) {
  const fields = [
    ['Service date', original.serviceDate, recorded.serviceDate],
    ['Service code', original.code, recorded.code],
    ['Revenue code', original.revenueCode, recorded.revenueCode],
    ['Modifiers', original.modifiers.join(', '), recorded.modifiers.join(', ')],
    ['Units', original.units, recorded.units],
    ['Billed', money(original.billedCents), money(recorded.billedCents)],
  ];
  const changed = fields.filter(([, received, stored]) => received !== stored);
  return <section className="source-comparison" aria-label="Service comparison">
    {changed.length ? <>
      <strong role="alert">Service details differ. Verify the original with Operations.</strong>
      {changed.map(([name, received, stored]) => <div key={name}>
        <b>{name}</b>
        <span>Original · {received || 'None'}</span>
        <span>Recorded · {stored || 'None'}</span>
      </div>)}
    </> : <>
      <strong>Recorded service matches the synthetic companion</strong>
      <p>{original.serviceDate} · {original.code ?? original.revenueCode} × {original.units} · {money(original.billedCents)} billed</p>
    </>}
  </section>;
}

function Original({ file, segment, line, recorded }: ReceiptSelection) {
  try {
    const mixed = file.format === 'MIXED_837';
    const text = mixed ? file.envelope : file.format === 'JSON' ? JSON.parse(file.text).envelope : file.text;
    const source = readTest(new TextEncoder().encode(text));
    const rows = source.segments;
    const claim = mixed ? file.claims.find(c => c.segment === segment) : file.claim;
    const start = segment ?? rows.findIndex(r => r[0] === 'CLM') + 1;
    const row = rows[start - 1];
    if (!row || row[0] !== 'CLM' || !row[1] || (mixed && !claim) ||
        (!mixed && rows.filter(r => r[0] === 'CLM').length !== 1) ||
        rows.some(r => r[0] === 'ST' && r[1] !== '837') ||
        (claim && (row[1] !== claim.claimReference || row[2] !== String(claim.billedCents)))) throw Error();
    // CLM01 can repeat in a later transaction. Bind the shortcut to the
    // containing ST/SE pair, even when the viewer opened on a service line.
    let control: number | undefined;
    if (file.format === 'MIXED_837') {
      const item = file.claims.find(c => c.segment === start);
      let header = start - 2;
      while (header >= 0 && rows[header]?.[0] !== 'ST' && rows[header]?.[0] !== 'SE') header--;
      const end = rows.findIndex((r, i) => i >= start && (r[0] === 'SE' || r[0] === 'ST'));
      if (!item || rows[header]?.[0] !== 'ST' || rows[header]?.[2] !== item.transaction ||
          rows[end]?.[0] !== 'SE' || rows[end]?.[2] !== item.transaction ||
          Number(rows[end]?.[1]) !== end - header + 1) throw Error();
      control = header;
    }
    // Generated 837s have one LX per service immediately after the owning CLM.
    // A repeated line number in a neighboring claim is never a substitute.
    const services = claim?.lines ?? [];
    if (services.some((service, index) => {
      const lx = rows[service.sourceSegment - 1];
      return service.sourceSegment !== start + index + 1 || service.lineNo !== index + 1 ||
        lx?.[0] !== 'LX' || lx[1] !== String(service.lineNo);
    }) || (claim && rows[start + services.length]?.[0] === 'LX')) throw Error();
    const selected = services.find(service => service.lineNo === line);
    if (line !== undefined && !selected) throw Error();
    return <>
      {file.format !== 'MIXED_837' && file.recordedClaimDiffers &&
        <p role="alert">The stored claim differs from the verified input. Review the original in File intake.</p>}
      <p>CLM02 is in cents in this test file. Patient and service details are stored separately.
        {mixed && ' All claims in this receipt are visible below.'}</p>
      <Fields source={source} control={control} segment={selected?.sourceSegment ?? start}
        segmentEvidence={segmentNumber => {
          // Line numbers repeat. Only the verified segment in this claim owns its companion data.
          const active = services.find(service => service.sourceSegment === segmentNumber);
          if (!active) return null;
          return <>
            <p><strong>Claim {row[1]} · Line {active.lineNo}</strong><br />
              LX01 identifies the line. The companion record supplies the service code, date, units and charge.</p>
            {active === selected && recorded && <ServiceComparison original={active} recorded={recorded} />}
          </>;
        }}
        label={file.format === '837' ? 'Verified synthetic 837' : 'Verified synthetic receipt · Embedded 837'} />
    </>;
  } catch {
    return <p role="alert">Cannot match a readable 837 to this claim. Check the original receipt in File intake.</p>;
  }
}

export function FileAnalysis(props: ReceiptSelection) {
  return <Analysis title="Received 837" line={props.line}><Original {...props} /></Analysis>;
}

type Link = { receipt: string; claimId: string; reference: string; recorded?: SubmittedLine };
function LinkedFile({ receipt, claimId, reference, recorded }: Link) {
  const query = useReceivedFile(receipt, true);
  const file = query.data;
  if (query.isPending || query.isFetching) return <p role="status">Checking receipt…</p>;
  if (query.isError || !file || file.format === 'MIXED_837' ||
      file.claimId !== claimId || file.claim?.claimReference !== reference)
    return <p role="alert">Could not verify this claim’s receipt. Analysis is unavailable.</p>;
  return <Original file={file} line={recorded?.lineNo} recorded={recorded} />;
}

export function ClaimAnalysis(props: Link) {
  return <Analysis title="Received 837" line={props.recorded?.lineNo}><LinkedFile {...props} /></Analysis>;
}

// Illustrative projections only. Unknown codes, bank details, benefit rules and
// patient responsibility stay blank. Never pass these fragments to transport.
const decimal = (cents: number) => (cents / 100).toFixed(2);
const demoFields = (segments: string[][]) => ({
  segments, element: '*', component: ':', repetition: '^', terminator: '~',
});

export function DemoAnalysis({ claim, line }: Selection & { claim: Claim }) {
  const cents = claim.lines.reduce((sum, l) => sum + l.billed, 0);
  const professional = claim.type === 'Professional';
  const [first, last] = claim.patient.name.split(' ');
  const segments = [
    ['ST', '837'],
    ['NM1', '77', '2', claim.facility],
    ['NM1', 'PR', '2', '', '', '', '', '', 'PI', claim.submittedPayerId],
    ['NM1', 'QC', '1', last!, first!, '', '', '', 'MI', claim.member],
    ['CLM', claim.id, decimal(cents)],
    ...claim.lines.flatMap((l, i) => [
      ['LX', String(i + 1)],
      professional ? ['SV1', '', decimal(l.billed)] : ['SV2', '', '', decimal(l.billed)],
      ['DTP', '472', 'D8', claim.serviceDate.replaceAll('-', '')],
    ]),
  ];
  const segment = segments.findIndex(r => line === undefined
    ? r[0] === 'CLM' : r[0] === 'LX' && r[1] === String(line)) + 1;
  if (!segment) return null;
  return <Analysis title="Demo 837" line={line}>
    <p>No original file was received. These Demo fields omit unknown codes and subscriber relationships.</p>
    <Fields projection segment={segment} label={'Demo · ' + (professional ? '837P' : '837I') + ' · ' + claim.id}
      source={demoFields(segments)} />
  </Analysis>;
}

export function DemoRemittanceAnalysis({ claim, run }: { claim: Claim; run: number }) {
  const route = paymentRoute(claim, run);
  const amount = totals(claim);
  const recorded = claim.history.some(event => event.payout?.run === run);
  if (!route || route.run !== run || route.trace !== trace(claim, run) || route.amount !== amount.allowed ||
    !claim.lines.length || claim.pricedLines.length !== claim.lines.length ||
    claim.pricedLines.some((l, i) => l.billed !== claim.lines[i]?.billed ||
      l.billed !== l.allowed + l.adjustment))
    return <p role="alert">Verify the run, payee and service amounts before inspecting this 835.</p>;
  const segments = [
    ['ST', '835'],
    ['BPR', '', decimal(route.amount)],
    ['TRN', '1', route.trace],
    ['N1', 'PE', route.payee],
    ['CLP', claim.id, '', decimal(amount.billed), decimal(route.amount)],
    ...claim.pricedLines.flatMap(l => [
      ['SVC', '', decimal(l.billed), decimal(l.allowed)],
      ...(l.adjustment ? [['CAS', '', '', decimal(l.adjustment)]] : []),
      ['DTM', '472', claim.serviceDate.replaceAll('-', '')],
    ]),
  ];
  return <Analysis title="Demo 835" action="Analyze 835">
    <p>Demo payment advice for run {run}. Unknown codes and bank details are omitted.</p>
    {!recorded && <p>This earlier run uses the sample payee mapping. No payee snapshot was saved.</p>}
    <Fields projection segment={segments.findIndex(r => r[0] === 'CLP') + 1}
      label={'Demo · 835 · ' + claim.id} source={demoFields(segments)} />
  </Analysis>;
}
