import type { CallData } from '../../types/call.js';
import type { RetellCall } from './webhook.js';

/** Extraction field names exactly as configured on the JD Telecom Retell agent. */
export const CUSTOM_FIELDS = {
  caller_details: 'caller_details',
  request_type: 'request_type',
  request_summary: 'request_summary',
  customer_name: 'customer_name',
  property_name: 'Property_name',
  property_address: 'property_address',
  callback_number: 'callback_number',
  customer_email: 'customer_email',
  issue_description: 'issue_description',
  urgency: 'urgency',
} as const;

/** Filler an AI extractor may write when the caller did not give an answer. */
const PLACEHOLDERS = new Set([
  '', '-', 'n/a', 'na', 'none', 'null', 'nil', 'undefined', 'unknown', 'unspecified',
  'not provided', 'not given', 'not specified', 'not mentioned', 'not available',
]);

type Fields = Record<string, unknown>;

const normalizeKey = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Exact key first, then ignoring case, spaces and underscores (Property_name / Property Name). */
function getField(fields: Fields, name: string): unknown {
  if (Object.hasOwn(fields, name)) return fields[name];
  const wanted = normalizeKey(name);
  return Object.entries(fields).find(([key]) => normalizeKey(key) === wanted)?.[1];
}

function toText(value: unknown): string | null {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return PLACEHOLDERS.has(trimmed.toLowerCase().replace(/\.$/, '')) ? null : trimmed;
}

function toBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

function toIso(ms: number | null | undefined): string | null {
  if (!ms || ms < 0) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toSeconds(call: RetellCall): number | null {
  const ms =
    call.duration_ms ??
    (call.start_timestamp && call.end_timestamp ? call.end_timestamp - call.start_timestamp : null);
  return ms === null || ms < 0 ? null : Math.round(ms / 1000);
}

/** Map a Retell call object to our columns. Anything Retell did not provide becomes null. */
export function mapCall(call: RetellCall): CallData {
  const analysis: Fields = call.call_analysis ?? {};
  const nested = analysis.custom_analysis_data;
  const custom: Fields = nested && typeof nested === 'object' && !Array.isArray(nested) ? (nested as Fields) : {};

  const field = (column: keyof typeof CUSTOM_FIELDS) => toText(getField(custom, CUSTOM_FIELDS[column]));
  // Retell's built-in results sit directly on call_analysis; also accept same-named custom fields.
  const preset = (name: string) => analysis[name] ?? getField(custom, name);
  const sentiment = preset('user_sentiment');

  return {
    retell_call_id: call.call_id,
    retell_agent_id: call.agent_id || null,
    caller_number: call.from_number || null,
    called_number: call.to_number || null,
    call_started_at: toIso(call.start_timestamp),
    call_ended_at: toIso(call.end_timestamp),
    duration: toSeconds(call),
    call_status: call.call_status || null,
    call_summary: toText(preset('call_summary')),
    call_successful: toBoolean(preset('call_successful')),
    // "Unknown" is a genuine Retell sentiment value, not a placeholder.
    user_sentiment: typeof sentiment === 'string' && sentiment ? sentiment : null,
    caller_details: field('caller_details'),
    request_type: field('request_type'),
    request_summary: field('request_summary'),
    customer_name: field('customer_name'),
    property_name: field('property_name'),
    property_address: field('property_address'),
    callback_number: field('callback_number'),
    customer_email: field('customer_email'),
    issue_description: field('issue_description'),
    urgency: field('urgency'),
    // Stored exactly as Retell sent it.
    full_transcript: call.transcript || null,
    recording_url: call.recording_url || null,
  };
}
