/** Read-only check of .env, Supabase and the Retell agent. Changes nothing and sends nothing. */
import { Retell } from 'retell-sdk';
import { loadConfigOrExit } from '../src/config/load.js';
import { CUSTOM_FIELDS } from '../src/integrations/retell/mapCall.js';
import { CallsRepository } from '../src/integrations/supabase/callsRepository.js';
import { CALL_COLUMNS } from '../src/types/call.js';
import { errorMessage } from '../src/utils/errors.js';

const config = loadConfigOrExit();
const ok = (m: string) => console.log(`OK    ${m}`);
const note = (m: string) => console.log(`NOTE  ${m}`);
const fail = (m: string) => {
  console.log(`FAIL  ${m}`);
  process.exitCode = 1;
};

ok('.env has every required value');

try {
  await new CallsRepository(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY).checkTable(CALL_COLUMNS);
  ok('Supabase: connected, and the calls table has the right columns');
} catch (err) {
  fail(`Supabase: ${errorMessage(err)}\n      Check SUPABASE_URL and SUPABASE_SECRET_KEY, and that database/migrations/001_create_calls.sql was run.`);
}

try {
  const client = new Retell({ apiKey: config.RETELL_API_KEY, timeout: 10_000, maxRetries: 1 });
  const agent = await client.agent.retrieve(config.RETELL_AGENT_ID);
  ok('Retell: API key works and the agent exists');

  const configured = new Set((agent.post_call_analysis_data ?? []).map((f) => f.name));
  const missing = Object.values(CUSTOM_FIELDS).filter((name) => !configured.has(name));
  if (missing.length) note(`Retell: post-call analysis fields not found on the agent: ${missing.join(', ')}`);
  else ok('Retell: all custom post-call analysis fields are configured');

  if (!agent.webhook_url) note('Retell: no agent webhook URL yet (expected until the backend has a public address)');
  else if (!agent.webhook_url.endsWith('/webhooks/retell')) fail('Retell: the agent webhook URL does not end with /webhooks/retell');
  else ok('Retell: the agent webhook URL ends with /webhooks/retell');
} catch (err) {
  fail(`Retell: ${errorMessage(err)}\n      Check RETELL_API_KEY and RETELL_AGENT_ID.`);
}

note('Resend: tested by "npm run simulate", which sends a real email to DEFAULT_SUPPORT_EMAIL');
