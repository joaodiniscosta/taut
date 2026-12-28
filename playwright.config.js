import { defineConfig, devices } from "@playwright/test";

const BENCH = /bench\.spec\.js/;

// The built app, on a computer and on an iPhone's browser engine. Machines without a graphics card draw the bench in 3D
// very slowly, so the computer gets the flat drawing that the app has for them, and one test alone looks at the 3D one.
export default defineConfig({
  testDir: "tests/browser",
  timeout: 240000,
  expect: { timeout: 15000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { baseURL: "http://localhost:4173/", trace: "retain-on-failure" },
  webServer: { command: "npm run preview -- --port 4173 --strictPort", url: "http://localhost:4173/" },
  projects: [
    {
      name: "computer",
      testIgnore: BENCH,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        launchOptions: { args: ["--disable-3d-apis"] },
      },
    },
    { name: "phone", testIgnore: BENCH, use: { ...devices["iPhone 15"] } },
    { name: "bench", testMatch: BENCH, use: { ...devices["Desktop Chrome"], viewport: { width: 1000, height: 640 } } },
  ],
});
