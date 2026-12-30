import { ResponseProblem, remittanceTeam } from './localRun.js';
import { z } from 'zod';
export const AlertKind = z.enum([
  'Review overdue',
  'Response overdue',
  '835 confirmation overdue',
  'Delivery overdue',
  'Exchange offline',
  'Run stopped',
  'Replay evidence conflict',
  'Job stalled',
  'Dead letter',
  'Pickup failed',
  'Response failed',
  'Remittance mismatch',
  'Acknowledgment mismatch',
  'Patient link mismatch',
  '837 source unverified',
  'Comparison unverified',
  'Duplicate evidence mismatch',
  'Reference mismatch',
  'Schedule mismatch',
  'Roster mismatch',
  'Reservation mismatch',
  'Funding wait',
  'Bank confirmation pending',
  'Bank payout rejected',
  'Rejected payout on hold',
  'Approval audit referral',
  'Approval audit conflict',
  'Bank history conflict',
  'Bank mismatch',
  'Bank return',
  'Response rejected',
  'Reconciliation overdue',
]);
export const AlertTeam = z.enum([
  'Reviewer',
  'Benefits',
  'Pricing',
  'Finance',
  'Operations',
  'Engineering',
]);
export const alertTeams = {
  'Review overdue': 'Reviewer',
  'Response overdue': 'Operations',
  '835 confirmation overdue': 'Operations',
  'Delivery overdue': 'Operations',
  'Exchange offline': 'Engineering',
  'Run stopped': 'Engineering',
  'Replay evidence conflict': 'Operations',
  'Job stalled': 'Engineering',
  'Dead letter': 'Engineering',
  'Pickup failed': 'Operations',
  'Response failed': 'Operations',
  'Remittance mismatch': 'Operations',
  'Acknowledgment mismatch': 'Operations',
  'Patient link mismatch': 'Operations',
  '837 source unverified': 'Operations',
  'Comparison unverified': 'Operations',
  'Duplicate evidence mismatch': 'Operations',
  'Reference mismatch': 'Operations',
  'Schedule mismatch': 'Pricing',
  'Roster mismatch': 'Benefits',
  'Reservation mismatch': 'Finance',
  'Funding wait': 'Finance',
  'Bank confirmation pending': 'Finance',
  'Bank payout rejected': 'Finance',
  'Rejected payout on hold': 'Finance',
  'Approval audit referral': 'Operations',
  'Approval audit conflict': 'Finance',
  'Bank history conflict': 'Finance',
  'Bank mismatch': 'Finance',
  'Bank return': 'Finance',
  'Response rejected': 'Operations',
  'Reconciliation overdue': 'Finance',
} satisfies Record<z.infer<typeof AlertKind>, z.infer<typeof AlertTeam>>;
// Use the same source ownership rules for the alert and its service board projection.
export function validAlertOwner(kind: z.infer<typeof AlertKind>, alert: {
  team: z.infer<typeof AlertTeam>;
  responseProblem?: z.infer<typeof ResponseProblem> | undefined;
  missingAcceptance?: boolean | undefined;
  missingApproval?: boolean | undefined;
  missingActors?: unknown;
  sourceHold?: boolean | undefined;
}) {
  const { team, responseProblem, missingAcceptance } = alert;
  if (alert.missingApproval && kind !== 'Reservation mismatch') return false;
  if (alert.missingActors && kind !== 'Approval audit conflict') return false;
  if (alert.sourceHold && !['Bank confirmation pending', 'Bank payout rejected', 'Rejected payout on hold'].includes(kind))
    return false;
  if (kind === 'Remittance mismatch')
    return !!responseProblem && team === remittanceTeam(responseProblem, missingAcceptance);
  if (responseProblem || missingAcceptance) return false;
  return kind === 'Review overdue'
    ? ['Reviewer', 'Benefits', 'Pricing', 'Operations'].includes(team)
    : team === alertTeams[kind];
}

// A work view filters alerts without changing the recorded owner or permissions.
export const OperationsView = z.enum(['Integration', 'Operations', 'Benefits', 'Claims Review', 'Finance']);
export const integrationAlerts = [
  'Response overdue', '835 confirmation overdue', 'Delivery overdue', 'Exchange offline',
  'Pickup failed', 'Response failed', 'Remittance mismatch', 'Acknowledgment mismatch',
  '837 source unverified', 'Response rejected',
] satisfies z.infer<typeof AlertKind>[];
const minutes = z.string().regex(/^[1-9]\d{0,5}$/);
export const AlertSettings = z.strictObject({
  batch: z.uuid().optional(),
  team: AlertTeam.optional(),
  view: OperationsView.optional(),
  review: minutes.default('1440'),
  response: minutes.default('60'),
  worker: minutes.default('5'),
  page: z
    .string()
    .regex(/^(0|[1-9]\d{0,5})$/)
    .default('0'),
});
export type AlertSettings = z.infer<typeof AlertSettings>;
export const Alerts = z.object({
  total: z.int().nonnegative(),
  rows: z
    .array(
      z
        .object({
          kind: AlertKind,
          responseProblem: ResponseProblem.optional(),
          missingAcceptance: z.literal(true).optional(),
          team: AlertTeam,
          delivery: z
            .array(z.enum(['TA1', '999', '277CA', '835']))
            .min(1)
            .max(4)
            .refine((items) => new Set(items).size === items.length)
            .optional(),
          job: z
            .strictObject({
              status: z.enum(['READY', 'RUNNING', 'DEAD']),
              attempts: z.int().min(0).max(30),
              limit: z.int().min(1).max(30),
              lastFailure: z.enum(['LEASE_EXPIRED', 'TRANSIENT']).nullable(),
              deadLetterRecorded: z.boolean(),
            })
            .optional(),
          missingApproval: z.literal(true).optional(),
          sourceHold: z.literal(true).optional(),
          missingActors: z
            .union([
              z.tuple([z.enum(['APPROVE', 'RESERVE'])]),
              z.tuple([z.literal('APPROVE'), z.literal('RESERVE')]),
            ])
            .optional(),
          batch: z.uuid(),
          claim: z.uuid().nullable(),
          since: z.iso.datetime(),
        })
        .refine(row => {
          const { kind, claim, delivery, missingApproval, missingActors, sourceHold } = row;
          if ((missingApproval || missingActors || sourceHold) && !claim) return false;
          if (kind === 'Replay evidence conflict' && claim !== null) return false;
          if (!validAlertOwner(kind, row)) return false;
          if (kind === 'Remittance mismatch') return !!claim && !delivery;
          if (kind === 'Delivery overdue' ? !claim || !delivery : !!delivery) return false;
          return kind !== 'Review overdue' || !!claim;
        })
        .refine(({ job, kind, claim }) => {
          if (!job) return kind !== 'Dead letter' && kind !== 'Job stalled';
          if (!claim || job.attempts > job.limit) return false;
          if (kind === 'Dead letter') return job.status === 'DEAD' && job.attempts === job.limit;
          return kind === 'Job stalled' && job.status !== 'DEAD';
        }),
    )
    .max(10),
});
export type Alerts = z.infer<typeof Alerts>;
