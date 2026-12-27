import { Retell } from 'retell-sdk';
import { z } from 'zod';

/**
 * Official Retell check: HMAC of the exact raw body, keyed with the Retell API
 * key (the one with the "webhook" badge). Also rejects signatures over 5 minutes old.
 */
export async function isValidSignature(rawBody: string, apiKey: string, signature: string): Promise<boolean> {
  try {
    return await Retell.verify(rawBody, apiKey, signature);
  } catch {
    return false;
  }
}

// Only call_id is mandatory. If Retell ever changes the type of another field we
// store null for it rather than rejecting, and losing, the whole call.
const text = z.string().nullish().catch(null);
const number = z.number().nullish().catch(null);

const callSchema = z.object({
  call_id: z.string().min(1),
  agent_id: text,
  call_status: text,
  from_number: text,
  to_number: text,
  start_timestamp: number,
  end_timestamp: number,
  duration_ms: number,
  transcript: text,
  recording_url: text,
  call_analysis: z.record(z.string(), z.unknown()).nullish().catch(null),
});

export type RetellCall = z.infer<typeof callSchema>;

export const webhookEnvelopeSchema = z.object({ event: z.string().min(1) });

export const callEventSchema = z.object({
  event: z.enum(['call_started', 'call_ended', 'call_analyzed']),
  call: callSchema,
});

export type CallEvent = z.infer<typeof callEventSchema>;

export const SUPPORTED_EVENTS: readonly string[] = callEventSchema.shape.event.options;
