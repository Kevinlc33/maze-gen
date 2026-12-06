# Labyrinth topology research

These are development-only comparative prototypes. They are not imported by
browser or worker code and do not replace the production generator.

Run the production-topology experiment from the repository root:

```powershell
node tools\labyrinth_research\measure.mjs
```

It measures the fixed 10-seed chamber-free 40 × 40 m and 80 × 80 m cases,
checks a bounded stochastic path-transformation prototype, runs 40
fast-check invariant cases, and physically validates selected chamber-free
and chambered examples. It emits one JSON report. Sizing and physical
validation timings are reported separately from topology and transformation
timings.

Run the integrated randomized path-cycle comparison and its acceptance gates:

```powershell
node tools\labyrinth_research\random_path_cycles.mjs --chamber-free-only
node tools\labyrinth_research\random_path_cycles.mjs --chambered-only
```

Run the bounded F-134/F-135 physical-allocation and chamber-diversity
diagnostics:

```powershell
node tools\labyrinth_research\physical_allocation_diagnostics.mjs
node tools\labyrinth_research\physical_allocation_diagnostics.mjs --exact-live-three-chamber
```

This reports fixed 80 × 120 and 80 × 80 nonuniform allocations, one 16 m²
chamber under 80 × 80 and 40 × 80 uniform-corridor requests, five fixed
chamber seeds, canonical edge-set diversity, physical validation, and up to
twelve estimate-versus-enumerator checks per allocation. It also checks a
sub-epsilon 2 × 2 boundary case where the allocation estimate falls below the
enumerated dimensions. It does not change production budgets or treat
unresolved topology searches as infeasible.
The exact-live option separately reproduces seed
`3ec0ee77a0d084e0359e26261cf2f172` with three 16 m² chambers, asserts candidate
identity `candidate-0-b5683f07e691db69`, and independently validates production
allocation, constructed geometry, and physical navigation. It is distinct from
the earlier 16/24/36 m² live case, whose seed remains unavailable. The supplied
0.0412 m corridor-length report is retained as F-127 evidence and is not
reinterpreted by this diagnostic.

Run the development-only macro-patch and bounded-frontier prototype in stages:

```powershell
node tools\labyrinth_research\chamber_macro_patches.mjs --local-only
node tools\labyrinth_research\chamber_macro_patches.mjs --f135-selected
node tools\labyrinth_research\chamber_macro_patches.mjs --matrix-f135
node tools\labyrinth_research\chamber_macro_patches.mjs --matrix-two-chamber
node tools\labyrinth_research\chamber_macro_patches.mjs --matrix-80x120
node tools\labyrinth_research\chamber_macro_patches.mjs --matrix-160x80
node tools\labyrinth_research\chamber_macro_patches.mjs --joint-bands
node tools\labyrinth_research\chamber_macro_patches.mjs --audit-placement-coverage
```

The local stage checks a conditional path/cycle composition property, a small
contracted-chamber macro-patch witness, and a 6 × 6 frontier-DP witness. The
selected stage exercises ten fixed seeds on the exact one-chamber 80 × 80 and
40 × 80 requests. Matrix stages separately examine the 1,513-node and
733-node unresolved allocations, an existing two-chamber case, and the 80 ×
120 / 160 × 80 representatives. The DP width and per-frontier state limits
remain 8 and 8,192; larger cases return `unresolved` rather than increasing
search budgets. Sizing and physical validation may be expensive, and resource
limits are not infeasibility proofs. Output is JSON; no prototype is integrated
into browser or worker generation. Straight-run and localized-motif metrics
for chambered graphs use contracted-node centroid directions and are not
physical passage lengths.

`--joint-bands` samples chamber-node placements using the production allocation
enumerator, then tries bounded horizontal patches with preselected legal
crossing interfaces and exact local frontier paths. It reports sampled
placements and unresolved outcomes, validates assembled candidates with
production geometry construction and independent physical navigation, and
checks deterministic reproduction. Each placement is limited to 64 local
solver calls, frontier width 8, 8,192 states and band height 4; unsupported or
exhausted cases remain unresolved. It includes the 1,513-node, 733-node,
505-node, two-chamber and 39 × 41 m three-chamber shapes. The latter is a
separate fixed research-seed experiment, not a reconstruction of the earlier
344-node 16/24/36 m² candidate, whose seed is unavailable, or the separately
recorded exact 207-node three-chamber case. Run the bounded joint-band
prototype against that exact case with:

```powershell
node tools\labyrinth_research\chamber_macro_patches.mjs --joint-exact-live-three-chamber
```

The exact-case run preserves the 4-placement and 64-local-solver-call limits;
an unresolved result is not an infeasibility claim.

`--audit-placement-coverage` compares the production fixed chamber assignment
with up to 64 seeded alternative placement tuples on small one-, two- and
three-chamber allocations. This bounded diagnostic is not a completeness
proof. The report also includes an exact-binary arithmetic check for the F-134
chamber-area prefilter and a cancellation probe. Runtime memory fields cover
the whole Node process, including Vite, rather than an isolated solver.

The chamber-free run compares `topology-generator-v7` against frozen
`topology-generator-v5` measurements from baseline `d95f887`, asserting the
same allocations and resolved endpoints, ten unique canonical edge sets,
minimum Jaccard distance and motif-repeat improvement, the 2× topology-time
limit, production/prototype edge-set equality, and independent physical
validity. It reports per-seed turn density, orientation fractions, and complete
straight-run histograms plus pooled distributions, five-column backbone width,
and localized eight-edge motif repetition within 5×5 node bins. The chambered
run exercises three fixed seeds on each representative layout using the bounded
chamber-aware search; unresolved outcomes remain explicit and are not counted
as diversity gains.

Run the coarse-tree cycle prototype with the repository's NetworkX interpreter:

```powershell
.venv-math\Scripts\python.exe tools\labyrinth_research\coarse_tree_cycles.py --rows 38 --columns 39 --count 10
```

The cycle prototype uses Wilson, randomized Prim, and randomized Kruskal
spanning trees on a 19 × 13 coarse grid. It refines each coarse vertex to a
2 × 3 tile cycle and splices adjacent cycles along each tree edge. Its output
is a Hamiltonian cycle, not a labyrinth candidate: it does not satisfy the
current south/north fixed endpoints or unicursal path contract. The report also
checks a verified 2 × 3 counterexample: a Hamilton path exists between
nonadjacent, opposite-color endpoints, but no single cycle-edge deletion can
yield those endpoints. This isolates why endpoint-bearing path patches are
required rather than cutting an arbitrary composed cycle.

Run the bounded exact patch-catalog and composition oracle:

```powershell
.venv-math\Scripts\python.exe tools\labyrinth_research\constructive_patch_oracle.py
```

This development-only check uses NetworkX to independently validate Z3
Hamiltonian path/cycle witnesses on small rectangular and contracted-chamber
graphs. It exhausts the 16 subsets of a fixed path-cycle splice's possible
interface edges and records a 5 × 6 odd-residual-strip port mismatch. Its
synthetic interface IDs describe raw boundary-cell pairs, not physical wall
clearance. The Z3 query has a 5 s per-query timeout; `unknown` is never treated
as infeasibility. No result is integrated into production.

Run the executable path-first variable-rectangle constructor:

```powershell
node --test tools\labyrinth_research\variable_rectangle_constructor.test.mjs
node tools\labyrinth_research\variable_rectangle_research.mjs --smoke
node tools\labyrinth_research\variable_rectangle_research.mjs --matrix
node tools\labyrinth_research\variable_rectangle_research.mjs --505-diversity
```

For parity-compatible hosts, the constructor starts from an uncontracted
physical allocation, obtains a seeded fixed-endpoint Hamiltonian path, and
contracts only internal rectangular path intervals whose chamber floor and
wall reservation match the same host cells. It constructs production geometry
and independently reconstructs physical navigation. For the supported
parity-obstructed odd-rectangle, one-chamber cases, a seed-selected
central-column chamber patch joins fixed-endpoint rectangular bands and
splices in two chamber-bearing cycle patches at matching grid interfaces. It
verifies the complete contracted path before constructing and independently
validating physical geometry; no post-reservation global path search or
additional reservation trials are used. The chamber floor size may deviate
from its preference target to realize the patch and the deviation is
reported. The bounded reservation fallback remains only for unsupported
constructive domains. No ordinary rectangle parity rule is applied to a
non-bipartite contracted graph.

The harness reports actual clear dimensions, preference deviations,
utilization, active nodes, invariants, timing and process memory. `--smoke`
asserts physically valid small and medium path-first regressions. `--matrix`
retains the 505-node, 1,513-node, 733-node, multi-chamber, 80 × 120, 160 × 80
and exact-live-seed cases, and asserts the established 80 × 120 result remains
valid. It also requires all five direct parity-aware cases to remain physically
valid without global post-reservation search, and checks that the exact live
three-chamber seed remains an explicit no-candidate `resource-limit`.
`--505-diversity` independently runs ten seeds on both 505-node layouts
without shared history or prior-edge exclusions and asserts ten distinct,
physically valid edge sets per layout. A physically validated candidate with
incomplete preference exploration is reported as `best-known`; `resource-limit`
without a candidate is not an infeasibility result. The prototype does not
prove general feasibility or integrate with production. It does not impose an
aggregate chamber-share cap. Synchronous production construction and physical
validation do not support cancellation.

Run the bounded two- and three-chamber module constructor and its independent
seed-diversity checks:

```powershell
node tools\labyrinth_research\variable_rectangle_research.mjs --multi-chamber
node tools\labyrinth_research\variable_rectangle_research.mjs --multi-chamber-diversity
```

The module constructor composes rectangular chamber-bearing strips through
full-width Hamilton-path bands. It uses even-area rectangular side cycles with
local edge splices, wall-clearance chamber ports, and explicit adjacent grid
interfaces. The contracted path checker verifies exact node coverage, fixed
endpoints, degree, connectivity and each actual cell interface; every reported
candidate also passes production geometry construction and independent
physical navigation. It does not require a Hamiltonian lift through chamber
floor cells or use global post-reservation path discovery. The current bounded
class requires at least three chamber rows per chamber and four rows per band
on odd-width hosts. Consequently, the exact 21 × 11 live three-chamber seed is
reported as `unsupported-constructive-domain` by this template (25 minimum
rows required, 21 available); this is not an allocation infeasibility result.
Other construction increments, corridor-width classes and endpoint placements
are not established by these cases.

At baseline `5eed629ff56f6d47c56e47d0aaa7d580bdff2da4`, the legacy 80 × 80
two-chamber 25 × 20 host produced 478 physically validated nodes at 41 × 51 m
(32.671875% area utilization). The high-utilization 39 × 39 host produced
1,502 nodes at 79 × 79 m (97.515625% area and 98.75% minimum-axis
utilization), satisfying its 1,500-node target. The exact live three-chamber
seed on that 39 × 39 host produced 1,497 nodes at the same occupied dimensions
and utilization. All three are `best-known`, not preference-optimal. On each
high-utilization request, ten independent fixed seeds yielded 10/10 physically
valid, distinct canonical edge sets; mean pairwise Jaccard distance was
0.549138 for two chambers and 0.566977 for three chambers. The 21 × 11
unsupported case and all acceptance/review gates remain open; no production
integration is authorized.

Run the earlier fixed-area sizing diagnostics (not a flexible constructor):

```powershell
.venv-math\Scripts\python.exe tools\labyrinth_research\flexible_chamber_construction.py
node tools\labyrinth_research\flexible_chambers.mjs --matrix-core
node tools\labyrinth_research\flexible_chambers.mjs --matrix-acceptance
node tools\labyrinth_research\flexible_chambers.mjs --seed-diversity
node tools\labyrinth_research\flexible_chambers.mjs --fixed-geometry --nonuniform-only
```

The Python prototype checks a conditional chamber-path insertion proof, a
2 × 2 chamber insertion witness, noncontiguous-contraction and one-interface
counterexamples, and exact-rational construction-increment quantization
samples. The Node harness uses production allocation, geometry construction,
and independent physical-navigation validation, while keeping the proposed
relative categories outside production configuration. The category factors
are explicitly research inputs, not approved thresholds. Each seed run is
independent and does not exclude prior edge sets. Synchronous production
sizing/generation currently has no cancellation input; the harness reports
cancellation as unsupported rather than simulating it. Outputs are research
evidence only and do not close acceptance gates or integrate a constructor.
The results, proposed formulas/ranking, F-136/F-137 corrections, and open
limitations are recorded in
[the flexible chamber sizing report](./flexible_chamber_sizing_report.md).

Run the bounded multi-segment boundary-state composition oracle:

```powershell
.venv-math\Scripts\python.exe tools\labyrinth_research\boundary_state_composition.py --models 10 --timeout-ms 5000
```

This exhaustively catalogs path-cover boundary pairings for 2 × 2, 2 × 3 and
3 × 3 rectangular patches, then asks Z3 for seeded 4 × 6 Hamilton paths over
four 2 × 3 patches while forcing one patch to contain multiple disjoint path
segments. NetworkX independently checks vertex coverage, degrees, interfaces,
connectivity and the reconstructed path; the composition checker rejects
interface joins that close a cycle. The seeded witness is deliberately small
and uses raw grid adjacency only: it does not model chambers, physical
clearance, area utilization or production acceptance. Per-query `unknown`
remains distinct from `unsat`; `tracemalloc` excludes native Z3 memory.
Reproducible benchmark findings and the theorem/prototype limitations are in
`docs/maze-geometry-architecture.md`.

All reported edge-set comparisons use canonical undirected node pairs on the
same allocated grid. Jaccard distance is one minus intersection over union.
Turn density is internal path turns divided by `nodeCount - 2`; straight runs
are maximal consecutive equal directions; eight-edge direction motifs use
overlapping windows and repetition count equals windows minus distinct
motifs. Horizontal/vertical fractions are fractions of traversed edges.

Fixed seeds establish reproducibility for these finite experiments only.
Different seeds, candidate IDs, or seed hashes are not counted as distinct
topologies unless their canonical edge sets differ.
