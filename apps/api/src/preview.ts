import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PreviewQueue, ReviewEvent, type Claim, type Command } from '@rez-claims/contracts';

const scenarios = [
  [
    'Potential duplicate',
    'A second submission has the same service date, member and provider. Compare the original submission before clearing the hold.',
  ],
  [
    'Eligibility gap',
    'The roster snapshot ends before the service date. Request updated coverage evidence.',
  ],
  [
    'Provider unmatched',
    'The billing provider has no effective match in the sample provider list. Verify the provider record.',
  ],
  [
    'Rate missing',
    'The sample schedule has no match for this service. Request a verified schedule entry.',
  ],
  [
    'Manual review',
    'The sample roster and provider records match the service date. Confirm the service lines before completing review.',
  ],
] as const;

function samples(): Claim[] {
  return Array.from({ length: 24 }, (_, i) => {
    const [reason, evidence] = scenarios[[0, 4, 1, 2, 4, 3, 4, 0, 1, 4][i % 10]!]!;
    const facility = i % 3 === 1;
    const day = 16 - Math.floor(i / 4);
    return {
      id: 'WM-' + (10482 - i),
      member: 'MB-' + (8730 - i * 13),
      employer: ['Oakline Group', 'Pinecrest Labs', 'Summit Works'][i % 3]!,
      facility: [
        'Raleigh Campus',
        'Cary Hospital',
        'North Hospital',
        'Raleigh Campus',
        'Cary Hospital',
      ][i % 5]!,
      type: facility ? 'Institutional' : 'Professional',
      serviceDate: '2026-12-0' + (day - 8),
      received: '2026-12-' + day,
      lines: [
        {
          label: facility ? 'Facility visit' : 'Office visit',
          billed: (facility ? 112000 : 18500) + i * 750,
        },
        {
          label: i % 2 ? 'Diagnostic imaging' : 'Laboratory services',
          billed: i % 2 ? 38500 : 8250,
        },
      ],
      reason,
      evidence,
      history: [],
      actions: [],
      status:
        i % 7 === 3
          ? 'Escalated'
          : i % 4 === 1
            ? 'In review'
            : i % 7 === 6 && reason === 'Manual review'
              ? 'Reviewed'
              : 'Pending',
    };
  });
}

// A single local preview process owns this file. No production claim or payment transitions.
function available(claim: Claim): Claim['actions'] {
  switch (claim.status) {
    case 'Pending':
      return ['Start review', 'Escalate'];
    case 'Escalated':
    case 'Reviewed':
      return ['Reopen'];
    case 'In review':
      return claim.reason === 'Manual review' ? ['Mark reviewed', 'Escalate'] : ['Escalate'];
  }
}

export function createPreview(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, 'review-history.json');
  const claims = samples();
  const events: Claim['history'][number][] = [];
  function apply(event: Claim['history'][number], persist: boolean) {
    const claim = claims.find((row) => row.id === event.id);
    if (
      !claim ||
      event.revision !== claim.history.length ||
      !available(claim).includes(event.action)
    )
      return false;
    if (persist) {
      writeFileSync(file + '.tmp', JSON.stringify([...events, event]), {
        mode: 0o600,
        flush: true,
      });
      renameSync(file + '.tmp', file);
    }
    events.push(event);
    claim.history.push(event);
    claim.status =
      event.action === 'Mark reviewed'
        ? 'Reviewed'
        : event.action === 'Escalate'
          ? 'Escalated'
          : 'In review';
    return true;
  }
  let saved: string;
  try {
    saved = readFileSync(file, 'utf8');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    saved = '[]';
  }
  for (const event of ReviewEvent.array().parse(JSON.parse(saved))) {
    if (!apply(event, false)) throw new Error('INVALID_PREVIEW_HISTORY');
  }
  return {
    list: () => PreviewQueue.parse(claims.map((c) => ({ ...c, actions: available(c) }))),
    update: (command: Command) => apply({ ...command, at: new Date().toISOString() }, true),
  };
}
