import { readFileSync } from 'node:fs';

export const AGENT_ID = 'agent_jd_telecom_test';

export function fixture(name: string): any {
  return JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
}

export const TEST_ENV = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  RETELL_API_KEY: 'key_test_only',
  RETELL_AGENT_ID: AGENT_ID,
  SUPABASE_URL: 'http://127.0.0.1:1',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only',
  RESEND_API_KEY: 're_test_only',
  EMAIL_FROM: 'JD Telecom <calls@example.com>',
  DEFAULT_SUPPORT_EMAIL: 'office@example.com',
};
