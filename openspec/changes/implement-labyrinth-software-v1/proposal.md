# Proposal

## Why

The existing project is a Vite/React starter and has no implementation of the maze generator described in `storyDetails.md`. Version 1 needs a coherent, physically accurate, reproducible application rather than an isolated UI or topology demo.

## What Changes

- Replace the starter screen with a parameter-driven maze and labyrinth application.
- Add orthogonal geometry generation with topology modes for mazes, unicursal labyrinths, and hybrids. Circular and mixed geometry are deferred to V4.
- Add chambers, objectives, doors, progression dependencies, and formal finite-state solvability verification.
- Add Labyrinth-only flexible Standard/Larger/Grand chamber preferences with achieved-size evidence and deterministic preference ranking; preserve chamber-free Labyrinth and exact-area Maze/Hybrid behavior.
- Add semantic eligibility and deterministic preferences for objective and portal placement, with explicitly typed secret and unlockable connections separated from each topology mode's base structure.
- Model objective completion as explicit actions at objective locations, and distinguish navigation-only results from full-progression verification.
- Keep secret-free solvability witnesses distinct from full-candidate canonical shortest-route and difficulty evidence, with availability policy bound to provenance.
- Add independent physical-geometry validation and navigable-connectivity reconstruction.
- Remediate orthogonal construction with continuous corridors, genuine chambers, explicit physical perimeter walls, and independently validated topology correspondence.
- Add seeded candidate generation, a configurable structural-complexity target, difficulty metrics, and bounded, incremental, deterministic candidate evaluation.
- Add a read-only SVG viewport with zoom, pan, fit, overlays, progress, and cancellation.
- Distinguish objective and portal markers accessibly, align portals to physical openings, and keep viewport and export semantics consistent.
- Add PNG/SVG export, versioned project JSON, and versioned, safety-validated share links.
- Close accepted audit findings F-54–F-58 with typed progression and door controls, independently revalidated transactional project imports, structural-metric readouts, production and Chrome acceptance evidence, and live functional review.
- Keep unimplemented Save, Load, and Share operations visibly unavailable and report success only after the operation completes.
- Add focused unit, property, integration, and end-to-end coverage for physical and logical correctness.

## Capabilities

### New Capabilities

- `maze-configuration`: Parameter editing, units, pending-versus-rendered configuration, validation, and reproducible seeds.
- `flexible-labyrinth-chambers`: Corridor-relative Labyrinth chamber preferences, achieved geometry, exact preference comparison, and guarded construction outcomes.
- `geometry-generation`: Orthogonal physical design areas, walls, corridors, chambers, and topology modes.
- `physical-navigation`: Clearance validation, independent free-space reconstruction, door portals, and intended-versus-actual connectivity checks.
- `progression-verification`: Objectives, ordered/unordered progression, door dependencies, designated-wall toggles, and finite-state solvability.
- `candidate-optimization`: Structural complexity, difficulty metrics, weighted ranking, tiered candidate evaluation, caching, and effort budgets.
- `worker-execution`: Bounded background generation, structured progress, cancellation, stale-job prevention, and resource feedback.
- `maze-viewport`: Read-only SVG visualization, navigation controls, display options, overlays, and verified route presentation.
- `export-persistence-sharing`: PNG/SVG export, versioned JSON projects, static deployment, and validated share-link reconstruction.
- `release-quality`: Accessible controls, browser compatibility, static/iframe delivery, and correctness-oriented acceptance verification.
- `verification-quality`: Independent unit, property, adversarial, reference, sharing, integration, and end-to-end verification coverage.

### Modified Capabilities

None.

## Impact

- Replaces [src/App.tsx](/C:/Users/kevin/coding/maze/maze/src/App.tsx) and starter styling with the application shell and viewport.
- Adds React-independent domain, geometry, navigation, verification, generation, optimization, rendering, persistence, and sharing modules.
- Adds dependencies for state management, geometry support, tests, and export as justified by the implementation design.
- Requires Web Workers and static-hosting-compatible browser APIs.
- The PRD in `docs/storyDetails.md` and the approved `docs/maze-geometry-architecture.md` provide product intent; reconciled OpenSpec requirements govern implementation and acceptance. The approved geometry architecture supersedes conflicting prior perimeter and topology-sizing assumptions.
- Flexible Labyrinth chamber behavior is consolidated in this active V1 change. Package B introduces internal configuration and generation support only; public controls, persistence, sharing, and worker integration remain Package C work.
- PRD FR-025 and FR-030–031 govern explicit objective actions, required progression data, and full-progression verification.
- Audit follow-up preserves `ProgressionConfigurationV1`, deterministic candidate anchor resolution, existing structural-metric formulas, the V4 geometry boundary, and all 100% per-file coverage thresholds. Imported verification metadata is not authoritative evidence.
- Product roadmap: V1 orthogonal; V2 multi-level; V3 hidden message mazes; V4 circular and mixed geometry.
