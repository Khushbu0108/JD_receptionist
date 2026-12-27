import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Config } from '../config/env.js';
import { EmailError, type EmailSender } from '../integrations/resend/emailSender.js';
import type { CallsRepository } from '../integrations/supabase/callsRepository.js';
import { errorMessage } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';
import { buildCallEmail } from './callEmail.js';

const HOUR = 60 * 60 * 1000;
/** Resend remembers idempotency keys for 24 h; stop automatic retries safely inside that window. */
const AUTO_RETRY_WINDOW_MS = 23 * HOUR;
const STALE_SENDING_MS = 10 * 60 * 1000;

/**
 * Email states: pending -> sending -> sent
 *   temporary problem: back to pending, retried by processQueue()
 *   permanent problem: failed, needs a person (npm run emails:retry)
 */
export class EmailService {
  private readonly running = new Set<Promise<unknown>>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly calls: CallsRepository,
    private readonly sender: EmailSender,
    private readonly config: Config,
    private readonly log: Logger,
    /** Waits between quick retries inside one delivery */
    private readonly retryDelaysMs: readonly number[] = [2_000, 8_000],
  ) {}

  /** Send in the background, so the webhook can be acknowledged immediately. */
  deliverInBackground(id: string): void {
    this.track(this.deliver(id));
  }

  /** Send one queued email. Returns true only if this invocation sent it. */
  async deliver(id: string): Promise<boolean> {
    try {
      const call = await this.calls.changeEmailStatus(id, 'pending', 'sending');
      if (!call) return false; // someone else is sending it, or it was already sent

      const { EMAIL_FROM: from, DEFAULT_SUPPORT_EMAIL: to } = this.config;
      const content = buildCallEmail(call, {
        timeZone: this.config.TIMEZONE,
        includeRecordingLink: this.config.EMAIL_INCLUDE_RECORDING_LINK,
      });
      const message = { from, to, ...content };
      // Same call + same email = same key. Changing settings changes the content, hence the hash.
      const hash = createHash('sha256').update(JSON.stringify(message)).digest('hex').slice(0, 16);

      try {
        const emailId = await this.sendWithRetries(message, `jd-call/${call.id}/${hash}`);
        await this.calls.changeEmailStatus(id, 'sending', 'sent');
        this.log.info({ callId: call.retell_call_id, emailId }, 'call email sent');
        return true;
      } catch (err) {
        // If only the "sent" update failed, leave the row as sending: it is requeued
        // later, and Resend drops the repeat because the idempotency key is the same.
        if (!(err instanceof EmailError)) throw err;
        const next = err.temporary ? 'pending' : 'failed';
        this.log.error({ callId: call.retell_call_id, reason: err.message, emailStatus: next }, 'call email not sent');
        await this.calls.changeEmailStatus(id, 'sending', next);
        return false;
      }
    } catch (err) {
      this.log.error({ rowId: id, reason: errorMessage(err) }, 'email delivery interrupted; will be retried');
      return false;
    }
  }

  /** Retry anything still waiting: earlier temporary failures and work interrupted by a restart. */
  async processQueue(now = new Date()): Promise<void> {
    try {
      await this.calls.requeueStale(new Date(now.getTime() - STALE_SENDING_MS));
      for (const { id, created_at } of await this.calls.listByEmailStatus('pending')) {
        if (now.getTime() - new Date(created_at).getTime() > AUTO_RETRY_WINDOW_MS) {
          await this.calls.changeEmailStatus(id, 'pending', 'failed');
          this.log.error({ rowId: id }, 'email could not be sent within 23 hours; marked failed');
        } else {
          await this.deliver(id);
        }
      }
    } catch (err) {
      this.log.error({ reason: errorMessage(err) }, 'email queue check failed; will try again');
    }
  }

  start(intervalMs = 5 * 60 * 1000): void {
    let busy = false;
    const run = () => {
      if (busy) return;
      busy = true;
      this.track(this.processQueue().finally(() => (busy = false)));
    };
    run();
    this.timer = setInterval(run, intervalMs);
  }

  /** Stop the timer and wait for emails already in progress. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.idle();
  }

  async idle(): Promise<void> {
    while (this.running.size) await Promise.allSettled(this.running);
  }

  private track(work: Promise<unknown>): void {
    this.running.add(work);
    void work.finally(() => this.running.delete(work));
  }

  private async sendWithRetries(message: Parameters<EmailSender['send']>[0], key: string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.sender.send(message, key);
      } catch (err) {
        const delay = this.retryDelaysMs[attempt];
        if (!(err instanceof EmailError) || !err.temporary || delay === undefined) throw err;
        await sleep(delay);
      }
    }
  }
}
