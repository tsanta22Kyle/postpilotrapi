import type { ConnectionOptions } from 'bullmq';

/** Restrict the URL to supported Redis schemes and database paths. */
function hasValidRedisAddress(url: URL): boolean {
  return (
    ['redis:', 'rediss:'].includes(url.protocol) &&
    Boolean(url.hostname) &&
    !url.search &&
    !url.hash &&
    /^\/(?:[0-9]+)?$/.test(url.pathname || '/')
  );
}

/** Check the port and database number before connecting to Redis. */
function hasValidRedisNumbers(port: number, database: number): boolean {
  return (
    Number.isSafeInteger(port) &&
    port >= 1 &&
    port <= 65535 &&
    Number.isSafeInteger(database) &&
    database >= 0 &&
    database <= 2147483647
  );
}

/** Parse a Redis connection URL into BullMQ connection options. */
export function redisConnection(value: string): ConnectionOptions {
  try {
    const url = new URL(value);
    if (!hasValidRedisAddress(url)) throw new Error();
    const port = url.port ? Number(url.port) : 6379;
    const db =
      url.pathname && url.pathname !== '/' ? Number(url.pathname.slice(1)) : 0;
    if (!hasValidRedisNumbers(port, db)) throw new Error();
    return {
      host: url.hostname,
      port,
      ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
      ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
      db,
      ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    };
  } catch {
    throw new Error('REDIS_URL must be a valid redis or rediss connection URL');
  }
}
