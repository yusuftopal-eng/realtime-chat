import { defineConfig, devices } from '@playwright/test';

const PORT = 3123;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1, // the tests share one server and database, and the second reads what the first wrote
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...devices['Desktop Chrome'],
    // Lets the tests run with a pre-installed Chromium (set in CI images that ship one).
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: `node server/dist/main.js`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    env: {
      PORT: String(PORT),
      HOST: '127.0.0.1',
      CLIENT_DIST: 'client/dist',
      DATABASE_PATH: `test-results/e2e-${Date.now()}.db`,
    },
  },
});
