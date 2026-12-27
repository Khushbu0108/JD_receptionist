import { z } from 'zod';

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const required = () =>
  z.preprocess(blankToUndefined, z.string({ error: 'is missing' }).trim());

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const isSender = (v: string) => EMAIL.test(/^[^<>]*<([^<>]+)>$/.exec(v)?.[1] ?? v);

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const envSchema = z.object({
  NODE_ENV: z.preprocess(blankToUndefined, z.enum(['development', 'test', 'production']).default('development')),
  PORT: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(65535).default(3000)),
  TIMEZONE: z.preprocess(
    blankToUndefined,
    z.string().trim().default('America/Chicago').refine(isTimeZone, 'must be a valid time zone such as America/Chicago'),
  ),
  LOG_LEVEL: z.preprocess(
    blankToUndefined,
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ),
  RETELL_API_KEY: required(),
  RETELL_AGENT_ID: required(),
  SUPABASE_URL: required().pipe(
    z.url({ protocol: /^https?$/, error: 'must look like https://your-project.supabase.co' }),
  ),
  SUPABASE_SECRET_KEY: required().refine(
    (v) => !v.startsWith('sb_publishable_'),
    'this is the publishable key; use the secret key (sb_secret_...)',
  ),
  RESEND_API_KEY: required(),
  EMAIL_FROM: required().refine(isSender, 'must be name@domain.com or Name <name@domain.com>'),
  DEFAULT_SUPPORT_EMAIL: required().refine((v) => EMAIL.test(v), 'must be an email address'),
  BACKEND_PUBLIC_URL: z.preprocess(
    blankToUndefined,
    z.url({ protocol: /^https?$/, error: 'must be a full URL such as https://example.com' }).optional(),
  ),
  EMAIL_INCLUDE_RECORDING_LINK: z.preprocess(blankToUndefined, z.enum(['true', 'false']).default('false')),
});

export type Config = Omit<z.infer<typeof envSchema>, 'EMAIL_INCLUDE_RECORDING_LINK'> & {
  EMAIL_INCLUDE_RECORDING_LINK: boolean;
};

export class ConfigError extends Error {}

/** Validate the environment. Error messages name variables but never print their values. */
export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Configuration problem in .env:\n${lines.join('\n')}`);
  }
  const env = parsed.data;
  return {
    ...env,
    // Tolerate the REST URL being pasted instead of the project URL.
    SUPABASE_URL: env.SUPABASE_URL.replace(/\/+$/, '').replace(/\/rest\/v1$/, ''),
    BACKEND_PUBLIC_URL: env.BACKEND_PUBLIC_URL?.replace(/\/+$/, ''),
    EMAIL_INCLUDE_RECORDING_LINK: env.EMAIL_INCLUDE_RECORDING_LINK === 'true',
  };
}
