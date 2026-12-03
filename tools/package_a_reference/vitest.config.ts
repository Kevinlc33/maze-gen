import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    experimental: {
      recordDependencies: true,
      vcsProvider: "mtime",
    },
  },
});
