import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import baseline from "../../playwright.config";

const repository = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig({
  ...baseline,
  testDir: fileURLToPath(new URL("../browser", import.meta.url)),
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    cwd: repository,
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
  },
});
