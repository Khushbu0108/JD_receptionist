import type { RequestHandler } from 'express';
import { callEventSchema, SUPPORTED_EVENTS, webhookEnvelopeSchema } from '../integrations/retell/webhook.js';
import type { CallService } from '../services/callService.js';
import { HttpError } from '../utils/errors.js';

/** 204 = stored or deliberately ignored. Any other status makes Retell retry. */
export function retellWebhookController(callService: CallService): RequestHandler {
  return async (req, res) => {
    const envelope = webhookEnvelopeSchema.safeParse(req.body);
    if (!envelope.success) throw new HttpError(400, 'Invalid webhook payload');

    if (SUPPORTED_EVENTS.includes(envelope.data.event)) {
      const event = callEventSchema.safeParse(req.body);
      if (!event.success) throw new HttpError(400, 'Invalid webhook payload');
      await callService.handle(event.data);
    }
    res.status(204).end();
  };
}
