import { pino, type Logger } from 'pino';

export type { Logger };

/**
 * We log IDs and outcomes, never call content. The redaction list is a safety
 * net in case an object with sensitive fields is ever passed to the logger.
 */
const SENSITIVE = [
  'authorization', 'apiKey', 'RETELL_API_KEY', 'SUPABASE_SECRET_KEY', 'RESEND_API_KEY',
  'transcript', 'full_transcript', 'recording_url', 'customer_name', 'customer_email', 'callback_number', 'caller_number',
];

export function createLogger(level: string, pretty = false): Logger {
  return pino({
    level,
    base: { service: 'jd-telecom-receptionist' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: SENSITIVE.flatMap((k) => [k, `*.${k}`]), censor: '[REDACTED]' },
    ...(pretty
      ? { transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname,service', translateTime: 'SYS:HH:MM:ss' } } }
      : {}),
  });
}
