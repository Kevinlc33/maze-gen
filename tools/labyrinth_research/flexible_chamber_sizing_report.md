# Flexible Labyrinth chamber sizing research

**Status:** development-only research and proposed design. No production
constructor, configuration schema, UI, allocation ranking, or active
OpenSpec requirement has changed. Baseline: `d55147167e54d533b9c1cea07721795257db7e5b`.

## Product direction and current contract

The approved Labyrinth direction replaces exact chamber areas with independent
`Standard`, `Larger`, and `Grand` relative size preferences. Maze and Hybrid
retain exact user-configured chamber areas and their existing physical
requirements. In Labyrinth, count, recognizable constructed rooms, construction
increments, wall thickness, minimum clearance, endpoints, minimum active-node
target, unicursal topology, and independent physical validation remain hard
constraints. The algorithm chooses each room's rectangular dimensions,
orientation, placement, contracted cells, and legal interfaces. It must not
omit rooms, relabel corridor regions as rooms, or conceal an unmet preference.

This approved direction is not yet normative in the active specification:
[geometry-generation spec](../../openspec/changes/implement-labyrinth-software-v1/specs/geometry-generation/spec.md)
still requires exact usable areas and exact realized area
([chamber configuration](../../openspec/changes/implement-labyrinth-software-v1/specs/geometry-generation/spec.md#requirement-chamber-configuration),
[chamber proportions](../../openspec/changes/implement-labyrinth-software-v1/specs/geometry-generation/spec.md#requirement-chamber-proportions-and-usable-area)).
Keep it unchanged pending independent review and a separately approved
normative update.

## Findings and mathematical scope

### Construction conditions

For a finite undirected simple graph, let `P` be a Hamilton path of the host
vertices with the required fixed endpoints. Let `Q` be a Hamilton path through
the disjoint chamber vertices. If an edge `a-b` of `P` is removed and the
actual contracted adjacency graph contains both `a-Q.first` and
`Q.last-b`, replacing `a-b` by `a-Q-b` yields a Hamilton path with the same
host endpoints. Removing `a-b` splits `P` into two path components; the two
interfaces and `Q` join those components as one chain. This preserves unique
coverage, endpoint degrees and connectedness. For physical use, both interfaces
must additionally pass clearance and opening validation against constructed
geometry.

This is a sufficient insertion operation, not a method for finding `P`, `Q`,
placements, or compatible interfaces. Multiple insertions require disjoint host
edges and interfaces and must re-establish the invariant after every splice.
The NetworkX checker validates a 3x3 finite-grid witness. It also records two
counterexamples: a valid 3x3 Hamilton path whose 2x2 chamber vertices occur in
separated path blocks cannot be naively contracted to one chamber node; and a
connected host-plus-chamber graph with only one cross-interface has no spanning
path between the two fixed host endpoints. Thus arbitrary region contraction
and mere graph connectivity do not prove a usable chamber insertion.

The fast-check splice invariant passed 100 generated cases. The Python checker
also passed its finite witness, counterexample, and exact-rational sizing
checks. These establish the stated finite/conditional results only; they do not
prove scalable placement, endpoint integration, or physical validity for
arbitrary layouts. A spatially distributed fixed-endpoint construction that
addresses F-133 has not been established here.

### F-136 and F-137 corrections

- **F-136:** the earlier boundary-state oracle excluded edge sets already found.
  Its output establishes multiple solutions under those exclusions, not
  independent seed diversity. Do not treat those results as a diversity gate.
- **F-137:** the earlier global Z3 model did not consume the boundary-state
  catalogs. It established conditional correctness of composition, not a
  scalable composition algorithm.

These are corrections to evidence interpretation, not invalidations of the
underlying finite witnesses. Retain the prior research and do not repeat those
unchanged experiments.

## Candidate sizing model (not approved thresholds)

Use actual clear floor dimensions measured between wall surfaces. Keep wall
thickness and construction increments in the physical envelope/feasibility
calculation; do not count walls as usable chamber area. For chamber `i`, a
candidate local reference is

`r_i = median(clear widths of ordinary corridors at its legal interfaces)`.

Use the **maximum** incident clear width, `m_i`, for a separate recognizability
floor, so one wide entry cannot be ignored. This is preferable to using only
the configured minimum passage width: the nonuniform probes configured a 1 m
minimum while production allocations reported 2 m ordinary axis widths.
However, the current harness used the larger global horizontal/vertical axis
width as a proxy, not widths adjacent to each chamber. Production geometry must
provide per-interface measured clear widths before this model can be evaluated
faithfully. A median target reference and maximum recognition reference are
proposals, not settled definitions.

Research starting targets are:

| Preference | Linear factor `k` | Unquantized target clear side | Target clear area |
|---|---:|---:|---:|
| Standard | 2 | `2 r_i` | `(2 r_i)^2` |
| Larger | 3 | `3 r_i` | `(3 r_i)^2` |
| Grand | 4 | `4 r_i` | `(4 r_i)^2` |

These 2/3/4 factors are illustrative, not product-approved presets. A
candidate recognizability floor is
`min(width_i, depth_i) >= 2 m_i`; it needs visual/live acceptance and is not
normative. For candidate construction increment `q`, quantize candidate clear
dimensions in `q` increments, then calculate realized area from the resulting
clear dimensions. The finite rational checker compared the three target
factors for nine positive `(r,q)` combinations (27 ordered comparisons); target
side and area were monotone in those samples. This does not establish
perceptual distinction, compatibility with wall modules, or physical
allocation feasibility.

For target area `T_i` and realized clear area `A_i > 0`, use the dimensionless,
scale-symmetric preference deviation

`d_i = abs(ln(A_i / T_i))`.

It is zero at target, and equal multiplicative over- and undersizing receive
the same deviation. For several independently configured chambers, minimize
the deviations sorted in descending order, lexicographically. This
worst-first vector avoids hiding one badly missed chamber behind a good
average. Keep chamber IDs/categories attached to per-room reporting even
though the sorted vector is used for comparison. Report both the chosen target
reference and the achieved dimensions/area, so a nonzero deviation is visible.

Target monotonicity follows from positive `r_i` and increasing `k`; realized
size monotonicity is not established. Integer quantization, competing chamber
preferences, earlier allocation criteria, minimum-node requirements, and
different feasible placements can all affect selected dimensions. Test
single-chamber category order and multi-chamber conflicts explicitly before
claiming a monotonic output guarantee.

The current geometry specification prefers near-square chambers with aspect
ratio at most 2:1. The revised Labyrinth direction makes dimensions and aspect
ratio algorithm-selected, but no new aspect-ratio bound has been approved.
Retaining 2:1 as a hard bound is a reasonable compatibility proposal pending
review, not a result of these experiments.

The harness reports a **candidate 20% aggregate chamber-share indicator** for
the exact live-seed result; its 4.85% share passes that diagnostic. The
indicator is not a production constraint, was not calibrated against user
acceptance, and its denominator is not yet a settled usable-floor-area
definition. This single passing example does not validate 20% as a cap. A
future hard bound should be explicit and based on usable floor area after
walls, with both per-room and aggregate limits, while separately ensuring the
contracted active-node target. A parameterized form such as
`sum(A_i) <= rho_total * usableFloorArea` can be studied, but `rho_total` must
be selected through product validation; this report does not recommend a
numeric value. The minimum active-node target alone does not guarantee that
chambers occupy a reasonable fraction of floor area.

## Allocation ranking proposal

Among physically validated candidates satisfying every hard constraint,
compare lexicographically:

1. Maximize minimum-axis footprint utilization.
2. Maximize occupied-area utilization.
3. Minimize the descending chamber deviation vector defined above.
4. Maximize contracted active topology nodes.
5. Minimize ordinary corridor-width disparity (`max - min`), excluding
   chamber interiors and localized junction/turn expansions.
6. Minimize footprint aspect-ratio deviation.
7. Apply stable deterministic tie-breaks.

This is a proposal for Labyrinth only; it does not change Maze/Hybrid
allocation behavior. Feasibility and independent physical verification precede
all ranking. Chamber count, recognition, endpoint legality, construction
quantization, clearance, unicursal spanning topology, and the active-node
minimum are not soft objectives. If a preference is missed, retain the
candidate only if all hard conditions hold, and report the achieved result
truthfully.

The ranking contains real tradeoffs. Earlier utilization criteria may prefer
a candidate with worse category fit; deviation before active-node count makes
that trade explicit. Worst-first deviations are fair across multiple rooms but
do not make each room's realized area monotone when other preferences or
feasible sets change. Stable ties must not depend on worker completion order,
shared generation history, or earlier candidates.

## Reproducible evidence

Research harnesses use current production allocation, geometry construction,
and independent physical-navigation validation where a topology is generated.
The proposed categories are translated to exact-area inputs only as a
diagnostic adapter; they do **not** exercise a flexible-rectangle optimizer.
`proven-infeasible` below is scoped to the particular fixed graph/search result,
not the overall product request; `unresolved` and `resource-limit` are not
infeasibility.

| Case | Outcome and measurements |
|---|---|
| 80x80, historical 1 chamber, exact 16 m² | 27x19 / 505 contracted nodes, 39x55 m occupied, 4x4 m clear chamber; area utilization 33.52%, minimum-axis utilization 48.75%. Independently physically valid. |
| 80x80, historical 2 chambers, exact 16/24 m² | 478-node allocation; generated and physically checked in the retained comparison run. |
| 80x80, historical 3 chambers, exact 16/24/36 m² | 464-node allocation; generated and physically checked in the retained comparison run; allocation took about 120.7 s. |
| 40x80, historical 1 chamber, exact 16 m² | Retained F-135 result is the same 27x19 / 505-node, 39x55 m layout; independent physical validation passed. |
| 80x80, flexible 4/9/16 m² adapter cases | Small target sizing attempts included `resource-limit`; these are unresolved, not proven impossible. Fixed-grid flexible variants also failed to find a path on their particular contracted graphs. |
| 1,513-node 80x80 and 733-node 40x80 allocations | Historical exact-area topology outcomes remain `unresolved` at the production cutoff. Flexible variants on those fixed grids returned graph-level `proven-infeasible`; neither outcome proves the requested physical layouts impossible. |
| Repeated 505-node seed diagnostic | Ten independently generated seed attempts on the exact 16 m² layout were all physically valid but had the same canonical edge-set SHA-256 `fa4e0666393580b97b956b820abd40e0aad8c6156e0ff84fccf9adbbf1831875`: 1 unique set, mean pairwise Jaccard distance 0. No exclusions or shared history were used. |
| Flexible Standard on that 505-node grid | All ten independent seed attempts returned `proven-infeasible` for that reserved layout. No generated candidates, physical validations, or diversity claim. |
| Live seed `3ec0ee77a0d084e0359e26261cf2f172`, exact 16 m² x3 | Full sizing reproduced a `best-known` 207-node / 21x11 grid, 23x43 m occupied allocation; utilization 0.1545 area / 0.2875 minimum axis. Three 4x4 m rooms (48 m² total) had per-room `d = ln(4) = 1.3863` against the 1 m / Standard targets; candidate aggregate share indicator was 4.85% and passed the unapproved 20% diagnostic. The 206-edge path preserved spanning invariants and passed independent physical validation. Path metrics: 90 turns, 0.4390 turn density, maximum straight run 18, localized eight-edge motif repetition 29 (5x5 contracted-node bins, not physical lengths). Allocation took 43,007.8 ms and topology 31.9 ms. |
| Live seed mixed Standard/Larger/Grand adapter | Sizing returned `resource-limit` after 24,688.7 ms; no candidate or physical validation. |
| Full-sizing high-target controls | The 1,513-node 80x80 historical exact-area and flexible Standard requests, and 733-node 40x80 historical exact-area and flexible Standard requests, all returned `resource-limit` (allocation calls 3.8–22.6 ms). Incomplete physical-allocation enumeration prevents an overall feasibility conclusion; no candidate was physically validated by these runs. |
| Full-sizing nonuniform representatives | 80x120 mixed Standard/Grand returned `resource-limit` after 32,884.7 ms; 160x80 Grand returned `resource-limit` after 3,361.3 ms. These are bounded allocation/search outcomes, not proofs that the physical requests are infeasible. |
| 80x120, mixed Standard/Grand, nonuniform configuration | Fixed graph: 492 active nodes, 61x76 m occupied, 0.6333 minimum-axis and 0.4829 area utilization. With 2 m global axis-width proxy, actual chambers were 2x2 / 4 m² and 4x4 / 16 m²; both deviations were `ln(4) = 1.3863`; the Standard room failed the candidate recognition floor, Grand passed. No path; not physically validated. |
| 80x120, historical 4/16 m² comparison | Fixed graph: 468 nodes, 41x51 m, 0.4250 / 0.2178 utilization; rooms were 4x4 / 16 m² and 6x6 / 36 m². Against the 1 m reference targets, deviations were 1.3863 and 0.8109. No path; not physically validated. |
| 80x120, targets scaled from 2 m proxy | Fixed graph: 484 nodes, 61x76 m, 0.6333 / 0.4829 utilization; 4x4 / 16 m² Standard and 8x8 / 64 m² Grand reached zero area deviation against scaled targets. Topology remained `unresolved` (~655 ms); no physical validation. |
| 160x80, Grand with 2 m proxy | Fixed graph: 967 nodes, 118x76 m, 0.7375 / 0.7006 utilization; 4x4 / 16 m² chamber had deviation 1.3863 against 64 m². Topology was `proven-infeasible` for this graph; no physical validation. |
| 160x80, Grand scaled from 2 m proxy | Same 967-node allocation and utilization; 8x8 / 64 m² chamber reached zero area deviation. Topology remained `unresolved` (~6 ms); no physical validation. |

The nominally nonuniform 80x120/160x80 fixed allocations in the latest probe
reported 2 m horizontal and vertical axis widths (range 2–2 m); they therefore
did not provide a true unequal-width comparison. The diagnostics establish
that configured minimum width can understate actual passage widths, but the
per-chamber actual-adjacency model still needs production evidence.

The Node processes reported peak RSS of about 421,288 KiB for the seed-diversity
run, 375,004 KiB for the nonuniform fixed-grid run, and 661,248 KiB for the
full-sizing acceptance comparison. These figures include Vite SSR, not just
the allocator/topology solver. The production synchronous sizing and
generation APIs expose no cancellation input; cancellation was not simulated.
Topology outcomes without a spanning path have no path metrics or physical
validation. No utilization/diversity/performance gate is claimed passed from
the incomplete matrix.

## Recommendation and implementation plan

1. Independently review the insertion lemma, counterexamples, F-136/F-137
   corrections, and the exact boundary between hard feasibility and size
   preference.
2. Agree on per-interface corridor reference semantics, recognizability,
   aspect-ratio policy, construction quantization, and a defensible
   per-room/aggregate area cap. Live acceptance must establish perceptual
   distinction; no present finite graph or geometry probe does so.
3. Prototype a genuine variable-rectangle candidate generator that jointly
   selects dimensions, orientation, placement, contraction, and legal
   interfaces before topology construction. Prioritize compatible path
   contraction and chamber-aware constructive patches; add recursive
   bounded-interface decomposition, fixed-endpoint integration, and
   spatially distributed endpoint constructions only with proved domains.
   Do not rely on arbitrary insertion into an already-built path.
4. Implement the ranking as a deterministic comparator over independently
   verified candidate evidence. Preserve invalid, incomplete, infeasible,
   resource-limited, and proven-unsolvable distinctions; never relax budgets
   or constraints to obtain a preferred size.
5. Adapt the full F-135 matrix: 80x80 one/two/three chambers; 40x80 one
   chamber; 1,513/733-node cases; historical exact-area controls; repeated
   505-node seeds; the live seed; 80x120 and 160x80; mixed preferences and
   genuinely nonuniform passages. Report all attempts, achieved geometry,
   independent physical validity, diversity without exclusions, winding,
   localized repetition, runtime, memory, and cancellation support.
6. Keep Maze/Hybrid exact areas and ranking untouched. Update normative
   OpenSpec only after review/approval; then implement schema/UI/versioning,
   integration, and acceptance tests. Keep F-134, F-116, F-127, F-132 and
   Package B's aggregate canonical-distance invariant intact.

The full flexible acceptance matrix was attempted with existing budgets, but
most sizing cases returned `resource-limit`; complete benchmark metrics, true
nonuniform adjacency measurements, cancellation-capable integration,
independent review, and live product acceptance remain outstanding. Quick
validation passed. Existing F-133/F-135 and other acceptance gates remain
open.
