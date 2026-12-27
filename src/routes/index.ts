import express, { Router } from 'express';
import { healthController } from '../controllers/healthController.js';
import { retellWebhookController } from '../controllers/webhookController.js';
import { verifyRetellSignature } from '../middleware/retellSignature.js';
import type { CallService } from '../services/callService.js';

export function createRoutes(callService: CallService, retellApiKey: string): Router {
  const router = Router();
  router.get('/health', healthController);
  router.post(
    '/webhooks/retell',
    // The signature covers the exact bytes, so the body must not be parsed as JSON first.
    express.raw({ type: () => true, limit: '10mb' }),
    verifyRetellSignature(retellApiKey),
    retellWebhookController(callService),
  );
  return router;
}
