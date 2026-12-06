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
- **AND** display units SHALL NOT participate in physical candidate identity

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

The sidebar SHALL expose design area and units, topology, orthogonal wall geometry, wall thickness, minimum passage width, construction increment, corridor width, chambers, objectives, progression, doors, solvability mode, designated-wall placement, structural-complexity target, difficulty weights, optimization strategy, effort, seed, display, export, and sharing options. It SHALL NOT expose a geometry-mode selector or circular-diameter control.

#### Scenario: Orthogonal design area is edited

- **WHEN** the user edits design dimensions
- **THEN** the sidebar SHALL expose independent width and depth inputs

#### Scenario: A parameter is changed

- **WHEN** a user adjusts a supported V1 parameter
- **THEN** the sidebar SHALL update only pending configuration and SHALL not alter the rendered configuration

#### Scenario: Display unit is selected

- **WHEN** the user selects any supported display unit
- **THEN** canonical metric geometry SHALL remain unchanged while annotations and entry values use the selected unit

#### Scenario: Physical constraints and chambers are configured
- **WHEN** the user edits wall thickness, minimum passage width, optional uniform corridor width, construction increment, or chamber configuration
- **THEN** only pending configuration SHALL change and the existing validation and physical constraints SHALL remain in force
- **AND** Labyrinth chamber preferences SHALL be limited to stable-ID `Standard`, `Larger`, or `Grand` preferences; Maze and Hybrid chamber inputs SHALL remain exact usable areas

### Requirement: Maximum ordinary passage width is configurable

The submitted configuration SHALL carry an optional maximum ordinary clear passage width in canonical meters.

#### Scenario: The default maximum follows the minimum

- **WHEN** the user changes minimum passage width without overriding the maximum
- **THEN** the effective nonuniform maximum SHALL remain exactly twice the new minimum
- **AND** that derived default SHALL remain active until explicitly overridden

#### Scenario: The maximum is explicitly overridden

- **WHEN** the user supplies a valid maximum ordinary passage width
- **THEN** the pending configuration and immutable submitted snapshot SHALL preserve that value independently of later minimum-width edits

#### Scenario: An explicit maximum is validated

- **WHEN** an explicit maximum is non-finite, non-positive, or below minimum passage width
- **THEN** configuration validation SHALL reject it with an actionable error before generation and SHALL NOT clamp or relax either value

#### Scenario: Uniform width remains exact

- **WHEN** exact uniform-width mode is enabled
- **THEN** the configured uniform clear width SHALL be preserved exactly and the nonuniform maximum SHALL NOT alter it

### Requirement: Default maximum width is derived

Unless explicitly overridden, the effective maximum ordinary clear passage width SHALL be twice the configured minimum passage width. This derived value SHALL follow changes to the minimum passage width.

#### Scenario: The configured maximum is used

- **WHEN** a nonuniform design is generated
- **THEN** its independently measured ordinary clear passage widths SHALL not exceed the effective maximum, while chamber interiors and localized junction/turning expansions remain subject to their own physical validation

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

The application SHALL support zero to three independently configurable internal chambers, each with a stable unique ID and no progression-role classification. Labyrinth chambers use one flexible preference (`Standard`, `Larger`, or `Grand`) per enabled chamber; Maze and Hybrid chambers retain exact usable floor areas. Chamber geometry SHALL be independent of progression-objective assignments.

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

### Requirement: Parameter-driven progression and door controls

The sidebar SHALL configure V1 progression without requiring JSON authoring or manual physical placement. It SHALL expose required and optional objective quantities, ordered or unordered required progression and its sequence, objective/exit/portal dependencies, and counts and types for ordinary, secret, permanently inaccessible, and subgoal-dependent portals. Controls SHALL create stable logical IDs and anchors while preserving the existing `ProgressionConfigurationV1` schema.

#### Scenario: A user configures objectives and dependencies

- **WHEN** a user selects objective quantities, progression mode, required order, or dependencies in the sidebar
- **THEN** the pending typed configuration and immutable job snapshot SHALL contain the corresponding valid logical IDs and references without requiring JSON editing

#### Scenario: A user configures a door type

- **WHEN** a user selects a portal count, type, or dependency
- **THEN** the submitted configuration SHALL preserve that type and dependency, and candidate construction SHALL resolve the logical anchor deterministically against the generated physical design without manual placement

#### Scenario: Configured secret or restricted portals reach production

- **WHEN** a valid configuration requests secret, permanently inaccessible, or subgoal-dependent portals
- **THEN** the production candidate pipeline SHALL construct the requested logical portal types, independently validate their physical navigation behavior, and bind their mappings and verification to the selected candidate

### Requirement: Progression resource budgets

The application SHALL enforce centralized aggregate budgets of 32 objectives, 128 portals, and 512 explicit dependency relationships. It SHALL NOT impose lower per-category product limits or silently clamp or truncate authored counts. Derived anchor and ordering sizes SHALL remain bounded by these budgets.

#### Scenario: An authored count stays within the resource budget

- **WHEN** objective and portal counts and the resulting dependency relationships remain within their respective totals
- **THEN** typed configuration SHALL preserve every authored entity and its stable identity

#### Scenario: Dependency relationships are counted consistently

- **WHEN** the dependency budget is measured
- **THEN** it SHALL include objective, portal, and exit dependencies; derived anchors and ordered-required sequence entries SHALL NOT count as dependency relationships

#### Scenario: An authored count exceeds a resource budget

- **WHEN** objective, portal, or dependency counts exceed the corresponding technical budget
- **THEN** the application SHALL report an explicit resource-limit result before expanding generated arrays or scheduling generation, and SHALL NOT silently clamp or truncate the configuration

#### Scenario: A count is not a non-negative safe integer

- **WHEN** an objective or portal count is negative, fractional, non-finite, or not a safe integer
- **THEN** the application SHALL report an actionable invalid-count error and SHALL NOT alter the configured progression

#### Scenario: Dependency choices are presented

- **WHEN** progression dependencies are configured
- **THEN** dependency controls SHALL render at most 32 dependency-target choices and 32 objective choices at once, SHALL permit finding targets outside the visible choices, and SHALL NOT create a per-objective-by-portal Cartesian set of controls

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
- **THEN** Generate Once SHALL retain navigation-only verification scope

#### Scenario: Optimization normalizes absent progression

- **WHEN** Optimize for Preferences is submitted with absent progression
- **THEN** the immutable optimization snapshot SHALL contain an explicitly configured empty ordered or unordered `ProgressionConfigurationV1`, SHALL perform full-progression verification, and SHALL NOT rank navigation-only candidates

#### Scenario: Invalid progression is not normalized

- **WHEN** authored progression is invalid or incomplete
- **THEN** the application SHALL reject it before candidate work and SHALL NOT fall back to absent progression or to an empty full-progression configuration
