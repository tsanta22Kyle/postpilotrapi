/** Reject malformed or incomplete PostgreSQL connection URLs. */
function validateDatabaseUrl(databaseUrl: string): void {
  try {
    const url = new URL(databaseUrl);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.pathname === '/'
    )
      throw new Error();
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }
}

/** Validate the HTTPS issuer used to verify Supabase tokens. */
function validateIssuer(env: Record<string, unknown>): void {
  try {
    if (typeof env.SUPABASE_JWT_ISSUER !== 'string') throw new Error();
    const issuer = new URL(env.SUPABASE_JWT_ISSUER);
    if (
      issuer.protocol !== 'https:' ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      issuer.pathname.endsWith('/')
    )
      throw new Error();
  } catch {
    throw new Error(
      'SUPABASE_JWT_ISSUER must be a valid HTTPS URL without a trailing slash',
    );
  }
}

/** Require both Observe credentials together when telemetry is enabled. */
function validateObserveKeys(env: Record<string, unknown>): void {
  const appKey = env.OBSERVE_APP_KEY;
  const appSecret = env.OBSERVE_APP_SECRET;
  if (Boolean(appKey) !== Boolean(appSecret))
    throw new Error(
      'OBSERVE_APP_KEY and OBSERVE_APP_SECRET must be configured together',
    );
}

/** Validate the issuer, audience and webhook secret used for identity. */
function validateSupabaseConfig(env: Record<string, unknown>): void {
  validateIssuer(env);
  if (
    typeof env.SUPABASE_JWT_AUDIENCE !== 'string' ||
    !env.SUPABASE_JWT_AUDIENCE.trim()
  )
    throw new Error('SUPABASE_JWT_AUDIENCE is required');
  if (
    typeof env.SUPABASE_WEBHOOK_SECRET !== 'string' ||
    Buffer.byteLength(env.SUPABASE_WEBHOOK_SECRET, 'utf8') < 32
  )
    throw new Error('SUPABASE_WEBHOOK_SECRET must contain at least 32 bytes');
}

/** Validate required application configuration before startup. */
export function validateEnvironment(env: Record<string, unknown>) {
  const databaseUrl =
    typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL : '';
  validateDatabaseUrl(databaseUrl);
  const port =
    env.PORT === undefined || env.PORT === '' ? 3000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT must be an integer between 1 and 65535');
  validateObserveKeys(env);
  validateSupabaseConfig(env);
  return { ...env, DATABASE_URL: databaseUrl, PORT: port };
}
