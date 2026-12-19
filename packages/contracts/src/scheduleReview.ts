import { z } from 'zod';
export const ScheduleReview = z.object({
  format: z.literal('schedule-review-v1'),
  sources: z.array(z.string().regex(/^[a-f0-9]{64}$/)).length(2),
  rows: z
    .array(
      z.object({
        section: z.enum(['Professional', 'ASP', 'IP', 'OP', 'Notes']),
        sheet: z.string(),
        row: z.int().positive(),
        fields: z.array(z.string().max(32767)).max(6),
        flags: z.array(z.string()),
      }),
    )
    .min(1)
    .max(30000),
});
export type ScheduleReview = z.infer<typeof ScheduleReview>;
export type ScheduleRow = ScheduleReview['rows'][number];
