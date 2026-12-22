import { useLayoutEffect, useRef, useState } from 'react';

type Step = {
  id: string;
  title: string;
  links: { to: string; condition: string; dotted: boolean }[];
};

// Read the parsed graph for this exact revision. Never interpret labels as HTML.
export function workflowSteps(db: unknown): Step[] {
  const graph = db as {
    getVertices(): Map<string, { text?: string }>;
    getSubGraphs(): { id: string; title: string }[];
    getEdges(): { start: string; end: string; text?: string; stroke?: string }[];
  };
  const label = (text: string) => text.replace(/<br\s*\/?>/gi, ' · ').trim();
  const nodes = new Map<string, Step>();
  const groups = graph.getSubGraphs();
  for (const [id, vertex] of graph.getVertices()) {
    const group = groups.find((entry) => entry.id === id);
    nodes.set(id, { id, title: label(group?.title || vertex.text || id), links: [] });
  }
  for (const edge of graph.getEdges()) {
    const from = nodes.get(edge.start);
    if (!from || !nodes.has(edge.end)) throw Error('Unknown workflow step');
    from.links.push({
      to: edge.end,
      condition: label(edge.text ?? ''),
      dotted: edge.stroke === 'dotted',
    });
  }
  return [...nodes.values()];
}

export function WorkflowReader({ steps }: { steps: Step[] }) {
  const [path, setPath] = useState([steps[0]!.id]);
  const selected = path.at(-1)!;
  const current = steps.find((step) => step.id === selected)!;
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = false;
  }, [path]);
  function visit(next: string[]) {
    moved.current = true;
    setPath(next);
  }
  return (
    <section className="workflow-reader" aria-label="Workflow steps">
      <div>
        <select
          aria-label="Jump to a step"
          value={selected}
          onChange={(e) => visit([...path, e.target.value])}
        >
          {steps.map((step) => (
            <option key={step.id} value={step.id}>
              {step.title}
            </option>
          ))}
        </select>
        <button
          className="claim-button"
          disabled={path.length < 2}
          onClick={() => visit(path.slice(0, -1))}
        >
          Back
        </button>
      </div>
      <h4 ref={heading} tabIndex={-1}>
        {current.title}
      </h4>
      {current.links.length ? <small>Follow a connection</small> : <small>End of this path</small>}
      {current.links.map((link, i) => (
        <button key={i} className="claim-button" onClick={() => visit([...path, link.to])}>
          {link.dotted && <small>Dotted connection</small>}
          {link.condition && <strong>{link.condition}</strong>}
          {steps.find((step) => step.id === link.to)!.title}
        </button>
      ))}
    </section>
  );
}
