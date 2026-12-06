# Spec Delta

## ADDED Requirements

### Requirement: Independent verification accepts established constructive feasibility
Independent acceptance SHALL preserve the demonstrated one-, two- and three-chamber constructive feasibility evidence, including 1,502-node and 1,497-node high-utilization candidates and fixed-seed diversity.

#### Scenario: A 1,502-node two-chamber candidate is reviewed
- **WHEN** the 39 × 39 high-utilization fixture is regenerated or reconstructed
- **THEN** it SHALL cover every active node once, preserve endpoints and chamber count, pass physical navigation and report its 79 × 79 m occupied dimensions and `best-known` status

#### Scenario: A 1,497-node three-chamber candidate is reviewed
- **WHEN** the retained three-chamber 39 × 39 seed fixture is reconstructed
- **THEN** it SHALL pass the same independent invariants and seed-diversity checks and SHALL not be rewritten as exact-area behavior

### Requirement: Chamber-free Labyrinth remains unchanged
Chamber-free Labyrinth SHALL retain existing proven allocations, fixed-endpoint topology, diversity and physical-validation behavior.

#### Scenario: No chamber is enabled
- **WHEN** Labyrinth generation selects a chamber-free candidate
- **THEN** flexible chamber ranking SHALL not activate and existing chamber-free generation and acceptance SHALL remain unchanged

### Requirement: Maze and Hybrid exact-area regressions remain blocking
Maze and Hybrid SHALL retain exact chamber area, 2:1 proportion and existing ranking behavior.

#### Scenario: A chamber is configured in Maze or Hybrid
- **WHEN** generation is validated
- **THEN** a realized area outside the exact configured area SHALL remain an invalid candidate

### Requirement: F-141 and F-142 are recorded regressions
Planning and implementation acceptance SHALL retain F-141 and F-142 as separate findings until their implementation corrections are independently verified.

#### Scenario: Physical-check diagnostics are produced
- **WHEN** multiple placements reach independent physical validation
- **THEN** the diagnostic SHALL count every attempted check and SHALL not report a hardcoded one

#### Scenario: A candidate placement is selected
- **WHEN** ranking search finds a valid placement but potentially higher-ranked placements remain
- **THEN** selection SHALL be `best-known` and SHALL include a completeness condition sufficient to prevent F-142

### Requirement: Mathematical and finite evidence stay separate
Acceptance SHALL distinguish proof of a guarded constructive domain from finite physical witnesses or retained research evidence.

#### Scenario: A bounded prototype succeeds
- **WHEN** a finite fixture passes
- **THEN** the report SHALL state the exact supported domain, seeds, measured evidence and unresolved limitations and SHALL NOT claim arbitrary general feasibility
