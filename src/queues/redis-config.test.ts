import { describe, expect, it } from 'vitest';
import { redisConnection } from './redis-config.js';

describe('Redis configuration', () => {
  it('parses TLS, database and credentials', () => {
    expect(
      redisConnection('rediss://user:pass@example.com:6380/2'),
    ).toMatchObject({
      host: 'example.com',
      port: 6380,
      username: 'user',
      password: 'pass',
      db: 2,
      tls: {},
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
  });
  it('rejects invalid or unsupported Redis URLs without echoing secrets', () => {
    expect(() => redisConnection('https://secret@example.com')).toThrow(
      'REDIS_URL',
    );
    try {
      redisConnection('redis://secret@example.com/nope');
    } catch (error) {
      expect(String(error)).not.toContain('secret');
    }
  });
});
