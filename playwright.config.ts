import { defineConfig, devices } from '@playwright/test';

// Browser screenshot tests (run with `npm run test:e2e`). Every API call is answered inside the test, so no backend
// or database is needed. They start their own Next.js dev server on port 3020 and never touch 3000.
const PORT = 3020;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  timeout: 90_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' } },
  use: { baseURL: `http://localhost:${PORT}`, ...devices['Desktop Chrome'] },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { NEXT_PUBLIC_API_URL: 'http://api.e2e.test/api/v1', NEXT_PUBLIC_CHAT_ENABLED: 'false' },
  },
});
