export function validateEnvironment(env: Record<string, unknown>) {
  const databaseUrl =
    typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL : '';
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
  const port =
    env.PORT === undefined || env.PORT === '' ? 3000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT must be an integer between 1 and 65535');
  const appKey = env.OBSERVE_APP_KEY;
  const appSecret = env.OBSERVE_APP_SECRET;
  if (Boolean(appKey) !== Boolean(appSecret))
    throw new Error(
      'OBSERVE_APP_KEY and OBSERVE_APP_SECRET must be configured together',
    );
  return { ...env, DATABASE_URL: databaseUrl, PORT: port };
}
