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
