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

#### Scenario: Curved clearance is checked
- **WHEN** straight or circular geometry is analyzed
- **THEN** both forms SHALL use consistent minimum-clearance predicates and numerical tolerances

#### Scenario: Polar and Cartesian transitions are reconstructed
- **WHEN** mixed geometry joins polar and Cartesian regions
- **THEN** physical navigation SHALL independently reconstruct the single baseline transition from authoritative walls and reject gaps, overlaps, shortcuts, or insufficient clearance
- **AND** it SHALL detect any additional physical transition not present in the unmodified topology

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
- **WHEN** nearly touching walls, tangent arcs, coincident boundaries, diagonal gaps, or curved pinch points are analyzed
- **THEN** the candidate SHALL be rejected unless all geometric predicates conclusively validate

### Requirement: Geometry and navigation agree
Validated physical navigation SHALL be the sole navigation input used by formal progression verification.

#### Scenario: Intended and reconstructed topology disagree
- **WHEN** intended connections or region membership differ from reconstructed physical traversal
- **THEN** the candidate SHALL be invalid and SHALL not proceed to formal verification

### Requirement: Clearance uses physical obstacle surfaces
Clearance SHALL be evaluated from actual physical wall footprints and solid-region boundaries using one consistent metric-clearance rule.

#### Scenario: Minimum clearance is configured
- **WHEN** the minimum passage width is evaluated
- **THEN** obstacle surfaces SHALL determine whether center-point traversability preserves the configured clear width

#### Scenario: Solid geometry blocks physical navigation
- **WHEN** an independently reconstructed path intersects a solid-region volume or its required clearance margin
- **THEN** that path SHALL be blocked regardless of intended topology or presentation metadata

#### Scenario: Wall modification preserves solids
- **WHEN** a designated wall is removed for state-specific verification
- **THEN** solid-region collision geometry SHALL remain identical in both physical states

### Requirement: Curved and mixed verification has no metadata bypass
Curved and mixed nodes, passages, portals, transitions, and route evidence SHALL be validated against constructed wall surfaces and solid-region volumes. Node IDs, wall IDs, configured minima, and declared widths SHALL NOT establish physical clearance or traversability.

#### Scenario: Curved node clearance is measured
- **WHEN** a polar topology node is mapped to a physical anchor
- **THEN** its full required movement clearance SHALL be measured from physical obstacle surfaces and solid-region boundaries

#### Scenario: A wall intersection or route is unresolved
- **WHEN** physical wall intersections or clearance-valid route evidence cannot be established
- **THEN** the candidate SHALL be invalid or incomplete and SHALL NOT receive validated navigation or complete route evidence

#### Scenario: A portal opening is considered
- **WHEN** a portal is attached to a curved or mixed passage
- **THEN** the portal position, orientation, opening span, connected regions, and clear width SHALL match the independently reconstructed physical interface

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
