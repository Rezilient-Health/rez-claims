import { z } from 'zod';

export const ReviewStatus = z.enum(['Pending', 'In review', 'Escalated', 'Reviewed']);
export const ReviewAction = z.enum(['Start review', 'Escalate', 'Mark reviewed', 'Reopen']);
export type Action = z.infer<typeof ReviewAction>;
export const ReviewCommand = z.strictObject({
  id: z.string().regex(/^WM-\d{5}$/),
  revision: z.int().nonnegative(),
  action: ReviewAction,
});
export type Command = z.infer<typeof ReviewCommand>;
export const ReviewEvent = ReviewCommand.extend({ at: z.iso.datetime() });
export const PreviewClaim = z.object({
  id: ReviewCommand.shape.id,
  member: z.string(),
  employer: z.string(),
  facility: z.string(),
  type: z.enum(['Professional', 'Institutional']),
  received: z.iso.date(),
  serviceDate: z.iso.date(),
  reason: z.string(),
  evidence: z.string(),
  lines: z.array(z.object({ label: z.string(), billed: z.int().positive() })),
  status: ReviewStatus,
  actions: z.array(ReviewAction),
  history: z.array(ReviewEvent),
});
export type Claim = z.infer<typeof PreviewClaim>;
export const PreviewQueue = z.array(PreviewClaim);
