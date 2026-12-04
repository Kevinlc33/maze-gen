# Development and verification

A client-side React, TypeScript, and Vite application for generating, validating, inspecting, exporting, and sharing physically scaled mazes and labyrinths.

## Development

```bash
npm install
npm run dev
```

### Watch scripts

The committed watch scripts are:

- `npm run test:watch` runs Vitest in its default watch mode.
- `npm run watch:types` runs `tsc -b --watch --preserveWatchOutput`.
- `npm run watch:dev` runs the TypeScript watch and Vite dev server concurrently; stopping either command does not stop the other outside `concurrently`.
- `npm run watch:build` runs Vite build in watch mode.
- `npm run watch:preview` performs one build, then runs `watch:build` and the Vite preview server concurrently.

These scripts do not provide Playwright watching or an aggregate release watch.

## Verification

```bash
npm run validate:quick
```

`validate:quick` runs the production build, lint, formatting check, strict
OpenSpec validation, and `git diff --check`. Each step runs even if another
fails; exit codes, durations, summaries, and detailed logs are recorded under
the Git-ignored `validation-logs/` directory.

For iterative development, native ESLint and Prettier caches are available:

```bash
npm run lint:cached
npm run format:check:cached
```

These are convenience checks only. `validate:quick`, `validate:full`, and
`validate:release` continue to run uncached lint and formatting checks. The
TypeScript build already uses project build information under
`node_modules/.tmp/`; avoid running a separate production build after a
localized test-only change.

### Iterative tests

Vitest 5.1.2's native dependency and failure records drive incremental
selection. After an initial manual full run, use these during development:

```bash
npm run test:incremental
npm run test:failed
npm run test:changed
npm run test:related -- src/core/generation/candidatePipeline.ts
```

`test:incremental` runs Vitest `--since-last-run`, including tests that failed
previously; `test:failed` runs only the last recorded failures;
`test:changed` uses Vitest's native `--changed` selection with the configured
mtime provider; and `test:related` uses the recorded module graph for supplied
source paths. Newly added tests without a dependency record run, and Vitest
reruns tests whose recorded dependencies were deleted. These commands never
fall back to the full suite.
Cold, corrupt, stale, or invalidated caches stop with instructions to initialize
manually.

Run a single named test with its category-specific per-test budget and a
separate process-startup watchdog:

```powershell
npm run validate:test -- integration src/core/generation/candidatePipeline.test.ts --testNamePattern="test name"
```

The test timeout applies to each test, not the entire file. Multi-test file
processes have a separate bounded watchdog; a name-filtered run is limited to
the individual-test budget plus a measured startup allowance. The watchdog
terminates the complete child process tree.

### Full and coverage checks

The following larger validations are intended for manual user execution unless
explicitly authorized:

```bash
npm run test:full
npm run test:coverage
npm run validate:full
npm run validate:release
```

`test:full` runs the complete behavioral suite and initializes the native
dependency cache. `test:coverage` and `npm test` run that suite with the
unchanged 100% per-file statement, branch, function, and line thresholds;
`test` remains the authoritative coverage command. `validate:full` runs quick
checks, authoritative coverage, and the independent Package A obligations
once each. `validate:release` adds the bounded Chrome-only browser acceptance
once. Do not run constituent checks alongside an aggregate command.

Vitest's native records persist under the ignored `node_modules/.vite/`
directory between sessions. Do not delete the cache during ordinary
development. `npm run test:cache:reset` clears it; after reset, manually run
`npm run test:full` or `npm run test` before incremental commands. The wrapper
also requires manual full initialization after a Git HEAD change or changes to
shared setup/configuration, worker code, filesystem fixtures, Python tooling,
external dependency boundaries, package manifests, or algorithm-version
contracts. This conservative guard avoids claiming complete dependency
tracking for work Vitest cannot observe. Incremental commands report a blocker
instead of starting an unauthorized full suite.

Run an isolated, bounded test file with
`npm run validate:test -- <category> <test-file>`, where category is `unit`,
`component`, `orchestration`, `integration`, or `production`. The runner applies
the category's per-test timeout and a separate process watchdog. Use
`--testNamePattern` with one exact test name when applying the single-test
process bound.

## Deployment

Create a static production build with `npm run build`. Deploy the generated `dist/` directory through a static host or iframe embedding. Core functionality requires no backend.

## Persistence and compatibility

Project JSON retains the complete rendered candidate and geometry. Share links use a
bounded compact payload containing the immutable configuration, base seed,
candidate index and candidate identity. Compatible links reconstruct exactly one
candidate without rerunning the optimization search. Unsupported share schemas,
incompatible generator or geometry algorithm versions, and malformed or oversized
payloads are rejected explicitly.

V1 supports orthogonal geometry only. Circular and mixed geometry payloads are
not supported and are rejected rather than presented as renderable mazes.

## Supported browsers

V1 browser acceptance targets current stable Chrome only. Other browsers are
outside the V1 acceptance scope.

## Implementation planning

The implementation change is tracked in `openspec/changes/implement-labyrinth-software-v1/`. Requirements are derived from `storyDetails.md`.
