import { z } from 'zod';
import {
  PublicChannelSchema,
  PublicCodeSchema,
  SessionStatusSchema,
  TokenStatusSchema,
} from './common';

export const PublicCodeParamSchema = z.strictObject({
  code: PublicCodeSchema,
});
export type PublicCodeParam = z.infer<typeof PublicCodeParamSchema>;

export const PUBLIC_PROJECTION_KEYS = [
  'found',
  'org_name',
  'channel',
  'session_status',
  'session_version',
  'token_number',
  'token_status',
  'serving_number',
  'serving_elapsed_seconds',
  'people_ahead',
  'sample_size',
  'avg_service_seconds',
  'service_stddev_seconds',
  'default_service_seconds',
  'near_turn_threshold',
  'server_time',
] as const;

export const PublicTokenStatusFoundSchema = z.strictObject({
  found: z.literal(true),
  org_name: z.string().min(1).max(120),
  channel: PublicChannelSchema,
  session_status: SessionStatusSchema,
  session_version: z.number().int().min(1),
  token_number: z.number().int().min(1),
  token_status: TokenStatusSchema,
  serving_number: z.number().int().min(1).nullable(),
  serving_elapsed_seconds: z.number().int().min(0).nullable(),
  people_ahead: z.number().int().min(0),
  sample_size: z.number().int().min(0).max(5),
  avg_service_seconds: z.number().int().min(0).nullable(),
  service_stddev_seconds: z.number().int().min(0),
  default_service_seconds: z.number().int().min(60).max(7200),
  near_turn_threshold: z.number().int().min(1).max(20),
  server_time: z.string().min(1),
});
export type PublicTokenStatusFound = z.infer<typeof PublicTokenStatusFoundSchema>;

export const PublicTokenStatusNotFoundSchema = z.strictObject({
  found: z.literal(false),
});
export type PublicTokenStatusNotFound = z.infer<typeof PublicTokenStatusNotFoundSchema>;

export const PublicTokenProjectionSchema = z.discriminatedUnion('found', [
  PublicTokenStatusFoundSchema,
  PublicTokenStatusNotFoundSchema,
]);
export type PublicTokenProjection = z.infer<typeof PublicTokenProjectionSchema>;

/**
 * HTTP 200 payload returned by GET /api/public/token/:code when found=true.
 * Unknown/malformed/expired (>12h) requests return HTTP 404 with ApiErrorResponseSchema (code: NOT_FOUND).
 */
export const PublicTokenApiResponseSchema = PublicTokenStatusFoundSchema;
export type PublicTokenApiResponse = PublicTokenStatusFound;
