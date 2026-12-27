import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { TEST_ENV } from '../helpers/fixtures.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const start = (env: Record<string, string>) =>
  spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: root, env: { PATH: process.env.PATH, ...env } });

async function freePort(): Promise<number> {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

it('starts as a real process, answers /health and shuts down cleanly', async () => {
  const port = await freePort();
  const child = start({ ...TEST_ENV, PORT: String(port) });
  const exited = once(child, 'exit');
  try {
    await expect
      .poll(() => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.status, () => 0), { timeout: 15_000 })
      .toBe(200);
  } finally {
    child.kill('SIGTERM');
  }
  expect((await exited)[0]).toBe(0);
});

it('explains an invalid configuration instead of crashing with a stack trace', async () => {
  const child = start({ ...TEST_ENV, RESEND_API_KEY: '', PORT: '0' });
  let output = '';
  child.stderr.on('data', (chunk) => (output += chunk));
  const [code] = await once(child, 'close');
  expect(code).toBe(1);
  expect(output).toContain('RESEND_API_KEY');
  expect(output).not.toContain('    at ');
});
