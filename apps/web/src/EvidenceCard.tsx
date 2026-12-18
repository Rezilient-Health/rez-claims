import { GridControls, type Kind } from './EvidenceGrid.js';
import { useContext, useRef, type ReactNode } from 'react';
import { Icon } from './Icon.js';
import './evidenceCard.css';

export function EvidenceCard({
  kind,
  title,
  finding,
  children,
}: {
  kind: Kind;
  title: string;
  finding: ReactNode;
  children: ReactNode;
}) {
  const moved = useRef(false);
  const controls = useContext(GridControls);
  return (
    <details
      name="claim-evidence"
      data-evidence={kind}
      data-target={controls?.target === kind || undefined}
      className={'evidence-card ' + kind}
      onToggle={(event) => {
        const card = event.currentTarget;
        if (card.open && card.getBoundingClientRect().top < 0)
          card.scrollIntoView({ block: 'start' });
      }}
    >
      <summary
        onPointerDown={(e) => {
          moved.current = false;
          if (e.pointerType === 'mouse' || (e.target as Element).closest('.move-evidence'))
            controls?.start(e, kind);
        }}
        onPointerMove={controls?.move}
        onPointerUp={(e) => {
          moved.current = !!controls?.end(e);
        }}
        onPointerCancel={controls?.cancel}
        onClick={(e) => {
          if ((e.detail && moved.current) || (e.target as Element).closest('.move-evidence'))
            e.preventDefault();
          moved.current = false;
        }}
      >
        <span className="evidence-icon">
          <Icon name={kind === 'identity' ? 'person' : kind === 'rates' ? 'file' : 'checklist'} />
        </span>
        <span>
          <b>{title}</b>
          <small>{finding}</small>
        </span>
        {controls && (
          <button
            type="button"
            className="move-evidence"
            aria-label={'Move ' + title}
            title="Drag to reorder or use arrow keys"
            onClick={(e) => e.preventDefault()}

            onKeyDown={(e) => {
              const delta = ['ArrowUp', 'ArrowLeft'].includes(e.key)
                ? -1
                : ['ArrowDown', 'ArrowRight'].includes(e.key)
                  ? 1
                  : 0;
              if (delta) {
                e.preventDefault();
                e.currentTarget.closest('details')!.open = false;
                controls.shift(kind, delta);
              }
            }}
          >
            <svg viewBox="0 0 16 24" width="16" height="24" aria-hidden="true">
              {[5, 12, 19].flatMap((y) =>
                [5, 11].map((x) => (
                  <circle key={x + '-' + y} cx={x} cy={y} r="1.7" fill="currentColor" />
                )),
              )}
            </svg>
          </button>
        )}
        <Icon name="next" />
      </summary>
      <div className="evidence-body">{children}</div>
    </details>
  );
}
