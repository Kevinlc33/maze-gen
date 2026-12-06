# Spec Delta

## ADDED Requirements

### Requirement: Workers preserve flexible candidate evidence
Web Worker and synchronous sizing/generation SHALL produce the same candidate identity, ranking evidence, achieved chamber dimensions and outcome status.

#### Scenario: A flexible candidate is generated in the worker
- **WHEN** worker execution selects a candidate
- **THEN** it SHALL transfer immutable submitted configuration, algorithm versions, rank evidence, physical validation evidence and unresolved status without worker-completion-order ties

### Requirement: Cancellation stops flexible work without overstating outcome
Cancellation SHALL stop allocation, construction and validation work and SHALL prevent publication of a stale or cancelled candidate.

#### Scenario: Flexible generation is cancelled
- **WHEN** the user cancels before a candidate is committed
- **THEN** no candidate SHALL be presented as complete and no partial placement SHALL be published

### Requirement: Existing search budgets remain unchanged
Flexible Labyrinth implementation SHALL retain the approved allocation and topology budgets unless a separate independent measurement and product approval changes them.

#### Scenario: A bounded search is exhausted
- **WHEN** allocation or topology work reaches the existing technical limit
- **THEN** the result SHALL be `resource-limit` or `unresolved` and SHALL not infer infeasibility
