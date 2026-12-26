const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests',
  timeout: 20000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test that only passes on the second attempt still points at a timing
  // problem in the script, so nothing is retried.
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { viewport: { width: 1500, height: 900 } }
});
