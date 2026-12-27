import { createApplication } from './app.js';
import { loadConfigOrExit } from './config/load.js';
import { createLogger } from './utils/logger.js';

const config = loadConfigOrExit();
const log = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');
const { app, emails } = createApplication(config, log);

const server = app.listen(config.PORT, (err?: Error) => {
  if (err) {
    const inUse = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(
      inUse
        ? `\nPort ${config.PORT} is already in use. Stop the other program, or set a different PORT in .env.\n`
        : `\nCould not start: ${err.message}\n`,
    );
    process.exit(1);
  }
  log.info(`Backend running at http://localhost:${config.PORT} (webhook path: /webhooks/retell)`);
  emails.start();
});

let stopping = false;
function shutdown(): void {
  if (stopping) return;
  stopping = true;
  log.info('shutting down');
  // Anything unfinished stays queued in Supabase and resumes at the next start.
  setTimeout(() => process.exit(0), 10_000).unref();
  server.close(() => void emails.stop().then(() => process.exit(0)));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
