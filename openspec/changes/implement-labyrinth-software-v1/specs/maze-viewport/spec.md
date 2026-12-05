# Spec Delta

## Purpose

Defines the read-only, physically scaled maze viewport and the overlay and processing controls used to inspect completed designs.

## ADDED Requirements

### Requirement: Read-only SVG viewport
The application SHALL render completed geometry through a top-down SVG viewport that preserves physical proportions.

#### Scenario: Viewport opens a completed maze
- **WHEN** a selected candidate finishes rendering
- **THEN** walls, passages, chambers, objectives, doors, entrance, and exit SHALL be visible at physical scale

#### Scenario: Geometry cannot be edited
- **WHEN** a user interacts with the viewport
- **THEN** zoom and pan SHALL be supported without changing wall, chamber, objective, or door geometry

### Requirement: Viewport navigation
The viewport SHALL support zoom, pan, and fit-to-view.

#### Scenario: Fit-to-view is requested
- **WHEN** the user selects fit-to-view
- **THEN** the complete design SHALL be framed while preserving aspect ratio and physical scale

### Requirement: Analytical overlays
The viewport SHALL allow grid, dimensions, scale, objective, chamber, door, designated-wall, completion-route, and difficulty-candidate overlays.

#### Scenario: Overlay is toggled
- **WHEN** an overlay is enabled or disabled
- **THEN** presentation SHALL change without modifying geometry or project configuration

#### Scenario: Completion route evidence is unavailable
- **WHEN** the selected candidate has unavailable or incomplete completion-route evidence
- **THEN** the route control SHALL be disabled and its explicit unavailability reason SHALL be exposed accessibly
- **AND** the viewport SHALL NOT draw an approximated route

### Requirement: Processing feedback
The interface SHALL expose generation stage, candidate counts, final rendering status, and cancellation while preserving the last completed design.

#### Scenario: Regeneration is running
- **WHEN** a new generation job starts
- **THEN** the previous completed design SHALL remain visible until the new selected design successfully renders

### Requirement: Accessible viewport and controls
Applicable viewport, sidebar, and export controls SHALL target WCAG 2.2 AA behavior, including keyboard access and visible focus.

#### Scenario: Controls are operated by keyboard
- **WHEN** a keyboard user opens, navigates, or activates an applicable control
- **THEN** the control SHALL expose a visible focus state and an operable keyboard interaction

#### Scenario: Visual state changes
- **WHEN** verification, export, or progress status changes
- **THEN** the interface SHALL communicate the state through text or status semantics in addition to color

### Requirement: Viewport displays physical geometry
The SVG viewport SHALL display wall thickness, straight orthogonal walls, authoritative solid regions, chambers, objectives, entrance, exit, and verification status at physical scale.

#### Scenario: Selected design renders
- **WHEN** a selected candidate is rendered
- **THEN** the viewport SHALL preserve physical proportions and SHALL prevent direct geometry editing

#### Scenario: Physical perimeter or chamber is displayed
- **WHEN** the viewport displays an orthogonal maze
- **THEN** its walls, solid regions and chambers SHALL come from authoritative constructed geometry rather than fabricated borders, visual-only fills or decorative room outlines

#### Scenario: Straight wall endpoints are rendered
- **WHEN** physical straight-wall footprints extend by half the wall thickness beyond each centerline endpoint
- **THEN** the viewport and physical wall overlays SHALL render matching square end caps

### Requirement: Scale and annotation presentation
The viewport SHALL support grid visibility, scale indicators, and dimension annotations.

#### Scenario: Annotation settings change
- **WHEN** grid, scale, or dimension display is toggled
- **THEN** geometry SHALL remain unchanged

#### Scenario: Grid remains visible and distinguishable
- **WHEN** grid lines are displayed at supported viewport scales and zoom levels
- **THEN** meaningful minor and major grid lines SHALL meet applicable WCAG 2.2 AA non-text contrast, remain at least one screen pixel wide, and use adaptive density to avoid excessive visual clutter

#### Scenario: Grid spacing follows rendered configuration
- **WHEN** grid visibility is enabled
- **THEN** the minor spacing SHALL equal the rendered construction increment when an increment is enabled, otherwise one unit of the rendered display unit, and major lines SHALL occur every five minor intervals
- **WHEN** pending configuration changes
- **THEN** the current grid SHALL remain aligned to the successful rendered configuration until a new design is published

#### Scenario: Grid density adapts to zoom
- **WHEN** zoom changes the grid density
- **THEN** the viewport SHALL adapt minor-line visibility without moving or rescaling the physical grid alignment
- **AND** this adaptive suppression SHALL apply only to the interactive viewport, never to exported grid detail

#### Scenario: Scale and dimensions remain outside the maze
- **WHEN** scale or dimension annotations are enabled
- **THEN** they SHALL be rendered outside the maze drawing area and SHALL use the rendered display unit

#### Scenario: Physical annotations use the selected display unit
- **WHEN** a selected display unit changes
- **THEN** dimensions, scale labels, and measured corridor-width ranges SHALL use that unit without changing geometry

### Requirement: Grid coordinate annotations
When the grid overlay is enabled, the viewport SHALL annotate the actual physical bounds with X and Y coordinates on all four exterior sides. Coordinates SHALL use a bottom-left (0, 0) origin, increase rightward and upward, and use the rendered design's selected display unit.

#### Scenario: Grid coordinates are displayed
- **WHEN** the grid overlay is enabled
- **THEN** X coordinates SHALL appear above and below the geometry, Y coordinates SHALL appear to its left and right, and the bottom-left coordinate SHALL be (0, 0)
- **AND** the coordinate range SHALL use the actual geometry bounds rather than pending configuration or viewport dimensions

#### Scenario: Display units differ from construction units
- **WHEN** a selected display unit differs from the canonical metric geometry
- **THEN** coordinate labels SHALL convert physical values to that unit while grid intervals remain physically aligned to the rendered construction increment or one display unit
- **AND** labels SHALL retain sufficient precision to avoid implying unsupported rounding

#### Scenario: Construction increments determine coordinate intervals
- **WHEN** the grid overlay is enabled with a construction increment
- **THEN** coordinate labels SHALL use readable multiples of that increment without changing its physical spacing
- **AND** major grid lines SHALL remain every five minor intervals

#### Scenario: Coordinate label density adapts
- **WHEN** available viewport space or zoom would cause coordinate labels to overlap or become excessive
- **THEN** the viewport SHALL select readable multiples of the physical grid interval and SHALL keep labels aligned to physical coordinates during pan and zoom

#### Scenario: Grid is visible in a chamber
- **WHEN** grid display is enabled over an authoritative chamber
- **THEN** grid lines SHALL remain visible over the chamber fill

#### Scenario: Grid is disabled
- **WHEN** the grid overlay is disabled
- **THEN** grid lines and coordinate annotations SHALL be hidden

### Requirement: Rendered physical configuration is inspectable
The rendered-design summary SHALL expose actual generated width and depth, the measured corridor width or minimum/maximum clear-width range, and achieved topology-node count from the published geometry and topology.

#### Scenario: A generated design is inspected
- **WHEN** a candidate is rendered
- **THEN** displayed dimensions and corridor-width measurements SHALL come from physical geometry and achieved node count SHALL come from contracted logical topology

### Requirement: Achieved structural metrics are inspectable

The rendered-design summary SHALL display junction density, branching degree, dead-end density, total corridor length, loop structure, and alternative-route availability from the selected candidate's validated physical navigation and existing structural-metric formulas. It SHALL distinguish achieved measurements from the configured topology target and weighted difficulty and SHALL NOT present unvalidated imported metadata as measured evidence.

#### Scenario: A validated candidate is inspected
- **WHEN** a selected candidate has complete validated structural evidence
- **THEN** the summary SHALL display the six achieved metrics with their existing definitions and candidate provenance

#### Scenario: Structural analysis is incomplete or unavailable
- **WHEN** structural evidence is absent, incompatible, or incomplete
- **THEN** the interface SHALL report it as unavailable or incomplete and SHALL NOT substitute the configured target, difficulty score, or persisted unverified values

### Requirement: Semantic progression markers are distinct and accessible
The viewport SHALL distinguish objective status and all four portal types using non-color cues. Markers SHALL show stable objective identifiers, ordered labels, portal type, and prerequisites, and SHALL align with physical opening orientation. Legend and marker details SHALL be keyboard operable and accessible.

#### Scenario: Portal types appear together
- **WHEN** ordinary, secret, permanently inaccessible, and subgoal-dependent portals are present in one design
- **THEN** each type SHALL be distinguishable by shape or pattern, type details SHALL be available without color perception, and each marker SHALL match its physical opening orientation

#### Scenario: Ordered and unordered objectives are rendered
- **WHEN** objective markers are displayed
- **THEN** ordered objectives SHALL show their authored completion sequence and stable identifier, while unordered objectives SHALL show stable identifiers without implying a discovery order

#### Scenario: A portal has prerequisites
- **WHEN** a subgoal-dependent portal is inspected
- **THEN** its configured prerequisite objective identifiers SHALL be available in the marker's accessible details
