import type { RequestHandler } from 'express';

export const healthController: RequestHandler = (_req, res) => {
  res.json({
    status: 'ok',
    service: 'jd-telecom-receptionist',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
};
