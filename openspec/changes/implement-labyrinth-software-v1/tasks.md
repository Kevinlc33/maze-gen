# Tasks

## 1. Foundation and Tooling

- [x] 1.1 Add strict core TypeScript structure under `src/core/`, typed UI state, and a feature-oriented `src/components/` layout; verify `npm run build` succeeds.
- [x] 1.2 Install and configure Zustand, Vitest, fast-check, React Testing Library, and Playwright; verify test and lint commands run successfully.
- [x] 1.3 Replace the starter application shell with the parameter/sidebar and viewport layout; verify `npm run build` and a rendering smoke test pass.
- [x] 1.4 Define central configuration, units, geometry, topology, chamber, objective, door, candidate, and verification types; verify unit tests cover default values and conversions.
- [x] 1.5 Document supported browsers, static deployment assumptions, and project setup in README; verify the documented setup commands complete.
- [x] 1.6 Implement Generate, Regenerate, Cancel, export, save/load, and copy-share control states; verify component tests cover enabled, disabled, success, and failure states.
- [x] 1.7 Disable or clearly label unimplemented Save, Load, and Share operations; verify no placeholder path reports success and implemented operations report success only after completion.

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
- [x] 7.3 Implement entrance, exit, chamber, objective, secret-door, restricted-door, designated-wall, completion-route, and candidate overlays; verify toggles affect presentation only.
- [x] 7.4 Add verified-status and resource/error presentation in the viewport shell; verify accessibility and error-state component tests pass.
- [x] 7.5 Audit applicable controls for WCAG 2.2 AA keyboard, focus, and status semantics; verify automated accessibility checks and manual keyboard smoke tests pass.

## 8. Persistence, Export, and Sharing

- [x] 8.1 Implement versioned project JSON with progression-schema validation, stable anchor/dependency round-trips, legacy-version compatibility, migration rejection, and geometry revalidation; verify supported, legacy, malformed, and unsupported-progression-version tests pass.
- [x] 8.2 Implement configurable-resolution PNG export and SVG export from the shared scene model; verify physical proportions and optional overlays in integration tests.
  - Historical completion is preserved. Later live acceptance identified export-fidelity gaps not covered by this task's completion record; F-43 tracks their Section 10 remediation.
- [x] 8.3 Implement compact versioned URL-fragment payload encoding including progression schema, stable anchor identities, and selected-candidate metadata; verify share round-trip tests preserve configuration and candidate identity.
- [x] 8.4 Implement payload length limits, schema validation, numerical bounds, generator compatibility checks, and reconstruction progress; verify malformed, oversized, and unsupported payload tests pass.
- [x] 8.5 Implement Copy Share Link and Copy Share Text feedback; verify both controls include accurate, completed-design-only information.
- [x] 8.6 Preserve project and viewport state across export, save/load, share, and reconstruction operations; verify integration tests prove each operation is non-destructive.

## 9. Circular and Mixed Geometry

- [x] 9.1 Implement circular-arc defining geometry and construction-increment constraints; verify arc unit and edge-case tests pass.
- [ ] 9.2 Implement V1 mixed geometry with one unified polar/Cartesian topology and one physically validated transition; verify wall intersections, tangent, overlap, and pinch-point tests.
- [x] 9.3 Extend physical navigation and export rendering to curved geometry; verify independent curved-connectivity and SVG arc tests pass.

## 10. Integration, Accessibility, and Release

- [ ] 10.1 Implement static-host and iframe layout behavior; verify Playwright smoke tests pass in supported desktop browsers and embedded-width layouts.
- [ ] 10.2 Add production-path integration coverage for progression configuration-to-generation, deterministic authoritative anchor resolution, physical navigation, full-progression verification, incremental tiered optimization, and result publication; verify invalid configuration is rejected before scheduling, candidate-only anchor failures do not abort the search, provenance is preserved, and absent/fallback progression cannot be published as fully verified.
- [ ] 10.3 Add end-to-end coverage for solvable, labyrinth, hybrid, objectives, secret doors, wall toggles, cancellation, exports, persistence, and sharing; verify Playwright tests pass.
- [ ] 10.4 Run unit, property, integration, lint, build, and end-to-end verification; verify no known critical correctness defects remain and production builds succeed.
- [ ] 10.5 Complete V1 PRD review against implementation, update compatibility and deployment documentation, and verify every requirement has a passing test or explicit documented limitation.
- [ ] 10.6 Add independent reference mazes and sharing reconstruction tests across compatible and unsupported generator versions; verify identical geometry and explicit incompatibility behavior.
  - F-42 — Share URLs currently serialize the entire rendered candidate under the 12000-character encoded limit. Replace this with compact seeded reconstruction during Section 10, preserving selected-candidate identity and explicit generator-version compatibility. Full project JSON may retain authoritative geometry.
- [ ] 10.7 Add the complete unit, property, adversarial, independent-reference, sharing, integration, and end-to-end test matrix; verify every PRD test category has executable coverage or an explicit V1 limitation.
- [ ] 10.8 F-43 — Replace viewport-SVG cloning with a self-contained export scene built from authoritative rendered geometry, the entire maze with padding, and selected overlays. Preserve all construction-increment grid lines (or one display-unit interval without increments), full SVG vector detail, physical proportions, scale, dimensions, markers, and curved geometry. Default to an opaque white background, high-contrast walls, distinguishable major/minor grid lines, and embedded styles. Support configurable PNG output at a default 50 px/m equivalent with explicit canvas resource limits and actionable failures. Add decoded-PNG and SVG regressions for resolution, background/colors, grid spacing, zoom/pan independence, overlays, and export fidelity. F-42 and F-43 remain deferred until Section 10; task 8.2 remains a historical completion record and does not complete this remediation.

## 11. Orthogonal Geometry Remediation (Architecture Section 25)

- [x] 11.1 Reconcile the approved geometry architecture, design and affected normative specifications with local reservations, spatial utilization, endpoint exclusion, and authoritative solid-region geometry distinct from removable walls; preserve historical task IDs and validate the updated change strictly.
- [x] 11.2 Add independent allocation, chamber-proportion, spatial-utilization, solid collision/removal, residual-space isolation and entrance/exit-exclusion regressions; reproduce the failed 40 m × 40 m, 120 m × 80 m and 160 m × 80 m configurations, including explicitly uniform 2 m corridors.
  - Baseline before allocation remediation: Windows, Node 24.22.3, npm 11.19.1; `npm run test:e2e -- --project=chromium` passed two existing production-viewport scenarios in 6.6 s total (individual tests 1.0 s and 3.0 s). Both use seed `maze-default`, orthogonal maze mode, 40 m depth, 1 m walls and minimum clearance, 0.5 m increment, 16-node target, and enabled 16 m² general and 36 m² final-goal chambers; one uses 40 m width and the other 60 m. These timings are test-run durations, not isolated generation benchmarks or live acceptance.
  - `npm test -- --coverage.reportOnFailure`: 294 passed, 8 failed; statement/branch/function/line coverage 91.06%/85.97%/97.07%/92.24%. Failures cover corridor interfaces, missing or breached perimeter, invalid chamber boundaries and area, and the provisional 100-node default/allocation. Coverage thresholds remain unchanged.
  - Live acceptance on the attached 40 m × 40 m, 120 m × 80 m and 160 m × 80 m screenshots invalidated the claimed completion of 11.1–11.8: chamber dimensions expanded complete rows and columns, chamber proportions and corridor spacing were visibly unacceptable, and large regions of configured design dimensions were unused. The prior checks did not independently measure local reservation, per-axis utilization, the 2:1 chamber limit or endpoint/chamber exclusion; preserve the perimeter, corner-continuity and wall-deduplication corrections from commit `033a7cf`.
- [x] 11.3 Replace shared-axis expansion with deterministic local multi-cell chamber reservation before topology generation, physically feasible sizing, solid residual-volume accounting and active-node accounting; preserve exact usable areas and construction increments, enforce the 2:1 chamber limit, and distinguish search exhaustion from proven infeasibility.
- [x] 11.4 Construct continuous corridors, genuine local chamber boundaries and authoritative non-traversable solid regions throughout the allocation, with entrances/exits connected only to ordinary corridors; independently measure widths, usable areas, wall extents, turns, junctions and residual-space isolation while preserving perimeter, corner and wall-deduplication corrections.
- [x] 11.5 Reconstruct and validate navigation and clearance against both removable wall footprints and solid-region volumes; validate perimeter enclosure, passage correspondence and physical routes against local reservations, reject shortcuts, and preserve harmless subdivision equivalence.
- [x] 11.6 Revalidate production anchor, progression, portal, designated-wall and modification paths against ordinary endpoint corridors, local chamber interfaces and immutable solid geometry; independently validate each modified state, connectivity and matching provenance.
- [x] 11.7 Revalidate corridor grouping, physical difficulty and structural evidence, candidate identity, cache compatibility, scheduling, publication and viewport rendering against solid geometry, contracted chamber nodes and endpoint exclusion; preserve ranking eligibility and deterministic worker-order-independent selection.
- [x] 11.8 Increment every affected algorithm/geometry compatibility version and document seed, candidate identity, solid-region identity and persisted-geometry compatibility implications without changing unrelated versions.
- [x] 11.9 Run targeted, full behavioral, coverage, build, lint, strict OpenSpec, production integration, browser and diff checks; benchmark representative and resource-bound configurations and report failures and coverage delta accurately.
  - Historical partial browser benchmarks used orthogonal-construction-v6, physical-navigation-v8 and topology-sizing-v6; their results below are not directly comparable with the replacement architecture. Windows x64, Intel i9-14900K (32 logical CPUs), 31.7 GiB RAM, Node 24.22.3; production Vite preview and Chromium; one click-to-result sample. Cases used seed `maze-default`, orthogonal maze, standard solvability, 1 m wall and minimum passage, 0.5 m increment, default 16 m² general and 36 m² final-goal chambers, and no uniform-width override. The earlier 40 m × 40 m, 16-node and 100-node navigation-only runs took 144 ms and 184 ms; 160 m × 80 m, 400-node navigation-only took 935 ms. A 40 m × 40 m, 100-node case with two required objectives at one logical anchor took 5,635 ms and reported the modification-candidate resource limit. Earlier 16-node optimization runs took 784 ms (Fast, 10 candidates), 957 ms (Balanced, 50), and 1,775 ms (Thorough, 200); browser cancellation was checked at 160 m × 80 m and 400 nodes with 2 s interaction limits.
  - Current production-preview benchmarks use the same machine/runtime, default chambers, seed, physical constraints, no uniform-width override, and one click-to-published-result sample. Generate Once, absent progression, navigation-only: 40 m × 40 m / 100-node minimum completed in 383 ms; 120 m × 80 m / 100 nodes in 370 ms; 160 m × 80 m / 400 nodes in 879 ms. A 40 m × 40 m / 100-node run with explicitly configured unordered progression and two required objectives sharing one internal anchor completed full-progression verification in 8,772 ms, selected its candidate, and explicitly reported `Modification candidate resource limit reached` for the separate impact analysis. These end-to-end timings are not isolated stage timings; stage-level profiling and memory measurements remain unmeasured.
  - Current algorithm versions: topology-generator-v2, orthogonal-construction-v9, physical-navigation-v9, topology-sizing-v7, progression-anchor-resolution-v1, finite-state-verifier-v3, structural-complexity-v2, designated-wall-selection-v2, modification-candidates-v2; geometry schema v2.
  - Targeted allocation, acceptance, generator and corridor-grouping tests passed (48 tests); production candidate-pipeline integration passed (44 tests). Full coverage run: 37 test files and 395 behavioral tests passed. The unchanged per-file 100% coverage gate failed at 91.77% statements, 86.20% branches, 97.58% functions and 92.95% lines; relative to the 11.2 baseline (91.06%, 85.97%, 97.07%, 92.24%), the deltas are +0.71, +0.23, +0.51 and +0.71 percentage points. Coverage remains below the unchanged release threshold and is reported rather than bypassed.
  - Chromium browser suite passed 3/3 tests in 12.3 s, including production worker publication, large-generation cancellation/responsiveness, and automated WCAG AA checks. Production preview also generated the 40 m × 40 m, 120 m × 80 m and 160 m × 80 m representative cases above. `npm run build`, `npm run lint` (0 errors; 4 existing warnings in generated `coverage/` files), strict OpenSpec validation and `git diff --check` passed. These checks do not replace the live acceptance gate.
- [x] 11.9.1 F-32 — Implement random (default) and fixed seed modes, resolve a fresh random base seed or supplied fixed seed before creating each immutable generation snapshot, display and copy the actual rendered seed, and preserve deterministic candidate derivation, optimization, identity, provenance, and save/share reconstruction compatibility. Add production-path fixed-seed reproduction and unchanged-pending-snapshot regeneration regressions.
- [x] 11.9.2 F-33 — Implement independent endpoint wall/position preferences, deterministic seeded resolution to nearest feasible perimeter interfaces, conflict rejection, distinct same-wall openings and logical terminal nodes, and endpoint exclusion from chambers. Remove fixed-side/corner endpoint assumptions through allocation, topology, construction, authoritative navigation, and verification; bind preferences and resolved endpoints to identity, provenance, and persistence. Add randomized, same-wall, and explicit-conflict production regressions while preserving future circular/mixed extensibility.
- [x] 11.9.3 F-34 — Expose wall thickness, minimum passage width, optional uniform corridor width, construction increment, and individual chamber enablement/area in the sidebar without mutating rendered state before successful publication. Display actual generated dimensions, corridor width, and achieved topology-node count. Preserve validation and physical constraints; version affected algorithms and add production regressions for explicit 2 m uniform corridors and disabled chambers.
- [x] 11.9.4 F-35 — Remove product-level dimension caps; support positive finite physically feasible dimensions and mm/cm/m/km/in/ft/yd/mi display units with canonical metric geometry. Convert lengths, areas, increments and annotations consistently; exclude display units from physical identity; preserve explicit workload limits and distinguish resource exhaustion from infeasibility. Test 160×160 m, kilometer-scale and equivalent metric/imperial production cases.
- [x] 11.9.5 F-36 — Replace fixed chamber roles with zero-to-three independently configurable stable chamber IDs and exact usable areas. Decouple chamber geometry from progression assignments and preserve local reservation, compact proportions, authoritative solids and physical verification. Never drop or shrink a requested chamber.
- [x] 11.9.6 F-37 — Preserve exact configured width in uniform mode. In nonuniform mode, V1 accepts deterministic directional corridor-width variation respecting minimum clearance and increments; preserve continuous walls, junctions, chambers, and independently reconstructed navigation, and report measured minimum/maximum widths. Independent per-corridor variation is deferred beyond V1.
- [x] 11.9.7 F-30 — Replace the arbitrary 75% per-axis sizing threshold with deterministic allocation prioritizing feasible utilization while meeting the minimum topology target and all hard constraints. Regress the 80×80 m, 1 m uniform corridor/wall, 400-node case against the feasible 79×79 m / 1521-node allocation. Report search/resource limits explicitly.
- [x] 11.9.8 F-38 — Improve grid contrast and screen-space visibility, maintain at least one screen pixel for meaningful lines, distinguish major/minor lines, adapt grid density, and add contrast plus browser-level visual regressions.
  - F-39 — Grid spacing equals the rendered construction increment when enabled, otherwise one rendered display unit; major lines occur every five intervals; density adapts to zoom while preserving physical alignment and using rendered configuration rather than pending inputs.
  - F-40 — Scale annotations render outside the maze drawing area and dimensions use the rendered display unit.
- [x] 11.10 Provide reproducible representative production designs for 40 m × 40 m / 100 nodes, 40 m × 40 m / 300 nodes, 120 m × 80 m / 100 nodes, and 160 m × 80 m / 400 nodes. Make the resolved seed copyable and expose actual dimensions, corridor width, and achieved topology-node count for inspection. Stop for final live orthogonal geometry acceptance; do not resume unrelated Section 7 work or Sections 8–9 before acceptance.
  - Product owner accepted 11.10 with documented nonblocking limitations. No additional orthogonal allocation optimization or Section 9 work is authorized.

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
- Remediation 11.9.1 and 11.9.2 follow the accepted physical construction and navigation work in 11.3–11.8; 11.9.3 follows 11.9.1 and 11.9.2 so the complete sidebar and rendered readout use the final configuration contract. Remediation 11.9.4–11.9.8 MUST be complete before 11.10; they do not reopen or alter historical task IDs 1.3, 1.6, 2.3–2.6, or 3.1.
- Unrelated remaining Section 7 tasks and Sections 8–9 remain blocked until the live orthogonal acceptance gate is reviewed.

## Workflow follow-up

- Archive the change after implementation review and verification are complete.
