import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    // CI khong co .env.local; getAuth() can apiKey khac rong, gia tri gia du cho unit test.
    env: { VITE_FIREBASE_API_KEY: "test-api-key", VITE_FIREBASE_PROJECT_ID: "demo-edumatrix" },
    include: ["src/**/*.test.{ts,tsx}", "firebase/tests/**/*.test.ts"],
    exclude: ["node_modules/**", "dist/**", "Agents Instuctions/**"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary"],
      thresholds: { statements: 40, branches: 70, functions: 50, lines: 40 },
    },
  },
});
