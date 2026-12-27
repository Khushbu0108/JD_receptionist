/**
 * Send a complete, correctly signed sample call to the running backend.
 *   npm run simulate             full details
 *   npm run simulate -- missing  caller gave very little information
 * With real keys in .env this writes a sample row to Supabase and sends one
 * real email to DEFAULT_SUPPORT_EMAIL. No phone call is made.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Retell } from 'retell-sdk';
import { loadConfigOrExit } from '../src/config/load.js';

const config = loadConfigOrExit();
const url = `http://localhost:${config.PORT}/webhooks/retell`;
const analyzed = process.argv.includes('missing') ? 'call_analyzed_missing_info' : 'call_analyzed';
const callId = `sim_${randomUUID()}`;

console.log(`Simulated call ${callId}\n`);
for (const [label, name] of [
  ['call_started', 'call_started'],
  ['call_ended', 'call_ended'],
  ['call_analyzed', analyzed],
  ['call_analyzed (duplicate)', analyzed],
] as const) {
  const payload = JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}.json`, import.meta.url), 'utf8'));
  Object.assign(payload.call, { call_id: callId, agent_id: config.RETELL_AGENT_ID });
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-retell-signature': await Retell.sign(body, config.RETELL_API_KEY) },
      body,
    });
    console.log(`${res.ok ? 'OK    ' : 'FAILED'} ${label}: HTTP ${res.status}`);
    if (!res.ok) process.exitCode = 1;
  } catch {
    console.error(`Could not reach ${url}. Start the backend first with: npm run dev`);
    process.exit(1);
  }
}
if (!process.exitCode) {
  console.log(`\nExpected: one row in the Supabase calls table and one email to ${config.DEFAULT_SUPPORT_EMAIL}.`);
} else {
  console.log('\nThe reason is in the terminal running the backend.');
}
