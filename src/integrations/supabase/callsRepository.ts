import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CallData, CallRow, EmailStatus } from '../../types/call.js';

/** Per-request limit, so a stalled database still lets us answer Retell within its 10 s timeout. */
const REQUEST_TIMEOUT_MS = 4_000;

export class DatabaseError extends Error {}

/** Every status change is a single conditional UPDATE, so concurrent webhooks cannot both win. */
export class CallsRepository {
  private readonly db: SupabaseClient;

  constructor(url: string, secretKey: string) {
    this.db = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) => {
          const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
          return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
        },
      },
    });
  }

  /** Create the row if this call is new; an existing row is left untouched. */
  async insertIfNew(call: CallData): Promise<void> {
    const { error } = await this.db
      .from('calls')
      .upsert(withoutNulls(call), { onConflict: 'retell_call_id', ignoreDuplicates: true });
    check('insert call', error);
  }

  /** Update a call that has not been analyzed yet, so late events never overwrite final data. */
  async updateBeforeAnalysis(call: CallData): Promise<void> {
    const { error } = await this.db
      .from('calls')
      .update(withoutNulls(call))
      .eq('retell_call_id', call.retell_call_id)
      .eq('email_status', 'not_ready');
    check('update call', error);
  }

  /** Save the final analysis and queue the email. Returns the row id, or null for a duplicate. */
  async completeAnalysis(call: CallData): Promise<string | null> {
    const { data, error } = await this.db
      .from('calls')
      .update({ ...withoutNulls(call), email_status: 'pending' })
      .eq('retell_call_id', call.retell_call_id)
      .eq('email_status', 'not_ready')
      .select('id');
    check('save analysis', error);
    return data?.[0]?.id ?? null;
  }

  /** Move an email between states. Returns the row only if it was still in `from`. */
  async changeEmailStatus(id: string, from: EmailStatus, to: EmailStatus): Promise<CallRow | null> {
    const { data, error } = await this.db
      .from('calls')
      .update({ email_status: to, ...(to === 'sent' ? { email_sent_at: new Date().toISOString() } : {}) })
      .eq('id', id)
      .eq('email_status', from)
      .select('*');
    check(`mark email ${to}`, error);
    return (data?.[0] as CallRow | undefined) ?? null;
  }

  /** Put emails that were interrupted mid-send (crash, lost connection) back in the queue. */
  async requeueStale(updatedBefore: Date): Promise<void> {
    const { error } = await this.db
      .from('calls')
      .update({ email_status: 'pending' })
      .eq('email_status', 'sending')
      .lt('updated_at', updatedBefore.toISOString());
    check('requeue interrupted emails', error);
  }

  async listByEmailStatus(status: EmailStatus, limit = 50): Promise<Pick<CallRow, 'id' | 'created_at'>[]> {
    const { data, error } = await this.db
      .from('calls')
      .select('id, created_at')
      .eq('email_status', status)
      .order('created_at', { ascending: true })
      .limit(limit);
    check('list emails', error);
    return data ?? [];
  }

  /** Read-only check that the table exists with the given columns. */
  async checkTable(columns: readonly string[]): Promise<void> {
    const { error } = await this.db.from('calls').select(columns.join(',')).limit(1);
    check('read calls table', error);
  }
}

const withoutNulls = (call: CallData): Partial<CallData> =>
  Object.fromEntries(Object.entries(call).filter(([, v]) => v !== null));

/** Keep only code and message: Postgres "details" can contain customer data. */
function check(action: string, error: { code?: string; message: string } | null): void {
  if (error) throw new DatabaseError(`Could not ${action}: ${error.code ? `[${error.code}] ` : ''}${error.message}`);
}
