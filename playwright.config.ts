import { defineConfig } from '@playwright/test'

// End-to-end tests drive the built app (out/), so build first: npm run test:e2e does.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list'
})
