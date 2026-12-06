# Spec Delta

## ADDED Requirements

### Requirement: Flexible Labyrinth allocation uses preference deviation
Flexible Labyrinth SHALL rank physically feasible allocations by minimum-axis utilization, area utilization, descending preference-deviation vector, active contracted nodes, ordinary width disparity, footprint aspect-ratio deviation and stable tie-breaks.

#### Scenario: Flexible Labyrinth allocation is compared
- **WHEN** two feasible flexible Labyrinth allocations are compared
- **THEN** the candidate SHALL use the defined utilization-first and preference-deviation components

#### Scenario: Maze or Hybrid exact-area allocation is compared
- **WHEN** two feasible Maze or Hybrid allocations are compared
- **THEN** they SHALL retain the existing exact-area ordering without flexible preference deviations

### Requirement: Physical validation precedes ranking
Ranking SHALL only compare allocations for which geometry construction and independent physical navigation validation have passed.

#### Scenario: A placement fails physical validation
- **WHEN** construction or independent navigation rejects a placement
- **THEN** the placement SHALL remain excluded from successful ranking even if its sizing metrics are attractive

#### Scenario: A placement passes geometry but lacks sufficient topology evidence
- **WHEN** topology generation is unresolved or resource-limited
- **THEN** the placement SHALL not be published as a feasible or optimal candidate

### Requirement: F-141 physical-check accounting
The implementation SHALL count actual independent physical validation attempts rather than hardcode `physicalChecks` to one.

#### Scenario: Multiple placements are checked
- **WHEN** several placements pass preceding validation stages and reach independent physical validation
- **THEN** diagnostics SHALL report the exact attempted physical-check count and SHALL enforce the existing or revised bounded physical-check limit truthfully

### Requirement: F-142 ranked-placement completeness
The implementation SHALL NOT define success as merely returning the first physically valid placement.

#### Scenario: A physically valid placement is found before search completion
- **WHEN** potentially higher-ranked placements remain unexamined
- **THEN** the candidate SHALL be marked `best-known` and SHALL be retained by the comparator rather than claimed as proven optimal

#### Scenario: All potentially higher-ranked placements are resolved
- **WHEN** exhaustive or soundly bounded evidence resolves the complete allocation and placement ordering
- **THEN** only that evidence SHALL permit `proven-optimal`
