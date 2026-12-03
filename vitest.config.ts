import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: [
      ...configDefaults.exclude,
      'tools/package_a_reference/packageADifferential.test.ts',
    ],
    experimental: {
      recordDependencies: true,
      vcsProvider: 'mtime',
    },
  },
})
