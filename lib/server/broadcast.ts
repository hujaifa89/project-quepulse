import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { logger } from './logger';

export interface BroadcastQueueChangedOptions {
  publicChannel: string;
  version: number;
  requestId: string;
  userId?: string | null;
  orgId?: string | null;
  action?: string;
}

/**
 * Best-effort server-side Supabase Realtime broadcast of `{ v: version }` on
 * `q:<public_channel>` after RPC success (DB-1 trigger fallback).
 * Never throws or fails the originating API mutation.
 */
export async function broadcastQueueChanged(
  supabase: SupabaseClient<Database>,
  opts: BroadcastQueueChangedOptions,
): Promise<boolean> {
  if (!opts.publicChannel || typeof opts.version !== 'number') {
    return false;
  }

  const topic = `q:${opts.publicChannel}`;
  const channel = supabase.channel(topic);

  try {
    if (typeof channel.httpSend === 'function') {
      const res = await channel.httpSend(
        'queue_changed',
        { v: opts.version },
        { timeout: 2000 },
      );
      if (!res.success) {
        logger.warn({
          requestId: opts.requestId,
          userId: opts.userId ?? null,
          orgId: opts.orgId ?? null,
          action: opts.action ?? 'realtime.broadcast',
          code: 'OK',
          detail: { topic, version: opts.version, status: res.status },
        });
        return false;
      }
      return true;
    }

    // Fallback for test doubles implementing channel.send() without httpSend()
    const sendResult = await channel.send({
      type: 'broadcast',
      event: 'queue_changed',
      payload: { v: opts.version },
    });
    return sendResult === 'ok';
  } catch (err) {
    logger.warn({
      requestId: opts.requestId,
      userId: opts.userId ?? null,
      orgId: opts.orgId ?? null,
      action: opts.action ?? 'realtime.broadcast',
      code: 'OK',
      detail: err instanceof Error ? err.message : 'broadcast failed',
    });
    return false;
  } finally {
    try {
      await supabase.removeChannel(channel);
    } catch {
      // ignore cleanup failures
    }
  }
}
