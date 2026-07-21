import { z } from 'zod';

export const blockRequestSchema = z.object({
  reason: z.enum(['Lost', 'Stolen'])
});

export const unblockRequestSchema = z.object({
  reason: z.literal('Found').optional()
});

export type BlockRequestBody = z.infer<typeof blockRequestSchema>;
export type UnblockRequestBody = z.infer<typeof unblockRequestSchema>;
