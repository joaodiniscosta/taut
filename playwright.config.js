import { defineConfig, devices } from "@playwright/test";

// The built app, on a computer and on an iPhone's browser engine.
export default defineConfig({
  testDir: "tests/browser",
  timeout: 240000, // without a graphics card the bench is drawn slowly
  expect: { timeout: 15000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { baseURL: "http://localhost:4173/", trace: "retain-on-failure" },
  webServer: { command: "npm run preview -- --port 4173 --strictPort", url: "http://localhost:4173/" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["iPhone 15"] } },
  ],
});
