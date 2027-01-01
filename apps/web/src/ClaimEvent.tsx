import { useContext, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { CaseRow } from '@rez-claims/contracts';
import { Icon } from './Icon.js';
import { QueueNavigation } from './queueNavigation.js';

export const claimUrl = (r: Pick<CaseRow, 'batch' | 'id'>) =>
  '/runs?batch=' + r.batch + '&claim=' + r.id;

export function ClaimEvent({ row, at, children, reason, utc, dateLabel }: {
  row: CaseRow;
  at: string;
  utc?: boolean;
  dateLabel?: string;
  children: ReactNode;
  reason?: ReactNode;
}) {
  const { claimOrigin } = useContext(QueueNavigation);
  return (
    <div className="claim-event">
      <Link className="event" to={claimUrl(row)} state={claimOrigin}>
        <strong>{row.id.slice(0, 8).toUpperCase()}</strong>
        <span>{children}</span>
        <small>{dateLabel}{utc?at.slice(0,16).replace('T',' ')+' UTC':new Date(at).toLocaleString('en-US', {dateStyle: 'medium', timeStyle: 'short'})}</small>
        <Icon name="next" />
      </Link>
      {reason}
    </div>
  );
}
