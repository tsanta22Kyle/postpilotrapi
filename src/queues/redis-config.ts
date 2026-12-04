import type { ConnectionOptions } from 'bullmq';

export function redisConnection(value: string): ConnectionOptions {
  try {
    const url = new URL(value);
    if (
      !['redis:', 'rediss:'].includes(url.protocol) ||
      !url.hostname ||
      url.search ||
      url.hash ||
      !/^\/(?:[0-9]+)?$/.test(url.pathname || '/')
    )
      throw new Error();
    const port = url.port ? Number(url.port) : 6379;
    const db =
      url.pathname && url.pathname !== '/' ? Number(url.pathname.slice(1)) : 0;
    if (
      !Number.isSafeInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !Number.isSafeInteger(db) ||
      db < 0 ||
      db > 2147483647
    )
      throw new Error();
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
