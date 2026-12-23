import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.ts'],
    // Route tests import the full router graph; under a loaded CI runner the
    // first import alone can exceed the 5s default.
    testTimeout: 20_000,
    // src/config/env.ts loads apps/backend/.env, which on a developer machine
    // usually points at hosted services. dotenv never overrides a variable that
    // is already set, so pinning these here keeps tests off real infrastructure.
    env: {
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/test',
      DIRECT_URL: 'postgresql://test:test@127.0.0.1:1/test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
      NVIDIA_API_KEY: '',
      GROQ_API_KEY: '',
      GEMINI_API_KEY: '',
      SMTP_HOST: '',
      STORAGE_TYPE: 'local',
      REDIS_URL: 'redis://localhost:6379',
      REDIS_BULLMQ_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-secret-that-is-at-least-32-characters',
      FRONTEND_URL: 'http://localhost:3000',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
