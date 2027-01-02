import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** `cortico/*` resolves to the vendored Cortico's sources and its public bot, as tsconfig.json says. */
const CORTICO = fileURLToPath(new URL('./vendor/cortico/', import.meta.url));

export default defineConfig({
  resolve: { alias: [{ find: /^cortico\/bots\//, replacement: `${CORTICO}bots/` }, { find: /^cortico\//, replacement: `${CORTICO}src/` }] },
  // what scripts/stage.ts defines when it builds the settings window (console/app-version.ts)
  define: { COOPANION_VERSION: JSON.stringify('0.0.0'), COOPANION_CHANNEL: JSON.stringify('github'), COOPANION_STEAM_APP_ID: JSON.stringify('') },
  test: {
    setupFiles: ['tests/setup/jsdom-storage.ts'],
    include: ['tests/**/*.test.{ts,js}', 'packages/cortico-provider-coo/tests/**/*.test.ts', 'packages/cortico-bot-coo/tests/**/*.test.ts'],
    env: { CORTICO_LANGUAGE: 'zh' },
    testTimeout: 20000,
    // a busy Windows runner takes longer than the 1 s default to reach what a poll waits for
    expect: { poll: { timeout: 10_000 } },
    pool: 'forks',
  },
});
