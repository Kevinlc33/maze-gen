# AGENTS.md

Labyrinth Software generates physically dimensioned, deterministic, independently verified mazes and labyrinths. Physical constructability and verification integrity take precedence over implementation convenience.

## Sources of truth

- `openspec/`: normative requirements, acceptance criteria, task dependencies and implementation status.
- `docs/maze-geometry-architecture.md`: approved geometry architecture and design rationale. Consult relevant sections before changing affected systems.
- Existing code and tests describe implementation, not authority to override approved requirements.
- Resolve conflicting requirements explicitly; do not silently reinterpret them.

## Execution

- Read relevant specifications and tasks before implementation.
- Complete authorized work in dependency order. Continue autonomously across tasks until scope completion, an explicit acceptance gate, or a genuine blocker.
- Implementation requests require production changes, not planning-only or test-only iterations.
- Resolve ordinary technical decisions independently. Escalate unresolved product decisions, conflicting requirements or concrete blockers.
- Preserve task IDs and completion history. Mark tasks complete only when applicable acceptance criteria and production integration are satisfied.
- Do not expand scope or reopen accepted decisions without concrete justification.

## Architectural invariants

- Keep logical topology, physical geometry, authoritative navigation, progression, analysis and presentation separate.
- Reconstruct physical navigation independently from actual geometry; intended connectivity is not proof of traversability.
- Measure physical clearance and usable area from wall surfaces, not nominal grid dimensions.
- Preserve deterministic generation, immutable submitted configuration, stable identities, algorithm versioning and worker-order-independent selection.
- Bind verification and metric evidence to the correct candidate, physical state and compatible inputs.
- Never silently relax hard constraints, verification scope, metric definitions, ranking eligibility or candidate budgets.
- Distinguish invalid, incomplete, infeasible and conclusively unsolvable outcomes.
- Presentation consumes authoritative results; it must not fabricate geometry, routes or verification evidence.

## Testing and validation

- Prefer the smallest deterministic fixture sufficient to verify behavior.
- Mock service boundaries in component and orchestration tests; retain representative production-integration regressions.
- Avoid repeating expensive generation for unrelated assertions. Reserve large-scale generation for dedicated integration and acceptance tests.
- Diagnose excessive execution rather than increasing timeouts. Enforce these per-test targets and maximums with the process-level watchdog in `tools/validate.mjs`:
  - Pure unit: 100 ms target, 1 s maximum.
  - Component and orchestration: 1 s target, 10 s maximum.
  - Standard integration: 5 s target, 20 s maximum.
  - Dedicated production integration: 20 s target, 60 s maximum.
  - Browser acceptance: explicit bounded timeout configured in Playwright and the validation runner.
- `tools/validate.mjs` applies per-test budgets separately from process watchdogs. A named single ordinary test is bounded by its per-test budget plus the 10 s startup allowance; a multi-test file has a separate 180 s process limit. Watchdogs terminate the complete process tree, including synchronous CPU-bound work.
- Use concise test reporters and inspect detailed output only when needed. Never repeatedly poll expensive processes.
- Agents may run targeted tests for affected behavior and `npm run validate:quick`.
- Use `npm run lint:cached` and `npm run format:check:cached` for local iteration only; aggregate validations retain uncached lint and formatting checks. `tsc -b` already uses the configured TypeScript build-info state.
- Default iterative test workflow is `npm run test:incremental` after changes; use `npm run test:failed` first when remediating recorded failures, and `npm run test:related -- <source-file>` or `npm run validate:test -- <category> <test-file> --testNamePattern="<one test>"` for localized changes. `npm run test:changed` uses Vitest's native mtime-based changed-file selection.
- Use Vitest 5.1.2 native `--since-last-run`, `--last-failed`, `--changed`, and `related --run` selection. Keep `experimental.recordDependencies` enabled so native records include dynamic imports and mocks; do not replace Vitest with a custom dependency graph.
- Preserve native Vitest dependency and failure caches between sessions. Cold, stale, invalidated, or uncertain records MUST stop without falling back to a full suite. Initialize them manually with `npm run test:full` or the authoritative `npm run test`/`npm run test:coverage`; after `npm run test:cache:reset`, perform that initialization before incremental use.
- Require manual full validation when Git HEAD, shared setup/configuration, worker entry points, filesystem fixtures, Python tooling, externalized dependencies, dependency manifests, or algorithm-version contracts change. Vitest cannot infer every subprocess, runtime filesystem read, or external module boundary.
- Full suites (`npm run test:full`), coverage (`npm run test`), expensive representative generation, browser acceptance (`npm run test:e2e`), and `npm run validate:full` / `npm run validate:release` are manual user commands unless explicitly authorized.
- Use independently derived expected results and meaningful regression tests.
- Invoke the property-based-testing skill for fast-check invariants and independently derived oracles, not merely randomized coverage.
- Invoke NetworkX/Z3 skills only in development-only tooling; keep Python outside browser, worker and production execution.
- Invoke the mathematical-counterexample skill when a small finite witness can falsify a claimed progression or portal invariant.
- Package-A reference work SHALL use a separate NetworkX solver and distinguish invalid configuration, unsolvable, and verification-incomplete outcomes.
- Do not weaken assertions to accommodate incorrect implementation.
- Isolated helper tests do not establish production integration.
- V1 requires 100% per-file statement, branch, function and line coverage. Never lower thresholds or introduce exclusions to bypass this requirement.
- Known coverage-gate failures may remain temporarily during feature development; behavioral failures block task completion.
- At task completion, run targeted affected tests and quick validation; full suites and expensive acceptance checks remain manual unless explicitly authorized above.
- During agent work, run only targeted production-integration/browser checks unless the full acceptance matrix is explicitly authorized.
- Respect explicit live acceptance gates; automated tests do not replace product-owner acceptance.

## Repository discipline

- Preserve unrelated changes and existing formatting conventions.
- Do not introduce unnecessary dependencies or speculative abstractions.
- Do not commit, push or perform destructive Git operations without authorization.

## Reporting

Report completed tasks, OpenSpec progress, validation results, coverage, remaining defects and blockers concisely. Distinguish failed checks from checks not run.

If execution limits prevent completion, identify the exact unfinished work and next implementation step. Do not present partial implementation as complete.