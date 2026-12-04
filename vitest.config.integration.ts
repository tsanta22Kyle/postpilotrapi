import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    env: {
      DATABASE_URL: 'postgresql://localhost/postpilotr_test',
      SUPABASE_JWT_ISSUER: 'https://example.supabase.co/auth/v1',
      SUPABASE_JWT_AUDIENCE: 'authenticated',
      SUPABASE_WEBHOOK_SECRET: 'test-secret-with-at-least-32-bytes',
      OBSERVE_APP_KEY: '',
      OBSERVE_APP_SECRET: '',
    },
    root: './',
    include: ['**/*.integration-test.ts'],
  },
});
