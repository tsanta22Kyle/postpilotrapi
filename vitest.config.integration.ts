import { defineConfig } from 'vitest/config';
import { randomBytes } from 'node:crypto';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    env: {
      DATABASE_URL: 'postgresql://localhost/postpilotr_test',
      SUPABASE_JWT_ISSUER: 'https://example.supabase.co/auth/v1',
      SUPABASE_JWT_AUDIENCE: 'authenticated',
      SUPABASE_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
      OBSERVE_APP_KEY: '',
      OBSERVE_APP_SECRET: '',
    },
    root: './',
    include: ['**/*.integration-test.ts'],
  },
});
