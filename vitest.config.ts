import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Never pick up stale copies in Claude worktrees
    exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/index.ts", "src/cli-bin.ts"],
      thresholds: {
        statements: 78,
        branches: 65,
        functions: 90,
        lines: 79,
      },
    },
  },
});
