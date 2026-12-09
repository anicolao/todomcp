import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/ui',
  fullyParallel: true,
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI
  },
  projects: [
    { name: 'Desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'Phone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } }
  ]
});
