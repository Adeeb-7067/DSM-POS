export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isDuplicateKey(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === 11000;
}

export function duplicateField(err: unknown): string | null {
  if (!isDuplicateKey(err)) return null;
  const keyPattern = (err as { keyPattern?: Record<string, unknown> }).keyPattern;
  if (!keyPattern) return null;
  const field = Object.keys(keyPattern)[0];
  return field ?? null;
}
