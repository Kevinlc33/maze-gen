# Spec Delta

## Purpose

Defines independent physical traversal validation so intended graphs cannot mask wall gaps, clearance failures, or unintended shortcuts.

## ADDED Requirements

### Requirement: Physical geometry is authoritative
The application SHALL validate traversal against actual wall footprints and solid-region volumes rather than treating the intended topology as proof of correctness.

#### Scenario: Intended connection is physically blocked
- **WHEN** an intended corridor is obstructed or below the required clearance
- **THEN** the candidate SHALL be invalid and SHALL not proceed to selection

### Requirement: Independent connectivity reconstruction
The application SHALL reconstruct navigable regions and connections independently from the intended navigation graph.

#### Scenario: Reconstructed topology matches intended topology
- **WHEN** valid physical geometry is analyzed
- **THEN** intended connections SHALL be traversable and all unexpected shortcuts or disconnected regions SHALL be reported

### Requirement: Door portals are physical and logical entities
A door SHALL have explicit physical opening, clearance, connected regions, and logical accessibility conditions.

#### Scenario: Door opening is undersized
- **WHEN** a portal does not provide the required traversable opening
- **THEN** the candidate SHALL be invalid

#### Scenario: Door states remain separate
- **WHEN** a secret or restricted door is assessed
- **THEN** visual concealment SHALL not change physical reachability or logical accessibility rules

### Requirement: Geometric integrity prevents candidate selection
Physical validation SHALL reject gaps, overlaps, unresolved intersections, invalid footprints, insufficient chamber areas, boundary violations, and inconsistent clearance or increment rules.

#### Scenario: Adversarial geometry is encountered
- **WHEN** nearly touching walls, coincident boundaries, diagonal gaps, or narrow orthogonal clearances are analyzed
- **THEN** the candidate SHALL be rejected unless all geometric predicates conclusively validate

### Requirement: Geometry and navigation agree
Validated physical navigation SHALL be the sole navigation input used by formal progression verification.

#### Scenario: Intended and reconstructed topology disagree
- **WHEN** intended connections or region membership differ from reconstructed physical traversal
- **THEN** the candidate SHALL be invalid and SHALL not proceed to formal verification

### Requirement: Clearance uses physical obstacle surfaces
V1 clearance SHALL use square (L-infinity/Chebyshev) expansion of axis-aligned wall footprints and solid-region boundaries by radius `w / 2`, where `w` is configured minimum passage width. Apply this model consistently in physical navigation, passage validation, route reconstruction, and independent verification; preserve existing geometry-epsilon and boundary-contact semantics. Route distance SHALL remain Euclidean polyline length and is not the clearance metric.

#### Scenario: Minimum clearance is configured
- **WHEN** the minimum passage width is evaluated
- **THEN** axis-aligned square expansion of actual obstacle surfaces SHALL determine whether center-point traversability preserves the configured clear width
- **AND** boundary contact and numerical tolerance SHALL follow the existing geometry-epsilon semantics

#### Scenario: Route clearance and travel distance use distinct metrics
- **WHEN** a clearance-valid route is measured
- **THEN** clearance SHALL use the specified square expansion and route distance SHALL sum Euclidean segment lengths

#### Scenario: Corner clearance uses the square model
- **WHEN** a point lies outside an obstacle's Euclidean clearance disk but inside its square expansion
- **THEN** V1 SHALL reject that point as clearance-invalid; this conservative corner exclusion is intentional behavior

#### Scenario: Solid geometry blocks physical navigation
- **WHEN** an independently reconstructed path intersects a solid-region volume or its required clearance margin
- **THEN** that path SHALL be blocked regardless of intended topology or presentation metadata

#### Scenario: Wall modification preserves solids
- **WHEN** a designated wall is removed for state-specific verification
- **THEN** solid-region collision geometry SHALL remain identical in both physical states

### Requirement: Physical navigation consistency
The reconstructed navigation model SHALL report physically traversable regions, valid connections, blocked intended connections, unintended shortcuts, disconnected chambers, invalid portals, and clearance violations.

#### Scenario: A validation result is reported
- **WHEN** independent reconstruction finds inconsistency
- **THEN** the result SHALL identify the affected physical regions or intended connections

### Requirement: Reconstructed model handling
Equivalent subdivisions of one valid corridor SHALL not produce false topology mismatches.

#### Scenario: Navigation decomposition differs
- **WHEN** a valid corridor is decomposed into different planar regions across runs
- **THEN** the navigation comparison SHALL preserve equivalent connectivity

### Requirement: Explicit perimeter and chamber verification
Physical validation SHALL verify actual perimeter and chamber walls, intended openings and usable chamber floor areas independently of the intended graph and design bounds.

#### Scenario: Endpoints use any configured perimeter wall
- **WHEN** an entrance or exit is placed on any configured cardinal perimeter wall
- **THEN** reconstruction SHALL validate its actual opening and declared terminal node without assuming a fixed west/east side or corner cell

#### Scenario: Same-wall openings do not merge terminals
- **WHEN** the entrance and exit share a perimeter wall
- **THEN** their physical openings SHALL be independently bounded and each SHALL map to its own ordinary-corridor topology node and physical region

#### Scenario: A perimeter has an unintended breach
- **WHEN** a path crosses the occupied perimeter away from the entrance or exit
- **THEN** the candidate SHALL be invalid even if the configured rectangular bounds would otherwise constrain navigation

#### Scenario: The exterior is reachable at both endpoints
- **WHEN** physical entrance and exit openings are valid
- **THEN** leaving the maze SHALL NOT provide a legal exterior path bypassing its interior

#### Scenario: A chamber admits an unexpected connection
- **WHEN** its physical boundary permits an unconfigured passage or progression bypass
- **THEN** the candidate SHALL be invalid even if intended and actual connected-component counts match

#### Scenario: Entrance or exit is attached to a chamber
- **WHEN** a generated entrance or exit connects to a chamber node
- **THEN** the candidate SHALL be invalid; each perimeter opening SHALL connect to an ordinary corridor, and any external entrance/exit room SHALL be outside the reconstructed maze navigation domain

### Requirement: Meaningful physical correspondence
Independent reconstruction SHALL compare meaningful passage adjacency and identities, not require a one-to-one mapping between logical cells and geometric decomposition regions.

#### Scenario: A shortcut does not change component count
- **WHEN** an unintended physical passage joins already connected regions
- **THEN** correspondence validation SHALL detect the shortcut

#### Scenario: A chamber is traversed
- **WHEN** a route crosses between distinct chamber entrances or objective locations
- **THEN** its evidence SHALL retain the physical movement distance rather than collapsing traversal to zero

### Requirement: Candidate anchors resolve against authoritative navigation
The production adapter SHALL resolve configured logical anchors to locations present in independently reconstructed, validated physical navigation.

#### Scenario: Logical anchor identity is preserved across candidates
- **WHEN** the same configured anchor is evaluated for different candidates
- **THEN** its logical ID and kind SHALL remain unchanged while its validated physical mapping MAY differ

#### Scenario: A candidate mapping is reproducible
- **WHEN** configuration, seed, generator version, and candidate identity are identical
- **THEN** each logical anchor SHALL resolve to the same validated navigation location for that candidate

#### Scenario: An anchor does not resolve to validated navigation
- **WHEN** a candidate anchor is absent, ambiguous, or maps outside validated navigation
- **THEN** that candidate SHALL be rejected with a structured reason and SHALL NOT proceed to full-progression verification

### Requirement: Connectivity layers are reconstructed independently
Physical validation SHALL distinguish the generated base topology, independently reconstructed physical-potential connectivity, and progression-legal connectivity. It SHALL reconstruct physical-potential connections from actual geometry, classify each connection by its explicit portal semantics, and derive legal availability from the configured progression state and availability policy. Intended topology and portal metadata SHALL NOT establish physical connectivity.

#### Scenario: A typed shortcut augments a unicursal base topology
- **WHEN** a labyrinth contains an explicitly typed secret or subgoal-dependent connector
- **THEN** validation SHALL confirm that the base topology remains unicursal, independently verify the connector's physical opening and clearance, and include it only in the applicable physical-potential and legal-connectivity representations

#### Scenario: An inaccessible connector is tested counterfactually
- **WHEN** a permanently inaccessible portal has a constructed physical connector
- **THEN** validation SHALL include the connection only in physical-potential connectivity and SHALL exclude it from every legal progression state

#### Scenario: An ordinary passage is compared with base topology
- **WHEN** an ordinary portal is present
- **THEN** its opening SHALL correspond to an existing base-topology passage and SHALL NOT create an additional physical adjacency

### Requirement: Labyrinth base topology is a spanning path before portal changes
Before authorized portal modifications, a Labyrinth base topology SHALL be a nontrivial finite simple undirected spanning path over all active contracted nodes, including every chamber node exactly once.

#### Scenario: Base path endpoint and interior degrees are exact
- **WHEN** the base path is validated
- **THEN** its distinct resolved endpoints SHALL each have degree exactly one and every interior node SHALL have degree exactly two
- **AND** invalid degrees, a disconnected component, repeated nodes, or incomplete active-node coverage SHALL reject it before portal modifications

#### Scenario: Authorized portal modifications add connectors
- **WHEN** a typed portal changes connectivity after base validation
- **THEN** the base-path invariant SHALL remain pre-modification evidence and SHALL NOT be reapplied to the authorized modified connectivity

### Requirement: Flexible chamber evidence separates physical representations
Independent validation SHALL distinguish construction reservations, clear chamber-floor cells, physical wall footprints, and the single contracted logical chamber node.

#### Scenario: Chamber evidence is reconciled
- **WHEN** a flexible chamber candidate is validated
- **THEN** derive usable dimensions and area from clear floor bounded by physical wall surfaces, validate walls and interfaces independently, and map the final chamber to exactly one logical node
- **AND** path-first contraction and direct chamber-aware composition are both permitted

### Requirement: Candidate-relative reference widths come from actual interfaces
For each flexible chamber, physical validation SHALL derive exact median `r_i` and maximum `m_i` from the current candidate's actual adjacent ordinary-corridor widths measured between wall surfaces. It SHALL NOT substitute nominal, configured, or global widths.

#### Scenario: Corridor width changes while chamber geometry stays fixed
- **WHEN** adjacent ordinary widths change without changing chamber floor geometry
- **THEN** recompute and report candidate-relative `r_i`, `m_i`, target, recognition, and preference ratio
