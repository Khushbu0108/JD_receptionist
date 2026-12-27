import { Resend } from 'resend';

export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export class EmailError extends Error {
  constructor(
    message: string,
    /** true when the same request may succeed later without anyone changing anything */
    readonly temporary: boolean,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;
const TEMPORARY = new Set([
  'rate_limit_exceeded', 'daily_quota_exceeded', 'concurrent_idempotent_requests',
  'internal_server_error', 'service_unavailable', 'application_error',
]);

export class EmailSender {
  private readonly client: Resend;

  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  /** Resend ignores repeats of the same idempotency key for 24 hours, so retrying is safe. */
  async send(message: EmailMessage, idempotencyKey: string): Promise<string> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new EmailError('Resend did not respond in time', true)), TIMEOUT_MS);
    });
    try {
      const { data, error } = await Promise.race([this.client.emails.send(message, { idempotencyKey }), timeout]);
      if (error) {
        const temporary = TEMPORARY.has(error.name) || error.statusCode === 429 || (error.statusCode ?? 0) >= 500;
        throw new EmailError(`Resend ${error.name}: ${error.message}`, temporary);
      }
      return data.id;
    } catch (err) {
      if (err instanceof EmailError) throw err;
      throw new EmailError(`Resend request failed: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      clearTimeout(timer);
    }
  }
}
