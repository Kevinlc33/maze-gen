# AGENTS.md

## 1. Project overview

Labyrinth Software is a physically dimensioned maze and labyrinth design application supporting deterministic generation, physical construction constraints, progression mechanics, independent navigation verification, difficulty analysis and candidate optimization.

The objective is a reliable, construction-oriented design application, not merely a decorative maze generator.

Prioritize correctness, maintainability, deterministic behavior, verification integrity, accessibility and truthful user-facing results.

## 2. Sources of authority

Consult the following sources before implementing changes:

| Source | Purpose |
|---|---|
| `AGENTS.md` | Repository-wide agent operating instructions |
| `openspec/` | Normative requirements, acceptance criteria and tracked implementation tasks |
| `docs/architecture/` | Approved architectural principles, product intent and design rationale |
| Source code | Current implementation |
| Tests | Executable behavioral and regression evidence |

OpenSpec governs normative product requirements and implementation acceptance criteria.

Architecture documents establish approved architectural intent and constraints that must be reconciled with OpenSpec.

Existing implementation and tests do not override approved requirements. Passing tests do not establish that an incorrect implementation is acceptable.

If requirements conflict, identify and resolve the conflict explicitly. Do not silently select the interpretation that is easiest to implement.

## 3. Required architectural references

Before modifying topology generation, geometric allocation, physical construction, navigation, progression verification, difficulty analysis, candidate optimization or geometry presentation, read:

- `docs/architecture/maze-geometry-architecture.md`

Consult additional relevant architecture documents as they are introduced.

Do not duplicate detailed architectural or mathematical contracts in this file.

## 4. Technology stack

Preserve the established project stack unless a change is explicitly approved:

- React
- TypeScript
- Vite
- Zustand
- SVG
- Web Workers
- Vitest
- React Testing Library
- fast-check
- Playwright
- OpenSpec

Use the repository's existing package versions, configuration, scripts and conventions.

Do not introduce dependencies, frameworks or architectural replacements without a concrete justification.

## 5. OpenSpec workflow

Before implementation:

1. Identify the active OpenSpec change.
2. Read the relevant proposal, design, specifications and tasks.
3. Determine applicable dependencies and acceptance criteria.
4. Inspect the existing implementation and relevant tests.
5. Identify conflicts, missing contracts and genuine blockers.

During implementation:

- Follow approved task dependencies.
- Update affected specifications before implementing changed product contracts.
- Keep implementation aligned with normative requirements.
- Add explicit tracked tasks when previously unidentified remediation or integration work is required.
- Preserve existing task IDs and completion history.
- Do not conceal incomplete work by weakening acceptance criteria.
- Do not mark tasks complete until their applicable requirements are satisfied.

An isolated helper implementation does not satisfy a task requiring production integration.

Do not advance beyond the authorized work scope.

## 6. Decision-making authority

Resolve ordinary technical decisions autonomously when they remain consistent with approved contracts.

Examples include:

- Internal function decomposition.
- Appropriate data structures.
- File organization.
- Test organization.
- Algorithmic implementation details.
- Performance improvements that preserve behavior.
- Refactoring required to maintain architectural boundaries.

Escalate genuine unresolved product decisions involving:

- Hard physical constraints.
- Configuration semantics or defaults.
- Topology-mode semantics.
- Progression rules.
- Verification guarantees.
- Difficulty metric definitions.
- Ranking eligibility.
- Candidate budgets.
- Persistence compatibility.
- User-facing behavior not established by existing requirements.
- Significant scope expansion.

When escalation is necessary, provide:

- The conflicting or missing requirement.
- Why implementation cannot safely proceed.
- Viable alternatives.
- Relevant trade-offs.
- A recommended decision.

Consolidate related questions rather than requesting repeated incremental approvals.

Do not request approval for decisions already established in OpenSpec or approved architecture documents.

## 7. Architectural invariants

Preserve the separation between:

- Authored configuration.
- Logical topology.
- Geometric allocation.
- Physical geometry.
- Authoritative physical navigation.
- Progression-state navigation.
- Semantic navigation.
- Difficulty and structural analysis.
- Candidate evaluation.
- Presentation and persistence.

In particular:

- Logical connectivity is not proof of physical traversability.
- Physical navigation must be independently reconstructed and validated.
- Logical cells are not inherently physical rooms.
- Physical geometry must represent actual obstacle extents.
- Artificial geometric subdivisions must not inflate semantic metrics.
- Presentation must consume authoritative results rather than invent geometry or evidence.
- Production integration must preserve all relevant validation and trust boundaries.

Consult the geometry architecture document for detailed physical requirements.

## 8. TypeScript and implementation quality

Use strict, explicit TypeScript contracts.

- Prefer precise domain types over loosely structured objects.
- Use discriminated unions for distinct result states.
- Avoid `any`, unsafe assertions and non-null assertions unless narrowly justified.
- Validate untrusted inputs at system boundaries.
- Preserve immutable configuration and evidence snapshots.
- Avoid hidden mutation and unnecessary shared mutable state.
- Prefer pure functions for domain calculations.
- Keep domain logic independent of React and browser presentation where practical.
- Preserve stable identifiers across related representations.
- Avoid duplicated business rules and competing implementations of the same contract.
- Remove obsolete code when its replacement is complete and compatible.

Do not introduce abstractions solely for hypothetical future requirements.

Comments should explain non-obvious invariants, algorithmic reasoning, numerical assumptions and design constraints rather than restating code.

## 9. Determinism and reproducibility

Generation and candidate selection must remain deterministic under compatible complete inputs and algorithm versions.

Preserve:

- Explicit seeded randomness.
- Stable candidate identities.
- Deterministic iteration and tie-breaking.
- Immutable submitted configuration.
- Worker-completion-order independence for completed searches.
- Stable logical-to-physical mappings.
- Versioned algorithm behavior.

Do not use unseeded randomness in deterministic generation paths.

Do not rely on locale-dependent ordering, incidental object insertion order or worker completion order where these could alter deterministic results.

A seed alone does not guarantee reproduction across incompatible algorithm versions.

Version affected algorithms when their behavior or output identity changes.

## 10. Verification and provenance

Verification results must describe the actual scope and evidence established.

Preserve distinctions between:

- Valid and invalid geometry.
- Navigation-only and full-progression verification.
- Solvable and unsolvable outcomes.
- Conclusive and incomplete results.
- Proven infeasibility and resource exhaustion.
- Baseline and modified physical states.
- Eligible and ineligible ranking evidence.

Never promote incomplete, mismatched or navigation-only evidence to full-progression verification.

Bind verification and metric evidence to the correct candidate, physical state, relevant configuration, progression inputs and algorithm versions.

Reject stale or incompatible evidence.

Preserve authoritative artifact validation and trust boundaries.

Do not weaken verification to make generation succeed.

Do not silently substitute fallback behavior that changes the established verification scope.

## 11. Progression and optimization

Preserve the approved progression and difficulty contracts.

In particular:

- Objectives require explicit legal action transitions.
- Entering an objective location does not automatically complete it.
- Preserve required, optional, ordered and unordered progression semantics.
- Preserve mandatory dependency closure and monotone progression.
- Distinguish absent, invalid and explicitly empty progression.
- Do not invent dependencies during optimization.
- Rank only candidates satisfying the applicable approved eligibility contract.
- Use immutable submitted difficulty weights.
- Preserve deterministic ranking and tie-breaking.
- Preserve approved candidate budgets.
- Never relax hard constraints to obtain a candidate.

For intentional unsolvability and designated-wall modes, follow the separately approved toggle-pair verification and ranking contracts.

Consult the normative OpenSpec requirements for exact mathematical formulas, normalization, candidate budgets and result classifications.

Do not redefine metrics to compensate for incorrect geometry or incomplete evidence.

## 12. Numerical and geometric correctness

Use consistent physical units and documented numerical tolerances.

Distinguish:

- Physical dimensions.
- Wall centerlines and wall surfaces.
- Nominal dimensions and actual clearance.
- Logical distances and physical movement distances.
- Exact requirements and permitted approximations.

Numerical tolerances must accommodate representation error, not conceal material violations.

Do not silently round or approximate values in ways that change hard constraints, route eligibility or ranking semantics.

Preserve the approved geometric and mathematical precision contracts.

## 13. Performance and resource management

Prefer bounded, cancellable and deterministic computation.

Preserve:

- Worker execution boundaries.
- Main-thread responsiveness.
- Bounded scheduling.
- Incremental progress reporting.
- Cancellation and supersession.
- Explicit resource-limit outcomes.
- Cache compatibility and provenance.

Do not silently reduce physical accuracy, candidate budgets, topology targets or verification scope to improve performance.

Benchmark significant algorithmic changes using reproducible configurations.

Investigate performance bottlenecks before introducing weakened correctness guarantees.

## 14. React and UI requirements

Keep presentation separate from domain logic.

- Use established component and state-management conventions.
- Preserve immutable submitted job snapshots.
- Avoid unnecessary derived-state duplication.
- Prevent stale worker results from replacing newer results.
- Keep controls recoverable after invalid input.
- Report loading, progress, cancellation, failure and unavailable states accurately.
- Do not display success messages for unimplemented operations.
- Do not fabricate route overlays, geometry or verification evidence.
- Preserve meaningful labels, keyboard accessibility, focus behavior and accessible status announcements.
- Avoid unnecessary main-thread computation.

User-facing terminology must distinguish requested configuration, achieved results, verification status and optimization status.

## 15. Testing requirements

Write meaningful tests alongside implementation.

Use the appropriate testing layer:

| Test type | Purpose |
|---|---|
| Unit | Domain logic and isolated behavioral contracts |
| Regression | Previously identified defects |
| Property-based | Invariants across generated inputs |
| Integration | Interactions between production components |
| Worker integration | Actual execution, messaging and lifecycle behavior |
| Browser end-to-end | Complete user workflows |
| Visual acceptance | Representative geometry and presentation correctness |

Use independently derived expected results.

Do not reproduce implementation logic inside tests merely to calculate expected values.

Test relevant:

- Successful outcomes.
- Invalid inputs.
- Boundary conditions.
- Failure states.
- Resource limits.
- Cancellation.
- Stale or mismatched evidence.
- Deterministic reproduction.
- Production integration.

Do not modify tests merely to accommodate incorrect implementation behavior.

A failing test may be revised when an approved contract changes, but the reason must be explicit.

## 16. Coverage policy

The V1 release requirement is 100% repository-wide production-code coverage across:

- Statements.
- Branches.
- Functions.
- Lines.

Preserve the configured per-file coverage thresholds.

During feature implementation, existing known coverage-gate failures may remain temporarily under the approved development policy.

However:

- All behavioral tests must pass.
- New functionality must receive meaningful tests.
- Coverage regressions must be investigated and explained.
- Do not lower coverage thresholds.
- Do not introduce exclusions to conceal untested production paths.
- Do not add ignore directives solely to bypass coverage requirements.
- Do not write superficial tests solely to inflate coverage.
- Do not claim that browser tests contribute to measured coverage unless appropriate instrumentation establishes that contribution.

The full coverage gate must pass before declaring V1 complete.

Coverage is necessary but insufficient evidence of product correctness.

## 17. Validation workflow

Inspect the repository's package scripts and use the established validation commands.

For implementation work, run the applicable:

- Targeted behavioral tests.
- Full behavioral test suite.
- Coverage reporting.
- Build and type-check.
- Lint.
- Strict OpenSpec validation.
- Git diff checks.
- Production integration tests.
- Browser-level tests where relevant.
- Performance benchmarks where relevant.

Distinguish behavioral test success from coverage-gate success.

If a command exits nonzero, report that accurately even when its behavioral tests pass.

Do not claim that a check passed if it was not executed.

Documentation-only changes may use a narrower validation scope when justified.

## 18. Live product acceptance

Automated validation does not replace live product acceptance.

Foundational changes to geometry, navigation, progression, optimization or major user workflows require representative production-path testing.

For geometry milestones:

- Provide reproducible seeds and complete configurations.
- Verify actual production viewport behavior.
- Confirm intended visual characteristics.
- Confirm independent physical and progression evidence.
- Identify unavailable or incomplete overlays accurately.

When a live acceptance gate is established, stop at that gate rather than advancing unrelated implementation.

Do not declare a feature complete solely because tests pass or task checkboxes are marked complete.

## 19. Repository and Git hygiene

Before modifying files, inspect repository status and existing changes.

- Preserve unrelated user changes.
- Do not overwrite or discard uncommitted work.
- Do not revert changes outside the authorized scope.
- Keep diffs focused on the requested work.
- Follow existing `.editorconfig` and `.gitattributes` rules.
- Avoid unnecessary formatting and line-ending churn.
- Do not commit generated coverage reports, build artifacts or temporary files unless explicitly required.
- Do not expose credentials, tokens, secrets or private configuration.
- Do not perform destructive Git operations without explicit authorization.
- Do not commit or push unless authorized.

Review the final diff for accidental changes, unrelated modifications and incomplete integration.

## 20. Dependencies and security

Prefer existing dependencies and platform capabilities.

Before introducing a dependency, evaluate:

- Necessity.
- Maintenance status.
- License compatibility.
- Security implications.
- Bundle-size impact.
- Runtime compatibility.
- Existing alternatives.

Do not introduce unnecessary external services, network dependencies or runtime telemetry.

Treat imported configurations, persisted documents, shared URLs and worker messages as untrusted inputs.

Validate schemas, resource bounds and compatibility before processing them.

Do not execute imported configuration content as code.

## 21. Persistence and compatibility

Preserve versioned persistence and sharing contracts.

Distinguish:

- Persisted geometry.
- Authored configuration.
- Regeneration inputs.
- Algorithm versions.
- Verification evidence.
- Derived metrics.
- Transient UI state.

Do not silently reinterpret incompatible legacy data.

Do not claim successful saving, loading, exporting or sharing until the requested operation has actually succeeded.

Persisted or imported verification claims must not bypass applicable validation and provenance requirements.

## 22. Scope and development efficiency

Complete authorized work in dependency order.

Prefer consolidated implementation and validation cycles over repeated intermediate approval requests.

- Inspect relevant files rather than repeatedly scanning the entire repository.
- Reuse established architectural decisions.
- Avoid re-auditing unchanged functionality without a concrete reason.
- Do not repeatedly reopen accepted work solely because additional coverage is possible.
- Address related defects together where practical.
- Avoid speculative refactoring.
- Avoid unrelated feature expansion.
- Do not sacrifice correctness to conserve tokens or execution time.

When a blocker arises, investigate reasonable implementation alternatives before escalating.

Stop only when:

- The authorized scope is complete.
- An established acceptance gate is reached.
- A genuine unresolved product decision prevents safe continuation.
- An external dependency or technical blocker prevents further progress.

## 23. Completion reporting

Provide concise, factual completion reports containing applicable:

- Implemented tasks and changes.
- OpenSpec progress.
- Updated specifications.
- Affected algorithm versions.
- Behavioral test results.
- Coverage results and changes.
- Build and type-check results.
- Lint results.
- Strict OpenSpec validation results.
- Integration and browser-test results.
- Performance measurements.
- Known limitations.
- Remaining defects.
- Unresolved decisions.
- Deviations from approved requirements.

Identify which checks were not run and why.

Do not conceal failures behind aggregate success statements.

Do not claim production readiness when required integration, verification, coverage or live acceptance remains incomplete.

## 24. Fundamental operating principles

1. Correctness takes precedence over implementation convenience.
2. Approved requirements take precedence over existing incorrect behavior.
3. Physical geometry must be independently verifiable.
4. Verification claims must match actual evidence.
5. Determinism requires complete, compatible inputs.
6. Hard constraints must never be silently relaxed.
7. Incomplete outcomes must remain explicitly incomplete.
8. Tests must establish meaningful behavior.
9. Production integration is part of implementation, not an optional follow-up.
10. User-facing results must be truthful.
11. Architectural decisions must remain discoverable and consistent.
12. Task completion requires satisfying acceptance criteria, not merely completing code changes.