import { z } from 'zod';
import {
  SessionSnapshotSchema,
  TokenSnapshotSchema,
  UuidSchema,
} from './common';

export const SessionOrgSummarySchema = z.strictObject({
  id: UuidSchema,
  name: z.string().min(2).max(120),
  timezone: z.string().min(1).max(64),
  default_service_minutes: z.number().int().min(1).max(120),
  near_turn_threshold: z.number().int().min(1).max(20),
});
export type SessionOrgSummary = z.infer<typeof SessionOrgSummarySchema>;

export const SessionStateResponseSchema = z.strictObject({
  org: SessionOrgSummarySchema,
  session: SessionSnapshotSchema,
  serving_token: TokenSnapshotSchema.nullable(),
  waiting_tokens: z.array(TokenSnapshotSchema),
  waiting_count: z.number().int().min(0),
  recent_service_durations_sec: z.array(z.number().int().min(0)).max(5),
});
export type SessionStateResponse = z.infer<typeof SessionStateResponseSchema>;
