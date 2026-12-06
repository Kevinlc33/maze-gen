# Spec Delta

## Purpose

Defines deterministic multi-candidate screening, structural difficulty analysis, ranking, and optimization budget behavior.

## ADDED Requirements

### Requirement: Generation strategies
Generate Once SHALL evaluate one candidate and SHALL not relax mandatory constraints. Generate Once SHALL be the default strategy; Optimize for Preferences SHALL rank multiple eligible candidates.

#### Scenario: Generate Once failure
- **WHEN** the single candidate fails a mandatory constraint
- **THEN** generation SHALL fail without substituting a relaxed result

#### Scenario: Preference optimization
- **WHEN** Optimize for Preferences is selected
- **THEN** the highest-ranked fully verified eligible candidate SHALL be selected

### Requirement: Optimization progression normalization
Optimize for Preferences SHALL normalize absent progression input to an explicitly configured empty `ProgressionConfigurationV1` for the immutable optimization snapshot. It SHALL NOT rank navigation-only candidates. Generate Once MAY operate with absent progression and SHALL retain navigation-only verification scope. An explicitly configured empty progression SHALL remain valid and SHALL qualify after full-progression verification.

#### Scenario: Optimize is requested without progression
- **WHEN** Optimize for Preferences is selected while progression input is absent
- **THEN** the pipeline SHALL create an immutable empty ordered/unordered progression snapshot and SHALL perform full-progression verification

#### Scenario: Generate Once uses absent progression
- **WHEN** Generate Once is selected with progression input absent
- **THEN** one candidate SHALL be evaluated and any result SHALL remain navigation-only, not fully verified

#### Scenario: Explicit empty progression is optimized
- **WHEN** Optimize for Preferences is selected with a valid explicitly configured empty progression
- **THEN** candidates SHALL receive full-progression verification and only candidates with matching provenance SHALL rank

### Requirement: Progression normalization isolation

Absent and invalid progression SHALL remain distinct. Invalid progression SHALL be rejected before candidate work.

#### Scenario: Generate Once keeps absent progression navigation-only
- **WHEN** Generate Once is submitted with absent progression
- **THEN** the job SHALL remain navigation-only and SHALL NOT rewrite absent progression as a configured empty progression

#### Scenario: Invalid progression does not fall back
- **WHEN** progression is invalid
- **THEN** generation SHALL reject it and SHALL NOT fall back to navigation-only or empty-progression behavior

### Requirement: Three-tier candidate evaluation
Candidate evaluation SHALL screen topology first, construct and verify physical candidates second, and calculate full difficulty and rank candidates third.

#### Scenario: Topology failure is screened early
- **WHEN** a candidate fails topology or dependency screening
- **THEN** expensive physical construction SHALL not be performed for that candidate

#### Scenario: Invalid physical candidate is rejected
- **WHEN** a topology-screened candidate fails geometry or progression verification
- **THEN** it SHALL be excluded before full ranking

### Requirement: Difficulty metrics
The application SHALL calculate deterministic minimum completion distance, decision complexity, required backtracking, misleading branches, and progression complexity.

#### Scenario: Raw and normalized values are visible
- **WHEN** an eligible candidate is analyzed
- **THEN** the interface SHALL expose raw metric values and a consistently normalized score

### Requirement: Weighted difficulty ranking
Five configurable weights SHALL normalize to 100 percent and SHALL rank candidates with deterministic tie-breaking.

#### Scenario: Ranking uses mandatory constraints
- **WHEN** candidates have different weighted scores
- **THEN** only fully eligible candidates SHALL participate and the highest-ranked eligible candidate SHALL win

#### Scenario: Scores tie
- **WHEN** weighted scores tie
- **THEN** a stable candidate identifier or equivalent deterministic rule SHALL resolve the tie

### Requirement: Optimization effort budgets
Fast, Balanced, and Thorough SHALL provide bounded candidate budgets and SHALL not weaken mandatory constraints.

#### Scenario: Budget is exhausted
- **WHEN** the optimization budget ends
- **THEN** the interface SHALL distinguish exhaustion from candidate or verification failure

### Requirement: Structural complexity metrics
The application SHALL expose deterministic junction density, branching degree, dead-end density, total corridor length, loop structure, and alternative-route availability from authoritative validated physical navigation after validated semantic corridor-group contraction. Permanently inaccessible passages SHALL be excluded; dependency-gated passages SHALL be included only as potential physical structure, not as proof of progression legality.

#### Scenario: Complexity differs from difficulty
- **WHEN** structural measurements are calculated
- **THEN** they SHALL remain separate from the composite weighted difficulty score

#### Scenario: Navigation decomposition is subdivided
- **WHEN** one physical corridor is represented by additional decomposition regions
- **THEN** contraction by validated semantic corridor groups SHALL preserve all six structural measurements

#### Scenario: External entrance or exit rooms are present
- **WHEN** external rooms are depicted outside either perimeter opening
- **THEN** they SHALL be excluded from topology, validated maze navigation, corridor groups, structural metrics, difficulty metrics and completion routes

### Requirement: Structural metric graph preservation
Structural analysis SHALL preserve parallel edges and self-loops; each self-loop SHALL contribute two to vertex degree.

#### Scenario: Parallel passages and self-loops are present
- **WHEN** the contracted physical graph contains parallel edges or self-loops
- **THEN** those edges SHALL remain represented and self-loops SHALL contribute twice to degree

### Requirement: Structural vertex metrics
Junction density SHALL be junction vertices (degree at least 3) divided by all semantic vertices. Branching degree SHALL be the mean junction degree. Dead-end density SHALL be nonterminal degree-1 vertices divided by all nonterminal vertices. Empty denominators SHALL yield zero.

#### Scenario: A structural metric has an empty denominator
- **WHEN** the contracted graph has no junctions or no nonterminal vertices
- **THEN** the corresponding branching degree or dead-end density SHALL be zero

### Requirement: Structural edge metrics
Total corridor length SHALL sum physical corridor-group lengths. Loop structure SHALL be cycle rank `|E| − |V| + components(G)`. Alternative-route availability SHALL be `max(0, edgeDisjointPathCount(entrance, exit) − 1)`.

#### Scenario: Cycles and edge-disjoint routes are measured
- **WHEN** the contracted graph contains cycles or multiple edge-disjoint entrance-to-exit routes
- **THEN** loop structure and alternative-route availability SHALL use their defined graph formulas

### Requirement: Physical wall modification candidates
The optimization pipeline SHALL analyze a candidate wall addition or removal using separate baseline and modified physical geometry.

#### Scenario: A wall candidate is evaluated
- **WHEN** a physical wall is added or removed
- **THEN** both geometry states SHALL be validated against their matching intended topology and the specified passage SHALL change as configured

#### Scenario: A modification affects more than its intended passage
- **WHEN** a single-wall change alters unrelated meaningful physical connectivity
- **THEN** the modification SHALL be rejected even if only one wall entity was added or removed

### Requirement: Flexible Labyrinth allocation ranking
Eligible flexible candidates SHALL use the approved lexicographic order: minimum-axis utilization, occupied-area utilization, exact worst-first preference ratios, contracted active nodes, ordinary-width disparity, aspect-ratio deviation, and stable tie-breaks. Maze/Hybrid and chamber-free behavior SHALL remain unchanged.

#### Scenario: Preference ratios are compared exactly
- **WHEN** flexible candidates are compared
- **THEN** IEEE-754 inputs, even-count median references, factor products, target areas, and realized areas SHALL be treated as exact rationals; compare `R_i=max(A_i/T_i,T_i/A_i)` by exact cross multiplication and minimize the descending vector lexicographically
- **AND** logarithms MAY be reported but SHALL NOT affect ranking

#### Scenario: Candidate-relative interface widths affect preference fit
- **WHEN** tied candidates have the same `A=64 m²` chamber floor but actual adjacent widths `[2,2] m` versus `[4,4] m` for Standard
- **THEN** references/targets/ratios SHALL be `2 m/16 m²/R=4` versus `4 m/64 m²/R=1`, so the second candidate ranks better on preference fit despite unchanged chamber geometry
- **AND** recognition and physical constraints SHALL be validated without substituting a configured, global, or nominal reference

#### Scenario: Utilization outranks preference fit
- **WHEN** a candidate has a better preference ratio but lower minimum-axis or occupied-area utilization
- **THEN** the approved utilization criteria SHALL decide before preference fit

#### Scenario: Preference categories are soft targets
- **WHEN** configurations enable different chamber categories
- **THEN** realized sizes SHALL NOT be guaranteed to increase in Standard/Larger/Grand order

### Requirement: F-141 counts physical validation calls
Allocation diagnostics SHALL count actual independent physical-candidate validation calls.

#### Scenario: Construction fails before independent validation
- **WHEN** geometry construction rejects a candidate before `validatePhysicalCandidate` is called
- **THEN** it SHALL NOT increment `physicalChecks`

#### Scenario: Multiple candidates reach independent validation
- **WHEN** constructed placements reach `validatePhysicalCandidate`
- **THEN** each call SHALL increment `physicalChecks` exactly once, including retries, subject to the existing budget

### Requirement: F-142 placement ranking is complete or best-known
Placement search SHALL resolve every candidate that could outrank the selected result or retain the result as `best-known`.

#### Scenario: A higher-ranked placement remains unresolved
- **WHEN** bounded placement work stops while a potentially higher-ranked candidate remains unresolved
- **THEN** the result SHALL be `best-known`, not `proven-optimal`

#### Scenario: Placement search completes
- **WHEN** every placement is ranked or soundly excluded under the unchanged work budget
- **THEN** the evidence MAY support `proven-optimal`

### Requirement: Physical door modification candidates
An existing portal MAY become permanently inaccessible or dependency-gated. A new door SHALL be placed on an authoritative validated physical passage. Dependencies SHALL reference configured objectives.

#### Scenario: A new door is placed
- **WHEN** a candidate adds an inaccessible or dependency-gated door
- **THEN** its physical opening, clearance, wall interaction, and portal connection SHALL pass authoritative validation

#### Scenario: An existing portal is modified
- **WHEN** a candidate changes an existing portal
- **THEN** it SHALL preserve the baseline geometry and SHALL not weaken existing access requirements or objective-completion monotonicity

### Requirement: Two-state modification verification
Each modification analysis SHALL preserve its immutable baseline and independently reconstruct, validate, and verify both states using the same progression configuration.

#### Scenario: Both states are assessed
- **WHEN** a physical modification candidate is evaluated
- **THEN** the result SHALL report each state's physical-validation and verification outcome and affected-passage route timing

### Requirement: Modification metric evidence
Raw and normalized snapshots for all five difficulty metrics SHALL require complete, provenance-matched full-progression evidence for that state. Deltas SHALL be `modified − baseline` and require both snapshots.

#### Scenario: A state lacks complete evidence
- **WHEN** a state is invalid, unsolvable, incomplete, or lacks matching provenance
- **THEN** its metric snapshot and any unavailable delta SHALL include a reason without substituting a caller-supplied route or region-count estimate

#### Scenario: Both states have complete evidence
- **WHEN** both states have complete provenance-matched full-progression evidence
- **THEN** the result SHALL include both raw and normalized metric snapshots and per-metric deltas

### Requirement: Modification candidates are informational overlays
Candidate modifications SHALL be presented as informational overlays and SHALL NOT automatically alter the baseline design.

#### Scenario: A candidate overlay is displayed
- **WHEN** a wall or door candidate modification is shown
- **THEN** the published baseline geometry SHALL remain unchanged

### Requirement: Optimization caching
Reusable topology, geometry, connectivity, progression, difficulty, and structural-complexity results SHALL be cached only when all relevant parameters and algorithm versions match. Structural-complexity cache compatibility SHALL bind authoritative navigation evidence, semantic region boundaries, passage width, and the structural-analysis and physical-generation algorithm versions.

#### Scenario: Candidate inputs change
- **WHEN** geometry, logical state, parameters, or algorithm version changes
- **THEN** stale cached results SHALL not be reused

### Requirement: Candidate status and budget exhaustion
The application SHALL report screened, scope/provenance-verified, and selected candidate counts. Candidate status SHALL distinguish active evaluation, screened candidates, scope/provenance verification, selection, no qualifying candidate, budget exhaustion, failure, incomplete work, and cancellation; candidate rejection SHALL NOT be reported as completed optimization.

#### Scenario: A valid candidate remains at cancellation
- **WHEN** optimization is cancelled after at least one fully eligible candidate completed
- **THEN** the application SHALL preserve the last completed design and SHALL not claim an incomplete optimization was complete

#### Scenario: Candidates are rejected without completing optimization
- **WHEN** every screened candidate fails physical validation, progression verification, or required evidence checks
- **THEN** the application SHALL report no qualifying candidate and SHALL keep selected count at zero

#### Scenario: Candidate budget is exhausted
- **WHEN** construction or verification reaches a resource limit before the configured search finishes
- **THEN** the application SHALL report exhaustion separately from candidate failure and no-qualifying-candidate completion

### Requirement: Effort candidate budgets
Fast SHALL target 10 candidates, Balanced SHALL target 50, and Thorough SHALL target 200 initially.

#### Scenario: Benchmarking identifies excessive cost
- **WHEN** a supported budget cannot complete within available technical resources
- **THEN** the search SHALL report an explicit incomplete or resource-limited outcome without silently reducing the configured budget

### Requirement: Candidate selection and metadata
Only fully verified candidates SHALL be selected, and selected metadata SHALL identify the candidate and algorithm configuration.

#### Scenario: Eligible candidate is available
- **WHEN** a valid completed candidate exists and optimization ends early
- **THEN** the application SHALL return that candidate without claiming a global optimum

#### Scenario: No eligible candidate exists
- **WHEN** the budget ends without a fully eligible candidate
- **THEN** the application SHALL report failure or incomplete status distinctly from candidate verification failure

### Requirement: Full-progression ranking eligibility
Only a candidate with a conclusive `Solvable` result at `full-progression` scope and matching candidate and configuration provenance SHALL be eligible for solvable-maze ranking.

#### Scenario: Navigation-only candidate is evaluated
- **WHEN** a candidate has only `navigation-reachability` verification
- **THEN** it SHALL NOT be labeled fully verified or enter solvable-maze ranking

#### Scenario: Full progression is unsolvable
- **WHEN** exhaustive full-progression verification establishes `Unsolvable`
- **THEN** the verification SHALL remain conclusive but the candidate SHALL NOT enter solvable-maze ranking

#### Scenario: Verification or provenance is incomplete
- **WHEN** verification is incomplete or its provenance does not match the candidate and configuration
- **THEN** the candidate SHALL NOT be treated as fully verified or ranked

### Requirement: Candidate anchor failures are isolated
Anchor-resolution failures SHALL reject only the affected candidate, provide a structured reason, and allow the configured search to continue.

#### Scenario: One candidate has an unresolved anchor
- **WHEN** a candidate's configured anchor cannot be resolved against validated navigation
- **THEN** the candidate SHALL be rejected with its anchor ID and failure stage, while other eligible candidates continue

### Requirement: No qualifying candidate is explicit
If no candidate qualifies, the result SHALL report that outcome without relaxing progression or substituting navigation-only verification.

#### Scenario: Every candidate is rejected
- **WHEN** all candidates fail configuration-bound validation, anchor resolution, physical validation, or full-progression eligibility
- **THEN** optimization SHALL return an explicit no-qualifying-candidate outcome and SHALL NOT publish a navigation-only candidate

### Requirement: Incremental bounded candidate evaluation
Candidate results SHALL advance through evaluation as soon as each preceding stage completes, using bounded in-flight work without a batch-wide construction barrier.

#### Scenario: Construction finishes while another candidate is building
- **WHEN** one candidate completes construction before the remaining candidates
- **THEN** its physical validation SHALL begin without waiting for all construction work to finish

#### Scenario: Worker completion order differs
- **WHEN** workers complete candidates in different orders for identical inputs
- **THEN** the evaluated candidate set and selected result SHALL remain deterministic

### Requirement: Deterministic optimization stopping
Preference optimization SHALL evaluate its configured budget and SHALL NOT stop merely because the first eligible candidate finishes; early termination is permitted only for cancellation, resource limits, or a deterministic proven-optimality condition.

#### Scenario: Generate Once terminates
- **WHEN** Generate Once is selected
- **THEN** exactly one candidate SHALL be evaluated and the result SHALL not be described as preference optimization

#### Scenario: Optimization is cancelled or resource-limited
- **WHEN** optimization stops before its configured budget without proving optimality
- **THEN** the search outcome SHALL be `incomplete`, any retained candidate SHALL be identified as the best fully verified candidate evaluated so far, and global optimality SHALL NOT be claimed

#### Scenario: Optimization completes its configured budget
- **WHEN** every candidate in the configured budget receives a conclusive evaluation
- **THEN** the search outcome SHALL distinguish completed ranking from no eligible candidate or candidate verification failure

### Requirement: Difficulty metric route evidence
Difficulty metrics SHALL consume a complete progression-state graph derived from validated physical navigation, with physical locations, permanent objective flags, distinct physical passage IDs, derived logical `corridorGroupId` values, and legal movement or objective-action transitions. Corridor groups SHALL represent maximal contiguous nonbranching chains and SHALL end at entrances, exits, objectives, doors, junctions, and other semantic anchors.

#### Scenario: Objective action is traversed
- **WHEN** a legal explicit objective action appears in a completion path
- **THEN** it SHALL change only its permanent objective flag and SHALL contribute zero physical distance

#### Scenario: Route evidence is incomplete
- **WHEN** the progression-state graph is incomplete, disconnected from a required completion, or resource-limited
- **THEN** the metric result SHALL be explicitly incomplete or unreachable and SHALL NOT substitute partial metrics

### Requirement: Exact shortest route evidence and canonical route
The shortest route SHALL minimize exact sums of canonical movement-edge values over all legal objective orders; the 1e-7 m tolerance SHALL validate evidence only and SHALL NOT add longer routes to the shortest set.

#### Scenario: Passage belongs to a shortest completion
- **WHEN** a movement transition appears in at least one exact shortest legal completion across all orders
- **THEN** its passage ID SHALL be included in `P_short`, the union across all shortest completions

#### Scenario: Canonical route passage set is distinct from shortest-route union
- **WHEN** an exact shortest completion includes a passage that is absent from the selected canonical route
- **THEN** that passage SHALL remain in `P_short` and SHALL NOT be included in `P*`

#### Scenario: Canonical route is selected
- **WHEN** exact shortest completions tie
- **THEN** selection SHALL minimize repeated-passage distance, then optional actions outside the mandatory closure, then ordinal lexicographic namespaced transition keys

#### Scenario: Objective actions have zero distance
- **WHEN** shortest paths include zero-distance objective actions
- **THEN** actions SHALL remain in path identity and state changes while contributing no movement length

#### Scenario: Shortest-transition graph is acyclic
- **WHEN** movement transitions have positive length and zero-distance objective actions only add permanent flags
- **THEN** the exact shortest-transition graph SHALL be acyclic and SHALL be processed in deterministic topological order

#### Scenario: Canonical search reaches its resource limit
- **WHEN** exact augmented-state dynamic programming cannot finish within its deterministic resource budget
- **THEN** the metric result SHALL be `incomplete` and SHALL contain no approximate canonical route or metric tuple

### Requirement: Minimum completion distance
The raw minimum completion distance SHALL be the least sum of physical movement lengths over legal completions; objective actions SHALL contribute zero meters.

#### Scenario: Required progression is completed
- **WHEN** at least one legal completion path is conclusively available
- **THEN** the raw distance SHALL equal the shortest physical movement sum

### Requirement: Decision complexity
Decision complexity SHALL sum `log2(max(1,k))` over each physical visit on the canonical route, where k is the number of distinct currently traversable passages other than the arrival passage; the entrance has no arrival passage.

#### Scenario: Route visits a junction more than once
- **WHEN** the canonical route returns to the same physical junction
- **THEN** each visit SHALL be counted independently and immediate reversal and objective actions SHALL not count as choices

### Requirement: Required backtracking
For each exact shortest route p, repeated-corridor distance SHALL be the total length of each logical corridor group multiplied by `max(0,uses_p(group)-1)`; a corridor use SHALL span a maximal traversal along that group, including any degree-two physical subdivisions. Raw B SHALL be the minimum over exact shortest routes.

#### Scenario: Tied shortest routes repeat different passages
- **WHEN** exact shortest completions have different repeated-passage distances
- **THEN** B SHALL use the minimum repeated-passage distance

### Requirement: Progression-state-aware misleading branches
Misleading opportunities SHALL be derived separately from each reachable canonical-route flag state using only passages traversable in that state; passage sets from different states SHALL NOT be combined.

#### Scenario: A gate is unavailable in the current state
- **WHEN** a passage requires an objective flag not set in the evaluated route state
- **THEN** that passage SHALL be absent from that state's branch graph

#### Scenario: An off-canonical passage connects route locations
- **WHEN** an off-canonical component attaches to multiple canonical-route locations
- **THEN** those locations SHALL remain attachment ports and the component SHALL be counted at most once

### Requirement: Misleading branch calculation
For each exact route flag state q, let A(q) be its traversable physical passage IDs and let P* be the passage IDs on the canonical route. Form U(q) by removing P* from A(q); build components per state and retain canonical locations as nonjoining attachment ports. P_short passages SHALL remain in U(q), but an L leaf SHALL be excluded when its incident passage is in P_short and a Q component SHALL be excluded when any of its passages is in P_short.

#### Scenario: Optional objective branch is evaluated
- **WHEN** an off-canonical component contains a configured optional-objective location
- **THEN** that objective location SHALL be excluded from L and the component SHALL be exempt from Q, while other eligible non-objective leaves in the component MAY count toward L

#### Scenario: L and Q use distinct deduplication keys
- **WHEN** the same leaf pair occurs in multiple route-state snapshots and another passage changes the component signature
- **THEN** L SHALL count the `(locationId, incidentPassageId)` pair once, while Q SHALL use its independent component signature

#### Scenario: A tied shortest alternative is not canonical
- **WHEN** a passage belongs to P_short but not P*
- **THEN** it SHALL remain in U(q) during component construction, but its component SHALL contribute nothing to Q

### Requirement: L and Q branch counts
L SHALL count noncanonical degree-one locations excluding configured objective locations and leaves incident to P_short passages. Q SHALL count a loop or multiply attached component only if it contains no configured objective location, no noncanonical leaf, and no P_short passage. Components with leaves contribute eligible leaves to L and nothing to Q. Components containing objectives contribute no Q, but their other eligible leaves MAY contribute to L. M SHALL equal L+Q.

#### Scenario: An eligible leaf and an eligible loop component are counted
- **WHEN** an off-canonical graph contains one eligible nonobjective leaf component and one distinct loop component with multiple canonical attachments, neither containing `P_short`
- **THEN** L SHALL count one, Q SHALL count one, and M SHALL equal two

### Requirement: Independent L and Q deduplication
Across progression-state snapshots, L SHALL deduplicate by unique `(locationId, incidentPassageId)` pairs. Q SHALL deduplicate independently by ordinal-sorted `(offCanonicalPassageIds, canonicalAttachmentLocationIds)` component signatures.

#### Scenario: A newly opened passage changes a leaf component
- **WHEN** an eligible nonobjective leaf remains incident to the same passage before and after an objective action while another newly opened passage changes its component signature
- **THEN** L SHALL count the leaf pair once, independently of Q component deduplication

#### Scenario: A component contains leaves and a loop or multiple attachments
- **WHEN** an off-canonical component contains at least one noncanonical leaf and also contains a loop or multiple route attachments
- **THEN** eligible leaves SHALL contribute to L and that component SHALL contribute nothing to Q

#### Scenario: A component contains an objective and other leaves
- **WHEN** an off-canonical component contains a configured objective location and one or more non-objective leaves
- **THEN** the objective location SHALL not count as a leaf, the other eligible leaves MAY count in L, and the component SHALL not count in Q

#### Scenario: An excursion would require an objective action
- **WHEN** a branch becomes traversable only by changing objective flags during its excursion
- **THEN** it SHALL be evaluated in a separate reachable route-state snapshot and SHALL NOT be joined to incompatible passage sets

### Requirement: Progression complexity
Progression complexity SHALL be `P=O+A+G+R`. O is the size of the intersection of completed objective IDs across every valid completion state; G counts distinct dependency-gated passage IDs on the canonical route; R counts repeated logical corridor-group traversals after first use.

#### Scenario: Gated passage is repeated
- **WHEN** the canonical route traverses a dependency-gated passage more than once
- **THEN** G SHALL count its passage ID once and R SHALL count traversals after the first

#### Scenario: Either optional objective opens a valid exit route
- **WHEN** optional X and Y each open a different valid route to the exit and each route needs only its own objective
- **THEN** X and Y SHALL not both enter O, the canonical route SHALL count its traversed gated passage once in G, and the fixture SHALL report `O/A/G/R=0/0/1/0` and `P=1`

### Requirement: Mandatory prerequisite arc accounting
A SHALL count objective-to-objective arcs whose dependent objective is in O, declared objective-to-exit arcs, and objective-to-passage arcs whose prerequisite is in O. Exclude arcs belonging only to unrelated optional objectives or gates. Deduplicate repeated typed arcs across states or directions; duplicate dependency declarations in one configuration remain invalid.

#### Scenario: Duplicate dependency declarations occur
- **WHEN** the same typed prerequisite arc appears across multiple states or directions
- **THEN** A SHALL count the arc once, while duplicate dependency entries in one configuration SHALL remain invalid

### Requirement: Fixed difficulty normalization
Each nonnegative raw metric x SHALL use `N(x;S)=x/(x+S)` with fixed scales D=100 m, C=16 bits, B=40 m, M=16 branches, and P=16 units; raw values SHALL remain available.

#### Scenario: Metric equals its reference scale
- **WHEN** a raw metric equals its fixed scale S
- **THEN** its normalized value SHALL be 0.5 independent of the current candidate set

#### Scenario: Metric is degenerate or large
- **WHEN** a metric is zero or exceeds its reference scale
- **THEN** normalization SHALL be deterministic, monotone, unclamped, and SHALL preserve the raw value

### Requirement: Production metric evidence provenance
Before production integration, the metric adapter SHALL derive progression-state evidence from an authoritative validated-navigation artifact and bind it to matching candidate, configuration, and complete progression provenance. A caller-supplied graph or boolean alone SHALL NOT establish physical validity or full-progression verification.

#### Scenario: Unvalidated metric evidence reaches the production adapter
- **WHEN** metric evidence lacks a matching validated-navigation artifact or candidate/configuration/progression provenance
- **THEN** the adapter SHALL reject it and SHALL NOT publish metrics as production-verified results

#### Scenario: Corridor groups are supplied to production
- **WHEN** the production adapter assigns `corridorGroupId`
- **THEN** it SHALL derive and validate contiguous, nonbranching groups with semantic boundaries at entrances, exits, objectives, doors, junctions, and other anchors from authoritative physical navigation; it SHALL NOT trust arbitrary caller-supplied grouping

#### Scenario: Pure metric analysis receives corridor-group IDs
- **WHEN** the pure analyzer receives group IDs that are internally consistent for each physical passage
- **THEN** that consistency check SHALL NOT be treated as proof of group contiguity, nonbranching topology, semantic boundaries, or physical-navigation provenance; production publication SHALL require those properties to be validated by the adapter

### Requirement: Weighted score defaults and normalization
The weighted difficulty score SHALL default to 20 percent distance, 25 percent decisions, 20 percent backtracking, 25 percent misleading branches, and 10 percent progression, with normalized weights totaling 100 percent.

#### Scenario: Difficulty weights are configured
- **WHEN** weights are edited
- **THEN** the application SHALL normalize them to 100 percent or reject invalid total behavior and SHALL retain raw metric contributions

### Requirement: Candidate rendering
Candidate evaluation SHALL operate on data structures and SHALL not fully render every candidate.

#### Scenario: Selected candidate finishes evaluation
- **WHEN** only the selected candidate is ready for final presentation
- **THEN** the application SHALL perform full rendering for that candidate

### Requirement: Solid geometry participates in identity and modification states
Candidate identity and geometry-compatible caches SHALL account for authoritative solid-region geometry and its algorithm version. Wall-removal states SHALL preserve solid-region identity and geometry; visual or navigation metadata alone SHALL NOT stand in for physical solids.

#### Scenario: Solid geometry changes
- **WHEN** otherwise identical candidate inputs produce different solid-region geometry
- **THEN** the candidate identities and incompatible cache keys SHALL differ

#### Scenario: A designated wall is removed
- **WHEN** a candidate's designated wall is removed
- **THEN** only wall geometry and dependent wall-state evidence SHALL change; solid-region geometry SHALL remain identical

### Requirement: Semantic placement eligibility precedes ranking
Candidate semantic-placement requirements SHALL be hard eligibility gates before weighted ranking. Placement preferences SHALL select deterministically only among semantically eligible placements. A candidate with an ineligible objective or portal SHALL NOT be rescued by its weighted difficulty score. The existing five metrics, formulas, normalization, structural definitions, and candidate budgets SHALL remain unchanged.

#### Scenario: An ordinary portal is absent from the final canonical route
- **WHEN** an ordinary portal does not occupy a passage traversed by the candidate's final canonical shortest legal completion route
- **THEN** the candidate SHALL be rejected before difficulty ranking

#### Scenario: A toggle candidate is ranked
- **WHEN** a wall-toggle candidate is considered for selection
- **THEN** ordinary-portal route eligibility and all five difficulty metrics SHALL use the verified solvable counterpart and its matching evidence

#### Scenario: A preferred placement is unavailable
- **WHEN** a soft placement preference cannot be satisfied but a semantically eligible placement remains
- **THEN** the planner MAY select the eligible fallback deterministically without changing ranking metrics

### Requirement: Full-candidate and secret-free evidence remain distinct
Solvable-candidate ranking SHALL require provenance-matched full-candidate route and five-metric evidence with secrets available, plus a required-progression witness with all secrets unavailable when secrets are configured. A secret-free witness SHALL NOT supply full-candidate distance or difficulty. Bind each claim to its availability policy; do not increase existing candidate, verifier, or worker budgets.

#### Scenario: A candidate contains secret portals
- **WHEN** a candidate with secret portals is considered for ranking
- **THEN** the full-candidate evidence SHALL establish canonical shortest-route and difficulty results with secrets available, and separate or safely reusable evidence SHALL establish completion with all secrets unavailable

#### Scenario: Required evidence is incomplete
- **WHEN** either required evidence policy lacks a valid, provenance-matched result
- **THEN** the candidate SHALL remain ineligible for solvable-candidate ranking and the incomplete policy SHALL be reported explicitly
