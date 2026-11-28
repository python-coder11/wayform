import { defineConfig, devices } from "@playwright/test";

const host = "http://127.0.0.1:3456";
export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 40000,
  use: {
    baseURL: host,
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      args: ["--enable-unsafe-swiftshader"],
    },
  },
  webServer: { command: "PORT=3456 npm start", url: host + "/api/health", timeout: 30000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "iPhone viewport", use: { ...devices["iPhone 15"], defaultBrowserType: "chromium" } },
  ],
});
