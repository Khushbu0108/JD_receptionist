# JD Telecom AI phone receptionist: backend

Receives call events from the Retell AI receptionist, saves every call in Supabase, and emails the details to the JD Telecom office through Resend.

```
JD Telecom phone numbers -> Retell AI agent -> POST /webhooks/retell
                                                 1. verify the Retell signature
                                                 2. save the call in Supabase (table: calls)
                                                 3. acknowledge to Retell (HTTP 204)
                                                 4. email the office through Resend
```

It runs directly on macOS with Node.js and npm.

| Endpoint | Purpose |
|---|---|
| `GET /health` | Shows that the backend is running |
| `POST /webhooks/retell` | Receives `call_started`, `call_ended` and `call_analyzed` |

## What you need

- macOS with Node.js 22.12 or newer (check with `node -v`) and VS Code
- A Retell AI account with the receptionist agent
- A Supabase project
- A Resend account

## Set up on your Mac

Open this folder in VS Code, then choose **Terminal > New Terminal**.

**1. Install the packages**

```bash
npm install
```

**2. Create your `.env` file** (this never overwrites an existing one)

```bash
cp -n .env.example .env
```

**3. Fill in `.env`**

| Variable | Where to find it |
|---|---|
| `RETELL_API_KEY` | Retell dashboard > API Keys. Use the key with the **webhook** badge; no other key can verify webhooks. |
| `RETELL_AGENT_ID` | Retell dashboard > your agent. Calls from any other agent are ignored. |
| `SUPABASE_URL` | Supabase project settings, `https://<project>.supabase.co` |
| `SUPABASE_SECRET_KEY` | Supabase > Project Settings > API Keys > **secret** key, not the publishable key |
| `RESEND_API_KEY` | Resend > API Keys |
| `EMAIL_FROM` | A sender on a domain verified in Resend, for example `JD Telecom <calls@yourdomain.com>` |
| `DEFAULT_SUPPORT_EMAIL` | The office inbox that receives call emails |
| `BACKEND_PUBLIC_URL` | Leave blank until the backend has a public address. For your reference only. |
| `EMAIL_INCLUDE_RECORDING_LINK` | Leave `false` until recording links in emails are authorized |

`.env` is ignored by Git. Never put real keys in `.env.example`.

**4. Create the database table**

In Supabase, open **SQL Editor > New query**, paste all of [`database/migrations/001_create_calls.sql`](database/migrations/001_create_calls.sql), and click **Run**. Run it once.

If it says `relation "calls" already exists`, the project has a `calls` table from an earlier version. Keep that data by renaming the old table, then run the migration again:

```sql
alter table public.calls rename to calls_old;
```

**5. Check the setup** (read-only; changes and sends nothing)

```bash
npm run check:setup
```

## Run it

Start the backend. It restarts when you save a file; press `Ctrl+C` to stop.

```bash
npm run dev
```

Open <http://localhost:3000/health>, or run this in a second terminal:

```bash
curl http://localhost:3000/health
```

## Simulate a call

With `npm run dev` running, use a second terminal. No phone call is made, but this **does** add a sample row to your Supabase table and send one real email to `DEFAULT_SUPPORT_EMAIL`.

```bash
npm run simulate
```

To simulate a caller who gave almost no information:

```bash
npm run simulate -- missing
```

It also sends the final event twice, so you should see exactly one row and one email per run. To remove the samples afterwards, run this in the Supabase SQL Editor:

```sql
delete from public.calls where retell_call_id like 'sim_%';
```

## Run the tests

The tests need no keys, internet connection or running backend. They run the real Supabase and Resend SDKs against local stand-ins, and the real migration in an in-process PostgreSQL.

```bash
npm test
```

```bash
npm run typecheck
```

## Connect Retell

Retell cannot call `localhost`; it needs a public `https://` address, either from Render (below) or from a temporary tunnel such as ngrok for development.

1. In the Retell agent, open **Webhook settings**.
2. Set **Agent Level Webhook URL** to `https://<your-backend-address>/webhooks/retell`.
3. Keep the events `call_started`, `call_ended` and `call_analyzed` enabled.
4. Under post-call analysis, confirm that these names exist: `caller_details`, `request_type`, `request_summary`, `customer_name`, `Property_name`, `property_address`, `callback_number`, `customer_email`, `issue_description`, `urgency`. Call Summary, Call Successful and User Sentiment are Retell presets.
5. Run `npm run check:setup` again, then make a test call from the Retell dashboard.

Setting an agent-level URL replaces any account-level webhook for that agent.

## Configure Resend

1. In Resend, open **Domains**, add your domain, create the DNS records it shows, and wait until it is verified.
2. Set `EMAIL_FROM` to an address on that domain.

Before a domain is verified you can use `onboarding@resend.dev`, but Resend then delivers only to your own Resend account email.

## How calls and emails are handled

- **Missing information** is stored as `null` and shown as "Not provided". Nothing is guessed.
- **Duplicates:** `retell_call_id` is unique, and only the first `call_analyzed` for a call is accepted, so repeats never create another row or email.
- **Database down:** the webhook answers 500 and Retell delivers it again, up to 3 times. After a longer outage, the call is still in the Retell dashboard but is not imported automatically.
- **Email problems** never lose the call, because it is saved first. `email_status` shows where the email stands:

| `email_status` | Meaning |
|---|---|
| `not_ready` | Waiting for Retell's analysis |
| `pending` | Queued. Temporary problems are retried every 5 minutes for up to 23 hours. |
| `sending` | Being sent now |
| `sent` | Accepted by Resend |
| `failed` | Needs a person, for example because the sender domain is not verified |

After fixing the cause of `failed` emails, send them again:

```bash
npm run emails:retry
```

Resend recognizes repeats for 24 hours. For older failures, check the Resend dashboard first in case the email did arrive.

## Privacy

- Logs contain call IDs and results, never transcripts, contact details or keys.
- The table has row level security with no public access; only the server-side secret key can use it.
- Retell recording links may open for anyone who has them. Before setting `EMAIL_INCLUDE_RECORDING_LINK=true`, get approval and consider enabling signed URLs on the Retell agent. Signed links expire.

## Deploy to Render (later, after approval)

1. Push this repository to GitHub.
2. In Render, create a **Web Service** from the repository, with these settings:
   - Runtime: **Node**
   - Build command: `npm ci --include=dev && npm run build`
   - Start command: `npm start`
   - Health check path: `/health`
3. Add the variables from `.env` under **Environment**, with `NODE_ENV=production`. Do not add `PORT`; Render sets it.
4. Use an instance type that stays on. One that sleeps when idle can miss Retell's 10-second limit and delays email retries.
5. Set the Retell webhook URL to `https://<service>.onrender.com/webhooks/retell`.

You can run the production build on your Mac first:

```bash
npm run build
```

```bash
npm start
```

## Add company phone numbers (later, after approval)

The backend needs no changes: every number uses the same agent, and `called_number` records which line was called. After owner approval:

1. Connect or forward each toll-free, carrier/T-Mobile and SIP trunk line to Retell, following Retell's instructions for that type of line.
2. Assign the receptionist agent as the inbound agent for each number.
3. Move one low-traffic number first, call it, check the row and email, then continue with the others.

## Troubleshooting

| Message | What to do |
|---|---|
| `Configuration problem in .env` | Fill in the variables it lists, then save the file |
| `Port 3000 is already in use` | Stop the other terminal with `Ctrl+C`, or set `PORT=3001` in `.env` |
| `Invalid webhook signature` (401) | `RETELL_API_KEY` is not the key with the webhook badge |
| `ignored: call is from a different agent` | Correct `RETELL_AGENT_ID` |
| `Could not find the table 'public.calls'` | Run the migration (step 4) |
| `Resend validation_error` | Verify the sender domain in Resend, then run `npm run emails:retry` |

## Project layout

```
src/
  server.ts, app.ts      start-up and wiring
  config/                .env validation
  routes/ controllers/ middleware/
  services/              call processing, email template, sending and retries
  integrations/          retell/  supabase/  resend/
database/migrations/     SQL to run in Supabase
scripts/                 check:setup, simulate, emails:retry
tests/                   unit, integration, sample webhook payloads
```
