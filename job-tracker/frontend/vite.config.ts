import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The backend serves the built files from dist/ at http://127.0.0.1:8765 and fills in the session
// token (see job-tracker/backend/app/main.py). There is no dev server: the backend's Host and
// Origin checks would refuse it. `npm run dev` rebuilds on every save instead.
export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", sourcemap: false },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"], // e2e/*.spec.ts belongs to Playwright
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
  },
});
