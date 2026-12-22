import { defineConfig } from '@playwright/test'
import { servers } from './tests/servers.js'

export default defineConfig({
  testDir: 'tests',
  globalSetup: './tests/setup.js',
  fullyParallel: true,
  workers: servers.length,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  projects: ['vue', 'react'].map((framework) => ({ name: framework, use: { framework } })),
  webServer: servers.map(({ port, database }) => ({
    command: `php vendor/bin/testbench serve --no-reload --port=${port}`,
    cwd: '..',
    env: { DB_DATABASE: database, PHP_CLI_SERVER_WORKERS: '4' },
    port,
    // By default, Playwright kills the command, which leaves the PHP server that it started running.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  })),
})
