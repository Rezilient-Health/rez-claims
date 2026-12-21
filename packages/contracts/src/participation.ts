import { z } from 'zod';

const id = z.string().regex(/^SYN-[A-Z0-9-]{1,40}$/);
const role = z.enum(['billing', 'rendering', 'attending']);
export const Participation = z.strictObject({
  organization: id,
  group: id,
  version: id,
  verifiedThrough: z.iso.date(),
  records: z.array(
    z
      .strictObject({
        npi: z.string().regex(/^\d{10}$/),
        role,
        start: z.iso.date(),
        end: z.iso.date(),
        participating: z.boolean(),
      })
      .refine((r) => r.start <= r.end),
  ),
});
export type Participation = z.infer<typeof Participation>;
