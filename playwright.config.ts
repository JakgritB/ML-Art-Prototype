import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const useDevServer = process.env.E2E_USE_DEV === '1';
const skipBuild = process.env.E2E_SKIP_BUILD === '1';
const useSwiftShader = Boolean(process.env.CI) || process.env.E2E_SWIFTSHADER === '1';
const serverCommand = useDevServer
  ? `npx next dev --port ${PORT} --hostname 127.0.0.1`
  : skipBuild
    ? `npx next start --port ${PORT} --hostname 127.0.0.1`
    : `npx next build && npx next start --port ${PORT} --hostname 127.0.0.1`;

const chromiumArgs = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  ...(useSwiftShader
    ? ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader']
    : []),
];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: useSwiftShader ? 1 : 3,
  timeout: 120_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        permissions: ['camera', 'microphone'],
        launchOptions: {
          args: chromiumArgs,
        },
      },
    },
  ],
  webServer: {
    command: serverCommand,
    url: BASE_URL,
    // Keep browser tests deterministic even when local live credentials exist.
    env: { NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '' },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
