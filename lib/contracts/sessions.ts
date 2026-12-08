import { z } from 'zod';
import {
  ExpectedVersionSchema,
  IdempotencyKeySchema,
  SessionSnapshotSchema,
  SessionStatusSchema,
  UuidSchema,
} from './common';

export const OrgIdParamSchema = z.strictObject({
  id: UuidSchema,
});
export type OrgIdParam = z.infer<typeof OrgIdParamSchema>;

export const SessionIdParamSchema = z.strictObject({
  id: UuidSchema,
});
export type SessionIdParam = z.infer<typeof SessionIdParamSchema>;

export const OpenSessionInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, 'Session name is required')
    .max(120, 'Session name must be at most 120 characters'),
  idempotencyKey: IdempotencyKeySchema.optional(),
});
export type OpenSessionInput = z.input<typeof OpenSessionInputSchema>;
export type OpenSessionParsedInput = z.infer<typeof OpenSessionInputSchema>;

export const OpenSessionResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
});
export type OpenSessionResponse = z.infer<typeof OpenSessionResponseSchema>;

export const SetSessionStatusInputSchema = z.strictObject({
  status: SessionStatusSchema,
  expectedVersion: ExpectedVersionSchema,
  idempotencyKey: IdempotencyKeySchema,
});
export type SetSessionStatusInput = z.infer<typeof SetSessionStatusInputSchema>;

export const SetSessionStatusResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
});
export type SetSessionStatusResponse = z.infer<typeof SetSessionStatusResponseSchema>;
