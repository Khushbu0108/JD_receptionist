import { config as loadDotenv } from 'dotenv';
import { ConfigError, loadConfig, type Config } from './env.js';

/** Load .env and validate it; on a problem print a readable message and exit. */
export function loadConfigOrExit(): Config {
  loadDotenv({ quiet: true });
  try {
    return loadConfig();
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(`\n${err.message}\n\nEdit the .env file in the project folder, save it, and run the command again.\n`);
    process.exit(1);
  }
}
