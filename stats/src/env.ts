export interface Env {
  DB: D1Database;
  RATE_LIMITER: RateLimit;
  ORIGINS: string;
  DASH_PASSWORD?: string;
  SESSION_KEY?: string;
}
