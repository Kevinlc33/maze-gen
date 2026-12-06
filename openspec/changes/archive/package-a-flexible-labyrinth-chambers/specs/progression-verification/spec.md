# Spec Delta

## ADDED Requirements

### Requirement: Flexible chamber anchors use realized geometry
Progression SHALL resolve chamber objectives against the realized chamber floor and actual physical entrances rather than nominal preference targets.

#### Scenario: A flexible chamber contains an objective
- **WHEN** the objective resolver assigns an anchor inside or at a chamber entrance
- **THEN** the anchor SHALL be bound to the candidate's physical geometry and independently reconstructed navigation

#### Scenario: Preference deviation changes achieved dimensions
- **WHEN** a flexible chamber realizes dimensions different from target
- **THEN** objective and route evidence SHALL use the achieved geometry and SHALL not retain stale exact-area anchors

### Requirement: Portal modifications remain physically compatible
Any designated-wall or portal modification SHALL be checked against the actual flexible chamber reservation and surrounding interfaces.

#### Scenario: A portal opening changes a chamber interface
- **WHEN** a portal or wall toggle alters a chamber-adjacent opening
- **THEN** physical and finite-state verification SHALL recompute interface clearance and traversal before declaring progression valid
