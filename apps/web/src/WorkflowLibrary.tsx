import { WorkflowGuide, type Guide } from './WorkflowGuide.js';
import './workflowGuide.css';
import { WorkflowReader, workflowSteps } from './WorkflowReader.js';
import { useEffect, useId, useRef, useState } from 'react';
import { useWorkspaceEvidence } from './commandAccess.js';
import { useSearchParams } from 'react-router-dom';
import './workflow.css';

type Diagram = {
  id: string;
  title: string;
  guide: Guide;
  stage: string;
  file: string;
  source: string;
  revision: string;
  approval: null | { date: string; decision: string };
};
export function WorkflowLibrary() {
  const { read, confirm } = useWorkspaceEvidence();
  const [params, navigate] = useSearchParams();
  const [library, load] = useState<Diagram[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const response = await read('/api/workflows', { signal });
      if (!response.ok) throw Error();
      const items: Diagram[] = await response.json();
      await confirm(signal);
      if (!signal.aborted) load(items);
    })().catch(() => {
      if (!signal.aborted) fail(true);
    });
    return () => controller.abort();
  }, [read, confirm]);
  const filter = ['approved', 'pending'].includes(params.get('status') ?? '')
    ? params.get('status')!
    : 'all';
  const approved = library?.filter((item) => item.approval).length ?? 0;
  const visible = library?.filter(
    (item) => filter === 'all' || (filter === 'approved' ? item.approval : !item.approval),
  );
  const item = visible?.find((d) => d.id === params.get('flow')) ?? visible?.[0];
  return (
    <section className="panel workflow" aria-label="Workflow diagrams">
      <div className="tools">
        <h2>Workflow diagrams</h2>
        {library && (
          <select
            aria-label="Approval status"
            value={filter}
            onChange={(e) =>
              navigate({ tab: 'Settings', section: 'workflows', status: e.target.value })
            }
          >
            <option value="all">All workflows ({library.length})</option>
            <option value="approved">Approved workflows ({approved})</option>
            <option value="pending">Awaiting approval ({library.length - approved})</option>
          </select>
        )}
        {item && (
          <select
            aria-label="Workflow"
            value={item.id}
            onChange={(e) =>
              navigate({
                tab: 'Settings',
                section: 'workflows',
                status: filter,
                flow: e.target.value,
              })
            }
          >
            {visible!.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        )}
      </div>
      {failed ? (
        <p role="alert">Workflow diagrams are unavailable. Refresh to retry.</p>
      ) : item ? (
        <Chart key={item.revision} item={item} />
      ) : library ? (
        <p role="status">
          {filter === 'approved'
            ? 'No workflow revisions have recorded approval yet.'
            : 'No workflows awaiting approval.'}
        </p>
      ) : (
        <p role="status">Loading workflows…</p>
      )}
    </section>
  );
}

function Chart({ item }: { item: Diagram }) {
  const id = 'chart' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [steps, setSteps] = useState<ReturnType<typeof workflowSteps>>();
  const [svg, setSvg] = useState('');
  const [width, size] = useState(0);
  const [zoom, scale] = useState(1);
  const [failed, fail] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const resize = new ResizeObserver(() => {
      const factor = Math.min(1, (el.clientWidth - 4) / width);
      scale(factor);
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [svg, width]);
  useEffect(() => {
    const el = frame.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [zoom]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { default: mermaid } = await import('mermaid');
      if (!active) return;
      mermaid.initialize({
        securityLevel: 'strict',
        startOnLoad: false,
        theme: 'base',
        suppressErrorRendering: true,
        flowchart: { htmlLabels: false, useMaxWidth: false, curve: 'basis' },
        themeVariables: {
          primaryColor: '#edf4ff',
          primaryTextColor: '#052447',
          primaryBorderColor: '#9ebfff',
          lineColor: '#5275ab',
          secondaryColor: '#e1f4fc',
          tertiaryColor: '#f6f9fd',
          fontFamily: 'Arial',
        },
      });
      try {
        const diagram = await mermaid.mermaidAPI.getDiagramFromText(item.source);
        if (!active) return;
        setSteps(workflowSteps(diagram.db));
      } catch {
        if (active) setSteps([]);
      }
      if (!active) return;
      const { svg } = await mermaid.render(id, item.source);
      if (!active) return;
      // Serialize Mermaid's HTML entities as standalone XML for display and download.
      const root = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg');
      if (!root) throw Error();
      size(Number(root.getAttribute('viewBox')?.split(' ')[2]) || 900);
      setSvg(
        'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(new XMLSerializer().serializeToString(root)),
      );
    })().catch(() => {
      if (active) fail(true);
    });
    return () => {
      active = false;
    };
  }, [id, item.source]);
  return (
    <>
      <WorkflowGuide
        title={item.title}
        guide={item.guide}
        revision={item.revision}
        status={
          item.approval ? (
            <a href={'https://rezilient.atlassian.net/browse/' + item.approval.decision}>
              Approved {item.approval.date} · {item.approval.decision}
            </a>
          ) : (
            'Awaiting approval'
          )
        }
      />
      {steps &&
        (steps.length ? (
          <details className="workflow-reading">
            <summary>Read workflow steps</summary>
            <WorkflowReader steps={steps} />
          </details>
        ) : (
          <p role="status">Step view unavailable. Use the diagram or source.</p>
        ))}
      <details className="workflow-detail">
        <summary>Full technical diagram</summary>
        <div className="tools">
          {svg && (
            <div className="workflow-tools">
              <button
                aria-label="Zoom out"
                className="claim-button"
                disabled={zoom <= 0.25}
                onClick={() => scale(Math.max(0.25, zoom - 0.25))}
              >
                −
              </button>
              <button className="claim-button" onClick={() => scale(1)}>
                100%
              </button>
              <button
                aria-label="Zoom in"
                className="claim-button"
                disabled={zoom >= 3}
                onClick={() => scale(Math.min(3, zoom + 0.25))}
              >
                +
              </button>
              <button
                className="claim-button"
                onClick={() => scale(Math.min(1, (frame.current!.clientWidth - 4) / width))}
              >
                Fit width
              </button>
              <a
                className="claim-button"
                download={item.id + '-' + item.revision + '.svg'}
                href={svg}
              >
                Save SVG
              </a>
            </div>
          )}
        </div>
        {failed ? (
          <p role="alert">Unable to render diagram. View the source below.</p>
        ) : svg ? (
          <div
            tabIndex={0}
            aria-label={item.title}
            role="region"
            ref={frame}
            className="workflow-frame"
          >
            <img alt={item.title} src={svg} style={{ width: width * zoom }} />
          </div>
        ) : (
          <p role="status">Drawing workflow…</p>
        )}
      </details>
      <details>
        <summary>Diagram source</summary>
        <small>
          {item.file} · Revision · {item.revision}
        </small>
        <pre>{item.source}</pre>
      </details>
    </>
  );
}
