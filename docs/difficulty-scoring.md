# Difficulty scoring

[Back to the user guide](../README.md#generation-and-difficulty-weights)

Difficulty is a deterministic comparison of eligible generated candidates, not
a measurement of a particular player's experience. Structural metrics and the
minimum topology-node target are separate from this score. Generate Once does
not publish the submitted difficulty table; Optimize for Preferences does when
complete, using the submitted snapshot.

## What is measured

The analyzer uses validated physical navigation and complete legal
progression-state evidence. Objective actions cost zero distance and set
permanent flags. The shortest legal completion considers required objectives,
exit prerequisites and available portals. For ties in exact shortest distance,
the canonical route minimizes repeated corridor distance, then optional actions
outside the mandatory closure, then stable transition keys.

| Metric | Raw unit | Interpretation |
| --- | --- | --- |
| Minimum completion distance | meters | Minimum sum of physical movement distances on a legal completion. Higher means more travel, not necessarily a better puzzle. |
| Decision complexity | bits | Sum of `log2(max(1, k))` at each canonical-route visit, where `k` counts distinct currently traversable outgoing passages other than the arrival passage. The entrance has no arrival passage; objective actions are not choices. More bits mean more available choices, not necessarily more confusing choices. |
| Required backtracking | meters | On exact shortest completions, the minimum sum of full logical corridor-group lengths for each use after the first. A group is a maximal contiguous nonbranching corridor between semantic boundaries. More means more repeated travel; less can be desirable for comfort. |
| Misleading branches | count | Qualifying off-canonical dead-end opportunities plus qualifying loop/multi-attachment components, evaluated separately for each reachable canonical-route flag state and deduplicated. Objective locations are excluded as dead-end opportunities; passages on any exact shortest completion exclude the relevant leaf or loop from counting. More may mean more exploration or frustration. |
| Progression complexity | count | `O + A + G + R`: objectives completed in every valid completion; relevant authored prerequisite arcs; distinct gated passages on the canonical route; and repeat corridor-group traversals after first use. `O` is the authored mandatory-objective dependency closure, not a claim that other objectives are empirically unavoidable across every solution. More indicates more mandated structure, not necessarily a better story. |

For `A`, count prerequisite arcs into mandatory objectives, declared
objective-to-exit arcs, and objective-to-passage arcs whose prerequisite is
mandatory; repeated typed arcs count once. `G` counts a gated passage once
even if traversed repeatedly; `R` counts repeats. A supposedly optional
objective can become mandatory through an explicit dependency. The exhaustive
definitions, including leaf and loop exclusions, are in the active
[candidate optimization specification](../openspec/changes/implement-labyrinth-software-v1/specs/candidate-optimization/spec.md).

## Fixed scales and weights

For each nonnegative raw value `x`, normalized value `N = x / (x + S)`.
The fixed scales are:

| Metric | Reference scale `S` |
| --- | ---: |
| Completion distance | 100 m |
| Decision complexity | 16 bits |
| Required backtracking | 40 m |
| Misleading branches | 16 |
| Progression complexity | 16 |

Zero normalizes to zero, `x = S` to 0.5, and increasing `x` approaches 1
without reaching it for finite values. Scales are fixed, not recomputed from
the current candidates. The raw value remains visible; normalizing makes the
different units comparable for the score, not physically interchangeable.

For input weights `w`, each normalized percentage is `100 × w / sum(w)`.
Weights must be finite and nonnegative; all-zero is invalid. A zero weight
excludes that metric's contribution, not its analysis or a hard constraint.
Each contribution is `N × normalized percentage / 100`; the composite is their
sum. It lies between 0 and 1 for finite valid metrics. The default inputs
20/25/20/25/10 already sum to 100. Multiplying all inputs by the same positive
factor does not change ranking.

For example, use weights `3/1/0/0/0`, distance 300 m and decision complexity
16 bits. Distance normalizes to `300/(300+100) = 0.75`, decisions to
`16/(16+16) = 0.5`; weights become 75% and 25%. Their contributions are
`0.75 × 0.75 = 0.5625` and `0.5 × 0.25 = 0.125`, so the score is **0.6875**.
The three zero weights contribute nothing even if their raw values are high.

## Practical starting presets

Enter values in order: distance / decisions / backtracking / misleading
branches / progression. These are preferences for *higher* values, not
constraints or promises.

| Goal | Example inputs | Trade-off |
| --- | --- | --- |
| Balanced | 20 / 25 / 20 / 25 / 10 | Default mixture. |
| Long walk | 70 / 10 / 10 / 10 / 0 | Strongly favors distance, without requiring a minimum distance. |
| Navigational choices | 10 / 40 / 5 / 40 / 5 | Favors decisions and misleading branches; may favor frustrating detours. |
| Progression emphasis | 10 / 10 / 10 / 10 / 60 | Favors mandatory structure where objectives or gates exist; does not create them. |
| Limit emphasis on backtracking | 30 / 30 / 0 / 30 / 10 | Removes its reward; does **not** minimize or forbid backtracking. |

Compare runs with the same physical configuration, compatible algorithm
version and seed. A weight is not a knob that directly changes a metric: it
changes how already eligible candidates are ranked.

## Eligibility and limitations

Only physically valid candidates with conclusive, matching full-progression
verification and complete metric evidence can rank. Semantic portal
placement, required completion without secrets when applicable, and matching
candidate/state/policy provenance are also gates. Score cannot compensate for a
failed gate. Ties use stable candidate IDs. The configured 10/50/200
candidate budget is finite: the winner is best among the eligible candidates
evaluated, not necessarily among all possible mazes. A resource limit or
cancellation is incomplete, not an optimality claim.

The metric route uses configured secrets available. A separate secret-free
witness establishes required completion without relying on secrets, but is
not substituted for full-candidate difficulty. For wall-toggle optimization,
the table is labeled `wall-removed` and measures the verified solvable
counterpart. The sidebar inputs are pending; the table uses submitted weights.
