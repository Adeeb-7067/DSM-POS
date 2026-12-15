function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

export const config = {
  get mongoUri() {
    return required('MONGODB_URI');
  },
  get jwtAccessSecret() {
    return required('JWT_ACCESS_SECRET');
  },
  get jwtRefreshSecret() {
    return required('JWT_REFRESH_SECRET');
  },
  get pinPepper() {
    return required('PIN_PEPPER');
  },
  get clientOrigin() {
    return process.env.CLIENT_ORIGIN ?? 'http://localhost:3847';
  },
  get port() {
    return Number(process.env.PORT ?? 3848);
  },
  get isProd() {
    return process.env.NODE_ENV === 'production';
  },
  get isTest() {
    return process.env.NODE_ENV === 'test';
  },
  get logLevel() {
    return process.env.LOG_LEVEL ?? 'info';
  },
  /** bcrypt cost. Tests use 4 so the suite stays fast; production stays at 12. */
  get bcryptRounds() {
    return process.env.NODE_ENV === 'test' ? 4 : 12;
  },
};

export function assertConfig(): void {
  config.mongoUri;
  config.jwtAccessSecret;
  config.jwtRefreshSecret;
  config.pinPepper;
  if (config.jwtAccessSecret.length < 16 || config.jwtRefreshSecret.length < 16) {
    throw new Error('JWT secrets must be at least 16 characters.');
  }
}
