import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReceivedFile, type Claim, type LocalRuns } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { EdiInspector, readTest } from './EdiInspector.js';
import { money } from './demoModel.js';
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

function Analysis({ title, children, line }: Selection & { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return <>
    <button type="button" className="claim-button" onClick={() => setOpen(true)}>
      {line ? 'View line ' + line + ' in 837' : 'Analyze 837'}
    </button>
    {open && <dialog ref={dialog} className="edi-evidence edi-library" aria-label={title}
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => event.stopPropagation()}
      onClose={event => {
        // React forwards the native close event to the surrounding Pipeline drawer.
        event.stopPropagation();
        setOpen(false);
      }}>
      <div className="edi-summary">
        <strong>{title}</strong>
        <button type="button" className="claim-button" onClick={() => dialog.current?.close()}>Close analysis</button>
      </div>
      {children}
    </dialog>}
  </>;
}

function Fields({ source, segment, label }: {
  source: ReturnType<typeof readTest>; segment: number; label: string;
}) {
  return <EdiInspector evidence={{ source, sourceLabel: label, point: { segment, tag: source.segments[segment - 1]![0]!, element: 1 } }} />;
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
      {selected && <p><strong>Claim {row[1]} · Line {selected.lineNo}</strong><br />
        LX01 identifies the line. The companion record supplies the service code, date, units and charge.</p>}
      {selected && recorded && <ServiceComparison original={selected} recorded={recorded} />}
      <p>CLM02 is in cents in this test file. Patient and service details are stored separately.
        {mixed && ' All claims in this receipt are visible below.'}</p>
      <Fields source={source} segment={selected?.sourceSegment ?? start}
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

export function DemoAnalysis({ claim, line }: Selection & { claim: Claim }) {
  const cents = claim.lines.reduce((sum, line) => sum + line.billed, 0);
  const segments = [
    ['CLM', claim.id, (cents / 100).toFixed(2)],
    ...claim.lines.flatMap((_, i) => [
      ['LX', String(i + 1)],
      ['DTP', '472', 'D8', claim.serviceDate.replaceAll('-', '')],
    ]),
  ];
  const segment = line === undefined ? 1 : segments.findIndex(r => r[0] === 'LX' && r[1] === String(line)) + 1;
  if (!segment) return null;
  return <Analysis title="Demo 837" line={line}>
    <p>These fields illustrate the walkthrough. No original file was received.</p>
    <Fields segment={segment} label={'Demo · ' + claim.id}
      source={{ segments, element: '*', component: ':', repetition: '^', terminator: '~' }} />
  </Analysis>;
}
