import { describe, expect, it } from 'vitest';
import { mapCall } from '../../src/integrations/retell/mapCall.js';
import { callEventSchema } from '../../src/integrations/retell/webhook.js';
import { buildCallEmail } from '../../src/services/callEmail.js';
import type { CallRow } from '../../src/types/call.js';
import { fixture } from '../helpers/fixtures.js';

const row = (changes: Partial<CallRow> = {}, name = 'call_analyzed'): CallRow => ({
  ...mapCall(callEventSchema.parse(fixture(name)).call),
  id: '1', email_status: 'sending', email_sent_at: null, created_at: '', updated_at: '',
  ...changes,
});
const opts = { timeZone: 'America/Chicago', includeRecordingLink: false };

describe('buildCallEmail', () => {
  it('contains every requested detail in both versions', () => {
    const call = row();
    const { subject, text, html } = buildCallEmail(call, opts);
    expect(subject).toBe('New Customer Call – Maria Lopez – Technical Support');
    for (const body of [text, html]) {
      for (const value of ['Maria Lopez', '(512) 555-0199', call.customer_email!, 'Hampton Inn', call.property_address!,
        'Technical Support', 'High', call.issue_description!, '3 min 14 sec', 'Dec 17, 2025', 'CST', 'Thank you for calling JD Telecom']) {
        expect(body).toContain(value);
      }
    }
    expect(text).toContain(call.full_transcript);
    expect(html).toContain('Urgent request');
  });

  it('labels missing values and invents nothing', () => {
    const empty = Object.fromEntries(Object.keys(row()).map((k) => [k, null])) as unknown as CallRow;
    const { subject, text } = buildCallEmail({ ...empty, retell_call_id: 'c1' }, opts);
    expect(subject).toBe('New Customer Call – Name not provided – Request type not provided');
    expect(text.match(/Not provided/g)).toHaveLength(14);
  });

  it('includes the recording only when authorized and https', () => {
    const url = row().recording_url!;
    expect(buildCallEmail(row(), opts).html).not.toContain(url);
    expect(buildCallEmail(row(), { ...opts, includeRecordingLink: true }).html).toContain(url);
    expect(buildCallEmail(row({ recording_url: 'javascript:alert(1)' }), { ...opts, includeRecordingLink: true }).html).not.toContain('javascript:');
  });

  it('escapes HTML and keeps the subject on one line', () => {
    const { subject, html } = buildCallEmail(row({ customer_name: '<img src=x>\r\nBcc: a@b.c' }), opts);
    expect(html).not.toContain('<img');
    expect(subject).not.toMatch(/[\r\n]/);
  });
});
