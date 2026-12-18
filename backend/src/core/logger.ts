import { config } from '../config';

type Level = 'debug' | 'info' | 'warn' | 'error';

const rank: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const REDACT = new Set([
  'password',
  'pin',
  'passwordhash',
  'pinhash',
  'pindigest',
  'authorization',
  'accesstoken',
  'refreshtoken',
  'token',
]);

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack, ...(redact({ ...value }) as object) };
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACT.has(key.toLowerCase()) ? '[redacted]' : redact(inner);
    }
    return out;
  }
  return value;
}

function write(level: Level, obj: unknown, msg?: string): void {
  const configured = (config.logLevel as Level) in rank ? (config.logLevel as Level) : 'info';
  if (rank[level] < rank[configured]) return;
  const line = msg ? { ...(typeof obj === 'object' && obj ? (redact(obj) as object) : { data: redact(obj) }), msg } : redact(obj);
  const text = typeof line === 'string' ? line : JSON.stringify(line);
  if (level === 'error') console.error(text);
  else if (level === 'warn') console.warn(text);
  else console.log(text);
}

export const logger = {
  debug(obj: unknown, msg?: string) {
    write('debug', obj, msg);
  },
  info(obj: unknown, msg?: string) {
    write('info', obj, msg);
  },
  warn(obj: unknown, msg?: string) {
    write('warn', obj, msg);
  },
  error(obj: unknown, msg?: string) {
    write('error', obj, msg);
  },
};
