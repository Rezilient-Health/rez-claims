import type { ReactNode } from 'react';
import { Icon } from './Icon.js';
import './evidenceCard.css';

export function EvidenceCard({
  kind,
  title,
  finding,
  children,
}: {
  kind: 'review-checks' | 'identity' | 'rates';
  title: string;
  finding: ReactNode;
  children: ReactNode;
}) {
  return (
    <details
      name="claim-evidence"
      className={'evidence-card ' + kind}
      onToggle={(event) => {
        const card = event.currentTarget;
        if (card.open && card.getBoundingClientRect().top < 0)
          card.scrollIntoView({ block: 'start' });
      }}
    >
      <summary>
        <span className="evidence-icon">
          <Icon name={kind === 'identity' ? 'person' : kind === 'rates' ? 'file' : 'checklist'} />
        </span>
        <span>
          <b>{title}</b>
          <small>{finding}</small>
        </span>
        <Icon name="next" />
      </summary>
      <div className="evidence-body">{children}</div>
    </details>
  );
}
