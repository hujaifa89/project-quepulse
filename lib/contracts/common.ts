import { z } from 'zod';

export const UuidSchema = z.string().uuid();
export const IdempotencyKeySchema = z.string().uuid();
export const ExpectedVersionSchema = z.number().int().min(1);

export const PublicCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{32}$/, 'Code must be 32 hexadecimal characters');

export const PublicChannelSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{32}$/, 'Channel must be 32 hexadecimal characters');

export const OrgRoleSchema = z.enum(['owner', 'receptionist']);
export type OrgRole = z.infer<typeof OrgRoleSchema>;

export const SessionStatusSchema = z.enum(['open', 'paused', 'closed']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const TokenStatusSchema = z.enum([
  'waiting',
  'serving',
  'completed',
  'skipped',
  'cancelled',
]);
export type TokenStatus = z.infer<typeof TokenStatusSchema>;

export const SessionSnapshotSchema = z.strictObject({
  id: UuidSchema,
  org_id: UuidSchema,
  name: z.string().min(1).max(120),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: SessionStatusSchema,
  version: z.number().int().min(1),
  last_token_number: z.number().int().min(0),
  last_seq: z.number().int().min(0),
  public_channel: PublicChannelSchema,
  paused_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  created_at: z.string(),
});
export type SessionSnapshot = z.infer<typeof SessionSnapshotSchema>;

export const TokenSnapshotSchema = z.strictObject({
  id: UuidSchema,
  org_id: UuidSchema,
  session_id: UuidSchema,
  token_number: z.number().int().min(1),
  sort_seq: z.number().int().min(1),
  public_code: PublicCodeSchema,
  label: z.string().max(60).nullable(),
  status: TokenStatusSchema,
  interrupted: z.boolean(),
  serving_started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  skipped_reason: z.string().max(120).nullable(),
  created_at: z.string(),
});
export type TokenSnapshot = z.infer<typeof TokenSnapshotSchema>;

export const HealthResponseSchema = z.strictObject({
  ok: z.literal(true),
  timestamp: z.string().min(1),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
