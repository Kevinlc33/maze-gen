# Design

## Context

See `proposal.md` for motivation and scope. The application uses React, TypeScript and Vite with React-independent correctness modules. Product intent is recorded in `docs/storyDetails.md` and the approved `docs/maze-geometry-architecture.md`; reconciled OpenSpec contracts govern implementation where the newer geometry architecture supersedes earlier assumptions.

## Goals / Non-Goals

**Goals:**

- Establish a typed domain model for configuration, geometry, topology, objectives, doors, verification, and candidate metadata.
- Separate intended topology from independently reconstructed physical navigation.
- Run expensive candidate work in deterministic Web Workers with cancellation and stale-result protection.
- Share one geometry-to-SVG representation between viewport and exports.
- Define versioned, validated JSON and URL payloads from the foundation.
- Preserve the last successfully rendered design while new work runs.

**Non-Goals:**

- Manual geometry editing, multi-level generation, configuration, conversion, and rendering in V1; circular and mixed geometry; accounts, backend storage, AI explorers, or 3D rendering. V2 multi-level, V3 hidden message mazes, and V4 circular/mixed geometry are roadmap items only.
- A general-purpose CAD engine beyond orthogonal walls, chambers, and required construction constraints.
- Global proof of optimization optimality.

## Decisions

### 1. Modularized core with a React adapter

Use a `src/core/` package with independent configuration, topology, geometry, navigation, verification, difficulty, optimization, persistence, and sharing modules. React components should call a worker-coordinated application service and contain no generation or mathematical correctness logic.

Rationale: core logic remains unit-testable and can run identically in a worker and the main thread. Alternative coupling logic to React would make worker reuse and correctness testing difficult.

### 2. Canonical metric geometry model

V1 generated geometry uses orthogonal metric coordinates, explicit removable wall footprints, independently identified rectangular solid regions, chamber regions, stable IDs, entrance, exit, doors, and objectives. Solid regions are physical obstacle volumes, not visual fills or metadata exclusions; removing a designated wall never removes a solid region. Centralize tolerances and construction-increment quantization. Do not add placeholder curved shapes or generic geometry-mode configuration.

Rationale: rendering, clearance, JSON, and sharing need one representation with deterministic predicates. Alternative unit-specific geometry would duplicate conversion and precision behavior.

V1 supports orthogonal construction only. Circular and mixed geometry are deferred to V4 and have no V1 configuration, generation, navigation, verification, persistence, or presentation paths. The roadmap is V1 orthogonal, V2 multi-level, V3 hidden message mazes, and V4 circular/mixed geometry.

### 3. Independent navigation reconstruction

The topology generator produces the selected mode's base topology. A separate navigation builder reconstructs physical-potential connections from wall footprints and portal openings, then derives progression-legal connectivity from portal types, objective state, and an explicit secret-availability policy. Candidate eligibility requires agreement between the base topology and reconstructed physical adjacency, while recognizing only explicitly typed portal connectors as intentional augmentation. A labyrinth remains unicursal in its base topology; ordinary portals cannot add branches.

Validated passage evidence is orthogonal and axis-aligned. Verification provenance, difficulty evidence, route construction, wall-toggle analysis, and persistence bind and validate that evidence. Physical reconstruction fails closed when it cannot establish orthogonal traversal; intended topology is never a substitute for physical validation.

Rationale: intended topology is not sufficient proof of physical correctness. Alternative reuse of the intended graph would hide geometric false positives.

### 4. Finite-state progression verification

Represent verification state as the validated navigable region and permanent objective completion flags, with doors and exit dependencies derived from that state. Reaching an objective location does not complete it: a zero-distance completion-action transition is available there only when progression rules permit it. V1 models no puzzle-solving time or effort. Use exhaustive finite-state search for conclusive results and an explicit incomplete state for resource exhaustion or cancellation. Bind verification to its secret-availability policy; a required-progression witness with secrets unavailable is distinct from full-candidate shortest-route and difficulty evidence with configured secrets available.

Rationale: explicit actions preserve a stable extension point for future mechanisms and puzzles while keeping V1 distance metrics physical. Alternative automatic region-entry completion conflates location with interaction; route heuristics would not prove absence of a completion sequence.

The explicit objective-action state transitions were introduced in `finite-state-verifier-v2`. Version `finite-state-verifier-v3` additionally retains the verified movement and objective-action sequence without changing the state-search rules. `physical-navigation-v4` retains deterministic clearance-aware visibility-path waypoints and includes them in verification provenance. Both version changes participate in the combined candidate algorithm version and intentionally change candidate identities relative to prior versions even when physical geometry is unchanged.

A completion-route overlay must be constructed from the verified ordered transitions and authoritative navigation waypoints, including objective-action locations and repeated passages. It is bound to the candidate and progression verification provenance. Missing or incomplete route geometry makes the overlay unavailable and does not invalidate a conclusive solvability result. The UI must not infer route geometry from endpoint positions or scalar distances.

### 5. Three-tier worker pipeline

Run topology screening, geometry construction and physical validation, full-progression verification, and difficulty analysis as ordered candidate stages. Each candidate advances as soon as its preceding stage completes, subject to bounded stage queues. Worker jobs carry stable IDs and revision IDs, and the candidate ranking input includes every algorithm and configuration version relevant to its result.

Browser orchestration runs sizing, validation, verification and selection in a persistent coordinator worker that owns the bounded construction-worker pool and compatible analysis cache. Cancellation or supersession terminates the coordinator and its work; successful jobs reuse it. Realm-local validated navigation remains in the coordinator, while the UI receives a deeply frozen, serializable presentation copy that cannot be used as a validated navigation artifact.

Rationale: expensive work is avoided for low-quality topology, completed construction is not held behind a batch barrier, and worker completion order cannot affect ranking. Alternative batch-wide barriers delay useful validation; first-success selection would make output scheduling-dependent.

### 6. Bounded and deterministic optimization

Derive candidate seeds from the base seed and candidate index, use initial effort budgets of 10/50/200, cache only parameter- and geometry-compatible calculations, and resolve ties by a stable key. Generate Once evaluates one candidate. Preference optimization does not stop at the first valid result; it evaluates its budget unless cancelled, resource-limited, or a deterministic proof establishes optimality. A partial search is explicitly incomplete even when it preserves the best fully verified candidate evaluated so far.

For either designated-wall toggle, configuration must include explicit progression. Construct and independently validate both physical states, require exactly the designated wall difference, and verify the wall-present state as conclusively full-progression unsolvable and the wall-removed state as conclusively full-progression solvable with state-specific matching provenance. Rank toggle pairs using only the verified wall-removed state's difficulty metrics. In removal mode publish the wall-present unsolvable baseline and separately label the verified pair and wall-removed difficulty; the existing solvable-only `fullyVerified` flag remains false for that baseline. An incomplete or invalid pair cannot qualify. Any secret-free solvability claim applies to the intended solvable state, never to the intentionally unsolvable counterpart.

Designated-wall selection and informational modification enumeration are included in candidate algorithm identity. Candidates are considered in stable physical-connection order; exhausting a technical bound reports incomplete analysis rather than claiming no qualifying candidate. Solvability mode is part of candidate identity.

Rationale: reproducibility remains independent of worker scheduling and incomplete search cannot be mistaken for completed optimization. Alternative first-success stopping would produce completion-order-dependent selection and overstate search completeness.

### 7. Verification scope and candidate provenance

Every verification result records whether it proves `navigation-reachability` or `full-progression` and binds that claim to candidate identity, algorithm version, configuration, and the authoritative progression inputs. Full progression requires the complete configured objectives, ordering rules, door dependencies, and exit requirements; an explicit empty configuration is distinct from a missing or fallback input. Only a conclusive `Solvable` full-progression result with matching provenance qualifies for solvable-candidate ranking. Conclusive `Unsolvable` remains valid evidence but is not rank-eligible; incomplete results never qualify.

Verification provenance additionally records whether configured secret portals are available or all are unavailable. A full-candidate completion witness that traverses no secret passage may be reused as a secret-free solvability witness; otherwise perform one bounded secret-free search. Do not use the secret-free witness as canonical shortest-route or difficulty evidence. Revalidate each claim under its own policy on project or share import.

The default strategy is Generate Once so the default absent-progression configuration can produce an explicitly navigation-only result. Optimize for Preferences SHALL create an immutable explicitly configured empty `ProgressionConfigurationV1` snapshot when progression is genuinely absent; it SHALL not rank the navigation-only result. This normalization is snapshot-only and does not change the distinction between absent and invalid configured input. An explicitly configured empty progression is valid and is fingerprinted distinctly from absent progression.

Rationale: an entrance-to-exit check cannot stand in for configured progression, and a bare boolean cannot communicate what was verified. Scope and provenance make the production claim auditable.

### 8. Zustand application state

Use Zustand for pending configuration, rendered configuration, job status, worker results, viewport state, errors, and export availability. The store may remain active while the selected candidate is rendered, but worker publication must check revision and job IDs.

Rationale: Zustand is already specified and keeps UI state small. Alternative React context alone would require more rerender-heavy state wiring.

### 9. Structural-complexity target and topology sizing

Expose `targetTopologyNodes`, an integer minimum active logical topology-node count, distinct from grid capacity, achieved structural measurements and weighted difficulty. The minimum is 4 and the approved provisional default is 100, contingent on proving feasibility with all other default settings. A multi-cell chamber counts according to its actual logical representation, not its number of construction modules; its subdivisions cannot artificially satisfy the target.

Treat `targetTopologyNodes` as a minimum, not a stopping point. Select a deterministic physically feasible active topology and corridor scale that prioritizes use of both configured design dimensions without creating broad empty interiors or oversized room-like ordinary cells. Account for perimeter thickness, local chamber reservations, ordinary corridor interiors, openings, topology mode, bounds and construction increments. Preserve explicitly configured uniform corridor widths exactly. When uniform width is disabled, construct real deterministic width variation and balance corridor scale, active-node density and spatial utilization. Prefer feasible spatial utilization before node-count and stable aspect/row/column/reservation tie-breaking. Candidate-specific chamber placement failure is distinct from proven configuration-wide infeasibility; bounded searches report resource limits rather than infeasibility when not exhaustive.

Uniform width specifies actual wall-surface clearance in ordinary straight corridor interiors. Without uniform width, select deterministic widths no smaller than the configured minimum, prioritizing feasible spatial utilization before topology density. Break equivalent placement ties by the smallest feasible occupied origin coordinates. Residual space must remain inaccessible and must not become an exterior bypass. Orthogonal quantization applies to Cartesian construction dimensions and wall surfaces, not necessarily wall centerlines offset by half the wall thickness. Polar quantization applies to centers, radii, radial dimensions, wall thicknesses, and physical widths; derive arc endpoints from angles without Cartesian coordinate quantization. Mixed geometry applies each regional policy and validates transition interfaces independently. Do not round away hard constraints.

Include the target and all applicable sizing, allocation and construction versions in canonical candidate identity. The old 16-node, single-cell-chamber, `topology-sizing-v1` assumptions do not establish compatibility with revised geometry. Document version changes and do not claim seed-only reproduction across incompatible algorithms.

The initial explicit-enclosure change uses `orthogonal-construction-v3` and `topology-sizing-v2`, since sizing invokes construction to assess feasibility. These versions intentionally change candidate identities and do not imply that the remaining corridor, chamber or independent-perimeter acceptance criteria have been met.

Physical wall-surface increment validation changes these to `orthogonal-construction-v4` and `topology-sizing-v3`. Enclosed-grid capacity accounting changes sizing to `topology-sizing-v4`; deterministic fallback when chamber assignments collide changes it to `topology-sizing-v5`. Constraining openings to their wall segments changes construction to `orthogonal-construction-v5`; rejecting malformed rectangular chamber boundaries and inconsistent areas changes navigation to `physical-navigation-v5`. Rejecting walls within a declared chamber interior changes navigation to `physical-navigation-v6`; bounded chamber-overlap validation changes it to `physical-navigation-v7`. Reproduction requires the matching versions; these versions do not indicate completion of the remaining allocation and navigation remediation.

The previously accepted allocated-grid construction and sizing use `orthogonal-construction-v7` and `topology-sizing-v6`, and the previous navigation reconstruction uses `physical-navigation-v8`. Construction v7 closes physical wall corners and adds the rectangular perimeter with intentional openings. Live acceptance at 40 m × 40 m, 120 m × 80 m and 160 m × 80 m invalidated the Section 11 completion claims: chambers stretched whole rows and columns, corridor spacing and chamber proportions were unacceptable, and some configured dimensions were underused. The replacement uses `topology-generator-v2`, `orthogonal-construction-v9`, `physical-navigation-v9`, and `topology-sizing-v7`; the geometry schema advances to version 2. Solid-region bounds and stable IDs participate in candidate identity, and the composed generator version invalidates prior candidate and cache evidence. Do not treat earlier versions, persisted evidence or seed-only reproductions as compatible. Physical-interface wall selection and dependent modification enumeration use `designated-wall-selection-v2` and `modification-candidates-v2`; corridor-group contraction remains `structural-complexity-v2`.

The F-35–F-38 and F-30 remediation supersedes that baseline with canonical metric geometry and eight presentation units, zero-to-three stable chamber identities, axis-specific physical corridor clearances, utilization-first feasible allocation, and contrast-compliant adaptive viewport grid lines. Allocated orthogonal geometry uses schema 3 and the affected algorithm versions are `orthogonal-construction-v11`, `physical-navigation-v11`, and `topology-sizing-v9`; the composed candidate version invalidates prior candidate and cache evidence. Display-unit selection does not participate in physical identity. Bounded preference-optimization searches return explicit incomplete outcomes when their configured budget cannot establish a qualifying candidate or global ranking result; allocation search follows the separately approved F-129 best-known publication contract below.

The F-52 directional-width ranking and search-pruning correction advances topology sizing to `topology-sizing-v10` without changing the existing search bounds, hard constraints, or physical validation. Version 9 candidate identities are therefore incompatible with version 10.

F-129 allocation contract: allocation search may publish a physically validated feasible incumbent as `best-known` when a potentially higher-ranked allocation remains unresolved, but SHALL NOT claim allocation optimality or infeasibility. Allocation status does not establish global candidate-ranking optimality.

Historical curved/mixed work assigned `physical-navigation-v12`, `topology-generator-v4`, and `curved-geometry-kernel-v1`. Those geometry extensions are removed from V1. Current orthogonal identity uses `physical-navigation-v11` and `topology-generator-v3`; no curved geometry kernel is present.

#### 9b. Seed and endpoint remediation for live acceptance

Random is the default seed mode and resolves a fresh base seed before the immutable generation snapshot is created. Fixed mode uses the supplied seed unchanged. Candidate seeds remain a deterministic derivation of the resolved base seed and candidate index; selection, identity, provenance, and rendered configuration remain bound to the same resolved inputs. Display and copy the rendered base seed, not a later pending value.

Entrance and exit preferences are independent and geometry-neutral: each selects north, south, east, west, or random, and a start/middle/end/random position. Start/middle/end map to left/middle/right on north/south walls and top/middle/bottom on east/west walls. Resolve preferences to feasible perimeter corridor interfaces using deterministic seed-derived tie-breaking. Reject conflicting explicit placements; when a preference is randomized, deterministically resolve a distinct nonoverlapping opening and logical terminal node. Endpoints remain ordinary corridors and never chambers. The preferences and actual resolved endpoints are candidate identity and provenance inputs and are persisted with the generated design.

The orthogonal implementation must consume the resolved terminal nodes throughout topology generation, allocation, construction, independent navigation, and verification. Keep endpoint preferences independent of rectangular grid details.

Expose all eight supported display units, canonical-metric dimensions and construction inputs, wall thickness, minimum passage width, optional uniform corridor width, and zero-to-three independently identified chamber controls in the sidebar. Edits remain pending until a successful immutable job publishes. Unit selection changes presentation only and is excluded from physical identity. The rendered summary reports actual physical dimensions, measured corridor width or minimum/maximum range, and achieved contracted topology-node count from authoritative generated outputs.

Version every affected seed-resolution, endpoint-placement, topology, sizing, construction, navigation, and composed candidate identity algorithm. Existing save/share contracts must preserve seed mode, resolved base seed, endpoint preferences, and resolved endpoints; reconstruction uses the resolved seed and must not silently reinterpret prior data.

For future persistence, explicitly saved geometry is distinct from regeneration and must not be silently reconstructed from a seed. Seed-based regeneration requires compatible complete inputs and algorithm versions; older schema migration must be explicit, not an implicit reinterpretation. Previously saved verification or metric evidence from incompatible geometry or navigation versions must be revalidated before use. Persistence and migration implementation are outside this remediation.

Derive achieved structural measurements from authoritative validated physical navigation after validated semantic corridor-group contraction. Preserve parallel edges and self-loops; count a self-loop twice toward vertex degree. For graph `G=(V,E)`, junction density is the fraction of vertices of degree at least 3; branching degree is the mean degree of those vertices; dead-end density is the fraction of degree-1 nonterminal vertices among all nonterminal vertices; total corridor length is the sum of physical corridor-group lengths; loop structure is cycle rank `|E| − |V| + components(G)`; and alternative-route availability is `max(0, edgeDisjointPathCount(entrance, exit) − 1)`. Empty denominators yield zero. The structural graph excludes permanently inaccessible passages but includes gated passages as potential physical structure; alternative-route availability is not proof of progression legality. These measurements remain distinct from weighted difficulty.

Rationale: fixed dimensions prevent meaningful complexity configuration, while conflating target and achieved difficulty would make preference ranking ambiguous.

### 9a. Orthogonal geometry remediation

The approved physical construction contract is recorded in `docs/maze-geometry-architecture.md` and made normative by the corresponding specs. Generate continuous ordinary corridors, real chamber boundaries, explicit perimeter walls with intentional entrance and exit openings, and authoritative rectangular solid geometry for non-traversable residual reservation volume. Solid regions are distinct from removable walls and participate in physical navigation, collision/clearance validation, rendering and candidate geometry identity; designated-wall removal leaves them unchanged. The physical geometry schema advances to version 2; any future loader must explicitly migrate/revalidate or reject version-1 geometry that lacks solid-region data. Prefer omitting the complete shared divider on traversable ordinary-cell interfaces, but independently validate widths, corners, connectivity, solids and physical obstacles rather than assuming this construction is sufficient. Use compact, nonoverlapping local chamber footprints without expanding complete rows or columns. Path-first contraction and direct chamber-aware composition are valid alternatives; the final physical chamber, actual interfaces, and one-node contraction are authoritative. Maze/Hybrid preserve exact usable areas; Labyrinth uses the approved flexible preference contract in section 9b of this design and its normative capability specs.

Entrance and exit are perimeter openings connected to ordinary corridors. They are never chamber assignments. Chambers are internal maze features and may contain subgoals, but are not required. External entrance and exit rooms are outside maze generation, topology, verification and difficulty-analysis scope. Reconcile defaults without disabling or discarding explicitly configured internal chambers.

The design rectangle constrains geometry but is not an invisible perimeter or a navigable exterior bypass. Independently validate the physical enclosure and the intended openings. Reconstruct physical navigation from actual geometry; compare meaningful adjacency and passage identities rather than requiring identical subdivisions. Retain explicit objective actions, authoritative navigation and corridor-group provenance, state-specific wall-toggle verification, configured ranking weights and deterministic scheduling. Adapt directly affected production paths and keep incomplete evidence explicit.

The existing completed task history describes the prior implementation; failed live acceptance invalidates Section 11.1–11.8 completion, so retain their IDs but reopen them with the reason recorded in `tasks.md`. Reproduce the 40 m × 40 m, 120 m × 80 m and 160 m × 80 m failures as independent physical-allocation, chamber-proportion, spatial-utilization and entrance/exit-exclusion regressions. Chamber construction may use path-first contraction or direct chamber-aware composition; final contracted topology and independent physical evidence govern, not whether every internal operation followed reservation-first order.

### 9b. Flexible Labyrinth chambers (approved 2026-12-06)

Labyrinth chambers use enabled `Standard`, `Larger`, and `Grand` preferences with factors 2, 3, and 4. Every enabled chamber is mandatory and SHALL be realized; its preference is a soft target, not an achieved-size guarantee or a promise that categories are ordered by realized area across different configurations. Maze and Hybrid retain exact usable-area semantics. Chamber-free Labyrinth retains its existing allocation, candidate identity behavior, and generation path.

For each chamber in each candidate, derive reference `r_i` from the exact median of the actual clear widths of its adjacent ordinary corridor interfaces, measured between physical wall surfaces; for an even count, use the exact arithmetic mean of the two middle widths. Set `m_i` to the exact maximum of those same widths. Treat each finite input width as its exact IEEE-754 binary rational, and perform median calculation, factor multiplication, target-area squaring, and comparison without intermediate floating-point rounding. The target is `T_i=(k_i*r_i)^2`; realized `A_i` is computed from actual clear floor dimensions after wall footprints are excluded.

Dimensions are positive integer multiples of the accepted construction increment when one is configured. A room is recognizable only when its minimum clear side is at least `2*m_i`; its clear-side aspect ratio SHALL be at most 2:1. There is no aggregate chamber-area cap beyond physical fit, nonoverlap, and all other hard constraints.

For preference ordering, represent `R_i=max(A_i/T_i,T_i/A_i)` exactly. This is equivalent to `exp(abs(ln(A_i/T_i)))`; logarithms are reporting-only. Sort each candidate's `R_i` values descending and minimize the vector lexicographically, comparing positive rational values by exact cross multiplication. Keep chamber IDs/categories attached to per-room evidence. References are candidate-relative: a width change on an adjacent ordinary interface changes that candidate's `r_i` and `m_i`, even when the chamber floor is unchanged. Preserve this dependency in evidence and adversarial tests; do not replace it with a configured, global, or nominal width proxy.

The approved flexible Labyrinth ordering is lexicographic: maximize minimum-axis utilization; maximize occupied-area utilization; minimize the descending exact preference-ratio vector; maximize active contracted topology nodes; minimize ordinary clear-width disparity; minimize footprint aspect-ratio deviation; then apply stable deterministic tie-breaks. Physical validity and every enabled chamber's realization are eligibility gates, not ranking preferences. Maze and Hybrid retain their existing exact-area comparator.

Construction may use path-first contraction, direct chamber-aware composition, or another guarded method. Do not require every method to reserve chambers before every internal topology operation. Every published base labyrinth must instead satisfy one nontrivial connected spanning path over all active contracted nodes, with distinct resolved endpoints of degree exactly one, every interior node of degree exactly two, and every edge supported by actual contracted adjacency. Establish these base unicursal invariants before authorized typed portal modifications. Construction reservations, clear chamber-floor cells, physical wall footprints, and contracted logical chamber nodes are distinct evidence and SHALL not be conflated.

Bounded constructor exhaustion, unsupported constructive domains, and unresolved validation are not infeasibility proofs. Preserve existing budgets and report `unsupported-constructive-domain`, `unresolved`, `resource-limit`, `best-known`, `proven-infeasible`, and `proven-optimal` only when their evidence warrants them. `physicalChecks` counts actual independent physical-validation calls. Placement search SHALL resolve every potentially higher-ranked placement or retain the result as `best-known`.

Flexible preferences and achieved evidence affect physical candidate identity, but display units do not. Compact share links SHALL preserve submitted preferences and all deterministic reconstruction inputs; reconstruct candidate-relative reference widths, achieved dimensions, areas, and ranking evidence deterministically from the compatible reconstructed candidate rather than duplicating geometry or derived measurements in the payload. This Package B change does not add public UI, persistence, share-link, or worker integration; those remain Package C.

### 10. Truthful unavailable actions

Save, Load, and Share controls remain disabled or clearly labeled unavailable until their operations are implemented. Success feedback is emitted only after the actual operation completes successfully; rejected operations report failure.

Rationale: a success-shaped placeholder misrepresents persisted or copied data and can cause users to rely on an operation that did not occur.

### 11. Authoritative geometry and independent export scenes

Build an authoritative geometry-to-SVG scene model from rendered geometry. The interactive viewport composes that scene for its available screen dimensions and may apply viewport-specific zoom, pan, and adaptive grid density. Export composition SHALL instead build a self-contained scene directly from authoritative rendered geometry and selected overlays, calculate bounds around the entire maze with appropriate padding, and remain independent of viewport transforms, clipping, screen size, and adaptive presentation state.

Exported SVG SHALL retain full vector detail and embed its presentation styles. PNG SHALL rasterize the export scene at a configurable resolution defaulting to 50 pixels per physical meter, excluding padding. Both formats preserve physical proportions, scale, dimensions, markers, orthogonal geometry, selected overlays, and every construction-increment grid interval (or one display-unit interval when increments are disabled). Export presentation defaults to an opaque white background, high-contrast walls, and distinguishable major and minor grid lines. Explicit canvas resource limits produce actionable failures rather than silently reducing resolution or omitting detail.

Rationale: sharing authoritative geometry prevents renderers from drifting, while separate scene composition prevents interactive viewport state from degrading export fidelity. Alternative cloning of the viewport SVG couples output to screen size, zoom, pan, and adaptive grid suppression.

### 12. Versioned persistence and sharing

Define explicit JSON schemas and share-payload schemas from foundation work. JSON preserves the project and geometry. URL fragments preserve sufficient deterministic inputs and selected-candidate metadata, with algorithm and payload versions. Decode, validate size and numeric bounds, and reconstruct compatible candidates without rerunning optimization.

Rationale: static hosting has no backend and URL data is untrusted. Alternative seed-only links would silently depend on mutable defaults.

### V2 migration compatibility: multi-level mazes (V1 non-goal)

V1 remains strictly single-level. This section records future compatibility direction only; it adds no V1 generation, rendering, configuration, conversion functionality, or acceptance criteria.

V2 may redistribute an existing maze across levels while preserving topology and progression; introduce overpasses and underpasses without unintended intersections; expand a maze with levels, chambers, and objectives; and connect levels through explicit vertical navigation connections.

Keep level-local geometry separate from the global navigation graph. Preserve stable identities for levels and entities across conversion and expansion. Keep progression verification independent of geometric coordinates by expressing it over progression state and validated global navigation. Version persistence formats and encode level identity and explicit vertical connections. Treat planar coordinates as level-local: identical `(x, y)` values on different levels do not identify the same physical location or imply an intersection. Any vertical movement must be represented by an explicit, validated navigation connection.

Existing authoritative-navigation provenance and physical corridor-group validation requirements remain unchanged.

### 13. Test-first correctness and staged delivery

Implement domain modules with Vitest and fast-check. Add independent reference geometries and adversarial cases for navigation and clearance. Use React Testing Library for stateful UI and Playwright for critical workflows. Add Vitest/Playwright only after the toolchain dependencies are established.

Rationale: the PRD makes geometry and formal verification correctness central. Alternative UI-first implementation would allow visual demos to conceal invalid candidates.

### 14. Technical safeguards and release acceptance

Expose resource safeguards as typed technical-limit outcomes. Do not impose product-level maze-size limits beyond the configured design area and documented technical resource bounds. Release acceptance combines unit, property, adversarial, independent-reference, integration, and browser end-to-end evidence with an explicit unsupported-feature review.

Rationale: correctness claims must remain distinguishable from UI success or heuristic ranking. Alternative silent bounds or UI-only tests could misrepresent invalid or incomplete work as a result.

### 15. Typed progression configuration and candidate anchors

Represent progression in the immutable configuration snapshot as `ProgressionConfigurationV1`: `schemaVersion: 1`; `mode: 'unordered' | 'ordered'` (default `unordered`); `anchors` with stable IDs and `kind: 'objective-location' | 'portal-location'`; `objectives` with stable IDs, `anchorId`, `required`, and objective-ID `dependencies`; `portals` with stable IDs, `anchorId`, `type: 'ordinary' | 'secret' | 'permanently-inaccessible' | 'subgoal-dependent'`, and objective-ID `dependencies`; and objective-ID `exitDependencies`. Ordered mode additionally requires `orderedRequiredObjectiveIds`, an exact permutation of required objective IDs; unordered mode omits it. Optional objectives are outside that sequence, may be skipped, and remain constrained by their declared dependencies. Objective and exit dependency arrays and portal dependency arrays are conjunctive.

Anchor, objective, and portal IDs form typed namespaces: IDs are non-empty and unique within their namespace, and references resolve only in the declared namespace. Equal local strings in different namespaces are valid; canonical fingerprints qualify IDs by namespace. Multiple objectives may share one `objective-location` anchor and retain distinct action flags. A `portal-location` anchor belongs to exactly one portal and cannot be shared with an objective. These restrictions follow the V1 objective/door model and do not require manual physical placement.

Reject malformed configuration before candidate scheduling, including duplicate or unknown IDs, invalid anchor-kind references, duplicate dependencies, and explicit cycles in the objective dependency graph. In ordered mode, required-objective dependencies must respect `orderedRequiredObjectiveIds`; dependencies on optional objectives gate their actions independently of that sequence. These are configuration errors. A dependency cycle created only by candidate geometry—for example, an objective behind a portal that requires that objective—is a candidate-specific progression deadlock and must be classified by formal verification, not confused with an authored dependency cycle.

For complete progression evidence, define the mandatory objective set as the intersection of completed objective IDs across every valid completion state at the exit; `O` is its cardinality. This includes objective prerequisites forced by all legal completion routes. When separate routes require optional X or optional Y, either route is valid, neither objective is individually mandatory, and neither is added to O; the solver must not require both. Difficulty remains `P=O+A+G+R`: A counts only the approved mandatory typed arcs, while G counts distinct dependency-gated passages on the canonical route, so the X-or-Y fixture contributes `O/A/G/R=0/0/1/0` and `P=1`.

Keep logical anchor IDs independent from candidate-specific locations. The same logical ID and kind persist across candidates, while physical mappings may vary by candidate geometry. Candidate construction and the production adapter resolve each anchor deterministically to a semantic candidate location and then to authoritative validated navigation; identical configuration, seed, generator version, and candidate identity must reproduce the same mapping. Do not accept caller-supplied physical-validity booleans, silently relocate unresolved anchors, or downgrade invalid/incomplete progression to navigation-only verification. An unresolved anchor rejects only its candidate with a structured reason; continue the search, and return an explicit no-qualifying-candidate result if none qualify.

Only genuinely absent progression input uses the previously approved navigation-only scope. A present but invalid, incomplete, or unsuccessfully resolved configuration is an error or candidate rejection. Bind schema version, stable logical anchor IDs, resolved locations, and full progression input into candidate identity and verification provenance.

The combined candidate algorithm version includes `progression-anchor-resolution-v1`. This intentionally changes canonical candidate IDs, including navigation-only candidates, while preserving the base-seed and candidate-seed derivation and the topology generator's behavior.

Persist progression schema versions and logical IDs in project and share payloads. Unsupported progression versions fail explicitly. Payload versions that predate progression configuration may remain loadable as absent progression only where the existing version-compatibility policy supports them; such payloads never imply full-progression verification.

### 16. Parameter-driven progression controls and structural readouts

Expose required and optional objective counts, unordered or ordered required progression, required-objective ordering, objective and exit dependencies, portal counts and dependencies, and all four V1 portal types through typed controls. The controls create stable logical IDs and anchors; users do not author progression JSON or manually place doors or objectives. Keep the existing `ProgressionConfigurationV1` schema and resolve logical anchors deterministically against each generated candidate's authoritative physical navigation. Production acceptance must show that configured secret and restricted portals reach the real candidate pipeline and retain type, dependency, mapping, and verification provenance.

Display the existing achieved structural metrics—junction density, branching degree, dead-end density, total corridor length, loop structure, and alternative-route availability—from the selected candidate's validated physical navigation. Keep the configured topology target and weighted difficulty visibly distinct. Do not change metric formulas or present a target, estimate, or imported claim as an achieved measurement.

Rationale: raw JSON editing is not a user-facing configuration control, and engine support alone does not establish that a user can configure or inspect these features.

### 17. Project imports are independently revalidated and transactional

Decode a project into temporary state. Independently reconstruct navigation and physical clearance from the persisted wall footprints and authoritative solid regions, validate chambers, portals, and connectivity, and recompute or verify every derived result that will be published, including progression verification and structural evidence. Persisted verification flags, routes, metrics, and provenance are claims to check, never substitutes for reconstructed evidence. Reject mismatched or unsupported evidence explicitly, or expose it as unavailable only where the existing contract permits; never silently downgrade verification scope.

Publish configuration, geometry, and derived evidence as one atomic state transition only after all applicable checks succeed. Any decoding, physical-validation, provenance, or derived-evidence failure leaves the previously displayed project and configuration unchanged. Loading explicit geometry remains distinct from regenerating geometry from a seed.

Rationale: persisted metadata can be stale or inconsistent with the physical state. Staging and independent reconstruction prevent untrusted claims or partial imports from replacing a known-good project.

### 18. V1 acceptance evidence and order

Map V1 physical-validation acceptance to independently specified fixtures executed through production generation or import paths. The evidence must reconstruct traversability from actual wall and solid surfaces, measure clearances between physical wall surfaces, and establish chamber area and access from constructed geometry; checked task boxes or metadata-only assertions do not satisfy these criteria. Curved, polar, and mixed-specific portions remain deferred to V4.

Close import verification first, then typed controls and structural readouts, then production integration and the complete Chrome browser workflow acceptance. Product-owner live functional acceptance follows those automated checks and must precede final coverage remediation. Preserve Package A and the unchanged 100% per-file statement, branch, function, and line thresholds; do not broaden V1 or weaken a gate.

Rationale: the V1 completion claim requires independently evidenced production behavior and a live acceptance gate, not isolated engine support or coverage numbers.

### 19. Approved progression and portal remediation

Keep three connectivity representations distinct:

- **Base topology** is the selected maze, labyrinth, or hybrid structure before portal-only connectors. A labyrinth remains one continuous nonbranching base traversal.
- **Physical-potential connectivity** is independently reconstructed from actual wall surfaces and all constructed portal interfaces considered hypothetically open. It includes explicit secret, dependent-shortcut, and permanently inaccessible counterfactual connectors.
- **Progression-legal connectivity** is derived from physical-potential connectivity, portal type, objective state, and the selected secret-availability policy. Permanently inaccessible connections are never legal.

Only explicitly typed secret and subgoal-dependent connectors may augment legal connectivity beyond base topology. Permanently inaccessible connectors are counterfactual-only. Ordinary portals occupy existing base passages and never add a branch. Validate physical connection and clearance independently; neither portal metadata nor intended topology establishes traversability. Preserve the existing structural-complexity graph definition: validated potential connections include secret and dependency-gated passages, exclude permanently inaccessible passages, and are not proof of legal progression.

Validate portal configuration before candidate scheduling. Only subgoal-dependent portals consume prerequisites and each must have at least one valid objective prerequisite; other types must have none. A secret portal is a genuine physical connection with finite, positive same-endpoint distance savings greater than the existing numerical distance tolerance under equivalent progression state. Prefer larger savings but do not require reduced global completion distance. Required progression remains achievable with every secret unavailable. A permanently inaccessible portal is always unavailable and qualifies only if counterfactual availability provides the same meaningful traversal benefit. A dependent portal is either a meaningful gate to an objective/exit progression location after its explicit prerequisites, or a finite positive same-endpoint shortcut benefit after those prerequisites. Neither pattern may make an optional objective mandatory outside the authored dependency closure.

Place ordinary portals only on passages traversed by the final canonical shortest legal completion route after all other portal and objective interactions are resolved. For toggle designs, use the verified solvable counterpart. Keep the existing canonical-route tie-breaking rule. Resolve ordinary portal mapping before publication and bind it to the final candidate; because an ordinary portal does not change passage availability, reuse route or metric evidence only when compatibility validation proves the evidence remains valid for the finalized mapping.

Objectives prefer eligible chamber interiors, exclude entrance and exit locations, and prefer distinct meaningful locations before allowing co-location as a fallback. Stable logical IDs remain independent of physical mapping. Ordered progression constrains completion actions, not spatial discovery order. Chamber preference must not create chambers, change requested area, or prevent configurations with no chambers or more objectives than chambers.

Apply semantic eligibility as a hard candidate gate before the existing five-metric ranking. Placement preferences choose deterministically among eligible locations and never add a metric or alter formulas, normalization, structural definitions, or ranking weights. Generate Once uses the same semantic validity rules as preference optimization.

The full-candidate policy, with configured secrets available, supplies canonical shortest completion route and all existing difficulty metrics. A secret-free witness establishes only required-progression solvability with secrets unavailable. Reuse the full-candidate witness for that purpose only when it traverses no secret connection; otherwise run one bounded secret-free search. Bind each claim to its availability policy, candidate, algorithm version, and progression inputs. Include the policy in existing provenance/fingerprint data when evidence is serialized; otherwise discard and recompute unbound persisted claims. Preserve candidate budgets of 1/10/50/200, the existing 250,000-state verifier ceiling, worker scheduling and cancellation limits; do not run a separate search per secret or publish incomplete evidence as conclusive.

Keep the current project/share schema where the configured progression and algorithm versions suffice to reconstruct both policies. Imports independently recompute policy-specific evidence; do not persist a second result solely to avoid that revalidation. Increment every affected composed algorithm identity and reject incompatible pre-release V1 versions explicitly; add no legacy loader or generalized schema redesign.

Presentation uses distinct accessible symbols and physical portal orientation, objective labels, and prerequisite details. SVG/PNG markers match the viewport. An optional export legend is enabled by default when semantic markers are exported. No presentation change may alter physical geometry or evidence.

## Risks / Trade-offs

- Physical free-space reconstruction is algorithmically complex → Use robust orthogonal decomposition and independently test physical clearance and connectivity.
- A persisted project may contain stale or fabricated derived evidence → Reconstruct physical navigation and verify derived claims before atomic publication; leave current state untouched on failure.
- Typed controls and readouts may diverge from core contracts → Bind controls to the existing progression schema and display only metrics from validated selected-candidate evidence.
- Circular and mixed geometry are deferred to V4 → Revisit their construction, verification, and resource contracts as a separate approved scope.
- Three-tier optimization may produce partial progress → Display stage and candidate counts separately and never infer a conclusive status.
- Streaming worker completion may tempt first-result publication → Keep candidate identity and final selection independent of completion order; label partial searches incomplete.
- A structural target can conflict with physical constraints → Use a versioned sizing policy, preserve hard constraints, and report infeasibility.
- A reachability-only result may be mistaken for full verification → Carry explicit scope and provenance through candidate publication and ranking.
- Share payloads can become large → Bound input sizes and preserve selected candidate metadata while omitting unnecessary intermediate candidates.
- Static deployment lacks server-backed compatibility checks → Encode versions and fail explicitly rather than substituting algorithms.
- A single implementation change can be large → Deliver it through the milestones and tasks in this change while retaining one candidate contract.

## Migration Plan

This is a greenfield replacement of the starter UI. Implement incrementally: establish domain schemas and worker infrastructure, add orthogonal generation and navigation, add formal verification and the viewport, then add objectives, optimization, exports, persistence, and sharing. The progression-remediation task group is an additional prerequisite to the paused live-acceptance task 12.4. The product roadmap is V1 orthogonal, V2 multi-level, V3 hidden message mazes, and V4 circular/mixed geometry.

Rollback is application-level: until implementation is complete, retain the existing starter as source under version control and validate production builds after each milestone. Unsupported or malformed persisted data must be rejected, not migrated silently.
