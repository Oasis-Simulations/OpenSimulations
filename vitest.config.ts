import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/{src,tests}/**/*.test.{ts,tsx}', 'apps/*/{src,tests}/**/*.test.{ts,tsx}', 'tools/**/*.test.mjs'],
    maxWorkers: Number(process.env.VITEST_MAX_WORKERS ?? Math.min(2, availableParallelism())),
    // The limit is there for a test that hangs, not for a slow machine. What must be quick says so itself.
    testTimeout: 600_000,
  },
});
