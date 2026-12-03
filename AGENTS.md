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

- Use independently derived expected results and meaningful regression tests.
- Invoke the property-based-testing skill for fast-check invariants and independently derived oracles, not merely randomized coverage.
- Invoke NetworkX/Z3 skills only in development-only tooling; keep Python outside browser, worker and production execution.
- Invoke the mathematical-counterexample skill when a small finite witness can falsify a claimed progression or portal invariant.
- Package-A reference work SHALL use a separate NetworkX solver and distinguish invalid configuration, unsolvable, and verification-incomplete outcomes.
- Do not weaken assertions to accommodate incorrect implementation.
- Isolated helper tests do not establish production integration.
- V1 requires 100% per-file statement, branch, function and line coverage. Never lower thresholds or introduce exclusions to bypass this requirement.
- Known coverage-gate failures may remain temporarily during feature development; behavioral failures block task completion.
- Run targeted tests during implementation and applicable full tests, coverage, build, lint, strict OpenSpec validation and diff checks at completion.
- Run production integration, browser tests and benchmarks where required by acceptance criteria.
- Respect explicit live acceptance gates; automated tests do not replace product-owner acceptance.

## Repository discipline

- Preserve unrelated changes and existing formatting conventions.
- Do not introduce unnecessary dependencies or speculative abstractions.
- Do not commit, push or perform destructive Git operations without authorization.

## Reporting

Report completed tasks, OpenSpec progress, validation results, coverage, remaining defects and blockers concisely. Distinguish failed checks from checks not run.

If execution limits prevent completion, identify the exact unfinished work and next implementation step. Do not present partial implementation as complete.