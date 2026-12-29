import { defineConfig } from '@playwright/test';

/** Runs against a production build: `npm run build && npm test`. Set BASE_URL to check a deployed site instead, with PW_STATE as a cookie file if it needs signing in to.
 * PW_BROWSER=firefox or webkit uses another browser (`npx playwright install firefox webkit` first). */
const port = Number(process.env.PORT ?? 3100), live = process.env.BASE_URL;
export default defineConfig({
  testDir: 'tests', testMatch: '*.spec.ts', fullyParallel: true, workers: Number(process.env.WORKERS ?? 3), timeout: 90_000, expect: { timeout: 25_000 }, reporter: [['list']],
  use: { baseURL: live ?? `http://localhost:${port}`, ...(process.env.PW_BROWSER ? { browserName: process.env.PW_BROWSER } : { channel: process.env.PW_CHANNEL ?? 'chrome' }), acceptDownloads: true, viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', storageState: process.env.PW_STATE, reducedMotion: 'reduce' } as never,
  projects: [
    { name: 'pc', testIgnore: '**/touch.spec.ts' },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
  webServer: live ? undefined : { command: `npx next start -p ${port}`, url: `http://localhost:${port}`, reuseExistingServer: true, timeout: 60_000 },
});
