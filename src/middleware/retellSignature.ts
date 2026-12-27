import type { RequestHandler } from 'express';
import { isValidSignature } from '../integrations/retell/webhook.js';
import { HttpError } from '../utils/errors.js';

/** Runs after express.raw(): checks the untouched body, then replaces it with parsed JSON. */
export function verifyRetellSignature(apiKey: string): RequestHandler {
  return async (req, _res, next) => {
    const signature = req.get('x-retell-signature');
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!signature || !(await isValidSignature(rawBody, apiKey, signature))) {
      throw new HttpError(401, 'Invalid webhook signature');
    }
    try {
      req.body = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, 'Body is not valid JSON');
    }
    next();
  };
}
