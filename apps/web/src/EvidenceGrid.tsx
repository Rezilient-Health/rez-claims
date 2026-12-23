import {
  Fragment,
  Children,
  createContext,
  isValidElement,
  useState,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type PointerEvent,
} from 'react';

const defaultOrder = ['review-checks', 'identity', 'rates'] as const;
export type Kind = (typeof defaultOrder)[number];
function preference(key: string): Kind[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      Array.isArray(parsed) &&
      parsed.length === defaultOrder.length &&
      defaultOrder.every((kind) => parsed.includes(kind))
    )
      return parsed;
  } catch {
    /* Storage may be disabled. */
  }
  return [...defaultOrder];
}
type Controls = {
  start: (e: PointerEvent<HTMLElement>, kind: Kind) => void;
  move: (e: PointerEvent<HTMLElement>) => void;
  end: (e: PointerEvent<HTMLElement>) => boolean;
  cancel: () => void;
  shift: (kind: Kind, delta: number, header: HTMLElement) => void;
  target?: Kind;
};
export const GridControls = createContext<Controls | null>(null);

export function EvidenceGrid({ children, demo = false }: { children: ReactNode; demo?: boolean }) {
  const key = demo ? 'claims.demo-evidence-order.v1' : 'claims.evidence-order.v1';
  const [order, setOrder] = useState(() => preference(key));
  const movedHeader = useRef<HTMLElement | null>(null);
  const [announcement, announce] = useState('');
  useLayoutEffect(() => {
    const header = movedHeader.current;
    movedHeader.current = null;
    if (header?.isConnected) {
      header.focus({ preventScroll: true });
      header.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [order]);
  const [drag, setDrag] = useState<{
    from: Kind;
    target?: Kind;
    id: number;
    x: number;
    y: number;
  }>();
  const cards = new Map<Kind, ReactNode>();
  Children.forEach(children, (child) => {
    if (isValidElement<{ kind?: Kind }>(child))
      cards.set(child.props.kind ?? 'review-checks', child);
  });
  const visible = order.filter((kind) => cards.has(kind));
  function place(from: Kind, to: Kind) {
    if (from === to) return;
    const next = [...order];
    next.splice(order.indexOf(from), 1);
    next.splice(order.indexOf(to), 0, from);
    setOrder(next);
    announce('');
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Retain in memory. */
    }
  }
  function hit(e: PointerEvent<HTMLElement>) {
    const card = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('[data-evidence]');
    return card?.dataset.evidence as Kind | undefined;
  }
  const controls: Controls = {
    start(e, from) {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from, id: e.pointerId, x: e.clientX, y: e.clientY });
    },
    move(e) {
      if (drag?.id !== e.pointerId || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5)
        return;
      const target = hit(e);
      if (target !== drag.target) setDrag({ ...drag, target });
    },
    end(e) {
      if (drag?.id !== e.pointerId) return false;
      const to = hit(e);
      if (to && to !== drag.from) {
        const open = e.currentTarget
          .closest('.evidence-grid')
          ?.querySelector<HTMLDetailsElement>('.evidence-card[open]');
        if (open) open.open = false;
        place(drag.from, to);
      }
      setDrag(undefined);
      return !!to && to !== drag.from;
    },
    cancel: () => setDrag(undefined),
    shift(kind, delta, header) {
      const to = visible[visible.indexOf(kind) + delta];
      if (!to) return;
      const open = header.closest('.evidence-grid')?.querySelector<HTMLDetailsElement>('.evidence-card[open]');
      if (open) open.open = false;
      movedHeader.current = header;
      place(kind, to);
      announce(`${header.querySelector('b')?.textContent} moved to position ${visible.indexOf(to) + 1} of ${visible.length}.`);
    },
    target: drag?.target !== drag?.from ? drag?.target : undefined,
  };
  return (
    <GridControls.Provider value={controls}>
      <div className="evidence-grid">
        {visible.map((kind) => (
          <Fragment key={kind}>{cards.get(kind)}</Fragment>
        ))}
      </div>
      <span className="evidence-position" role="status">{announcement}</span>
    </GridControls.Provider>
  );
}
