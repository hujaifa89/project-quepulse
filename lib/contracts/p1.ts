import { z } from 'zod';
import {
  ExpectedVersionSchema,
  IdempotencyKeySchema,
  OrgRoleSchema,
  SessionSnapshotSchema,
  SessionStatusSchema,
  TokenSnapshotSchema,
  UuidSchema,
} from './common';

export const TokenIdParamSchema = z.strictObject({
  id: UuidSchema,
});
export type TokenIdParam = z.infer<typeof TokenIdParamSchema>;

export const RecallTokenInputSchema = z.strictObject({
  expectedVersion: ExpectedVersionSchema,
  idempotencyKey: IdempotencyKeySchema,
});
export type RecallTokenInput = z.infer<typeof RecallTokenInputSchema>;

export const RecallTokenResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
  token: TokenSnapshotSchema,
});
export type RecallTokenResponse = z.infer<typeof RecallTokenResponseSchema>;

export const CancelTokenInputSchema = z.strictObject({
  expectedVersion: ExpectedVersionSchema,
  idempotencyKey: IdempotencyKeySchema,
});
export type CancelTokenInput = z.infer<typeof CancelTokenInputSchema>;

export const CancelTokenResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
  token: TokenSnapshotSchema,
});
export type CancelTokenResponse = z.infer<typeof CancelTokenResponseSchema>;

export const UndoLastActionInputSchema = z.strictObject({
  expectedVersion: ExpectedVersionSchema,
  idempotencyKey: IdempotencyKeySchema,
});
export type UndoLastActionInput = z.infer<typeof UndoLastActionInputSchema>;

export const UndoLastActionResponseSchema = z.strictObject({
  replayed: z.boolean(),
  session: SessionSnapshotSchema,
  undone_action: z.enum(['queue.complete', 'queue.skip']),
  serving_token: TokenSnapshotSchema.nullable(),
});
export type UndoLastActionResponse = z.infer<typeof UndoLastActionResponseSchema>;

export const StaffInviteEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254, 'Email address is too long.');

export const AddMemberByEmailInputSchema = z.strictObject({
  email: StaffInviteEmailSchema,
  role: OrgRoleSchema.default('receptionist'),
});

export const AddMemberByUserIdInputSchema = z.strictObject({
  userId: UuidSchema,
  role: OrgRoleSchema.default('receptionist'),
});

export const AddMemberInputSchema = z.union([
  AddMemberByEmailInputSchema,
  AddMemberByUserIdInputSchema,
]);
export type AddMemberInput = z.input<typeof AddMemberInputSchema>;
export type AddMemberParsedInput = z.infer<typeof AddMemberInputSchema>;

export const AddMemberResponseSchema = z.strictObject({
  added: z.boolean(),
  org_id: UuidSchema,
  user_id: UuidSchema,
  role: OrgRoleSchema,
  created_at: z.string(),
  email: z.string().email().optional(),
  invited: z.boolean().optional(),
});
export type AddMemberResponse = z.infer<typeof AddMemberResponseSchema>;

export const OrgReportsQuerySchema = z.strictObject({
  days: z.coerce.number().int().min(1).max(365).default(30),
});
export type OrgReportsQuery = z.input<typeof OrgReportsQuerySchema>;
export type OrgReportsParsedQuery = z.infer<typeof OrgReportsQuerySchema>;

export const OrgReportDayRowSchema = z.strictObject({
  day: z.string(),
  total_tokens: z.number().int().min(0),
  completed_tokens: z.number().int().min(0),
  skipped_tokens: z.number().int().min(0),
  cancelled_tokens: z.number().int().min(0),
});

export const OrgReportPeakHourRowSchema = z.strictObject({
  hour: z.number().int().min(0).max(23),
  token_count: z.number().int().min(0),
});

export const OrgReportsResponseSchema = z.strictObject({
  org_id: UuidSchema,
  timezone: z.string().min(1).max(64),
  window_days: z.number().int().min(1).max(365),
  total_tokens: z.number().int().min(0),
  avg_service_seconds: z.number().int().min(0).nullable(),
  avg_wait_seconds: z.number().int().min(0).nullable(),
  tokens_per_day: z.array(OrgReportDayRowSchema),
  peak_hours: z.array(OrgReportPeakHourRowSchema),
});
export type OrgReportsResponse = z.infer<typeof OrgReportsResponseSchema>;

export const AuditLogsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AuditLogsQuery = z.input<typeof AuditLogsQuerySchema>;
export type AuditLogsParsedQuery = z.infer<typeof AuditLogsQuerySchema>;

export const AuditLogRowSchema = z.strictObject({
  id: z.number().int().min(1),
  org_id: UuidSchema,
  session_id: UuidSchema.nullable(),
  actor_id: UuidSchema.nullable(),
  action: z.string().min(1),
  token_id: UuidSchema.nullable(),
  idempotency_key: UuidSchema.nullable(),
  details: z.unknown(),
  created_at: z.string(),
});

export const AuditLogsResponseSchema = z.strictObject({
  org_id: UuidSchema,
  logs: z.array(AuditLogRowSchema),
});
export type AuditLogsResponse = z.infer<typeof AuditLogsResponseSchema>;

export const AdminOverviewRowSchema = z.strictObject({
  total_organizations: z.number().int().min(0),
  active_sessions: z.number().int().min(0),
  sessions_today_utc: z.number().int().min(0),
  tokens_today_utc: z.number().int().min(0),
  valid_services_today_utc: z.number().int().min(0),
  interrupted_services_today_utc: z.number().int().min(0),
  generated_at: z.string(),
});

export const AdminOrgSummaryRowSchema = z.strictObject({
  org_id: UuidSchema,
  org_name: z.string(),
  timezone: z.string(),
  created_at: z.string(),
  member_count: z.number().int().min(0),
  active_session_status: SessionStatusSchema.nullable(),
  tokens_today_utc: z.number().int().min(0),
});

export const AdminOverviewResponseSchema = z.strictObject({
  overview: AdminOverviewRowSchema,
  organizations: z.array(AdminOrgSummaryRowSchema),
});
export type AdminOverviewResponse = z.infer<typeof AdminOverviewResponseSchema>;
