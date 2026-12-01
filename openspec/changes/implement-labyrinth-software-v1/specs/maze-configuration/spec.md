# Spec Delta

## Purpose

Defines the parameter contract for configuring, validating, rendering, and reproducing one-level maze designs.

## ADDED Requirements

### Requirement: Parameter sidebar controls configuration
The application SHALL provide one sidebar as the only interface for changing design requirements.

#### Scenario: Configuration changes remain pending
- **WHEN** a user changes a parameter before generation
- **THEN** the pending configuration SHALL change while the currently rendered design remains unchanged

#### Scenario: Rendered configuration is identified
- **WHEN** a completed design is displayed
- **THEN** the interface SHALL distinguish the rendered configuration from pending ungenerated parameters

### Requirement: Physical units are convertible
The application SHALL support millimeters, centimeters, meters, kilometers, inches, feet, yards, and miles while using canonical metric coordinates internally.

#### Scenario: Unit conversion preserves dimensions
- **WHEN** a user changes the display unit
- **THEN** physical dimensions, areas, construction increments, measurements, and scale annotations SHALL retain equivalent canonical metric values

#### Scenario: Equivalent metric and imperial configurations are submitted
- **WHEN** configurations describe the same physical design using different supported display units
- **THEN** generated physical geometry and deterministic physical identity SHALL be identical under compatible algorithm versions

### Requirement: Invalid parameter combinations are actionable
The application SHALL reject unsupported or contradictory parameters before generation.

#### Scenario: Uniform corridor width is too small
- **WHEN** uniform corridor width is enabled below the minimum passage width
- **THEN** the interface SHALL report the conflicting values and prevent generation

### Requirement: Reproduction uses explicit seeds
The application SHALL allow a user seed or generate a seed and SHALL derive candidate seeds deterministically.

#### Scenario: Random seed is the default
- **WHEN** a generation job is submitted in random seed mode
- **THEN** the application SHALL generate a fresh base seed for that job, resolve it before creating the immutable snapshot, and retain it with the rendered design

#### Scenario: Fixed seed reproduces a design
- **WHEN** the user submits a fixed seed with otherwise identical configuration and compatible algorithm versions
- **THEN** base-seed resolution, candidate derivation, optimization, selected identity, and generated geometry SHALL be reproducible

#### Scenario: Identical inputs reproduce results
- **WHEN** identical parameters, seed, and algorithm version are supplied
- **THEN** candidate generation and selection SHALL produce identical geometry and logical configuration

#### Scenario: Rendered seed is inspected
- **WHEN** a design is rendered
- **THEN** the actual resolved base seed SHALL be displayed and copyable independently of later pending seed edits

### Requirement: Configuration includes the complete V1 parameter set
The sidebar SHALL expose design area and units, topology, geometry mode, wall thickness, minimum passage width, construction increment, corridor width, chambers, objectives, progression, doors, solvability mode, designated-wall placement, structural-complexity target, difficulty weights, optimization strategy, effort, seed, display, export, and sharing options.

#### Scenario: Circular design area is edited
- **WHEN** circular geometry is selected
- **THEN** the sidebar SHALL expose one diameter input rather than separate width and depth inputs
- **AND** pending internal width and depth SHALL remain equal to that diameter

#### Scenario: A parameter is changed
- **WHEN** a user adjusts a supported V1 parameter
- **THEN** the sidebar SHALL update only pending configuration and SHALL not alter the rendered configuration

#### Scenario: Display unit is selected
- **WHEN** the user selects any supported display unit
- **THEN** canonical metric geometry SHALL remain unchanged while annotations and entry values use the selected unit

#### Scenario: Physical constraints and chambers are configured
- **WHEN** the user edits wall thickness, minimum passage width, optional uniform corridor width, construction increment, or an individual chamber's enablement or area
- **THEN** only pending configuration SHALL change and the existing validation and physical constraints SHALL remain in force

### Requirement: Seed mode is explicit
Pending configuration SHALL distinguish random and fixed base-seed modes, with random as the default. A generation job SHALL use a fresh random base seed or the supplied fixed seed, resolve that choice before snapshotting, and retain the resolved seed in the immutable job and rendered configuration.

#### Scenario: Regeneration uses random mode
- **WHEN** Generate or Regenerate is submitted again without changing pending configuration in random mode
- **THEN** the new job SHALL receive a fresh base seed rather than reusing a prior rendered seed or the legacy `maze-default` value

#### Scenario: Fixed mode uses the supplied seed
- **WHEN** a non-empty fixed seed is submitted
- **THEN** it SHALL be used unchanged as the base seed for deterministic candidate derivation

### Requirement: Perimeter endpoint preferences are configurable
Entrance and exit SHALL have independent wall and position preferences. Walls SHALL be north, south, east, west, or random; positions SHALL be start, middle, end, or random. Defaults SHALL be entrance south/middle and exit north/middle.

#### Scenario: Endpoint orientation labels are presented
- **WHEN** the selected wall is north or south
- **THEN** start, middle, and end SHALL be presented as left, middle, and right

#### Scenario: Endpoint orientation labels are presented vertically
- **WHEN** the selected wall is east or west
- **THEN** start, middle, and end SHALL be presented as top, middle, and bottom

#### Scenario: Endpoint preferences remain pending
- **WHEN** either endpoint preference changes
- **THEN** the current rendered geometry SHALL remain unchanged until a valid generation job publishes

#### Scenario: Structural target is configured
- **WHEN** the user changes the structural-complexity target
- **THEN** it SHALL update pending configuration as an integer minimum active logical topology-node count (minimum 4, provisional default 100), separately from grid capacity, achieved structural measurements and difficulty score; chamber subdivisions SHALL NOT inflate the count

### Requirement: Primary controls retain operation boundaries
The application SHALL provide Generate, Regenerate, Cancel, Copy Share Link, Copy Share Text, Export PNG, Export SVG, Save Project, and Load Project controls; each operation SHALL be functional or visibly unavailable.

#### Scenario: Generate is unavailable without configuration
- **WHEN** validation identifies invalid pending parameters
- **THEN** the application SHALL prevent generation and SHALL show the conflicting configuration

#### Scenario: Export control follows rendered state
- **WHEN** no completed or renderable design exists
- **THEN** export and copy-sharing controls SHALL be unavailable

#### Scenario: Cancel is selected
- **WHEN** generation or optimization is in progress
- **THEN** Cancel SHALL stop publication of the job and SHALL preserve the last completed design

#### Scenario: Operation is not implemented
- **WHEN** Save, Load, or Share functionality is not implemented
- **THEN** its control SHALL be disabled or clearly labeled unavailable and SHALL NOT report success

#### Scenario: Operation succeeds or fails
- **WHEN** an implemented Save, Load, or Share operation completes or rejects
- **THEN** the interface SHALL report success only after completion and SHALL report failure without success-shaped feedback

### Requirement: Wall-placement preferences are explicit
When a designated-wall toggle is enabled, the configuration SHALL support Automatic, Early, Middle, and Late placement preferences.

#### Scenario: Placement preference cannot be satisfied
- **WHEN** no physically valid designated-wall placement satisfies the requested preference
- **THEN** the generator SHALL report failure without presenting a false toggle result

### Requirement: Subgoal and door configuration
The sidebar SHALL allow required and optional subgoal counts, ordered or unordered progression, ordinary, secret, inaccessible, and dependent door configuration.

#### Scenario: An impossible dependency is configured
- **WHEN** configured objectives or doors create impossible legal progression
- **THEN** validation SHALL report an actionable error or generation SHALL report exhaustive unsolvability

### Requirement: Generation workflow
The application SHALL present the workflow Configure, Generate, Validate, Optimize, Verify, Render, Inspect, and Share or Export.

#### Scenario: Mandatory constraints fail
- **WHEN** a candidate violates a mandatory constraint
- **THEN** the application SHALL reject it rather than silently relaxing the constraint

#### Scenario: Candidate evaluation repeats
- **WHEN** Optimize for Preferences requires additional candidates
- **THEN** the application SHALL repeat generation and evaluation until selection, exhaustion, cancellation, or resource failure

### Requirement: Uniform corridor width defaults
Uniform corridor width SHALL be disabled by default and SHALL be enabled only by explicit configuration.

#### Scenario: Uniform corridor width is disabled
- **WHEN** the parameter is disabled
- **THEN** ordinary corridors SHALL remain eligible for generation without a uniform-width requirement

### Requirement: Internal chamber quantity and identity
The application SHALL support zero to three independently configurable internal chambers, each with a stable unique ID and an exact usable floor area. Chamber geometry SHALL be independent of progression-objective assignments.

#### Scenario: Chamber count changes
- **WHEN** a user adds or removes an internal chamber
- **THEN** the pending configuration SHALL contain no more than three independently configured chambers, and the rendered design SHALL remain unchanged until publication

#### Scenario: Chamber is not assigned a progression role
- **WHEN** a chamber is configured or constructed
- **THEN** it SHALL have no general, subgoal, or final-goal classification; progression anchors SHALL be assigned independently

### Requirement: Display and export configuration
The sidebar SHALL support grid, dimensions, scale, objective and chamber markers, door and designated-wall overlays, verified routes, candidate overlays, and export options.

#### Scenario: Display setting is changed
- **WHEN** a display-only parameter changes
- **THEN** the pending and rendered geometry SHALL remain unchanged

#### Scenario: PNG export resolution is configured
- **WHEN** the user selects a PNG export resolution
- **THEN** the export setting SHALL default to 50 pixels per physical meter, SHALL remain configurable within explicit canvas resource limits, and SHALL NOT alter maze geometry

### Requirement: Typed progression configuration
Pending configuration SHALL support a versioned `ProgressionConfigurationV1` with mode, named anchors, objectives, portals, and exit dependencies.

#### Scenario: Progression configuration is submitted
- **WHEN** a generation job is submitted with progression configured
- **THEN** its immutable snapshot SHALL include `schemaVersion: 1`, `mode`, `anchors`, `objectives`, `portals`, and `exitDependencies`; unordered SHALL be the default mode

#### Scenario: Logical anchor identities are configured
- **WHEN** a user configures an objective or portal location
- **THEN** it SHALL reference a stable named anchor ID independent of generated coordinates and topology cell IDs

### Requirement: Progression anchors and portal types are closed sets
Anchor kinds SHALL be `objective-location` or `portal-location`; portal accessibility types SHALL match the four V1 door types.

#### Scenario: An anchor or portal type is configured
- **WHEN** a progression payload contains an anchor or portal type
- **THEN** the kind SHALL be `objective-location` or `portal-location`, and the portal type SHALL be `ordinary`, `secret`, `permanently-inaccessible`, or `subgoal-dependent`

### Requirement: Progression anchors have explicit sharing rules
Objective locations MAY be shared; portal locations SHALL identify one logical portal and SHALL NOT be shared with objectives or other portals.

#### Scenario: Objectives share a location
- **WHEN** multiple objectives reference the same `objective-location` anchor
- **THEN** they SHALL be co-located and each SHALL retain its own completion action and flag

#### Scenario: A portal anchor is reused
- **WHEN** a portal anchor is referenced by an objective or more than one portal
- **THEN** configuration SHALL be rejected before generation

### Requirement: Progression identifiers use typed namespaces
Anchor, objective, and portal IDs SHALL be non-empty and unique within their own namespaces, and every reference SHALL resolve only in its declared namespace.

#### Scenario: Identifier strings overlap across namespaces
- **WHEN** an anchor, objective, and portal use the same local ID string
- **THEN** typed references and namespace-qualified canonical identity SHALL keep them distinct

### Requirement: Ordered progression has an explicit required sequence
Ordered mode SHALL carry `orderedRequiredObjectiveIds` as an exact permutation of required objective IDs; unordered mode SHALL omit that field.

#### Scenario: An optional objective is skipped in ordered mode
- **WHEN** a required objective sequence contains optional objectives elsewhere in the configuration
- **THEN** optional objectives SHALL remain outside the sequence and MAY be skipped without blocking later required objectives, subject to their dependencies

#### Scenario: The ordered sequence is malformed
- **WHEN** the sequence omits, duplicates, or adds a non-required objective, or places a required prerequisite after its dependent
- **THEN** configuration SHALL be rejected before generation

### Requirement: Portal dependencies are conjunctive objective references
Objective and exit dependencies SHALL reference objective IDs, and a portal SHALL be traversable only when every declared objective dependency is complete.

#### Scenario: A portal has multiple dependencies
- **WHEN** a portal declares more than one objective dependency
- **THEN** all dependencies SHALL be satisfied before traversal is available

### Requirement: Progression configuration is validated before generation
Invalid or incomplete authored progression configuration SHALL be rejected before any candidate work is scheduled.

#### Scenario: Authored progression references are invalid
- **WHEN** configuration contains duplicate or unknown IDs, an invalid anchor kind/reference, duplicate dependencies, or an explicit objective dependency cycle
- **THEN** generation SHALL be prevented and the interface SHALL identify the actionable configuration error

#### Scenario: Ordered progression conflicts with dependencies
- **WHEN** an ordered objective appears before one of its declared objective prerequisites
- **THEN** configuration SHALL be rejected before generation

#### Scenario: Progression is absent
- **WHEN** no progression configuration is supplied
- **THEN** the job SHALL retain the approved navigation-only verification behavior without implying that invalid or incomplete progression is absent
