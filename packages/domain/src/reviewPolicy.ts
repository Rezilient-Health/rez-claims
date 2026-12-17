import { ReviewRequest, RoleGrant } from '@rez-claims/contracts';

type IdentityPort = {
  verifyBearer(token: string): Promise<string | null>;
  grant(actorId: string, employerId: string, role: RoleGrant['role']): Promise<unknown>;
};

// Pass the employer from the stored resource. Roles must be fetched separately from token claims.
export async function requireGrant(
  port: IdentityPort,
  authorization: string | undefined,
  employerId: string,
  role: RoleGrant['role'],
) {
  const match = /^Bearer ([^\s]+)$/i.exec(authorization ?? '');
  if (!match) throw new Error('UNAUTHENTICATED');
  let actorId;
  try {
    actorId = await port.verifyBearer(match[1]!);
  } catch {
    throw new Error('UNAUTHENTICATED');
  }
  if (!actorId) throw new Error('UNAUTHENTICATED');
  const parsed = RoleGrant.safeParse(await port.grant(actorId, employerId, role));
  if (
    !parsed.success ||
    parsed.data.actorId !== actorId ||
    parsed.data.employerId !== employerId ||
    parsed.data.role !== role
  )
    throw new Error('FORBIDDEN');
  return parsed.data;
}

type Task = {
  id: string;
  revision: number;
  employerId: string;
  open: boolean;
  holds: readonly string[];
  balanced: boolean;
  priced: boolean;
};

// Preflight only. Transactional revision check and audit are still required before any write.
export async function reviewPreflight(
  port: IdentityPort,
  bearer: string | undefined,
  task: Task,
  input: unknown,
) {
  const actor = await requireGrant(port, bearer, task.employerId, 'reviewer');
  const request = ReviewRequest.safeParse(input);
  if (!request.success) throw new Error('INVALID_REVIEW_REQUEST');
  const command = request.data;
  if (task.id !== command.taskId || task.revision !== command.revision || !task.open)
    throw new Error('STALE_REVIEW');
  switch (command.action) {
    case 'approve_as_priced':
      if (!task.priced || !task.balanced || task.holds.length) throw new Error('REVIEW_BLOCKED');
      break;
    case 'resolve_duplicate':
      if (!task.holds.includes('POTENTIAL_DUPLICATE')) throw new Error('NO_DUPLICATE_HOLD');
      break;
    case 'deny':
      throw new Error('DENIAL_POLICY_PENDING');
    case 'override':
      throw new Error('OVERRIDE_RULES_PENDING');
  }
  return { actorId: actor.actorId, command };
}
