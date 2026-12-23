type Update = {
  revision: number;
  action: string;
  owner: string;
  at: Date | string;
};

function timestamp(at: Date | string) {
  const value = new Date(at);
  return Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

// Validate the current cycle independently of closed escalations. Equal
// timestamps are valid because revisions determine the sequence.
function routing(updates: readonly Update[]) {
  return updates
    .filter(u => ['ESCALATE', 'ASSIGN', 'RETURN'].includes(u.action))
    .sort((a, b) => a.revision - b.revision);
}

function cycle(history: Update[]) {
  const start = history.map(u => u.action).lastIndexOf('RETURN');
  const request = history[start + 1];
  if (request?.action !== 'ESCALATE') return;
  const escalatedAt = timestamp(request.at);
  if (!escalatedAt) return;
  let previous = request;
  let at = escalatedAt;
  let teamSince = at;
  const boundary = history[start];
  // The last return separates the cycles. Its own handoff must be valid,
  // even though earlier transfers do not contribute to the new clock.
  if (boundary) {
    const returnedAt = timestamp(boundary.at);
    if (boundary.owner !== 'REVIEWER' || boundary.revision >= request.revision ||
        !returnedAt || returnedAt > escalatedAt) return;
  }
  let valid = true;
  for (const update of history.slice(start + 2)) {
    const next = timestamp(update.at);
    if (update.action !== 'ASSIGN' || previous.revision >= update.revision || !next || next < at) {
      valid = false;
      break;
    }
    if (previous.owner !== update.owner) teamSince = next;
    previous = update;
    at = next;
  }
  return { escalatedAt, teamSince, previous, at, valid };
}

export function escalationTiming(
  escalated: boolean,
  owner: string | null,
  updates: readonly Update[],
) {
  const active = escalated ? cycle(routing(updates)) : undefined;
  return {
    escalatedAt: active?.escalatedAt ?? null,
    teamSince: active?.valid && active.previous.owner === owner ? active.teamSince : null,
  };
}

// Undefined means no return is expected. Null means the return cannot be timed.
export function reviewerReturn(
  owner: string | null,
  updates: readonly Update[],
  reviewStart?: Date,
) {
  if (owner !== 'REVIEWER') return undefined;
  const history = routing(updates);
  const last = history.pop();
  if (last?.action !== 'RETURN') return undefined;
  const active = cycle(history);
  const at = timestamp(last.at);
  const start = reviewStart && timestamp(reviewStart);
  return last.owner === owner && active?.valid && active.previous.revision < last.revision &&
    start && at && start <= active.escalatedAt && active.at <= at ? at : null;
}
