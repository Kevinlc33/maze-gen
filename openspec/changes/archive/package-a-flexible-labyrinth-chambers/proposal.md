# Proposal

> **Superseded and consolidated (2026-12-06):** the approved normative contract and current task status are in `implement-labyrinth-software-v1`. This file is retained as proposal history; it is not an active specification.

## Why

Labyrinth chambers currently require exact usable areas, while the product owner has approved corridor-relative `Standard`, `Larger`, and `Grand` preferences for Labyrinth only. Retained constructive research has established sufficient finite patch conditions and demonstrated physically valid, seeded two- and three-chamber high-utilization layouts, but no flexible Labyrinth behavior is yet normative or integrated.

Package A will convert the approved direction into precise contracts and a bounded production plan without changing Maze or Hybrid exact-area requirements. It will preserve F-133, F-135, and 14.13 for later independent review and will not authorize historical reruns or production implementation in this change.

## What Changes

- Add flexible Labyrinth chamber preferences and achieved-size reporting.
- Add corridor-relative target formulas, recognizability and aspect-ratio contracts, and deterministic deviation ranking.
- Add bounded constructive chamber invariants, supported-domain expansion, unresolved outcomes and fallback rules.
- Integrate chamber allocation evidence with allocation ranking, physical navigation, progression, difficulty, portal modifications, workers, cancellation, persistence, sharing and versioning.
- Preserve exact-area chamber behavior for Maze and Hybrid.
- Record F-141 and F-142 as unresolved planning defects:
  - **F-141:** `physicalChecks` is hardcoded to one in the variable-rectangle research constructor despite preceding validation attempts.
  - **F-142:** returning the first physically valid placement does not establish that the placement is the highest-ranked validated placement.
- Keep F-135/F-133 and 14.13 open.

## Capabilities

### New Capabilities

- `flexible-labyrinth-chambers`: Corridor-relative Labyrinth chamber preferences, target/deviation mathematics, achieved-geometry reporting and flexible allocation semantics.

### Modified Capabilities

- `geometry-generation`: Flexible Labyrinth sizing and chamber reservation requirements, while retaining exact usable areas for Maze and Hybrid.
- `candidate-optimization`: Deterministic allocation ranking, preference deviation, `best-known` publication and truthful unresolved/resource-limit outcomes.
- `physical-navigation`: Chamber-independent physical reconstruction and validation for generalized constructive endpoints and chamber interfaces.
- `progression-verification`: Chamber objectives and portal modifications remain bound to the actual physical chamber geometry.
- `maze-configuration`: Labyrinth-only preference configuration and immutable submitted/rendered preference evidence.
- `worker-execution`: Flexible sizing/generation work accounting, bounded fallback, cancellation and stable candidate identity.
- `export-persistence-sharing`: Preference evidence, achieved dimensions, status and compatibility identities in projects and share links.
- `verification-quality`: Independent mathematical, production-integration, acceptance and chamber-free regression coverage.

## Impact

Package A changes planning only. Production code, benchmarks and constructor experiments are out of scope. Implementation follow-up will affect allocation/sizing, variable-rectangle or chamber-module construction, topology generation, physical validation, configuration/UI, worker orchestration, persistence and sharing.
