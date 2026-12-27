/** Send again every email marked "failed", after you have fixed the cause. */
import { createApplication } from '../src/app.js';
import { loadConfigOrExit } from '../src/config/load.js';
import { errorMessage } from '../src/utils/errors.js';
import { createLogger } from '../src/utils/logger.js';

const config = loadConfigOrExit();
const { calls, emails } = createApplication(config, createLogger(config.LOG_LEVEL));

try {
  const failed = await calls.listByEmailStatus('failed', 500);
  let sent = 0;
  for (const { id } of failed) {
    if ((await calls.changeEmailStatus(id, 'failed', 'pending')) && (await emails.deliver(id))) sent++;
  }
  console.log(`Failed emails found: ${failed.length}. Sent now: ${sent}.`);
  if (sent < failed.length) process.exitCode = 1;
} catch (err) {
  console.error(errorMessage(err));
  process.exitCode = 1;
}
