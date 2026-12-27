import type { ErrorRequestHandler, RequestHandler } from 'express';
import { errorMessage, HttpError } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';

/** Log method, path, status and time. Bodies and headers are never logged. */
export function requestLogger(log: Logger): RequestHandler {
  return (req, res, next) => {
    const started = performance.now();
    const { method, path } = req;
    res.on('finish', () => {
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      log[level]({ method, path, status: res.statusCode, ms: Math.round(performance.now() - started) }, 'request');
    });
    next();
  };
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found' });
};

/** Clients only ever see safe messages; the reason for a 5xx goes to the log. */
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    // Errors raised by the body parser, such as 413 Payload Too Large.
    const status = Number(err?.status);
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: status === 413 ? 'Payload too large' : 'Bad request' });
      return;
    }
    log.error({ reason: errorMessage(err) }, 'request failed');
    res.status(500).json({ error: 'Internal server error' });
  };
}
