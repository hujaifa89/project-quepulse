import { z } from 'zod';
import { UuidSchema } from './common';

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const CreateOrgInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(120, 'Organization name must be at most 120 characters'),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidIanaTimezone, 'Invalid IANA timezone')
    .default('Asia/Dhaka'),
  defaultServiceMinutes: z.number().int().min(1).max(120).default(7),
  nearTurnThreshold: z.number().int().min(1).max(20).default(3),
});
export type CreateOrgInput = z.input<typeof CreateOrgInputSchema>;
export type CreateOrgParsedInput = z.infer<typeof CreateOrgInputSchema>;

export const OrganizationCreatedSchema = z.strictObject({
  id: UuidSchema,
  name: z.string().min(2).max(120),
  timezone: z.string().min(1).max(64),
  default_service_minutes: z.number().int().min(1).max(120),
  near_turn_threshold: z.number().int().min(1).max(20),
  role: z.literal('owner'),
  created_at: z.string(),
});

export const CreateOrgResponseSchema = z.strictObject({
  org: OrganizationCreatedSchema,
});
export type CreateOrgResponse = z.infer<typeof CreateOrgResponseSchema>;
