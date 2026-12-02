import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    env: {
      DATABASE_URL: 'postgresql://localhost/postpilotr_test',
      OBSERVE_APP_KEY: '',
      OBSERVE_APP_SECRET: '',
    },
    root: './',
    include: ['**/*.integration-test.ts'],
  },
});
