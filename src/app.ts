import express, { type Express } from 'express';
import type { Config } from './config/env.js';
import { EmailSender } from './integrations/resend/emailSender.js';
import { CallsRepository } from './integrations/supabase/callsRepository.js';
import { errorHandler, notFound, requestLogger } from './middleware/http.js';
import { createRoutes } from './routes/index.js';
import { CallService } from './services/callService.js';
import { EmailService } from './services/emailService.js';
import type { Logger } from './utils/logger.js';

export interface Application {
  app: Express;
  calls: CallsRepository;
  emails: EmailService;
}

export function createApplication(config: Config, log: Logger, retryDelaysMs?: readonly number[]): Application {
  const calls = new CallsRepository(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY);
  const emails = new EmailService(calls, new EmailSender(config.RESEND_API_KEY), config, log, retryDelaysMs);
  const callService = new CallService(calls, emails, config.RETELL_AGENT_ID, log);

  const app = express();
  app.disable('x-powered-by');
  app.use(requestLogger(log));
  app.use(createRoutes(callService, config.RETELL_API_KEY));
  app.use(notFound);
  app.use(errorHandler(log));
  return { app, calls, emails };
}
