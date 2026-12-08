import { z } from 'zod';
import {
  ExpectedVersionSchema,
  IdempotencyKeySchema,
  SessionSnapshotSchema,
  TokenSnapshotSchema,
  UuidSchema,
} from './common';

export const AdvanceActionSchema = z.enum(['complete', 'skip']);
export type AdvanceAction = z.infer<typeof AdvanceActionSchema>;

export const AdvanceQueueInputSchema = z.strictObject({
  action: AdvanceActionSchema,
  expectedVersion: ExpectedVersionSchema,
  idempotencyKey: IdempotencyKeySchema,
  reason: z
    .string()
    .trim()
    .max(120, 'Reason must be at most 120 characters')
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional(),
});
export type AdvanceQueueInput = z.input<typeof AdvanceQueueInputSchema>;
export type AdvanceQueueParsedInput = z.infer<typeof AdvanceQueueInputSchema>;

export const AdvanceQueueResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
  finished_token_id: UuidSchema.nullable(),
  serving_token: TokenSnapshotSchema.nullable(),
});
export type AdvanceQueueResponse = z.infer<typeof AdvanceQueueResponseSchema>;
