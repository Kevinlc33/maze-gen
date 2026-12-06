# Spec Delta

## Purpose

Defines Labyrinth-only corridor-relative chamber preferences, achieved-size reporting, preference deviation and deterministic flexible allocation semantics.

## ADDED Requirements

### Requirement: Labyrinth chamber preferences are corridor-relative
Labyrinth SHALL support independently enabled `Standard`, `Larger`, and `Grand` chamber preferences while Maze and Hybrid SHALL retain exact usable-area chamber configuration.

#### Scenario: Labyrinth preferences are submitted
- **WHEN** a Labyrinth configuration enables one or more chamber preferences
- **THEN** the submitted configuration SHALL remain immutable and the constructor SHALL select no more than three realized chambers with stable identities

#### Scenario: Maze or Hybrid exact area is submitted
- **WHEN** Maze or Hybrid configures chamber areas
- **THEN** generation SHALL preserve exact usable-area and existing physical hard constraints without converting the areas to flexible preferences

### Requirement: Reference widths and target areas are explicit
For each chamber, the local reference SHALL be `r_i = median(clear widths of ordinary corridors at its legal interfaces)`, and the recognition width SHALL be `m_i = max(clear widths at those same interfaces)`. The target area SHALL be `T_i(k_i) = (k_i * r_i)^2`.

#### Scenario: Interface widths are measured
- **WHEN** an actual chamber placement has valid physical interfaces
- **THEN** each interface SHALL supply independently measured clear width between opposing physical wall surfaces and the candidate SHALL report `r_i`, `m_i`, and `T_i`

#### Scenario: Reference widths are unavailable
- **WHEN** a placement cannot establish all required physical interface widths
- **THEN** the placement SHALL be rejected rather than using nominal cell pitch or a global corridor proxy

### Requirement: Proposed preference factors require product approval
Package A SHALL treat factors `k=2`, `k=3`, and `k=4` for `Standard`, `Larger`, and `Grand` as the proposed mathematical factors, not implemented defaults until product approval. The proposed minimum recognition floor SHALL be `min(w_i,d_i) >= 2*m_i`, and the proposed maximum aspect ratio SHALL remain 2:1.

#### Scenario: Proposed factors are approved
- **WHEN** the product owner approves the factors
- **THEN** accepted Labyrinth configurations SHALL use 2/3/4 consistently in target and deviation calculations and SHALL version the resulting behavior

#### Scenario: Approval is not recorded
- **WHEN** implementation planning is read without an approval record
- **THEN** the artifacts SHALL identify these values as approval-required product decisions and SHALL NOT present them as already normative

### Requirement: Realized dimensions use construction increments
Before preference deviation is evaluated, realized clear side dimensions SHALL be quantized as integer multiples of the compatible construction increment and SHALL exclude wall thickness from chamber usable area.

#### Scenario: A target lies on the construction grid
- **WHEN** a rectangular chamber candidate satisfies increment, aspect, clearance, placement and interface constraints
- **THEN** its realized area SHALL be computed from actual clear dimensions and compared with `T_i`

#### Scenario: A target cannot be exactly realized
- **WHEN** exact realization is incompatible with accepted construction increments or hard constraints
- **THEN** the chamber SHALL retain a reported nonzero deviation and SHALL NOT be silently relabeled with another target

### Requirement: Preference deviation is worst-first
For realized clear area `A_i > 0`, deviation SHALL be `d_i = abs(ln(A_i / T_i))`. Independent chambers SHALL be ranked by the descending sorted deviation vector, then stable chamber identities SHALL be attached to per-room reporting.

#### Scenario: Chamber deviations are compared
- **WHEN** one candidate is compared with another candidate
- **THEN** lexicographic comparison of their descending deviation vectors SHALL determine preference fit before later allocation components

#### Scenario: One chamber is missed while another is exact
- **WHEN** the deviations are sorted and compared
- **THEN** the candidate SHALL NOT hide the missed chamber behind an average or a sum

### Requirement: Flexible candidate reporting is achieved-size evidence
Every published flexible Labyrinth candidate SHALL report preference category, target reference, target area, realized clear width and depth, realized clear area, `r_i`, `m_i`, deviation and recognition status for each chamber.

#### Scenario: A preference is partially missed
- **WHEN** all hard constraints pass but realized area differs from target
- **THEN** publication SHALL report the deviation and achieved dimensions and SHALL preserve `best-known` semantics

#### Scenario: A chamber candidate is rejected
- **WHEN** a candidate omits, overlaps, relabels or physically rejects a chamber
- **THEN** it SHALL NOT be reported as a successful flexible chamber candidate

### Requirement: Outcome semantics distinguish feasibility and search completeness
Flexible Labyrinth outcomes SHALL distinguish `invalid`, `resource-limit`, `unresolved`, `proven-infeasible`, `best-known` and `proven-optimal` according to supported evidence.

#### Scenario: A physically valid candidate is found but higher-ranked layouts remain unresolved
- **WHEN** bounded work cannot conclusively resolve every potentially higher-ranked placement
- **THEN** it SHALL publish the candidate only as `best-known`

#### Scenario: Search exhausts its budget without a candidate
- **WHEN** allocation or topology work reaches its unchanged technical limit
- **THEN** it SHALL report `resource-limit` or a distinct unsupported constructive domain and SHALL NOT report infeasibility
