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

// Review revisions establish order even when multiple events share a timestamp.
export function escalationTiming(
  escalated: boolean,
  owner: string | null,
  updates: readonly Update[],
) {
  const unknown = { escalatedAt: null, teamSince: null };
  if (!escalated) return unknown;
  let request: Update | undefined;
  let assignment: Update | undefined;
  for (const update of [...updates].sort((a, b) => a.revision - b.revision)) {
    if (update.action === 'RETURN') {
      request = assignment = undefined;
    } else if (update.action === 'ESCALATE') {
      request = assignment = update;
    } else if (request && update.action === 'ASSIGN' && assignment?.owner !== update.owner) {
      assignment = update;
    }
  }
  if (!request || !assignment) return unknown;
  const escalatedAt = timestamp(request.at);
  const assigned = timestamp(assignment.at);
  return {
    escalatedAt,
    teamSince:
      escalatedAt && assigned && assigned >= escalatedAt && assignment.owner === owner
        ? assigned
        : null,
  };
}

// Only a documented handoff creates a separate reviewer wait. The initial
// review clock already describes claims that have never changed hands.
export function reviewerReturn(
  owner: string | null,
  updates: readonly Update[],
  reviewStart?: Date,
) {
  if (owner !== 'REVIEWER') return undefined;
  const routing = updates
    .filter(u => ['ESCALATE', 'ASSIGN', 'RETURN'].includes(u.action))
    .sort((a, b) => b.revision - a.revision);
  const [last, prior] = routing;
  if (last?.action !== 'RETURN') return undefined;
  const at = timestamp(last.at);
  const from = prior && timestamp(prior.at);
  const start = reviewStart && timestamp(reviewStart);
  return last.owner === owner && prior && prior.action !== 'RETURN' &&
    prior.revision < last.revision && start && from && at && start <= from && from <= at
    ? at : null;
}
