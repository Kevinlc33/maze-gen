# Spec Delta

## ADDED Requirements

### Requirement: Flexible preferences participate in reproducibility
A Labyrinth candidate SHALL include dimensions, units, topology, orthogonal geometry, corridor widths, wall thickness, increments, flexible chamber preferences, objectives, progression, doors, seed, strategy and effort in its identity evidence.

#### Scenario: Flexible Labyrinth preferences participate in identity
- **WHEN** a Labyrinth project is identified or persisted
- **THEN** preference categories, stable chamber IDs, submitted configuration and approved preference-factor version SHALL participate in candidate identity and provenance

### Requirement: Labyrinth preference controls are mutually coherent
The UI SHALL allow zero to three Labyrinth chamber preferences and SHALL show achieved dimensions and deviation only from rendered candidate evidence.

#### Scenario: A preference is selected
- **WHEN** the user selects Standard, Larger or Grand
- **THEN** validation SHALL attach the preference to a stable chamber ID and SHALL reject duplicate or out-of-range chamber selection

#### Scenario: Rendered evidence differs from the submitted preference
- **WHEN** the realized chamber differs from target
- **THEN** the UI SHALL display target, achieved dimensions, area and deviation without presenting the preference as exact
