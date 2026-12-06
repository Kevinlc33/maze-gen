# Design

> **Superseded and consolidated (2026-12-06):** the product decisions below were finalized and reconciled into the active V1 design/specs. Package B production implementation is separately authorized there. This file is retained as design history, not an active contract.

## Context

See `proposal.md` for motivation and scope. The active geometry, sizing and topology contracts remain exact for Maze/Hybrid and chamber-free behavior. Retained development-only evidence establishes a conditional chamber-splice lemma, finite patch witnesses, a guarded multi-chamber module constructor and 1,502-/1,497-node high-utilization cases. It does not establish arbitrary placement or endpoint generality.

Package A is a normative and production-planning change only. F-135/F-133 and task 14.13 remain open. No allocation budget, topology budget, constructor or search budget is changed here.

## Goals / Non-Goals

**Goals:**
- Define corridor-relative Labyrinth preference targets and truthful achieved-size evidence.
- Separate hard feasibility, preference optimization, constructive support and outcome status.
- Preserve utilization-first ranking and deterministic worker-independent selection.
- Plan bounded constructor, endpoint, integration and verification work.
- Protect exact-area Maze/Hybrid and chamber-free Labyrinth behavior.

**Non-Goals:**
- Implement production constructors or production changes.
- Run retained benchmarks or create constructor experiments.
- Reproduce inferior historical allocations or exact-area Labyrinth requests under the flexible contract.
- Raise budgets or weaken physical, topology or acceptance gates.
- Establish general chamber feasibility outside a proved supported domain.

## Decisions

### 1. Separate physical evidence from preference evidence

The sizing and topology pipeline SHALL carry two independent evidence streams:

1. **Hard physical evidence:** dimensions, wall surfaces, chamber clearance, interfaces, physical navigation and topology invariants.
2. **Preference evidence:** target reference, proposed factor, quantized realized dimensions, area, deviation and recognition status.

The physical stream gates eligibility. Preference deviation only ranks otherwise eligible candidates.

### 2. Use explicit corridor references

For chamber `i`, derive `r_i` as the median clear width of ordinary corridors at that placement's actual legal interfaces and `m_i` as the maximum clear width. Per-interface measurements come from physical geometry, not nominal grid pitch or a global axis proxy.

The retained report proposes `2*r_i`, `3*r_i`, and `4*r_i` targets and a `2*m_i` recognition floor. These are **approval-required product decisions**. The mathematical structure of target areas and deviation is independent of these factors:

`T_i(k_i) = (k_i*r_i)^2`

`d_i = abs(ln(A_i/T_i))`

Realized dimensions are integer multiples of the accepted construction increment. The vector to compare is the descending sort of all `d_i`, retaining chamber identity in the report.

### 3. Preserve utilization-first ranking

The proposed flexible Labyrinth comparator is:

1. maximum minimum-axis utilization;
2. maximum area utilization;
3. lexicographically smallest descending preference-deviation vector;
4. maximum contracted active topology-node count;
5. minimum ordinary width disparity;
6. minimum footprint aspect-ratio deviation;
7. stable deterministic tie-breaks.

This is a product-ranking proposal, while the utilization-first order and physical gate are retained requirements. Existing Maze/Hybrid exact-area ranking remains unchanged. Numeric quantization and tie comparison require one shared binary-rational/IEEE-754 policy.

### 4. Make construction support explicit

A future constructor SHALL expose one of: `supported-valid`, `unsupported-constructive-domain`, `resource-limit`, `unresolved`, `proven-infeasible`, or a physically validated candidate. It SHALL not convert `unsupported` or bounded exhaustion into infeasibility.

The contracted graph invariant remains:

- one connected spanning path;
- fixed resolved endpoints;
- unique coverage of every corridor and contracted chamber node;
- degree zero/one at endpoints and degree two at interior nodes;
- every actual boundary edge and chamber interface;
- independent physical navigation and clearance.

Generalized endpoints SHALL be integrated before region composition, not obtained by cutting an arbitrary fixed-endpoint cycle.

### 5. Separate supported domains from fallback

Package B SHALL classify each constructor by exact guards:

- rectangle and endpoint class;
- parity and contracted-grid conditions;
- chamber count and local footprint shape;
- required band height/width;
- interface availability and physical clearance;
- bounded residual and local solver limits.

Outside a proved guard, it SHALL decline the constructive branch and retain only bounded fallback behavior. Fallback SHALL report bounded exhaustion and incomplete preference search, not infeasible.

### 6. Correct placement completion

F-142 SHALL be treated as a ranking completeness defect. A placement pass SHALL enumerate or conservatively bound placements under the shared comparator. The first valid result may seed `best-known`; it SHALL not establish final rank or `proven-optimal`.

F-141 SHALL be treated as a diagnostic defect. `physicalChecks` SHALL count actual independent validation calls, including retries and placements considered after preceding validation stages.

### 7. Integration uses one candidate evidence model

Configuration, allocation, topology, geometry, navigation, progression, portal, worker, persistence and sharing SHALL consume one immutable candidate evidence record. Rendering SHALL be downstream of this record and SHALL not derive geometry, routes or verification evidence independently.

## Risks / Trade-offs

- **Approval uncertainty on factors/recognition/aspect** → Keep factors, recognition floor and 2:1 policy as product decisions; mathematical deviation remains independent.
- **Unproved general chamber feasibility** → Ship only guarded constructive domains and truthful unresolved outcomes.
- **Preference ranking may conflict with utilization** → Utilization remains first; preference deviation is explicitly reported and measured.
- **Physical checks may be expensive** → Preserve budgets and count attempts accurately; do not raise limits.
- **Worker nondeterminism** → Stable tie-breaks and immutable submitted configuration; worker completion order is excluded.
- **High-utilization fixtures are finite evidence** → Retain seeds and outcomes but do not generalize without proof.
- **F-141/F-142 defects** → Gate implementation acceptance on exact accounting and complete ranking evidence.

## Migration Plan

The implementation change will be feature-gated until normative approval. It will preserve existing project/worker/share schema compatibility by versioning flexible Labyrinth identity and evidence. Existing Maze/Hybrid projects and chamber-free Labyrinth candidates will keep the prior sizing and topology behavior.

## Open Questions (closed by the approved 2026-12-06 decisions)

The following require product approval before implementation normalization:

1. Approve or replace `k=2/3/4`.
2. Approve or replace recognition floor `min(width_i,depth_i)>=2*m_i`.
3. Approve retention of 2:1 or select another aspect-ratio contract.
4. Approve exact quantization rounding policy for a target between construction increments.
5. Approve any aggregate chamber-share cap, if any.

