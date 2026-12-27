import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';

/**
 * Local stand-ins for the two cloud services, so tests use the real Supabase
 * and Resend SDKs without credentials or internet access.
 *  - Supabase: the few REST calls we make, backed by in-process PostgreSQL
 *    (PGlite) running the real migration as the real service_role.
 *  - Resend: POST /emails, including idempotency-key behavior.
 */
export async function startFakeCloud(port = 0) {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await db.exec(await readFile(new URL('../../database/migrations/001_create_calls.sql', import.meta.url), 'utf8'));

  const emails: { key: string; body: Record<string, string> }[] = [];
  const state = {
    databaseDown: false,
    /** Responses for the next Resend requests; empty means success. */
    resendErrors: [] as { status: number; name: string }[],
    resendRequests: 0,
  };

  async function supabase(req: IncomingMessage, url: URL, body: Record<string, unknown>) {
    const params: unknown[] = [];
    const bind = (v: unknown) => `$${params.push(v)}`;
    const identifier = (s: string) => {
      if (!/^[a-z_]+$/.test(s)) throw new Error(`unexpected identifier ${s}`);
      return s;
    };
    const columns = (url.searchParams.get('select') ?? '*').split(',').map((c) => (c === '*' ? c : identifier(c))).join(',');
    const where = () => {
      const conditions = [...url.searchParams]
        .filter(([k]) => !['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k))
        .map(([column, filter]) => {
          const [, op, value] = /^(eq|lt)\.(.*)$/s.exec(filter)!;
          return `${identifier(column)} ${op === 'eq' ? '=' : '<'} ${bind(value)}`;
        });
      return conditions.length ? `where ${conditions.join(' and ')}` : '';
    };

    let sql: string;
    if (req.method === 'POST') {
      if (!String(req.headers.prefer).includes('resolution=ignore-duplicates')) throw new Error('expected ignore-duplicates');
      const keys = Object.keys(body).map(identifier);
      sql = `insert into public.calls (${keys}) values (${keys.map((k) => bind(body[k]))})
             on conflict (${identifier(url.searchParams.get('on_conflict')!)}) do nothing`;
    } else if (req.method === 'PATCH') {
      const set = Object.entries(body).map(([k, v]) => `${identifier(k)} = ${bind(v)}`);
      sql = `update public.calls set ${set} ${where()} returning ${columns}`;
    } else {
      const order = url.searchParams.get('order');
      sql = `select ${columns} from public.calls ${where()} ${order ? `order by ${identifier(order.split('.')[0]!)}` : ''}
             limit ${Number(url.searchParams.get('limit') ?? 1000)}`;
    }
    return db.transaction(async (tx) => {
      await tx.exec('set local role service_role');
      return (await tx.query(sql, params)).rows;
    });
  }

  const server = createServer(async (req, res) => {
    const reply = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
      const url = new URL(req.url!, 'http://localhost');

      if (url.pathname === '/emails') {
        state.resendRequests++;
        const failure = state.resendErrors.shift();
        if (failure) return reply(failure.status, { statusCode: failure.status, name: failure.name, message: 'simulated' });
        const key = String(req.headers['idempotency-key']);
        if (!emails.some((e) => e.key === key)) emails.push({ key, body });
        return reply(200, { id: `email_${emails.findIndex((e) => e.key === key) + 1}` });
      }
      if (url.pathname === '/rest/v1/calls') {
        if (state.databaseDown) return reply(503, { code: 'PGRST000', message: 'simulated outage' });
        return reply(200, await supabase(req, url, body));
      }
      reply(404, { message: 'not found' });
    } catch (err) {
      const { code, message } = err as { code?: string; message: string };
      reply(400, { code, message });
    }
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    db,
    emails,
    state,
    async reset() {
      await db.exec('truncate public.calls');
      emails.length = 0;
      Object.assign(state, { databaseDown: false, resendErrors: [], resendRequests: 0 });
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}

export type FakeCloud = Awaited<ReturnType<typeof startFakeCloud>>;
