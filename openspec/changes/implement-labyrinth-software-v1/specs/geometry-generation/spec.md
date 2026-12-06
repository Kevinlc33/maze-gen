# Spec Delta

## Purpose

Defines generation of bounded, physically constructed orthogonal maze and labyrinth geometry.

## ADDED Requirements

### Requirement: Supported topology modes
The generator SHALL support maze, unicursal labyrinth, and hybrid topology modes.

#### Scenario: Maze topology
- **WHEN** maze mode is selected
- **THEN** the generator SHALL create branching passages, dead ends, intersections, and optional loops consistent with the mode

#### Scenario: Unicursal topology
- **WHEN** labyrinth mode is selected
- **THEN** required objectives SHALL lie along one continuous legal traversal sequence

#### Scenario: Hybrid topology
- **WHEN** hybrid mode is selected
- **THEN** the result SHALL combine branching maze regions and unicursal regions

### Requirement: Physical bounds and construction constraints
The generator SHALL keep generated geometry inside the configured maximum area and SHALL respect wall thickness, clearance, and construction increments.

#### Scenario: Maximum area is configured
- **WHEN** any positive finite design dimensions are submitted
- **THEN** all physical wall footprints SHALL remain within the configured rectangle

#### Scenario: Invalid geometry is rejected
- **WHEN** a candidate has an unintended gap, overlap, clearance violation, increment violation, or boundary violation
- **THEN** the candidate SHALL be excluded from successful selection

### Requirement: Authoritative solid-region geometry
Generated geometry SHALL represent non-traversable physical volume as stable, rectangular solid regions, independently of removable walls. Solid regions SHALL describe actual occupied geometry, participate in collision and clearance validation, and remain unchanged when designated walls are removed.

#### Scenario: Local chamber reservations leave residual volume
- **WHEN** a chamber reservation contains physical space outside the configured usable chamber floor and intended corridors
- **THEN** that residual volume SHALL be represented by authoritative solid geometry and SHALL NOT reconstruct as traversable or inflate the chamber's usable area

#### Scenario: A designated wall is removed
- **WHEN** a wall-toggle state removes one designated wall
- **THEN** its associated solid-region geometry SHALL remain present and unchanged

#### Scenario: A solid region collides with traversable geometry
- **WHEN** a generated solid overlaps a corridor, chamber floor, portal opening, or perimeter opening
- **THEN** physical validation SHALL reject the candidate

### Requirement: Corridor and chamber geometry
The generator SHALL construct continuous ordinary corridors and physically bounded chambers. Corridor width SHALL be the clear distance between opposing physical wall surfaces, not an opening width or cell pitch.

#### Scenario: Uniform corridor width is enabled
- **WHEN** uniform width is enabled
- **THEN** straight ordinary corridor interiors SHALL have the configured clear width without periodic bottlenecks; necessary turns, junctions, portals and chamber transitions MAY expand locally but SHALL preserve minimum clearance

#### Scenario: An ordinary passage joins adjacent cells
- **WHEN** an intended ordinary connection is traversable
- **THEN** the physical construction SHALL provide a continuous corridor without an artificial intermediate doorway or diagonal shortcut

#### Scenario: Uniform width is disabled
- **WHEN** ordinary corridors are allocated without a uniform-width constraint
- **THEN** their physical widths MAY vary deterministically within the design, SHALL respect the configured minimum and effective maximum ordinary clear width and construction increments, and SHALL NOT create oversized cells connected by narrow openings; equal-width allocations remain eligible

#### Scenario: Actual corridor widths vary
- **WHEN** nonuniform corridors have more than one physical clear width
- **THEN** generated geometry and authoritative navigation SHALL preserve that variation and report measured minimum and maximum clear widths

#### Scenario: Ordinary corridor width is physically measured
- **WHEN** a nonuniform allocation is checked against its maximum
- **THEN** each ordinary corridor width SHALL be measured between opposing physical wall surfaces; chamber interiors and localized expansions at actual junctions, turns, portals, or chamber transitions SHALL be excluded from this maximum only, while retaining independent minimum-clearance and physical-validity checks
- **AND** a straight or extended ordinary corridor region SHALL remain subject to the maximum even if an adjacent or connected area is classified as a junction or turning space

#### Scenario: V1 corridor variation
- **WHEN** nonuniform corridor width variation is enabled for V1
- **THEN** deterministic directional corridor-width variation SHALL be accepted
- **WHEN** independent per-corridor variation is considered
- **THEN** it SHALL remain deferred beyond V1 rather than changing the V1 acceptance contract

#### Scenario: Maze and Hybrid chamber areas are constrained
- **WHEN** a chamber is generated
- **THEN** a Maze or Hybrid chamber's physically bounded usable interior SHALL exclude wall footprints, satisfy the requested exact area and permitted range, and have exactly its intended connections

#### Scenario: Every enabled Labyrinth chamber is realized
- **WHEN** a Labyrinth configuration enables one or more flexible chamber preferences
- **THEN** every enabled preference SHALL produce exactly one physically valid chamber with a stable identity; a preference is a soft size target and SHALL NOT guarantee achieved-size ordering across different configurations
- **AND** chamber-free Labyrinth behavior SHALL remain unchanged

#### Scenario: Candidate-relative interface references are measured
- **WHEN** a flexible Labyrinth chamber has actual legal ordinary-corridor interfaces
- **THEN** each interface width SHALL be measured between opposing physical wall surfaces on that candidate
- **AND** `r_i` SHALL be the exact median of those widths (the mean of the two middle values for an even count), and `m_i` SHALL be their exact maximum
- **AND** a missing or invalid required interface SHALL reject that placement without substituting a nominal, configured, or global width

#### Scenario: Flexible target and recognizability are evaluated
- **WHEN** a flexible Labyrinth chamber is measured
- **THEN** `Standard`, `Larger`, and `Grand` SHALL use factors 2, 3, and 4, respectively, and exact target area `T_i=(k_i*r_i)^2`
- **AND** its clear dimensions SHALL align to the construction increment when enabled, its minimum clear side SHALL be at least `2*m_i`, and its clear-side aspect ratio SHALL be no greater than 2:1
- **AND** actual clear floor area SHALL exclude wall footprints
- **AND** no aggregate chamber-area cap SHALL apply beyond physical fit and other hard constraints

#### Scenario: Flexible achieved size differs from target
- **WHEN** the candidate is physically valid but a chamber cannot realize its target exactly
- **THEN** the candidate SHALL report its target and actual clear dimensions and area without omitting or relabeling the chamber
- **AND** categories SHALL remain soft targets rather than guaranteed achieved-size orderings across configurations

#### Scenario: Aggregate chamber area is bounded by the design area
- **WHEN** enabled chamber areas are screened against the configured rectangular design bounds
- **THEN** the exact sum of their binary-rational input values SHALL be no greater than the exact product of the configured width and depth binary-rational input values
- **AND** the area comparison SHALL NOT add a length tolerance or any other unapproved area allowance
- **AND** geometric coordinate tolerances SHALL remain applicable only to their established geometric predicates

#### Scenario: A chamber spans construction modules
- **WHEN** a chamber occupies several grid positions
- **THEN** its reservation SHALL not overlap another chamber, its internal subdivisions SHALL not inflate topology target counts, and navigation SHALL retain real travel distances between its anchors

### Requirement: Spatially utilized physical allocation
Orthogonal allocation SHALL distribute maze geometry across both configured design dimensions while meeting the minimum topology target and all hard physical constraints. Uniform width SHALL remain exact; nonuniform widths SHALL respect their configured bounds.

#### Scenario: Representative design dimensions are allocated
- **WHEN** a feasible orthogonal design is allocated
- **THEN** the allocator SHALL prioritize deterministic feasible spatial utilization on both axes while meeting the minimum topology target and preserving all hard physical constraints

#### Scenario: Uniform corridor width is configured
- **WHEN** the user supplies a uniform corridor width
- **THEN** the allocator SHALL preserve that width exactly and SHALL report infeasibility only when the physical constraints are conclusively incompatible

#### Scenario: A feasible allocation is found before a higher-ranked allocation is resolved
- **WHEN** bounded allocation work finds a physically validated allocation meeting the minimum topology target but cannot resolve every potentially higher-ranked allocation
- **THEN** generation MAY publish that feasible allocation with an explicit `best-known` optimality status, SHALL preserve and reconstruct that status in project/share workflows, SHALL display it to the user, and SHALL NOT claim that it is optimal, infeasible, or physically superior to an unresolved allocation

#### Scenario: Allocation search resolves all potentially higher-ranked candidates
- **WHEN** every allocation that could outrank the selected physically validated allocation is conclusively resolved
- **THEN** generation SHALL mark the selected allocation `proven-optimal` under the deterministic allocation ordering

#### Scenario: Allocation pruning preserves the complete ordering
- **WHEN** sizing prunes an allocation or search region
- **THEN** every pruning bound SHALL be mathematically admissible for all accepted finite inputs, construction-increment quantization and JavaScript floating-point operations, and SHALL account for every component of the lexicographic allocation ordering
- **AND** if any required component has no conservative bound, that estimate SHALL NOT be used to prune
- **AND** bounded pruned selection SHALL be checked against an independent exhaustive oracle on small cases, including boundary values, sub-epsilon increments, chambers, equal envelopes, density ties, and width-disparity ties

#### Scenario: Allocation optimality remains evidence-bound
- **WHEN** any unresolved allocation could outrank the selected feasible candidate
- **THEN** the selected status SHALL remain `best-known`; an unresolved search SHALL NOT be reported as proven infeasibility or proven optimality
- **AND** only exhaustive or soundly pruned resolution of all potentially higher-ranked allocations may establish `proven-optimal`

#### Scenario: Spatial utilization conflicts with resource limits
- **WHEN** bounded allocation work cannot establish any physically validated layout meeting the requested minimum topology target
- **THEN** generation SHALL report resource exhaustion and SHALL NOT silently shrink the layout, relax constraints, or report infeasibility

### Requirement: Feasible allocations use the approved lexicographic ordering

The allocator SHALL use a deterministic lexicographic order among feasible allocations, without changing difficulty formulas, ranking eligibility, Package A/B route contracts, or physical validation.

#### Scenario: Allocation criteria are compared

- **WHEN** two feasible allocations are compared
- **THEN** prefer, in order: maximum minimum-axis utilization; maximum area utilization; maximum active topology-node count after chamber contraction; minimum ordinary width disparity; minimum footprint aspect-ratio deviation; then stable deterministic tie-breaks
- **AND** flexible Labyrinth candidates SHALL instead use the explicitly defined flexible comparator, inserting the descending exact preference-ratio vector after area utilization and before contracted active-node count

#### Scenario: Ordinary width disparity is compared

- **WHEN** width disparity is measured for allocation ranking
- **THEN** it SHALL equal the maximum minus minimum ordinary clear passage width, excluding chamber interiors and localized incidental expansions

### Requirement: Chamber construction and logical contraction
Construction SHALL use compact, nonoverlapping footprints without expanding full rows or columns. Reservations, clear floor, wall footprints, and contracted nodes are distinct. A chamber maps to exactly one logical node; path-first contraction and direct chamber-aware composition are permitted without reservation-first ordering for every operation.

#### Scenario: A chamber uses multiple construction modules
- **WHEN** a configured chamber requires multiple construction modules
- **THEN** the local reservation SHALL not enlarge unrelated corridor spacing, its clear floor and physical wall footprints SHALL be measured separately, and the contracted chamber SHALL count as one active topology node

### Requirement: Chamber proportions and usable area
Maze and Hybrid chamber interiors SHALL preserve configured exact usable area and construction increments. Flexible Labyrinth chamber interiors SHALL use achieved clear dimensions aligned to configured construction increments. All chamber modes SHALL exclude wall footprints from usable area and SHALL NOT exceed a 2:1 aspect ratio; flexible Labyrinth additionally SHALL meet its candidate-relative recognition floor.

#### Scenario: Exact-area chamber cannot meet hard constraints
- **WHEN** the configured area cannot be represented within the construction increment and 2:1 maximum aspect ratio
- **THEN** Maze or Hybrid generation SHALL report infeasibility rather than shrink, stretch or silently reinterpret the usable area

#### Scenario: Flexible target cannot be exactly realized
- **WHEN** a flexible Labyrinth target cannot be realized under construction increments and physical constraints
- **THEN** the candidate MAY realize a different positive clear area only if every hard constraint and recognition requirement passes, and SHALL report the exact preference deviation
- **AND** bounded inability to find such a candidate SHALL remain unresolved or resource-limited rather than infeasible without conclusive evidence

### Requirement: Entrance and exit are ordinary-corridor openings
The entrance and final exit SHALL be perimeter openings connected to ordinary corridor nodes, never chamber nodes. Chambers SHALL be internal maze features and MAY contain subgoals but SHALL NOT be required. External entrance and exit rooms SHALL remain outside maze generation, topology, verification and difficulty analysis.

#### Scenario: Endpoint preferences resolve to physical interfaces
- **WHEN** endpoint wall and position preferences are submitted
- **THEN** each preference SHALL resolve to the nearest feasible perimeter corridor interface using the submitted seed for randomized choices, and the resolved wall, position, and logical terminal node SHALL be retained

#### Scenario: Same-wall endpoints are distinct
- **WHEN** entrance and exit resolve to one perimeter wall
- **THEN** they SHALL use distinct logical terminal nodes and nonoverlapping physical openings

#### Scenario: Explicit endpoint placements conflict
- **WHEN** both explicit endpoint preferences resolve to the same terminal interface or overlapping openings
- **THEN** the candidate SHALL be rejected with an actionable conflict rather than silently moving either endpoint

#### Scenario: Randomized endpoint placements conflict
- **WHEN** randomized endpoint preferences have multiple feasible placements
- **THEN** the generator SHALL resolve a nonconflicting pair deterministically from the submitted seed

#### Scenario: A chamber is configured
- **WHEN** one or more internal chambers are enabled
- **THEN** no chamber assignment SHALL occupy the entrance or exit node, and external rooms SHALL not be generated or included in maze geometry

### Requirement: Orthogonal-only geometry
The generator SHALL construct orthogonal geometry only. V1 SHALL NOT expose circular or mixed geometry modes, diameter controls, or curved-geometry construction paths; those modes are deferred to V4.

#### Scenario: Orthogonal candidate is constructed
- **WHEN** a valid V1 candidate is generated
- **THEN** its walls, corridors, chambers, perimeter, and physical passage interfaces SHALL use orthogonal geometry

#### Scenario: Orthogonal behavior remains compatible
- **WHEN** an orthogonal candidate is reconstructed or analyzed
- **THEN** its axis-aligned passage semantics, clearance decisions, and route behavior SHALL remain unchanged

#### Scenario: Orthogonal behavior remains compatible
- **WHEN** an orthogonal candidate is reconstructed or analyzed
- **THEN** its axis-aligned passage semantics, clearance decisions, and route behavior SHALL remain unchanged

### Requirement: Design area and perimeter walls
The maximum rectangular design area SHALL constrain physical geometry and SHALL NOT act as an invisible physical wall. Generated orthogonal mazes SHALL have explicit perimeter walls inside the bounds and intentional entrance and exit openings.

#### Scenario: Physical perimeter is constructed
- **WHEN** an orthogonal candidate is generated
- **THEN** its physical walls SHALL enclose the occupied maze except at its valid entrance and exit openings, and residual space SHALL NOT provide an exterior bypass

#### Scenario: Perimeter geometry is missing or breached
- **WHEN** a perimeter wall or required opening is missing, malformed, or unintentionally breached
- **THEN** independent physical validation SHALL reject the candidate rather than relying on the design bounds

### Requirement: Physical construction values
The default wall thickness SHALL be 1.0 meter and the default minimum passage width SHALL be 1.0 meter.

#### Scenario: Construction parameters are changed
- **WHEN** wall thickness or minimum passage width is configured
- **THEN** all applicable wall footprints and required clearances SHALL use those values

### Requirement: Entrance and exit invariants
A V1 level SHALL contain exactly one entrance and exactly one final exit.

#### Scenario: Entrance or exit has invalid access
- **WHEN** the entrance or exit lacks valid physical access
- **THEN** the candidate SHALL be rejected

### Requirement: Chamber configuration
Chambers SHALL be independently configurable internal physical rooms with stable IDs and no progression-role classification. Zero to three chambers MAY be enabled. Labyrinth chambers use flexible size preferences; Maze and Hybrid chambers use exact usable areas.

#### Scenario: Chamber count is bounded
- **WHEN** a configuration contains more than three chambers or duplicate chamber IDs
- **THEN** validation SHALL reject it before generation without dropping or merging chambers

#### Scenario: Maze or Hybrid chamber boundary is irregular
- **WHEN** a nonrectangular chamber is generated
- **THEN** its actual traversable floor area SHALL exclude wall footprints and equal its requested exact area

### Requirement: Topology and allocation construction
Generation SHALL coordinate chamber allocation and topology using a supported method, then construct and validate geometry, reconstruct physical navigation, compare connectivity, and verify progression. The final candidate is authoritative.

#### Scenario: Generation sequence reaches verification
- **WHEN** a candidate has valid intended topology and physical geometry
- **THEN** formal progression SHALL use only the independently reconstructed validated navigation model
- **AND** chamber floor cells, physical wall footprints, construction reservations, and the contracted logical node SHALL remain distinct evidence

### Requirement: Unicursal base topology and chamber-aware construction
Before authorized portal modifications, a Labyrinth base topology SHALL be a nontrivial spanning path in a finite simple undirected graph over all active contracted nodes, with distinct resolved endpoints. Each endpoint SHALL have degree exactly one and every interior node SHALL have degree exactly two. Path-first contraction and direct chamber-aware composition are valid construction approaches when the final invariant and physical evidence pass. Preserve existing search budgets.

#### Scenario: A chamber-aware construction is published

- **WHEN** prototype regions are composed
- **THEN** validation SHALL establish exactly one connected spanning path, distinct resolved endpoints of degree one, unique coverage of every active node, degree-two interior vertices, and every edge against actual contracted adjacency; every chamber interface SHALL pass physical clearance and independent navigation validation

#### Scenario: Portal modifications add typed connectors
- **WHEN** a portal modification changes connectivity after the base path is validated
- **THEN** the base unicursal invariants SHALL remain recorded as pre-modification evidence, and only explicitly authorized typed portal semantics MAY add connections to physical-potential or progression-legal connectivity

#### Scenario: A frontier-DP result is used

- **WHEN** bounded-width frontier dynamic programming is applied to a local patch
- **THEN** its supported graph domain, width bound, degree/endpoint/connectivity states, cycle exclusion, completeness, and resource limit SHALL be explicit; unsupported or exhausted cases SHALL remain unresolved

#### Scenario: Chambered acceptance results are reported
- **WHEN** representative chambered benchmarks are measured
- **THEN** all fixed seeds and independently feasible allocations SHALL be reported, including unsuccessful and unresolved outcomes; report 100% physical validity and Hamiltonian invariants for published candidates, 100% deterministic reproduction, at least 90% requested-area utilization as a representative benchmark, 10/10 unique canonical edge sets over ten independent fixed seeds, mean pairwise Jaccard distance at least 0.15, every enabled chamber realized with actual achieved dimensions and areas, and resolved endpoints, plus straight-run, localized-motif, timing, resource, and unresolved-case evidence
- **AND** the 90% utilization figure SHALL NOT become a universal physical constraint
- **AND** the existing chamber-free diversity, determinism, runtime, resource, physical-validity, and Maze/Hybrid exact-area regression gates SHALL remain in force
- **AND** no existing search budget may be increased and no unsuccessful seed may be omitted

#### Scenario: Spatially distributed endpoints are investigated

- **WHEN** the research evaluates F-133
- **THEN** it SHALL test spatially distributed endpoint-bearing regions without retaining or further narrowing the deterministic full-height central strip; evidence SHALL establish whether this resolves F-133 or leave it explicitly open

### Requirement: Generation parameters participate in reproducibility
A candidate SHALL account for physical dimensions, topology, orthogonal geometry, passage width, corridor width, wall thickness, increments, chamber inputs, objectives, progression, doors, solvability, wall placement, structural targets, weights, seed, strategy, and effort. Display units are presentation state and SHALL NOT participate in physical candidate identity.

#### Scenario: Flexible preferences identify a Labyrinth candidate
- **WHEN** a Labyrinth candidate has one or more enabled flexible chamber preferences
- **THEN** stable chamber IDs, preference categories, the approved factor/ranking version, and compatible construction/topology versions SHALL participate in candidate identity and provenance

#### Scenario: Display units change
- **WHEN** a user changes display units without changing canonical physical values
- **THEN** the physical candidate identity and generated geometry SHALL remain unchanged

#### Scenario: Endpoint preferences and resolution participate in identity
- **WHEN** a candidate is identified or its evidence is persisted
- **THEN** its endpoint preferences and resolved physical endpoints, including their logical terminal nodes, SHALL be bound to the appropriate candidate identity and provenance

#### Scenario: Deterministic candidate selection
- **WHEN** all relevant parameters and algorithm versions are identical
- **THEN** candidate seeds, candidate evaluation, selection, and geometry SHALL be reproducible

### Requirement: Deterministic candidate anchor mapping
Generation SHALL map stable logical anchor IDs to candidate-specific semantic locations without treating coordinates or topology cell IDs as anchor identity.

#### Scenario: Logical identity is shared across candidates
- **WHEN** the same progression configuration is applied to different candidate geometries
- **THEN** logical anchor IDs and kinds SHALL remain stable while physical locations MAY differ

#### Scenario: Candidate mapping is reproduced
- **WHEN** configuration, seed, generator version, and candidate identity are identical
- **THEN** the generated logical-anchor-to-candidate-location mapping SHALL be identical

#### Scenario: Anchor placement cannot be produced
- **WHEN** a configured anchor has no valid candidate semantic location
- **THEN** only that candidate SHALL be rejected and the optimization job SHALL continue evaluating eligible candidates

### Requirement: Physical wall and intersection integrity
Wall footprints SHALL be valid, intersections SHALL resolve during construction, and geometry SHALL avoid unintended gaps or overlaps.

#### Scenario: Orthogonal walls meet
- **WHEN** straight wall segments meet
- **THEN** construction SHALL resolve the result consistently without gaps or unintended overlap

### Requirement: Configurable structural-complexity target
The generator SHALL use an integer minimum active logical topology-node target, provisionally defaulting to 100 and no lower than 4, independently of grid capacity, measured difficulty and achieved complexity. The default SHALL be adopted only after the complete default configuration is proven feasible.

#### Scenario: Target and physical constraints determine topology size
- **WHEN** a candidate is generated from a structural target and validated physical parameters
- **THEN** a versioned policy SHALL prioritize feasible spatial utilization while meeting the minimum active-node target, with deterministic physical-aspect, node-count, row/column and reservation tie-breaking

#### Scenario: Target conflicts with hard constraints
- **WHEN** the requested target cannot fit the design area, wall thickness, passage width, and construction increments
- **THEN** generation SHALL report infeasibility without relaxing a hard physical constraint

#### Scenario: Chamber reservations affect target accounting
- **WHEN** a chamber occupies multiple construction modules
- **THEN** only its actual logical representation SHALL count toward the target and candidate-specific reservations SHALL undergo independent physical validation

#### Scenario: Sizing search is resource-limited
- **WHEN** bounded allocation search stops before establishing feasibility and no validated feasible allocation is available
- **THEN** generation SHALL report resource exhaustion rather than proven infeasibility or a relaxed target

### Requirement: Physical construction increments
The configured increment SHALL constrain physical construction dimensions and wall surfaces. Centerlines MAY use half-thickness offsets to represent aligned wall surfaces.

#### Scenario: Quantized physical walls have offset centerlines
- **WHEN** wall surfaces and required physical dimensions satisfy the configured increment but their centerlines require a half-thickness offset
- **THEN** the construction SHALL NOT be rejected solely because those centerlines are off increment

#### Scenario: Structural target is changed
- **WHEN** the target changes while physical constraints remain fixed
- **THEN** the resulting topology dimensions SHALL be derived from the changed target and SHALL not be represented as a difficulty score

### Requirement: Base topology and typed portal augmentation
The generator SHALL separate base topology, physical-potential connectivity, and progression-legal connectivity. A labyrinth base topology SHALL remain unicursal. Only typed secret or subgoal-dependent connectors MAY add legal connections beyond the base. Permanently inaccessible connectors are counterfactual only. Ordinary portals SHALL occupy existing base passages and SHALL NOT add branches.

#### Scenario: A labyrinth contains a secret shortcut
- **WHEN** a clearance-valid secret connection is constructed between separated parts of a labyrinth
- **THEN** the base topology SHALL remain unicursal, the physical-potential model SHALL include the connection, and legal connectivity SHALL reflect the configured secret-availability policy

#### Scenario: A dependent shortcut augments a maze mode
- **WHEN** a subgoal-dependent shortcut is constructed in maze, labyrinth, or hybrid mode
- **THEN** its physical connection SHALL be explicitly typed, its legal availability SHALL follow its prerequisites, and it SHALL NOT be reclassified as an ordinary base-topology branch

#### Scenario: An ordinary portal is configured
- **WHEN** an ordinary portal is placed
- **THEN** it SHALL occupy an existing base-topology passage and SHALL NOT add physical connectivity

#### Scenario: An inaccessible false shortcut is constructed
- **WHEN** a permanently inaccessible portal has a constructed counterfactual connector
- **THEN** that connector SHALL be represented in physical-potential connectivity, SHALL remain unavailable in legal progression connectivity, and SHALL NOT alter the labyrinth's base topology
