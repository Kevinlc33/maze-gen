# Spec Delta

## ADDED Requirements

### Requirement: Flexible Labyrinth chamber configuration
Labyrinth SHALL configure zero to three corridor-relative chamber preferences with stable IDs and no exact-area requirement.

#### Scenario: Flexible chamber preferences are configured
- **WHEN** a Labyrinth configuration enables one or more chamber preferences
- **THEN** generation SHALL allocate and report realized dimensions and achieved area rather than requiring exact preference areas

#### Scenario: Maze or Hybrid exact areas are configured
- **WHEN** Maze or Hybrid configures chamber areas
- **THEN** generation SHALL preserve exact usable-area and existing physical hard constraints

### Requirement: Chamber reservations precede topology
Flexible Labyrinth SHALL reserve a compact, nonoverlapping multi-cell rectangular chamber footprint before topology generation and SHALL contract that footprint to one chamber node.

#### Scenario: A flexible chamber placement is selected
- **WHEN** realized dimensions and placement satisfy construction increments, clearance, 2:1 policy and legal interfaces
- **THEN** the chamber SHALL reserve only its local construction modules and SHALL contract every reserved module to one active topology node

#### Scenario: A placement would cross rows or columns
- **WHEN** a chamber placement would enlarge unrelated corridor spacing or occupy an entrance or exit
- **THEN** generation SHALL reject the placement

### Requirement: Flexible chamber geometry uses actual wall surfaces
Chamber width, depth and area SHALL be derived from actual clear floor surfaces bounded by physical wall surfaces.

#### Scenario: A chamber is quantified
- **WHEN** physical geometry is constructed
- **THEN** wall footprints SHALL be excluded from usable area and reported width/depth SHALL match the same physical state used by independent navigation validation
