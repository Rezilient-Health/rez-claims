import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReceivedFile, type Claim } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { EdiInspector, readTest } from './EdiInspector.js';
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

function Analysis({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return <>
    <button type="button" className="claim-button" onClick={() => setOpen(true)}>Analyze 837</button>
    {open && <dialog ref={dialog} className="edi-evidence edi-library" aria-label={title}
      onKeyDown={event => event.stopPropagation()} onClose={() => setOpen(false)}>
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
  return <EdiInspector evidence={{ source, sourceLabel: label, point: { segment, tag: 'CLM', element: 1 } }} />;
}

function Original({ file, segment }: { file: ReceivedFile; segment?: number | undefined }) {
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
    return <>
      <p>CLM02 is in cents in this test file. Patient and service details are stored separately.
        {mixed && ' All claims in this receipt are visible below.'}</p>
      <Fields source={source} segment={start}
        label={file.format === '837' ? 'Verified synthetic 837' : 'Verified synthetic receipt · Embedded 837'} />
    </>;
  } catch {
    return <p role="alert">Cannot match a readable 837 to this claim. Check the original receipt in File intake.</p>;
  }
}

export function FileAnalysis({ file, segment }: { file: ReceivedFile; segment?: number }) {
  return <Analysis title="Received 837"><Original file={file} segment={segment} /></Analysis>;
}

type Link = { receipt: string; claimId: string; reference: string };
function LinkedFile({ receipt, claimId, reference }: Link) {
  const query = useReceivedFile(receipt, true);
  const file = query.data;
  if (query.isPending || query.isFetching) return <p role="status">Checking receipt…</p>;
  if (query.isError || !file || file.format === 'MIXED_837' ||
      file.claimId !== claimId || file.claim?.claimReference !== reference)
    return <p role="alert">Could not verify this claim’s receipt. Analysis is unavailable.</p>;
  return <Original file={file} />;
}

export function ClaimAnalysis(props: Link) {
  return <Analysis title="Received 837"><LinkedFile {...props} /></Analysis>;
}

export function DemoAnalysis({ claim }: { claim: Claim }) {
  const cents = claim.lines.reduce((sum, line) => sum + line.billed, 0);
  const segments = [
    ['CLM', claim.id, (cents / 100).toFixed(2)],
    ...claim.lines.flatMap((_, i) => [
      ['LX', String(i + 1)],
      ['DTP', '472', 'D8', claim.serviceDate.replaceAll('-', '')],
    ]),
  ];
  return <Analysis title="Demo 837">
    <p>These fields illustrate the walkthrough. No original file was received.</p>
    <Fields segment={1} label={'Demo · ' + claim.id}
      source={{ segments, element: '*', component: ':', repetition: '^', terminator: '~' }} />
  </Analysis>;
}
