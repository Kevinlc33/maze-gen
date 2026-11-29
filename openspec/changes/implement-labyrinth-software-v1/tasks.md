# Tasks

## 1. Foundation and Tooling

- [x] 1.1 Add strict core TypeScript structure under `src/core/`, typed UI state, and a feature-oriented `src/components/` layout; verify `npm run build` succeeds.
- [x] 1.2 Install and configure Zustand, Vitest, fast-check, React Testing Library, and Playwright; verify test and lint commands run successfully.
- [x] 1.3 Replace the starter application shell with the parameter/sidebar and viewport layout; verify `npm run build` and a rendering smoke test pass.
- [x] 1.4 Define central configuration, units, geometry, topology, chamber, objective, door, candidate, and verification types; verify unit tests cover default values and conversions.
- [x] 1.5 Document supported browsers, static deployment assumptions, and project setup in README; verify the documented setup commands complete.
- [x] 1.6 Implement Generate, Regenerate, Cancel, export, save/load, and copy-share control states; verify component tests cover enabled, disabled, success, and failure states.
- [ ] 1.7 Disable or clearly label unimplemented Save, Load, and Share operations; verify no placeholder path reports success and implemented operations report success only after completion.

## 2. Geometry and Configuration

- [x] 2.1 Implement canonical metric coordinates, centralized tolerances, unit conversion, and construction quantization; verify property tests preserve physical dimensions and increments.
- [x] 2.2 Implement wall segments, circular arcs, wall footprints, chambers, portals, entrance, and exit models with stable IDs; verify serialization round-trip tests pass.
- [x] 2.3 Implement parameter defaults and validation for area, wall thickness, passage width, corridor width, increments, chamber ranges, and topology; verify invalid combinations produce actionable errors.
- [x] 2.4 Implement pending-versus-rendered configuration state and seed derivation; verify configuration changes do not mutate the current design and deterministic seeds reproduce metadata.
- [x] 2.5 Implement wall-placement preference and default chamber-area configuration; verify unit tests cover Automatic, Early, Middle, Late and 16/24/36 square-meter defaults.
- [x] 2.6 Implement exactly-one entrance and exactly-one exit invariants and perimeter-wall representation; verify candidate validation rejects missing or inaccessible endpoints.

## 3. Orthogonal Generation and Physical Navigation

- [x] 3.1 Implement orthogonal topology generation for maze, labyrinth, and hybrid modes; verify deterministic reference seeds and topology classification tests pass.
- [x] 3.2 Implement orthogonal wall, corridor, chamber, and perimeter construction; verify bounds, wall thickness, clearance, and uniform-corridor property tests pass.
- [x] 3.3 Implement independent physical navigation reconstruction from wall footprints and door portals; verify an independent reference case proves equivalent intended and actual connectivity.
- [x] 3.4 Implement intended-versus-actual connectivity comparison and unintended-shortcut/disconnected-region detection; verify adversarial geometry tests reject invalid candidates.
- [x] 3.5 Add adversarial tests for tangent arcs, coincident boundaries, narrow gaps, curved pinch points, and nearly touching walls; verify invalid candidates cannot reach formal verification.

## 4. Worker Execution and Progress

- [x] 4.1 Implement stable worker job IDs, revision tracking, bounded worker scheduling, and stale-result rejection; verify worker cancellation and stale completion tests pass.
- [x] 4.2 Implement generation-stage, candidate-count, and final-render progress messages; verify UI progress tests distinguish determinate and indeterminate states.
- [x] 4.3 Implement cancellation-safe worker jobs and explicit resource-exhaustion outcomes; verify cancelled verification never publishes a conclusive solvability status.
- [x] 4.4 Preserve the last completed design while a new job runs; verify UI integration tests retain and then replace it correctly.

## 5. Progression and Formal Verification

- [x] 5.1 Implement required and optional subgoals, stable completion flags, and ordered/unordered progression state; verify property tests ensure completion flags never revert.
- [x] 5.2 Implement ordinary, secret, permanently inaccessible, and subgoal-dependent doors; verify portal clearance and dependency tests pass.
- [x] 5.3 Implement finite-state solvability search across navigation regions and progression flags; verify solvable, unsolvable, invalid, and incomplete outcomes against reference graphs.
- [x] 5.4 Implement single-wall addition and removal toggle verification and designated-wall placement preferences; verify both relevant states change solvability exactly as configured.
- [x] 5.5 Implement progression classification for Early, Middle, Late, and Variable timing; verify legal alternative orders and shortest-route cases pass unit tests.
- [x] 5.6 Implement exactly-one entrance-to-exactly-one-exit completion verification and explicit exit dependencies; verify reference sequences cover satisfied and unsatisfied exits.

## 6. Difficulty and Tiered Optimization

- [x] 6.1 Correct pure metric branch accounting (`P*`, P_short exclusions, L/Q, objective locations, and cross-state leaf-pair deduplication) and mandatory prerequisite arcs; replace recursive shortest-route enumeration with exact bounded DAG dynamic programming; add distinct-physical-ID subdivision tests; distinguish pure corridor-ID consistency from future adapter validation of physical groups; rerun all metric fixtures, properties, build, and lint without production integration.
- [x] 6.2 Implement configurable 20/25/20/25/10 weights, normalized scoring, raw metric output, and deterministic tie-breaking; verify scoring tests and UI values agree.
- [x] 6.8 Replace objective auto-completion on region entry with explicit zero-distance objective-action transitions subject to location, dependency, and ordering rules; verify independent reference-graph regression tests.
- [x] 6.9 Add verification scope and provenance for candidate, algorithm, configuration, and complete progression inputs; verify navigation-only, full-progression solvable/unsolvable, mismatched, and incomplete results are classified and ranked correctly.
- [x] 6.10 Replace fixed 4×4 topology sizing with a deterministic, versioned policy derived from an approved structural-complexity target and physical constraints; obtain product-owner approval of target representation and sizing policy before implementation, and test determinism, infeasibility, and hard-constraint preservation.
- [x] 6.11 Add the complete `ProgressionConfigurationV1` schema to pending configuration, UI, store, and immutable job snapshots, including anchor/portal enums, sharing rules, typed ID namespaces, conjunction semantics, and explicit ordered-required IDs; test validation, ordering, and absent-versus-invalid input.
- [x] 6.12 Implement deterministic candidate anchor resolution against authoritative navigation and extend candidate identity and verification provenance to bind schema version, stable logical IDs, and candidate-specific mappings; test cross-candidate mapping variation, identical-candidate reproducibility, and structured failures without changing the accepted verifier algorithm.
- [x] 6.3 Implement Generate Once and Optimize for Preferences strategies with Fast/Balanced/Thorough budgets; test invalid-input rejection, candidate spatial deadlocks, isolated anchor failures, and explicit no-qualifying-candidate results; verify only eligible full-progression candidates rank and an X-or-Y route completes with neither optional objective incorrectly added to the mandatory closure.
- [x] 6.4 Implement bounded tiered candidate scheduling that validates each completed construction without a batch-wide barrier and selects deterministically across worker completion orders; verify queue/concurrency bounds, candidate budgets, stopping rules, and incomplete outcomes with controlled workers.
- [x] 6.5 Implement wall and door candidate impact analysis by mutating physical geometry, reconstructing validated navigation, and verifying both states; calculate impact from verified legal routes and physical distances, not caller-supplied routes or region-count proxies, and verify overlay tests pass.
- [x] 6.6 Implement achieved structural-complexity metrics and cache compatibility keys; verify tests keep targets separate from achieved values and weighted difficulty, and reject stale cache entries.
- [x] 6.7 Add candidate-status reporting for screened, scope/provenance-verified, selected, no-qualifying-candidate, exhausted, failed, incomplete, and cancelled cases; verify UI and worker tests distinguish candidate rejection from optimization-search completion.
- [ ] 6.13 Wire solvability mode and designated-wall preference into configuration, immutable snapshots, candidate identity, and production generation; deterministically select a physically valid wall and formally verify both states, including explicit no-match and incomplete outcomes, with production-path regression tests.
- [ ] 6.14 Produce bounded, deterministic wall and door modification-impact candidates from validated production designs and publish their provenance and informational overlays without changing the baseline; test both-state verification, unavailable results, and scheduling independence.
- [ ] 6.15 Bind verified completion-route geometry and objective mappings to selected-candidate provenance and publish them without changing conclusive solvability when route geometry is unavailable; test clearance-aware waypoints, objective actions, repeat traversals, and resource exhaustion through production.

## 7. Read-Only Viewport and Overlays

- [x] 7.1 Implement authoritative geometry-to-SVG scene construction for straight walls and circular arcs; verify reference scene snapshots and physical proportions pass.
- [x] 7.2 Implement zoom, pan, fit-to-view, grid, scale, and dimension controls; verify component tests prevent geometry mutation.
- [ ] 7.3 Implement entrance, exit, chamber, objective, secret-door, restricted-door, designated-wall, completion-route, and candidate overlays; verify toggles affect presentation only.
- [ ] 7.4 Add verified-status and resource/error presentation in the viewport shell; verify accessibility and error-state component tests pass.
- [ ] 7.5 Audit applicable controls for WCAG 2.2 AA keyboard, focus, and status semantics; verify automated accessibility checks and manual keyboard smoke tests pass.

## 8. Persistence, Export, and Sharing

- [ ] 8.1 Implement versioned project JSON with progression-schema validation, stable anchor/dependency round-trips, legacy-version compatibility, migration rejection, and geometry revalidation; verify supported, legacy, malformed, and unsupported-progression-version tests pass.
- [ ] 8.2 Implement configurable-resolution PNG export and SVG export from the shared scene model; verify physical proportions and optional overlays in integration tests.
- [ ] 8.3 Implement compact versioned URL-fragment payload encoding including progression schema, stable anchor identities, and selected-candidate metadata; verify share round-trip tests preserve configuration and candidate identity.
- [ ] 8.4 Implement payload length limits, schema validation, numerical bounds, generator compatibility checks, and reconstruction progress; verify malformed, oversized, and unsupported payload tests pass.
- [ ] 8.5 Implement Copy Share Link and Copy Share Text feedback; verify both controls include accurate, completed-design-only information.
- [ ] 8.6 Preserve project and viewport state across export, save/load, share, and reconstruction operations; verify integration tests prove each operation is non-destructive.

## 9. Circular and Mixed Geometry

- [ ] 9.1 Implement circular-arc defining geometry and construction-increment constraints; verify arc unit and edge-case tests pass.
- [ ] 9.2 Implement mixed straight-and-circular geometry and wall-intersection resolution; verify adversarial tangent, overlap, and pinch-point tests pass.
- [ ] 9.3 Extend physical navigation and export rendering to curved geometry; verify independent curved-connectivity and SVG arc tests pass.

## 10. Integration, Accessibility, and Release

- [ ] 10.1 Implement static-host and iframe layout behavior; verify Playwright smoke tests pass in supported desktop browsers and embedded-width layouts.
- [ ] 10.2 Add production-path integration coverage for progression configuration-to-generation, deterministic authoritative anchor resolution, physical navigation, full-progression verification, incremental tiered optimization, and result publication; verify invalid configuration is rejected before scheduling, candidate-only anchor failures do not abort the search, provenance is preserved, and absent/fallback progression cannot be published as fully verified.
- [ ] 10.3 Add end-to-end coverage for solvable, labyrinth, hybrid, objectives, secret doors, wall toggles, cancellation, exports, persistence, and sharing; verify Playwright tests pass.
- [ ] 10.4 Run unit, property, integration, lint, build, and end-to-end verification; verify no known critical correctness defects remain and production builds succeed.
- [ ] 10.5 Complete V1 PRD review against implementation, update compatibility and deployment documentation, and verify every requirement has a passing test or explicit documented limitation.
- [ ] 10.6 Add independent reference mazes and sharing reconstruction tests across compatible and unsupported generator versions; verify identical geometry and explicit incompatibility behavior.
- [ ] 10.7 Add the complete unit, property, adversarial, independent-reference, sharing, integration, and end-to-end test matrix; verify every PRD test category has executable coverage or an explicit V1 limitation.

## 11. Orthogonal Geometry Remediation (Architecture Section 25)

- [x] 11.1 Reconcile the approved geometry architecture with existing OpenSpec contracts and preserve historical task IDs; validate the updated change strictly.
- [ ] 11.2 Establish independently specified failing corridor, enclosure, chamber, sizing and connectivity fixtures and reproducible production-viewport configurations; record practical baseline measurements.
- [ ] 11.3 Implement deterministic physical allocation and sizing with explicit perimeter, construction increments, active-node target accounting and nonoverlapping multi-cell chamber reservations; prove complete default feasibility or report its concrete conflicting constraints.
- [ ] 11.4 Construct continuous corridors, genuine chamber boundaries and intentional entrance and exit openings; independently measure widths, usable areas, wall extents, turns, junctions and residual-space isolation.
- [ ] 11.5 Reconstruct and validate authoritative physical navigation, perimeter enclosure, passage correspondence and physical routes against the revised geometry; reject shortcuts and preserve harmless subdivision equivalence.
- [ ] 11.6 Adapt production anchor, progression, portal, designated-wall and modification paths to physical interfaces; independently validate each modified state, local connectivity and matching provenance.
- [ ] 11.7 Adapt validated corridor grouping, physical difficulty and structural evidence, candidate identity, caching, scheduling, publication and viewport overlays; preserve ranking eligibility and deterministic worker-order-independent selection.
- [ ] 11.8 Version every affected algorithm and document seed, candidate identity and persisted-geometry compatibility implications without changing unrelated versions.
- [ ] 11.9 Run targeted, full behavioral, coverage, build, lint, strict OpenSpec, production integration, browser and diff checks; benchmark representative and resource-bound configurations and report failures and coverage delta accurately.
- [ ] 11.10 Provide reproducible representative production designs and stop for live orthogonal geometry acceptance; do not resume unrelated Section 7 work or Sections 8–9 before acceptance.

## Dependency Graph and Review Gates

- Task 1.7 is independent of task 6.1 and MUST be complete before Save/Load/Share integration tasks 8.1, 8.5, and 10.3.
- Task 6.1 is an isolated metric task and has no dependency on objective-action, provenance, topology-sizing, or production-pipeline integration work.
- Task 6.2 depends on 6.1 and remains a metric-scoring task; it does not establish production verification scope.
- Task 6.9 depends on 6.8 so provenance describes the explicit objective-action state model.
- Task 6.11 defines and validates the complete immutable progression configuration and MUST precede task 6.12, task 6.3, persistence tasks 8.1 and 8.3, and production-path integration task 10.2.
- Task 6.12 extends the already accepted task 6.9 provenance contract with stable anchor identities and validated candidate mappings; it does not reopen or change the accepted finite-state verifier algorithm. Task 6.3 and task 10.2 depend on 6.12.
- Historical task 6.10 used the previously approved structural-target and sizing policy; remediation Section 11 supersedes its 16-node, single-cell-chamber assumptions without erasing its completion history.
- Tasks 6.3–6.7 are gated on tasks 6.8, 6.9, 6.10, 6.11, and 6.12. Task 6.3 also depends on 6.1 and 6.2; task 6.4 depends on 6.3; task 6.5 and 6.7 depend on 6.4 and 6.9; task 6.6 depends on 6.10.
- Tasks 8.1 and 8.3 depend on 6.11 so persisted and shared payloads preserve the approved progression schema. Task 10.2 is the production-path integration gate: isolated unit tests do not satisfy progression-scope, anchor provenance, scheduler, or result-publication acceptance criteria.
- Remediation 11.2 follows 11.1; 11.3 follows 11.2; 11.4 follows 11.3; 11.5 follows 11.4; 11.6 and 11.7 follow 11.5; 11.8 covers all changed algorithms before production evidence is accepted; 11.9 requires the applicable production integrations and versioning; 11.10 follows 11.9 and is a product-owner live acceptance gate. Earlier checked tasks retain their historical completion status but do not substitute for these revised acceptance criteria.
- Unrelated remaining Section 7 tasks and Sections 8–9 remain blocked until the live orthogonal acceptance gate is reviewed.

## Workflow follow-up

- Archive the change after implementation review and verification are complete.
