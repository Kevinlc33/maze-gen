# Spec Delta

## ADDED Requirements

### Requirement: Chamber interfaces use reconstructed physical navigation
Flexible Labyrinth SHALL expose only chamber interfaces that remain traversable in independently reconstructed physical navigation.

#### Scenario: A chamber interface is intended
- **WHEN** topology declares an edge between a corridor and a chamber
- **THEN** physical reconstruction SHALL verify the actual opening, minimum clearance, wall surfaces and continuous movement to the chamber floor

#### Scenario: An interface is visually adjacent but not traversable
- **WHEN** geometry has a nominal cell adjacency but no legal physical opening
- **THEN** independent validation SHALL reject the candidate

### Requirement: Chamber paths preserve real movement distances
Physical route analysis SHALL retain real travel distances within and through chamber footprints and SHALL NOT collapse chamber traversal to zero distance.

#### Scenario: An objective is inside a chamber
- **WHEN** progression evaluates distance or routes through a flexible chamber
- **THEN** route reconstruction SHALL include actual chamber entrances and interior movement anchors

### Requirement: Unresolved construction is not traversability evidence
An unsupported, resource-limited or unresolved constructive placement SHALL provide no successful physical-navigation result.

#### Scenario: A constructor returns no candidate
- **WHEN** supported-domain checks or bounded construction exhaust before yielding a chamber candidate
- **THEN** the navigation evidence SHALL remain absent and the outcome SHALL be explicitly unresolved rather than fabricated
