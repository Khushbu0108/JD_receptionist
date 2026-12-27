import { Retell } from 'retell-sdk';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApplication, type Application } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { CALL_COLUMNS } from '../../src/types/call.js';
import { createLogger } from '../../src/utils/logger.js';
import { startFakeCloud, type FakeCloud } from '../helpers/fakeCloud.js';
import { fixture, TEST_ENV } from '../helpers/fixtures.js';

let cloud: FakeCloud;
let application: Application;

beforeAll(async () => {
  cloud = await startFakeCloud();
  vi.stubEnv('RESEND_BASE_URL', cloud.url);
  const config = loadConfig({ ...TEST_ENV, SUPABASE_URL: cloud.url });
  application = createApplication(config, createLogger('silent'), [1, 1]);
});
beforeEach(() => cloud.reset());
afterEach(() => application.emails.idle());
afterAll(async () => {
  vi.unstubAllEnvs();
  await cloud.close();
});

async function post(payload: unknown, signature?: string) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const res = await request(application.app)
    .post('/webhooks/retell')
    .set('content-type', 'application/json')
    .set('x-retell-signature', signature ?? (await Retell.sign(body, TEST_ENV.RETELL_API_KEY)))
    .send(body);
  return res.status;
}
const deliver = async (payload: unknown) => {
  const status = await post(payload);
  await application.emails.idle();
  return status;
};
const rows = async () => (await cloud.db.query<Record<string, any>>('select * from public.calls')).rows;

describe('GET /health', () => {
  it('reports that the backend is running', async () => {
    const res = await request(application.app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('signature and payload checks', () => {
  it('rejects missing, wrong, tampered and expired signatures, and stores nothing', async () => {
    const payload = fixture('call_analyzed');
    const body = JSON.stringify(payload);
    const noHeader = await request(application.app).post('/webhooks/retell').send(payload);
    expect(noHeader.status).toBe(401);
    expect(await post(payload, 'v=1,d=abc')).toBe(401);
    expect(await post(payload, await Retell.sign(body, 'another_key'))).toBe(401);
    expect(await post(`${body} `, await Retell.sign(body, TEST_ENV.RETELL_API_KEY))).toBe(401);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 6 * 60_000 });
    const expired = await Retell.sign(body, TEST_ENV.RETELL_API_KEY);
    vi.useRealTimers();
    expect(await post(payload, expired)).toBe(401);
    expect(await rows()).toHaveLength(0);
  });

  it('answers 400 to signed but invalid payloads', async () => {
    expect(await post('not json')).toBe(400);
    expect(await post({ hello: 1 })).toBe(400);
    expect(await post({ event: 'call_ended', call: {} })).toBe(400);
  });

  it('acknowledges but ignores other events and other agents', async () => {
    expect(await deliver({ event: 'transcript_updated', call: { call_id: 'x' } })).toBe(204);
    const other = fixture('call_analyzed');
    other.call.agent_id = 'agent_other';
    expect(await deliver(other)).toBe(204);
    expect(await rows()).toHaveLength(0);
  });
});

describe('call lifecycle', () => {
  it('saves started and ended events without sending an email', async () => {
    expect(await deliver(fixture('call_started'))).toBe(204);
    expect(await rows()).toMatchObject([{ call_status: 'ongoing', email_status: 'not_ready' }]);
    expect(await deliver(fixture('call_ended'))).toBe(204);
    expect(await rows()).toMatchObject([{ call_status: 'ended', email_status: 'not_ready' }]);
    expect(cloud.state.resendRequests).toBe(0);
  });

  it('saves the analysis, then emails the office', async () => {
    const payload = fixture('call_analyzed');
    await deliver(fixture('call_started'));
    await deliver(fixture('call_ended'));
    expect(await deliver(payload)).toBe(204);

    const saved = await rows();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      customer_name: 'Maria Lopez', property_name: 'Hampton Inn', call_successful: true, duration: 194,
      full_transcript: payload.call.transcript, email_status: 'sent',
    });
    expect(saved[0]!.email_sent_at).toBeInstanceOf(Date);
    expect(cloud.emails).toHaveLength(1);
    expect(cloud.emails[0]!.body).toMatchObject({
      to: TEST_ENV.DEFAULT_SUPPORT_EMAIL, from: TEST_ENV.EMAIL_FROM,
      subject: 'New Customer Call – Maria Lopez – Technical Support',
    });
  });

  it('handles missing information', async () => {
    expect(await deliver(fixture('call_analyzed_missing_info'))).toBe(204);
    expect(await deliver({ event: 'call_analyzed', call: { call_id: 'only_an_id' } })).toBe(204);
    const bare = (await rows()).find((r) => r.retell_call_id === 'only_an_id');
    expect(bare).toMatchObject({ customer_name: null, urgency: null, call_summary: null, email_status: 'sent' });
    expect(cloud.emails).toHaveLength(2);
  });

  it('does not let late events overwrite the final data', async () => {
    await deliver(fixture('call_analyzed'));
    const before = await rows();
    await deliver(fixture('call_started'));
    await deliver(fixture('call_ended'));
    expect(await rows()).toEqual(before);
  });
});

describe('duplicates', () => {
  it('stores one row and sends one email for repeated and simultaneous deliveries', async () => {
    const payload = fixture('call_analyzed');
    expect(await Promise.all(Array.from({ length: 8 }, () => post(payload)))).toEqual(Array(8).fill(204));
    await application.emails.idle();
    await deliver(payload);
    await application.emails.processQueue();
    expect(await rows()).toHaveLength(1);
    expect(cloud.state.resendRequests).toBe(1);
  });
});

describe('failures', () => {
  it('answers 500 when the database is down, then succeeds when Retell retries', async () => {
    cloud.state.databaseDown = true;
    expect(await deliver(fixture('call_analyzed'))).toBe(500);
    expect(cloud.state.resendRequests).toBe(0);
    cloud.state.databaseDown = false;
    expect(await deliver(fixture('call_analyzed'))).toBe(204);
    expect(cloud.emails).toHaveLength(1);
  });

  it('retries a temporary Resend error straight away', async () => {
    cloud.state.resendErrors = [{ status: 429, name: 'rate_limit_exceeded' }];
    await deliver(fixture('call_analyzed'));
    expect(await rows()).toMatchObject([{ email_status: 'sent' }]);
    expect(cloud.state.resendRequests).toBe(2);
  });

  it('keeps the email queued during a longer outage and sends it later', async () => {
    cloud.state.resendErrors = Array(3).fill({ status: 500, name: 'internal_server_error' });
    expect(await deliver(fixture('call_analyzed'))).toBe(204);
    expect(await rows()).toMatchObject([{ email_status: 'pending', email_sent_at: null }]);
    await application.emails.processQueue();
    expect(await rows()).toMatchObject([{ email_status: 'sent' }]);
    expect(cloud.emails).toHaveLength(1);
  });

  it('marks a permanent Resend error as failed without repeating it', async () => {
    cloud.state.resendErrors = [{ status: 403, name: 'validation_error' }];
    await deliver(fixture('call_analyzed'));
    await application.emails.processQueue();
    expect(await rows()).toMatchObject([{ email_status: 'failed', customer_name: 'Maria Lopez' }]);
    expect(cloud.state.resendRequests).toBe(1);
  });

  it('recovers an email interrupted mid-send without sending it twice', async () => {
    await deliver(fixture('call_analyzed'));
    // As if the process died after Resend accepted the email but before we recorded it.
    await cloud.db.exec(`update public.calls set email_status = 'sending', email_sent_at = null`);
    await application.emails.processQueue(new Date(Date.now() + 11 * 60_000));
    expect(await rows()).toMatchObject([{ email_status: 'sent' }]);
    expect(cloud.state.resendRequests).toBe(2);
    expect(cloud.emails).toHaveLength(1); // same idempotency key: Resend dropped the repeat
  });

  it('stops automatic retries after 23 hours', async () => {
    cloud.state.resendErrors = Array(3).fill({ status: 500, name: 'internal_server_error' });
    await deliver(fixture('call_analyzed'));
    await application.emails.processQueue(new Date(Date.now() + 24 * 3_600_000));
    expect(await rows()).toMatchObject([{ email_status: 'failed' }]);
  });
});

describe('database schema', () => {
  it('has exactly the expected columns', async () => {
    const { rows: columns } = await cloud.db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'calls'`,
    );
    expect(columns.map((c) => c.column_name).sort()).toEqual([...CALL_COLUMNS].sort());
    await expect(application.calls.checkTable(CALL_COLUMNS)).resolves.toBeUndefined();
  });

  it('is not readable with the public API roles', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(
        cloud.db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query('select * from public.calls');
        }),
      ).rejects.toThrow('permission denied');
    }
  });
});
