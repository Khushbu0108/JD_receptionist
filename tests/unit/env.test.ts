import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { TEST_ENV } from '../helpers/fixtures.js';

describe('loadConfig', () => {
  it('applies defaults, treating blank values as unset', () => {
    const c = loadConfig({ ...TEST_ENV, PORT: '', TIMEZONE: '', BACKEND_PUBLIC_URL: '' });
    expect(c).toMatchObject({ PORT: 3000, TIMEZONE: 'America/Chicago', EMAIL_INCLUDE_RECORDING_LINK: false });
    expect(c.BACKEND_PUBLIC_URL).toBeUndefined();
  });

  it('names every missing variable at once', () => {
    let message = '';
    try {
      loadConfig({ RETELL_API_KEY: '' });
    } catch (err) {
      message = (err as Error).message;
    }
    for (const name of ['RETELL_API_KEY', 'RETELL_AGENT_ID', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'DEFAULT_SUPPORT_EMAIL']) {
      expect(message).toContain(`${name}: is missing`);
    }
  });

  it('never prints the value of an invalid variable', () => {
    expect(() => loadConfig({ ...TEST_ENV, SUPABASE_URL: 'my-private-value' })).toThrow(/^(?!.*my-private-value).*$/s);
  });

  it('rejects the Supabase publishable key and accepts a pasted REST URL', () => {
    expect(() => loadConfig({ ...TEST_ENV, SUPABASE_SECRET_KEY: 'sb_publishable_x' })).toThrow('publishable');
    expect(loadConfig({ ...TEST_ENV, SUPABASE_URL: 'https://abc.supabase.co/rest/v1/' }).SUPABASE_URL).toBe('https://abc.supabase.co');
  });
});
