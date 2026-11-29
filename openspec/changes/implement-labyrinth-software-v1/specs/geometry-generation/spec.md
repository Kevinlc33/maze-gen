# Spec Delta

## Purpose

Defines generation of bounded, physically constructed maze and labyrinth geometry for orthogonal, circular, and mixed designs.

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
- **WHEN** a design area of up to 160 meters by 80 meters is generated
- **THEN** all physical wall footprints SHALL remain within the configured rectangle

#### Scenario: Invalid geometry is rejected
- **WHEN** a candidate has an unintended gap, overlap, clearance violation, increment violation, or boundary violation
- **THEN** the candidate SHALL be excluded from successful selection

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
- **THEN** their widths SHALL be chosen consistently and deterministically, meet the configured minimum and not create oversized cells connected by narrow openings

#### Scenario: Chamber areas are constrained
- **WHEN** a chamber is generated
- **THEN** its physically bounded usable interior SHALL exclude wall footprints, satisfy the requested area and permitted range, and have exactly its intended connections

#### Scenario: A chamber spans construction modules
- **WHEN** a chamber occupies several grid positions
- **THEN** its reservation SHALL not overlap another chamber, its internal subdivisions SHALL not inflate topology target counts, and navigation SHALL retain real travel distances between its anchors

### Requirement: Geometry mode support
The generator SHALL support orthogonal, circular-arc, and mixed geometry.

#### Scenario: Circular geometry uses valid arcs
- **WHEN** circular geometry is generated
- **THEN** arc defining dimensions and endpoints SHALL satisfy the construction increment and physical clearance rules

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
Chambers SHALL support general, subgoal, and final-goal types with independent enablement and configurable permitted areas.

#### Scenario: Default chamber areas are used
- **WHEN** no chamber override is supplied
- **THEN** general, subgoal, and final-goal chambers SHALL default to 16, 24, and 36 square meters

#### Scenario: Chamber area is outside range
- **WHEN** a configured chamber area is outside 16–64 square meters
- **THEN** the application SHALL report an invalid parameter combination

#### Scenario: Chamber boundary is irregular
- **WHEN** a nonrectangular chamber is generated
- **THEN** its actual traversable floor area SHALL exclude wall footprints and satisfy the configured range

### Requirement: Topology and allocation construction
Generation SHALL reserve chamber space before topology generation or deterministically coordinate allocation and topology, assign objectives and doors, construct physical geometry, validate geometry, reconstruct physical navigation, compare meaningful connectivity, and verify progression.

#### Scenario: Generation sequence reaches verification
- **WHEN** a candidate has valid intended topology and physical geometry
- **THEN** formal progression SHALL use only the independently reconstructed validated navigation model

### Requirement: Generation parameters participate in reproducibility
A candidate SHALL account for dimensions, units, topology, geometry mode, passage width, corridor width, wall thickness, increments, chambers, objectives, progression, doors, solvability, wall placement, structural targets, weights, seed, strategy, and effort.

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

#### Scenario: Straight and curved walls meet
- **WHEN** straight segments or circular arcs intersect
- **THEN** construction SHALL resolve the result consistently without gaps or unintended overlap

### Requirement: Configurable structural-complexity target
The generator SHALL use an integer minimum active logical topology-node target, provisionally defaulting to 100 and no lower than 4, independently of grid capacity, measured difficulty and achieved complexity. The default SHALL be adopted only after the complete default configuration is proven feasible.

#### Scenario: Target and physical constraints determine topology size
- **WHEN** a candidate is generated from a structural target and validated physical parameters
- **THEN** a versioned policy SHALL select a physically feasible allocation with the fewest active logical nodes at or above the target, with deterministic aspect-ratio, row/column and reservation tie-breaking

#### Scenario: Target conflicts with hard constraints
- **WHEN** the requested target cannot fit the design area, wall thickness, passage width, and construction increments
- **THEN** generation SHALL report infeasibility without relaxing a hard physical constraint

#### Scenario: Chamber reservations affect target accounting
- **WHEN** a chamber occupies multiple construction modules
- **THEN** only its actual logical representation SHALL count toward the target and candidate-specific reservations SHALL undergo independent physical validation

#### Scenario: Sizing search is resource-limited
- **WHEN** bounded allocation search stops before establishing feasibility or infeasibility
- **THEN** generation SHALL report resource exhaustion rather than proven infeasibility or a relaxed target

### Requirement: Physical construction increments
Construction increments SHALL apply to physical construction dimensions and wall surfaces, while allowing half-thickness centerline offsets needed to represent those surfaces.

#### Scenario: Quantized physical walls have offset centerlines
- **WHEN** wall surfaces and required physical dimensions satisfy the configured increment but their centerlines require a half-thickness offset
- **THEN** the construction SHALL NOT be rejected solely because those centerlines are off increment

#### Scenario: Structural target is changed
- **WHEN** the target changes while physical constraints remain fixed
- **THEN** the resulting topology dimensions SHALL be derived from the changed target and SHALL not be represented as a difficulty score
