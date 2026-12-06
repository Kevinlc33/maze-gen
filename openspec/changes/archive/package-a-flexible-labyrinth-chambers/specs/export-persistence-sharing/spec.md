# Spec Delta

## ADDED Requirements

### Requirement: Persistence retains flexible preference evidence
Saved projects SHALL retain submitted preferences, stable chamber identities, reference widths, target areas, achieved dimensions, deviations and outcome status.

#### Scenario: A flexible project is reloaded
- **WHEN** a saved project is decoded
- **THEN** submitted preferences SHALL remain distinguishable from achieved geometry and candidate status SHALL be reconstructed truthfully

### Requirement: Share links reconstruct flexible evidence
Validated share payloads SHALL contain the same flexible preference and achieved-candidate evidence required for deterministic reconstruction.

#### Scenario: A share payload omits achieved evidence
- **WHEN** reconstruction cannot prove the chamber target, achieved dimensions or candidate status
- **THEN** the payload SHALL be rejected or marked incomplete rather than deriving fabricated evidence

### Requirement: Algorithm identities version flexible behavior
Flexible factors, ranking, constructor support and candidate evidence SHALL participate in versioned compatibility identity.

#### Scenario: A compatibility-sensitive value changes
- **WHEN** factors, ranking or constructor support change
- **THEN** candidate and project compatibility identities SHALL change and prior candidates SHALL not be silently reassigned
