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
- **WHEN** any positive finite design dimensions are submitted
- **THEN** all physical wall footprints SHALL remain within the configured rectangle

#### Scenario: Invalid geometry is rejected
- **WHEN** a candidate has an unintended gap, overlap, clearance violation, increment violation, or boundary violation
- **THEN** the candidate SHALL be excluded from successful selection

### Requirement: Authoritative solid-region geometry
Generated geometry SHALL represent non-traversable physical volume as stable, tagged solid regions, independently of removable walls. Solid regions SHALL describe actual occupied geometry, participate in collision and clearance validation, and remain unchanged when designated walls are removed. Orthogonal solid shapes SHALL use a representation that can be extended to curved and mixed boundaries without implementing those geometry modes in this work package.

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
- **THEN** their physical widths SHALL vary deterministically within the design, respect the configured minimum and construction increments, and not create oversized cells connected by narrow openings

#### Scenario: Actual corridor widths vary
- **WHEN** nonuniform corridors have more than one physical clear width
- **THEN** generated geometry and authoritative navigation SHALL preserve that variation and report measured minimum and maximum clear widths

#### Scenario: V1 corridor variation
- **WHEN** nonuniform corridor width variation is enabled for V1
- **THEN** deterministic directional corridor-width variation SHALL be accepted
- **WHEN** independent per-corridor variation is considered
- **THEN** it SHALL remain deferred beyond V1 rather than changing the V1 acceptance contract

#### Scenario: Chamber areas are constrained
- **WHEN** a chamber is generated
- **THEN** its physically bounded usable interior SHALL exclude wall footprints, satisfy the requested area and permitted range, and have exactly its intended connections

#### Scenario: A chamber spans construction modules
- **WHEN** a chamber occupies several grid positions
- **THEN** its reservation SHALL not overlap another chamber, its internal subdivisions SHALL not inflate topology target counts, and navigation SHALL retain real travel distances between its anchors

### Requirement: Spatially utilized physical allocation
Orthogonal allocation SHALL distribute maze geometry meaningfully across both configured design dimensions. The target topology-node count SHALL be a minimum rather than a stopping condition. If uniform corridor width is enabled, allocation SHALL preserve it exactly. Otherwise, corridor width, active topology density and spatial utilization SHALL be selected deterministically and balanced without creating broad unused interior regions or room-like ordinary cells.

#### Scenario: Representative design dimensions are allocated
- **WHEN** a feasible orthogonal design is allocated
- **THEN** the allocator SHALL prioritize deterministic feasible spatial utilization on both axes while meeting the minimum topology target and preserving all hard physical constraints

#### Scenario: Uniform corridor width is configured
- **WHEN** the user supplies a uniform corridor width
- **THEN** the allocator SHALL preserve that width exactly or report infeasibility without changing the configured value

#### Scenario: Spatial utilization conflicts with resource limits
- **WHEN** bounded allocation work cannot establish a physically valid layout meeting the requested utilization and minimum topology target
- **THEN** generation SHALL report resource exhaustion and SHALL NOT silently shrink the layout, relax constraints, or report infeasibility

### Requirement: Local chamber reservation before topology
The allocator SHALL reserve compact, nonoverlapping local multi-cell chamber footprints before generating topology. A chamber SHALL NOT cause an entire row or column to expand. Each reservation SHALL contract to one logical chamber node, and its construction subdivisions SHALL not inflate active topology count.

#### Scenario: A chamber uses multiple construction modules
- **WHEN** a configured chamber requires multiple construction modules
- **THEN** only its local footprint SHALL be reserved, unrelated corridor spacing SHALL remain unchanged, and the contracted chamber SHALL count as one active topology node

### Requirement: Chamber proportions and usable area
Chamber interiors SHALL preserve configured usable area and construction increments, prefer near-square proportions and SHALL NOT exceed a 2:1 aspect ratio. An infeasible area/increment/proportion combination SHALL be reported explicitly.

#### Scenario: Chamber area cannot meet hard constraints
- **WHEN** the configured area cannot be represented within the construction increment and 2:1 maximum aspect ratio
- **THEN** generation SHALL report infeasibility rather than shrink, stretch or silently reinterpret the usable area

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

### Requirement: Geometry mode support
The generator SHALL support orthogonal, circular-arc, and mixed geometry.

#### Scenario: Circular geometry uses valid arcs
- **WHEN** circular geometry is generated
- **THEN** arc centers, radii, wall thicknesses, radial dimensions, and physical widths SHALL satisfy the construction increment
- **AND** Cartesian arc endpoints SHALL be derived deterministically from the polar angles and SHALL be validated for bounds, wall intersections, and physical clearance without requiring Cartesian increment alignment

#### Scenario: Circular geometry uses a polar grid
- **WHEN** circular geometry is generated
- **THEN** its topology SHALL use radius-dependent ring-sector counts, a compact hub, meaningful interior subdivision, radial interfaces, angular wraparound, true circular arcs, and a circular perimeter whose diameter does not exceed the configured diameter
- **AND** independently reconstructed inter-ring adjacency SHALL reflect actual physical surfaces even where sector boundaries differ
- **AND** reported occupied diameter and physical corridor-width range SHALL be measured from authoritative geometry, not requested bounds

#### Scenario: Mixed geometry joins polar and Cartesian regions
- **WHEN** mixed geometry is generated
- **THEN** one polar region SHALL be physically connected to one Cartesian region inside the configured rectangular perimeter by exactly one clearance-valid transition passage in the unmodified topology
- **AND** both regions SHALL use globally unique identities in the unified topology
- **AND** additional regions and transition passages SHALL be deferred beyond V1
- **AND** both regions SHALL consist of constructed physical geometry; transition metadata or a coordinate transform alone SHALL NOT satisfy this requirement

#### Scenario: Parent and child sectors meet at ring interfaces
- **WHEN** adjacent polar rings use different sector counts
- **THEN** the child sectors SHALL be deterministic subdivisions of their parent sector intervals with no gaps, overlaps, or unmatched wall endpoints
- **AND** each interface opening SHALL satisfy minimum clearance measured from constructed wall surfaces

#### Scenario: Curved allocation cannot preserve configuration
- **WHEN** a circular or mixed candidate cannot preserve configured rectangular chambers, endpoint preferences, construction increments, or minimum clearance
- **THEN** generation SHALL reject the candidate explicitly without dropping or reinterpreting those constraints

#### Scenario: A configured chamber is allocated in curved or mixed geometry
- **WHEN** one or more chambers are enabled in circular or mixed geometry
- **THEN** each SHALL be reserved before topology generation as a rectangular physical room with exact usable area, valid construction increments, nonoverlapping reservation, and explicitly connected access
- **AND** its usable area and access SHALL be independently checked from physical surfaces

#### Scenario: Circular endpoints resolve to angular sectors
- **WHEN** circular geometry uses cardinal perimeter preferences
- **THEN** each preference SHALL resolve deterministically to its cardinal angular sector and relative position, including independent random choices and distinct non-overlapping openings

### Requirement: Geometry-specific validated passage witnesses
The authoritative navigation contract SHALL preserve geometry-specific passage-interface evidence. Orthogonal witnesses SHALL retain axis-aligned behavior. Curved and mixed witnesses SHALL retain their physical interface span, crossing position, orientation, measured clear width, and stable source-surface provenance without approximating the interface as a straight wall.

#### Scenario: Curved passage is independently reconstructed
- **WHEN** a curved or mixed passage is considered traversable
- **THEN** independent reconstruction SHALL derive its witness from actual wall surfaces and validate its complete clearance, orientation, and interface span
- **AND** intended topology or construction metadata SHALL NOT establish traversability by itself

#### Scenario: Passage evidence feeds downstream contracts
- **WHEN** curved or mixed passage evidence is used by progression verification, difficulty, route generation, wall-toggle analysis, or persistence
- **THEN** each consumer SHALL use the geometry-specific witness without discarding interface geometry or source-surface provenance
- **AND** verification provenance SHALL bind all witness fields and the compatible navigation algorithm version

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
Chambers SHALL be independently configurable internal physical rooms with stable IDs, exact usable areas, and no progression-role classification. Zero to three chambers MAY be enabled.

#### Scenario: Chamber count is bounded
- **WHEN** a configuration contains more than three chambers or duplicate chamber IDs
- **THEN** validation SHALL reject it before generation without dropping or merging chambers

#### Scenario: Chamber boundary is irregular
- **WHEN** a nonrectangular chamber is generated
- **THEN** its actual traversable floor area SHALL exclude wall footprints and equal its requested area

### Requirement: Topology and allocation construction
Generation SHALL reserve chamber space before topology generation or deterministically coordinate allocation and topology, assign objectives and doors, construct physical geometry, validate geometry, reconstruct physical navigation, compare meaningful connectivity, and verify progression.

#### Scenario: Generation sequence reaches verification
- **WHEN** a candidate has valid intended topology and physical geometry
- **THEN** formal progression SHALL use only the independently reconstructed validated navigation model

### Requirement: Generation parameters participate in reproducibility
A candidate SHALL account for dimensions, units, topology, geometry mode, passage width, corridor width, wall thickness, increments, chambers, objectives, progression, doors, solvability, wall placement, structural targets, weights, seed, strategy, and effort.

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

#### Scenario: Straight and curved walls meet
- **WHEN** straight segments or circular arcs intersect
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
- **WHEN** bounded allocation search stops before establishing feasibility or infeasibility
- **THEN** generation SHALL report resource exhaustion rather than proven infeasibility or a relaxed target

### Requirement: Physical construction increments
The configured increment SHALL constrain physical construction dimensions and wall surfaces. Centerlines MAY use half-thickness offsets to represent aligned wall surfaces.

#### Scenario: Quantized physical walls have offset centerlines
- **WHEN** wall surfaces and required physical dimensions satisfy the configured increment but their centerlines require a half-thickness offset
- **THEN** the construction SHALL NOT be rejected solely because those centerlines are off increment

### Requirement: Polar construction quantization
Polar construction SHALL quantize centers, radii, radial dimensions, wall thicknesses, and physical widths. Cartesian arc endpoints SHALL be derived deterministically from angles and need not align to the Cartesian increment.

#### Scenario: Polar arc endpoints are angle-derived
- **WHEN** a polar wall is constructed from quantized dimensions and angular boundaries
- **THEN** its Cartesian endpoints SHALL be derived deterministically from those angles and validated for physical bounds and clearance

### Requirement: Mixed construction quantization
Mixed construction SHALL apply the applicable increment policy within each region and independently validate every transition interface.

#### Scenario: Mixed transition uses both quantization policies
- **WHEN** a transition joins polar and Cartesian regions
- **THEN** each region SHALL retain its own construction policy and the transition SHALL satisfy physical clearance and wall-integrity validation

#### Scenario: Structural target is changed
- **WHEN** the target changes while physical constraints remain fixed
- **THEN** the resulting topology dimensions SHALL be derived from the changed target and SHALL not be represented as a difficulty score
