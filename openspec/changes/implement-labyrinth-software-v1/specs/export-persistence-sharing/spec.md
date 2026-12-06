# Spec Delta

## Purpose

Defines reproducible project and share data, physical exports, static compatibility, and validation of untrusted reconstruction input.

## ADDED Requirements

### Requirement: PNG export

The application SHALL export rendered designs as PNG at a configurable resolution while preserving physical proportions.

#### Scenario: Rendered invalid or unsolvable design is exported

- **WHEN** a rendered design lacks solvability or has an allowed renderable geometry issue
- **THEN** PNG export SHALL remain available without changing project state

### Requirement: SVG export

The application SHALL export rendered designs as SVG and SHALL preserve physical proportions, orthogonal walls, and authoritative solid-region geometry.

#### Scenario: Export annotations are selected

- **WHEN** the user enables optional grid, dimensions, objectives, doors, or candidate overlays
- **THEN** the export SHALL include the selected presentation without altering the stored geometry

#### Scenario: Verified completion route is exported
- **WHEN** complete candidate-bound route evidence is available
- **THEN** SVG and PNG exports SHALL include the same continuous physical route used by the viewport
- **AND** exports SHALL omit the route when evidence is unavailable or the published state is unsolvable

### Requirement: Versioned project JSON

The application SHALL save and load a versioned native project containing parameters, walls, solid regions, chambers, metadata, and algorithm versions.

#### Scenario: Project loads successfully

- **WHEN** a supported project file is loaded
- **THEN** configuration and generated geometry SHALL be restored and the geometry SHALL be revalidated

#### Scenario: Navigation-only completion route is restored
- **WHEN** a project with absent progression is loaded
- **THEN** completion-route evidence SHALL be reconstructed from independently validated physical navigation and retain navigation-reachability provenance
- **AND** it SHALL NOT be upgraded to full-progression or difficulty evidence

#### Scenario: Legacy completion-route evidence is revalidated
- **WHEN** a project contains completion-route evidence produced by a supported earlier route-evidence algorithm version
- **THEN** the imported route SHALL be recomputed from independently validated navigation before publication
- **AND** the resulting route SHALL carry the current route-evidence version and SHALL remain a legal witness rather than shortest or canonical analysis

#### Scenario: Project file is unsupported or malformed

- **WHEN** a project file has an invalid schema, unsupported version, or invalid physical values
- **THEN** the application SHALL report an actionable error without corrupting the current project

### Requirement: Maximum-width configuration persists without semantic drift

Persistence SHALL retain the configured maximum-width override or derived-default state, its effective constraint, and its contribution to candidate identity.

#### Scenario: The maximum-width state is restored

- **WHEN** a project is loaded or a share payload is reconstructed
- **THEN** the effective maximum ordinary width SHALL match the submitted configuration

#### Scenario: A payload is incompatible

- **WHEN** an older payload cannot preserve the maximum-width constraint under the existing compatibility policy
- **THEN** it SHALL be rejected rather than silently reconstructed with a different physical constraint

### Requirement: Project import independently revalidates evidence and publishes atomically

Project import SHALL stage decoded state, independently reconstruct persisted physical geometry, and validate evidence before publication. Persisted verification and metric metadata SHALL NOT replace reconstructed evidence. Configuration, geometry, and validated evidence SHALL publish atomically only after all required checks succeed.

#### Scenario: A supported project contains valid physical geometry

- **WHEN** a project with supported explicit geometry is imported
- **THEN** the application SHALL reconstruct and validate that geometry and its publishable derived evidence before replacing the current project

#### Scenario: Persisted evidence disagrees with physical geometry

- **WHEN** imported status, route, metric, provenance, chamber, or portal claims cannot be reproduced or do not match independently reconstructed physical state
- **THEN** the application SHALL reject the import or mark evidence unavailable only where the existing contract permits, SHALL NOT claim false verification, and SHALL preserve the current project unchanged

#### Scenario: Import fails after partial decoding or validation

- **WHEN** decoding, physical reconstruction, compatibility, or derived-evidence validation fails
- **THEN** neither the current configuration nor the rendered project SHALL be partially replaced

#### Scenario: Explicit geometry is imported

- **WHEN** a project contains persisted physical geometry and a seed
- **THEN** the importer SHALL validate the persisted geometry itself and SHALL NOT treat seed regeneration or imported metadata as proof of that geometry

#### Scenario: Imported progression exceeds a technical resource budget

- **WHEN** an imported project or share payload contains more than 32 objectives, 128 portals, or 512 explicit dependency relationships
- **THEN** import or reconstruction SHALL report the exceeded progression resource budget before revalidation or generation, and SHALL preserve the current project unchanged

### Requirement: Static and iframe deployment

The application SHALL provide core functionality without a backend and SHALL adapt to iframe or static-host containers.

#### Scenario: Application is loaded statically

- **WHEN** a supported browser loads the application from static hosting
- **THEN** generation, rendering, persistence, export, and sharing SHALL operate without server APIs

### Requirement: Versioned share links

The application SHALL generate and reconstruct compact URL-fragment payloads containing every value required for deterministic reconstruction.

#### Scenario: Compatible link is opened
- **WHEN** a supported share payload identifies a compatible generator
- **THEN** the application SHALL reconstruct the selected candidate and its allocation-optimality status and validate it before rendering

#### Scenario: Unsupported link is opened

- **WHEN** a payload uses an unsupported schema or incompatible generator version
- **THEN** the application SHALL report explicit compatibility or reconstruction failure

### Requirement: Share payload is untrusted input

The application SHALL enforce bounded encoded and decoded payload sizes and SHALL schema-validate all numerical and structural values.

#### Scenario: Malformed payload is provided

- **WHEN** a share payload exceeds limits or contains invalid values
- **THEN** the application SHALL reject it safely and SHALL preserve the existing project

### Requirement: Share and copy controls

The application SHALL provide Copy Share Link and Copy Share Text controls for reproducible completed designs.

#### Scenario: Share link is copied

- **WHEN** the user copies a share link
- **THEN** the URL SHALL identify the completed candidate and provide success or clipboard-failure feedback

#### Scenario: Share text is copied
- **WHEN** the user copies share text
- **THEN** the text SHALL accurately describe the maze dimensions, topology, geometry, challenge summary, allocation-optimality status, submitted generation strategy, applicable optimization effort, verification scope, evaluated wall-toggle state, and verified difficulty when that evidence is available

#### Scenario: Share text lacks evidence

- **WHEN** Generate Once is used with absent progression, or difficulty evidence is unavailable
- **THEN** the text SHALL report navigation-only or unavailable evidence explicitly and SHALL NOT substitute pending settings, an invented score, or a strategy that was not submitted

### Requirement: Export output remains non-destructive

PNG, SVG, Save Project, and share operations SHALL preserve the currently completed project and generated geometry.

#### Scenario: Export is initiated

- **WHEN** a resolved export or save operation runs
- **THEN** configuration, pending edits, verification state, and viewport state SHALL remain unchanged

### Requirement: Share reconstruction is direct

Opening a compatible share link SHALL reconstruct the selected candidate directly without rerunning the full optimization search.

#### Scenario: Reconstruction is staged

- **WHEN** a compatible link is opened
- **THEN** progress SHALL identify payload decoding, compatibility, reconstruction, physical validation, verification, and rendering stages

### Requirement: PNG export availability and options

PNG export SHALL be available whenever a maze is rendered, regardless of solvability or geometry verification status, and SHALL preserve physical proportions.

#### Scenario: Renderable incomplete design is exported

- **WHEN** a renderable invalid or unsolvable design is selected
- **THEN** PNG export SHALL remain available and SHALL allow configurable resolution and optional grid, dimension, objective, and overlay presentation

### Requirement: Native project payload

Project JSON SHALL preserve schema version, generator and algorithm versions, seed, selected candidate and its allocation-optimality status, strategy, effort, units and dimensions, constraints, topology, geometry, chambers, objectives, progression, doors, solvability, designated wall, difficulty weights, and generated geometry.

#### Scenario: Seed mode and resolved seed are persisted

- **WHEN** a rendered design is saved or shared
- **THEN** the payload SHALL preserve its seed mode and actual resolved base seed; reconstruction SHALL use the resolved seed rather than generating a replacement

#### Scenario: Endpoint preferences and results are persisted

- **WHEN** a rendered design is saved or shared
- **THEN** the payload SHALL preserve both endpoint preferences and the resolved endpoints, including perimeter walls, positions, and logical terminal nodes

#### Scenario: Supported project is loaded

- **WHEN** a project JSON is decoded
- **THEN** the application SHALL restore configuration and geometry and SHALL revalidate loaded geometry

### Requirement: Complete compact share payload
Share payloads SHALL preserve all deterministic reconstruction inputs and exclude display units from physical candidate identity. Flexible achieved evidence SHALL be reconstructed from a compatible candidate rather than duplicated in the payload.

#### Scenario: Payload has mutable defaults
- **WHEN** encoding a share URL
- **THEN** values that can change reconstruction SHALL be written explicitly rather than inherited from mutable application defaults

#### Scenario: Flexible achieved evidence is reconstructed
- **WHEN** a compatible compact share payload is opened
- **THEN** reconstruction SHALL reproduce and independently validate the candidate, then derive its candidate-relative interface widths and achieved chamber evidence
- **AND** the payload SHALL NOT require redundant chamber geometry or derived preference measurements
- **AND** if deterministic reconstruction cannot establish that evidence, the result SHALL be incomplete or rejected rather than fabricated

### Requirement: Share URL format and compatibility

The application SHALL use a bounded, compact, versioned URL-fragment payload and SHALL identify generator compatibility explicitly.

#### Scenario: Payload schema is unsupported

- **WHEN** the URL payload schema or generator version is unsupported
- **THEN** the application SHALL show an actionable compatibility error and SHALL not substitute another generator

#### Scenario: Compatible payload reconstructs

- **WHEN** a link is generated by a compatible generator implementation
- **THEN** geometry, logical configuration, and candidate identity SHALL be reproducible without full optimization

#### Scenario: Geometry algorithms change

- **WHEN** a persisted design or reconstruction payload was produced by incompatible construction, sizing or navigation algorithms
- **THEN** the application SHALL distinguish loading and revalidating explicit geometry from seed-based regeneration, SHALL reject incompatible evidence and SHALL NOT claim that the old seed reproduces new geometry

### Requirement: Legacy geometry schema compatibility

Explicit geometry without authoritative solid-region data SHALL NOT be interpreted as geometry schema version 2 by defaulting `solidRegions` to empty.

#### Scenario: Version-1 geometry is loaded

- **WHEN** a future project loader encounters version-1 geometry that predates required solid regions
- **THEN** it SHALL explicitly migrate and revalidate the geometry under the supported compatibility policy or reject it without claiming seed-based reproduction

### Requirement: Share payload safety

Encoded and decoded payload lengths SHALL be bounded, every value SHALL be schema-validated, resource safeguards SHALL remain active, and reconstruction SHALL not execute arbitrary code.

#### Scenario: Unsafe payload is opened

- **WHEN** a malformed, oversized, unsupported, or numerical-invalid payload is received
- **THEN** the application SHALL reject it with an actionable error and SHALL preserve the existing project

### Requirement: Share link copy availability

Copy Share Link SHALL generate the URL from the currently completed reproducible design, copy it, provide success or failure feedback, avoid modifying the design, and remain unavailable without a reproducible completed design.

#### Scenario: Clipboard write fails

- **WHEN** the browser rejects clipboard access
- **THEN** the application SHALL report the failure without claiming that copying succeeded

### Requirement: Versioned progression persistence

Project and share payloads SHALL preserve progression schema version, typed IDs, anchor kinds, objective flags and dependencies, portal types and dependencies, exit dependencies, and the explicit ordered-required sequence.

#### Scenario: Progression payload is reconstructed

- **WHEN** a supported project or share payload contains progression configuration
- **THEN** reconstruction SHALL preserve its logical IDs and dependencies and deterministically reproduce candidate anchor mappings

#### Scenario: Progression schema version is unsupported

- **WHEN** a payload declares an unsupported progression schema version
- **THEN** loading SHALL fail explicitly without relaxing the configuration or substituting navigation-only verification

#### Scenario: Legacy payload predates progression configuration

- **WHEN** a payload version supported by the existing compatibility policy legitimately predates progression configuration
- **THEN** it MAY be loaded as absent progression and SHALL retain navigation-only scope without claiming full-progression verification

### Requirement: Share text accuracy

Copy Share Text SHALL generate concise text naming the product, dimensions, topology, required subgoal count, selected difficulty or optimization information, challenge summary, and share URL when accurate.

#### Scenario: Text is copied

- **WHEN** share text is requested
- **THEN** every included claim SHALL reflect the actual configuration or verified result and SHALL require no social account

### Requirement: Sharing limitations

Version 1 SHALL not require server-side link shortening, hosted maze storage, accounts, server thumbnails, social APIs, or permanent support for every historical generator version.

#### Scenario: Compatibility policy is reviewed

- **WHEN** a historical or unsupported generator is encountered
- **THEN** documentation SHALL state whether reconstruction is supported and SHALL fail explicitly otherwise

### Requirement: Persistence and sharing feedback reflects completed operations

Save, Load, and Share controls SHALL remain unavailable or clearly identify their unavailable state until their operations are implemented, and SHALL report success only after the requested operation succeeds.

#### Scenario: Placeholder operation is selected

- **WHEN** a Save, Load, or Share operation has no implementation
- **THEN** its control SHALL be disabled or clearly labeled unavailable and SHALL NOT claim success

#### Scenario: Implemented operation fails

- **WHEN** an implemented file or clipboard operation rejects or fails
- **THEN** the interface SHALL report failure and SHALL NOT show success feedback

#### Scenario: Implemented operation succeeds

- **WHEN** an implemented file or clipboard operation completes successfully
- **THEN** the interface SHALL report success only after that completion

### Requirement: Export scenes are independent of viewport state

PNG and SVG exports SHALL be composed as self-contained scenes from authoritative rendered geometry and selected overlays, independently of the interactive viewport's zoom, pan, screen dimensions, or adaptive presentation state.

#### Scenario: An export scene is composed

- **WHEN** PNG or SVG export is requested
- **THEN** the export SHALL include the entire maze within appropriately padded bounds and SHALL include only the selected overlays
- **AND** it SHALL NOT clone or inherit viewport transforms, clipping, screen dimensions, or adaptive grid suppression

### Requirement: Export grid and presentation fidelity
Exported grid lines SHALL preserve every configured construction-increment interval, or one display-unit interval when construction increments are disabled. Exports SHALL retain distinguishable major and minor grid lines, use a high-contrast wall presentation, default to an opaque white background, and embed all required presentation styles.

#### Scenario: An export grid is rendered

- **WHEN** a selected grid overlay is included in an export
- **THEN** every required minor interval SHALL be present regardless of viewport zoom or screen size, and major lines SHALL remain distinguishable from minor lines
- **AND** minor and major strokes SHALL use sufficiently contrasting embedded colors and widths for corridor and chamber backgrounds

#### Scenario: An export is opened independently

- **WHEN** an exported SVG is opened outside the application
- **THEN** its opaque white background, wall contrast, grid styling, and selected overlays SHALL render without external stylesheets or viewport state

### Requirement: Exported grid coordinate annotations
Grid-enabled SVG and PNG exports SHALL annotate the actual physical bounds with X and Y coordinates on all four exterior sides using a bottom-left (0, 0) origin. Coordinates SHALL use the selected display unit, and exports SHALL remain independent of viewport state while preserving physical scale, PNG resolution, selected overlays, and accessibility.

#### Scenario: An annotated export is composed
- **WHEN** SVG or PNG export includes the grid overlay
- **THEN** both axes SHALL be labeled on both exterior sides from the actual physical bounds, with Y coordinates increasing upward from the bottom-left origin
- **AND** SVG and PNG at the same output scale SHALL use consistent coordinate positions, values, grid spacing, and padding

#### Scenario: Export annotations use selected units
- **WHEN** the display unit differs from canonical metric geometry or construction spacing
- **THEN** coordinate values SHALL be converted to the display unit while the construction grid retains its configured physical interval
- **AND** labels SHALL use readable interval multiples, avoid overlap and excessive counts, and retain sufficient precision

#### Scenario: Viewport state changes before export
- **WHEN** the user pans or zooms the viewport or changes its adaptive grid density
- **THEN** exported coordinate bounds, labels, grid detail, and physical drawing scale SHALL remain independent of that viewport state
- **AND** exterior padding SHALL prevent annotation clipping without changing the maze's physical drawing scale

#### Scenario: Grid is not selected for export
- **WHEN** the grid overlay is disabled for an export
- **THEN** coordinate annotations and grid lines SHALL be absent

### Requirement: Export resolution and resource limits

PNG export SHALL support configurable resolution, defaulting to an equivalent of 50 pixels per physical meter, and SHALL enforce explicit canvas resource limits. Exports SHALL preserve physical proportions, scale, dimensions, markers, and authoritative orthogonal geometry. SVG export SHALL retain full vector detail.

#### Scenario: PNG resolution is selected

- **WHEN** a PNG is exported without changing the resolution setting
- **THEN** its maze drawing scale SHALL default to 50 pixels per physical meter, excluding export padding, and configurable resolutions SHALL preserve physical proportions

#### Scenario: PNG canvas exceeds a resource limit

- **WHEN** the requested PNG dimensions exceed an explicit canvas resource limit
- **THEN** export SHALL fail with an actionable resource-limit result rather than silently reducing resolution, suppressing detail, or claiming success

#### Scenario: Export fidelity is verified
- **WHEN** decoded PNG and exported SVG regression tests inspect an export
- **THEN** they SHALL verify resolution, opaque background and colors, grid interval spacing, independence from viewport zoom and pan, selected overlays, physical proportions, dimensions, markers, and physical geometry fidelity

### Requirement: Exported progression markers match the viewport
PNG and SVG exports SHALL use the same distinct, accessible semantic symbols, objective identifiers, portal types, prerequisite details, and physical portal orientations as the viewport. When semantic markers are exported, an optional legend SHALL be enabled by default and MAY be disabled by the user.

#### Scenario: Semantic markers are included in an export
- **WHEN** objective or portal markers are selected for export
- **THEN** each marker SHALL preserve its viewport identity and physical orientation, and the export SHALL include a legend unless the user disables it

#### Scenario: Export legend is disabled
- **WHEN** the user disables the optional legend
- **THEN** the selected semantic markers SHALL remain identifiable without changing geometry or marker identity

### Requirement: Availability policies are bound to persisted evidence
Progression and verification provenance SHALL bind each solvability, route, and metric claim to its secret-availability policy and compatible algorithm versions. Project and share import SHALL independently revalidate the persisted candidate and recompute any required evidence under the applicable policies; evidence under one policy SHALL NOT be substituted for evidence under another.

#### Scenario: A saved candidate contains secret portals
- **WHEN** a project or share payload containing secret portals is reconstructed
- **THEN** the application SHALL validate full-candidate route and difficulty evidence separately from required-progression solvability with secrets unavailable, reusing a full-candidate witness only when that witness traverses no secret portal

#### Scenario: A pre-release V1 algorithm identity is incompatible
- **WHEN** a project or share payload declares a pre-release V1 composed generator version that is incompatible with the current implementation
- **THEN** loading SHALL fail explicitly with an incompatibility error and SHALL NOT run a legacy loader, silently migrate the payload, substitute algorithms, or claim seed-based reproduction
