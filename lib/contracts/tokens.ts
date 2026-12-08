import { z } from 'zod';
import {
  IdempotencyKeySchema,
  SessionSnapshotSchema,
  TokenSnapshotSchema,
} from './common';

export const IssueTokenInputSchema = z.strictObject({
  label: z
    .string()
    .trim()
    .max(60, 'Label must be at most 60 characters')
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional(),
  idempotencyKey: IdempotencyKeySchema.optional(),
});
export type IssueTokenInput = z.input<typeof IssueTokenInputSchema>;
export type IssueTokenParsedInput = z.infer<typeof IssueTokenInputSchema>;

export const IssueTokenResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
  token: TokenSnapshotSchema,
});
export type IssueTokenResponse = z.infer<typeof IssueTokenResponseSchema>;
