import { z } from 'zod';

export const FrameworkStatusSchema = z.object({
  service: z.literal('rez-claims'),
  stage: z.literal('foundation'),
  dataMode: z.literal('synthetic'),
  storage: z.literal('local'),
  aiMode: z.literal('off'),
  claimsProcessingEnabled: z.literal(false),
});
export type FrameworkStatus = z.infer<typeof FrameworkStatusSchema>;
export function createFrameworkStatus(): FrameworkStatus {
  return FrameworkStatusSchema.parse({
    service: 'rez-claims', stage: 'foundation', dataMode: 'synthetic',
    storage: 'local', aiMode: 'off', claimsProcessingEnabled: false,
  });
}
