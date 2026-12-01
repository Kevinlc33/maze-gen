# Maze Geometry Architecture and Physical Construction Contract

## 1. Purpose and scope

This document establishes the architectural principles, physical construction requirements, verification invariants and acceptance criteria governing maze geometry in Labyrinth Software.

It originates from a foundational defect discovered during live testing of the initial orthogonal generator: the generated designs resembled interconnected rectangular rooms with narrow doorways rather than conventional mazes composed of continuous corridors, turns, junctions and dead ends.

The requirements in this document apply to orthogonal geometry and establish architectural principles that should remain applicable to future circular, mixed and multi-level geometry.

### Relationship to OpenSpec

This document records architectural intent, product decisions, physical invariants and their rationale.

OpenSpec remains the normative implementation and acceptance specification. Approved requirements in this document must be reconciled into the applicable OpenSpec artifacts before implementation.

Do not maintain contradictory requirements across this document, OpenSpec, implementation or tests. If a conflict is discovered, resolve it explicitly rather than selecting whichever interpretation is easiest to implement.

The implementation techniques described here are recommendations unless explicitly identified as requirements. Alternative techniques are acceptable when they demonstrably satisfy the same product and verification contracts.

## 2. Product vision

Labyrinth Software is a physically dimensioned maze and labyrinth design application, not merely a decorative maze-image generator.

The application must combine:

- Recognizable, conventional maze geometry.
- Real-world construction dimensions.
- Configurable physical wall thickness.
- Configurable corridor clearance.
- Genuine chambers.
- Branching, unicursal and hybrid topology.
- Progression objectives and dependencies.
- Restricted and secret doors.
- Designated-wall mechanics.
- Deterministic generation.
- Independent physical navigation reconstruction.
- Formal solvability verification.
- Quantitative difficulty analysis.
- Configurable candidate optimization.
- Authoritative visualization and export.

A generated design must be both visually recognizable as the requested maze type and physically consistent with its declared configuration.

Neither visual plausibility nor graph-theoretic solvability alone is sufficient.

## 3. External behavioral references

The following resources provide useful behavioral and visual references:

- https://www.mazegenerator.net/
- https://www.mazegenerator.net/Help.aspx
- https://www.mazegenerator.net/Examples.aspx
- https://www.mazegenerator.net/CommercialUse.aspx

In particular, the conventional rectangular maze examples demonstrate the intended visual characteristics of ordinary orthogonal maze generation.

Relevant reference characteristics include:

- Cell-based structural resolution.
- Continuous corridors.
- Recognizable turns, junctions and dead ends.
- Intentional perimeter openings.
- Chamber integration.
- Different cell arrangements for different geometry types.
- Generation characteristics that influence maze structure.
- Scalable geometric output.

These resources are behavioral and visual references, not normative implementation specifications.

Do not copy proprietary implementation code, generated maze assets or licensed content. Do not infer undocumented internal algorithms or claim compatibility with their generation behavior.

Labyrinth Software must independently implement its own generation, physical construction, verification and optimization algorithms.

## 4. Identified architectural defect

The original orthogonal construction implementation exhibits the following problems:

- Traversable topology edges retain partial cell-divider walls with narrow openings.
- Ordinary cells consequently resemble rooms connected by doorways.
- Uniform corridor width controls openings rather than corridor interiors.
- The original 16-node default produces insufficient structural resolution.
- Production construction omits explicit perimeter walls.
- Navigation reconstruction can implicitly treat design bounds as physical barriers.
- Chambers are represented primarily as polygons within existing cells rather than genuine constructed rooms.
- Navigation, anchor placement and wall modification analysis depend on existing rectangular cell-boundary assumptions.
- Existing construction tests establish opening clearance but do not establish continuous corridor geometry.

These are physical construction and architectural defects, not primarily rendering defects.

Increasing topology density, changing SVG styling or visually concealing divider walls cannot independently resolve them.

## 5. Architectural separation of concerns

The following representations must remain conceptually distinct.

### 5.1 Configuration

The authored design requirements, including physical dimensions, topology mode, geometry mode, corridor width, wall thickness, chambers, progression and optimization preferences.

Configuration expresses intent. It is not proof that a feasible design exists.

Coordinates and physical calculations use canonical metric values. Display units are presentation state and may be millimeters, centimeters, meters, kilometers, inches, feet, yards or miles. Unit changes convert lengths and areas consistently without changing canonical geometry, candidate physical identity or deterministic generation.

Do not impose a product-level maximum design dimension. Require positive finite dimensions and establish physical feasibility through the allocator. Bounded computation, memory, wall-count and verification safeguards remain technical resource limits and must yield explicit resource-exhaustion outcomes rather than relaxed geometry or false infeasibility.

### 5.2 Logical topology

The intended structural connectivity of the maze.

Logical topology defines cells or equivalent structural elements and their intended adjacency relationships.

Logical cells are not inherently:

- Physical rooms.
- Independently enclosed regions.
- Navigation decisions.
- Physical corridor groups.
- Progression objectives.

### 5.3 Geometric allocation

The physical footprints, shared interfaces, chamber reservations and construction modules used to realize logical topology.

Geometric allocation translates structural intent into physically meaningful space.

### 5.4 Physical geometry

The actual walls, obstacles, chamber boundaries, portals and perimeter openings.

Physical geometry is the authoritative representation of the constructed design, including independently identified solid regions in addition to removable walls.

Wall thickness and physical extents are part of the geometry, not merely presentation attributes.
Solid regions represent actual non-traversable physical volume, not viewport fills or navigation-only exclusions. They remain present when an adjacent or overlapping designated wall is removed.

### 5.5 Physical free space

The geometric space remaining after physical obstacles are excluded.

Free space is not automatically traversable under the configured clearance requirements.

### 5.6 Clearance-valid movement space

The subset of physical space through which movement is permitted under the application's documented clearance model.

The clearance model must be applied consistently to corridors, turns, junctions, portals, chamber entrances and perimeter openings.

A point-sized mathematical path through a narrow gap does not establish valid physical traversal.

### 5.7 Authoritative physical navigation

The independently reconstructed representation of physical connectivity and valid movement evidence.

It must be derived from actual geometry and the clearance model, not by assuming intended topology is physically realizable.

Intended topology may be used to compare expected and reconstructed connectivity, but must not be treated as proof of physical connectivity.

### 5.8 Progression-state navigation

The legal movement and objective-action state space derived from authoritative physical navigation and explicitly configured progression.

It determines which physical passages and actions are legally available under particular progression states.

### 5.9 Semantic navigation

Meaningful locations, corridor groups and structural relationships used for difficulty and structural analysis.

Semantic contraction may remove artificial subdivisions but must preserve relevant physical distances, connectivity, progression boundaries and passage identities.

### 5.10 Presentation

The viewport, overlays, exports and user-facing descriptions derived from authoritative geometry and evidence.

Presentation must not fabricate physical geometry, navigation connections or verification results.

### 5.11 Dependency direction

The conceptual dependency direction is:

```text
Authored configuration
        |
        v
Feasible geometric allocation and chamber reservation
        |
        v
Logical topology
        |
        v
Physical construction
        |
        v
Independent physical navigation reconstruction
        |
        v
Topology-to-physical correspondence validation
        |
        v
Progression verification
        |
        v
Physical route and difficulty evidence
        |
        v
Candidate evaluation and selection
        |
        v
Publication, visualization and export
```

Implementations may use deterministic iteration between allocation, topology and construction when necessary.

However, downstream verification must not circularly depend on accepting unverified upstream assumptions.

## 6. Conventional maze construction

### 6.1 Required geometric characteristics

Ordinary orthogonal maze geometry must consist of recognizable continuous corridors, including:

- Straight corridor runs.
- Ninety-degree turns.
- T-junctions.
- Four-way junctions where permitted.
- Dead ends.
- Parallel corridors separated by physical walls.
- Intentional loops where permitted by topology mode.
- Genuine chambers distinct from ordinary corridor space.

Ordinary traversal must not repeatedly pass through narrow artificial doorways between oversized cells.

### 6.2 Preferred construction technique

Investigate conventional cell-boundary construction before introducing a more complicated corridor-carving or polygon-union architecture.

For adjacent ordinary cells:

- Blocked adjacency retains the required physical separating wall.
- Traversable adjacency omits the shared divider across the full usable corridor interface.
- Connected cells form continuous traversable floor space.
- Unnecessary wall stubs must not create artificial bottlenecks.
- Wall intersections must remain physically valid.
- Diagonal shortcuts must not arise at corners or wall endpoints.

This technique is a preferred implementation direction, not an independent acceptance criterion.

Full-divider omission alone does not guarantee correct physical geometry. The resulting layout must satisfy every applicable width, clearance, enclosure, connectivity and construction requirement.

If conventional cell-boundary construction cannot satisfy the complete contract, document the concrete limitation and adopt a justified alternative.

### 6.3 Wall representation

Physical wall geometry must preserve:

- Configured thickness.
- Physical extents.
- Stable identity.
- Valid intersections.
- Intentional openings.
- Construction compatibility.
- Independently removable wall units where required.

Wall representation may use individual segments, consolidated segments or other appropriate geometric structures.

Consolidation must not erase semantic identities needed for portals, designated walls, modification analysis or persistence.

Rendering and physical validation must interpret wall extents consistently.

SVG stroke caps, joins and centerlines must not cause displayed walls to differ materially from authoritative physical obstacles.

### 6.4 Topology-mode preservation

Retain the approved semantics of the existing topology modes.

Branching maze generation may contain dead ends, junctions and loops as permitted by its contract.

Unicursal labyrinth generation must preserve its approved single-route structural characteristics.

Hybrid generation must preserve its approved relationships between branching and unicursal regions.

Do not impose a universal perfect-maze requirement.

A perfect maze is conventionally connected and acyclic, but that property is not appropriate for every supported topology mode or progression design.

## 7. Corridor width and physical clearance

### 7.1 Width definition

Corridor width is the actual clear distance between opposing physical wall surfaces.

It is not:

- Wall centerline separation.
- Cell pitch.
- A nominal topology-edge width.
- The width of a doorway between otherwise oversized cells.
- A visual measurement inferred from SVG scaling.

Physical clearance must be evaluated using actual obstacle extents.

### 7.2 Uniform corridor width

When uniform corridor width is configured:

- Ordinary straight corridor interiors must maintain the configured clear width.
- Connected ordinary cells must not introduce periodic constrictions.
- Width must remain consistent across horizontal and vertical ordinary corridors.
- Local geometric expansions at turns, junctions and chamber transitions are permitted where necessary.
- Intentional portal structures may introduce local geometry consistent with their approved semantics.
- Exceptions must not violate minimum physical clearance.

Do not classify arbitrary oversized cells as junctions or transitions to bypass the uniform-width requirement.

Define ordinary corridor interiors and transition zones sufficiently precisely to permit independent measurement.

### 7.3 Nonuniform corridor width

When uniform corridor width is disabled:

- Select corridor dimensions deterministically.
- Preserve the configured minimum clear width.
- Prefer consistent ordinary corridor widths.
- Permit variation where justified by geometric allocation, construction increments, chamber integration or other physical requirements.
- Avoid oversized ordinary rooms connected by narrow openings.
- Document the selection policy and deterministic tie-breaking.

The absence of a uniform-width requirement does not authorize arbitrary or visually incoherent corridor dimensions.

### 7.4 Clearance through turns and junctions

Straight-segment width alone is insufficient to establish physical traversability.

Validate the configured clearance through:

- Turns.
- Junctions.
- Narrow transitions.
- Door openings.
- Chamber entrances.
- Perimeter openings.

Document the movement-clearance model used to establish these properties, including the interpretation of corner geometry.

Do not silently switch between incompatible clearance models across construction, navigation and verification.

### 7.5 Construction increments

Preserve configured construction increments.

Explicitly distinguish between:

- Physical wall-face coordinates.
- Wall centerline coordinates.
- Wall thickness.
- Corridor clear width.
- Opening dimensions.
- Chamber dimensions.
- Construction-module dimensions.

Half-thickness centerline offsets may be necessary to represent physical surfaces that lie on valid construction increments.

Do not reject physically quantized construction merely because an internal centerline representation requires an offset, unless the approved configuration explicitly requires centerline quantization.

Do not silently round dimensions in ways that violate bounds, clearance, wall thickness or chamber requirements.

### 7.6 Numerical precision

Use documented, consistent numerical tolerances for geometric comparisons.

Tolerance must accommodate numerical representation error, not authorize materially invalid geometry.

Do not use tolerances to:

- Accept insufficient physical clearance.
- Conceal perimeter breaches.
- Merge distinct physical passages.
- Accept overlapping obstacles.
- Treat different route lengths as equivalent for ranking when the approved metric contract requires exact ordering.

## 8. Physical perimeter and design bounds

### 8.1 Explicit enclosure

Generate explicit physical perimeter walls by default.

This supersedes the previous product behavior in which the rectangular design bounds were not automatically represented by physical walls.

The design rectangle remains a geometric constraint. It must not independently function as an invisible obstacle.

### 8.2 Intentional openings

The physical perimeter must contain intentional entrance and exit openings.

Each opening must:

- Correspond to its configured entrance or exit.
- Provide required physical clearance.
- Connect to valid interior movement space.
- Preserve adjacent wall integrity.
- Have stable geometric and semantic identity.

### 8.3 Boundary validation

Independent physical validation must detect:

- Missing perimeter walls.
- Unintended perimeter openings.
- Invalid wall intersections.
- Accidental gaps.
- Unintended exterior access.
- Invalid entrance or exit placement.

Intentional exterior access through entrance and exit openings must not create a legal exterior bypass connecting those openings.

The navigation domain must distinguish entering or leaving the maze from navigating through its interior.

Do not conceal missing perimeter geometry by treating the navigation-domain boundary as proof of physical enclosure.

### 8.4 Bounds compliance

Physical wall extents must remain within the configured design bounds.

The viewport must render actual perimeter geometry rather than fabricate an enclosing border.

If the occupied maze footprint differs from the configured maximum design bounds, the distinction must be represented truthfully.

### 8.5 Configurable endpoint placement

Entrance and exit preferences are independent. Each preference selects north, south, east, west, or random, and start, middle, end, or random. The default entrance is south/middle and the default exit is north/middle. Start/middle/end refer to left/middle/right on north/south walls and top/middle/bottom on east/west walls.

Resolve each preference to the nearest feasible perimeter corridor interface. Use the submitted seed for deterministic randomized wall and position selection and tie-breaking. Reject conflicting explicit placements. Randomized choices must resolve to distinct, nonoverlapping openings and distinct ordinary-corridor terminal nodes, including when both endpoints share a wall. Endpoints must never be assigned to chambers.

Resolved endpoint walls, positions, terminal nodes, and authored preferences are part of the design's reproducibility contract. Do not assume a fixed entrance side, exit side, corner cell, or separation between endpoints.

## 9. Topology resolution and physical sizing

### 9.1 Distinct quantities

Keep the following quantities separate:

- Configured design dimensions.
- Actual occupied footprint.
- Requested minimum topology-node target.
- Geometric grid capacity.
- Chamber-reserved grid positions.
- Achieved logical topology-node count.
- Achieved semantic navigation complexity.
- Actual corridor widths.
- Weighted difficulty.

Topology-node count is a measure of structural resolution. It is not a difficulty score or a guarantee of achieved branching complexity.

### 9.2 Provisional default

Raise the provisional default minimum topology target from 16 to 100 nodes.

The new default is contingent on proving that the complete default configuration remains feasible, including enabled chambers and physical construction requirements.

Do not silently alter unrelated defaults to make the target feasible.

If 100 nodes cannot be achieved under the complete default configuration, identify the conflicting constraints and present a justified replacement proposal.

### 9.3 Conventional enclosed-grid sizing

For an idealized rectangular grid with:

- n ordinary cells along an axis;
- clear cell width c;
- uniform wall thickness t;
- explicit perimeter walls;

the occupied length along that axis is:

```text
L = n(c + t) + t
```

The corresponding geometric capacity is:

```text
n_max = floor((L_available - t) / (c + t))
```

These formulas assume a regular grid with uniform cell dimensions and wall thickness.

They are preliminary geometric capacity calculations, not complete feasibility proofs.

Examples:

- A 40 m square with 2 m clear lanes and 1 m walls can geometrically accommodate a 13×13 grid.
- A 20×20 grid with 1 m clear lanes and 1 m walls requires 41×41 m.

Actual feasibility must additionally account for chamber reservations, construction increments, topology constraints, openings and resource limits.

### 9.4 Chamber reservations and target accounting

Distinguish raw grid positions from active logical topology nodes.

Reserve each chamber as a compact, nonoverlapping local footprint before generating topology. A chamber footprint may cover multiple construction modules, but must not enlarge an entire row or column to accommodate one room.

Prefer near-square chamber interiors and reject a chamber whose longer interior dimension exceeds twice its shorter dimension. Preserve its configured usable floor area and construction-increment requirements; report infeasibility instead of silently changing either.

Contract each reserved chamber footprint to one logical chamber node. Its construction modules do not count as extra active topology nodes, and entrance and exit cells cannot be assigned as chambers.

Evaluate the requested minimum against the active logical topology after reservation and contraction.

Do not satisfy a structural-resolution target by introducing artificial subdivisions within a chamber.

Document the precise counting convention and ensure it is consistent across configuration, sizing, generation, candidate metadata and user-facing readouts.

### 9.5 Deterministic sizing policy

Select a physically feasible layout meeting or exceeding the requested minimum topology target.
The target is a lower bound, not a reason to stop while a substantial portion of the configured design area remains unused.
Choose active topology density and corridor dimensions together so ordinary corridors remain maze-like and the occupied footprint uses the configured width and depth meaningfully. Prioritize feasible utilization on both axes, then apply deterministic physical-aspect, node-count, row/column and reservation tie-breaking while preserving the requested minimum topology target.
When uniform corridor width is explicitly configured, preserve it exactly and report infeasibility if it cannot fit.
When uniform width is disabled, construct genuine deterministic physical width variation that respects minimum clearance and construction increments. Select widths and active topology density to balance corridor scale, topology resolution and spatial utilization. Do not satisfy nonuniform mode by applying one global width to both axes.

The sizing policy must account for:

- Perimeter thickness.
- Corridor interior dimensions.
- Chamber reservations.
- Construction increments.
- Entrance and exit placement.
- Topology-mode requirements.
- Available physical dimensions.
- Technical resource limits.

Do not use a candidate-independent chamber-fit assumption as proof that every candidate placement is feasible.

Candidate-specific infeasibility must remain distinguishable from configuration-wide infeasibility.

### 9.6 Residual space

When uniform corridor width is specified, do not stretch ordinary corridors merely to consume unused design space.

Define deterministic handling of residual space, including placement of the occupied maze footprint.

Residual space must not create unintended accessible corridors or exterior bypasses. Large unused interior regions are not an acceptable consequence of treating the target as a stopping point.

If configured dimensions represent exact occupied dimensions rather than maximum available bounds, preserve that distinction and report infeasibility when exact dimensions cannot be achieved.

Do not silently reinterpret the existing dimension contract.

### 9.7 Infeasibility and resource limits

If no layout satisfies all hard constraints, report infeasibility.

Do not silently:

- Reduce the requested topology target.
- Shrink chambers.
- Reduce wall thickness.
- Reduce minimum clearance.
- Violate construction increments.
- Disable progression.
- Change topology mode.

Distinguish proven infeasibility from an incomplete search caused by technical resource limits.

A resource-limited search does not establish that no feasible layout exists.

## 10. Genuine multi-cell chambers

### 10.1 Chamber definition

A chamber is an internal maze feature: a deliberately allocated, physically constructed room with meaningful traversable floor area and intentional connections to the surrounding maze. A chamber may contain a subgoal, but neither a chamber nor a subgoal is required.

Support zero to three independently configured chambers. Each chamber has a stable unique identity and an exact usable area. Chamber geometry and allocation do not carry general, subgoal or final-goal classifications; progression anchors and objectives are resolved independently.

A chamber is not merely:

- A decorative polygon.
- A colored overlay.
- A collection of ordinary cells counted independently.
- A zero-distance navigation point.

### 10.2 Reservation before topology generation

Reserve compact, nonoverlapping chamber footprints locally before generating ordinary maze topology.
This permits the topology to account for occupied space, chamber boundaries and intended connections.

Do not expand complete rows or columns to accommodate a chamber. Do not assign a chamber to an entrance or exit node. External entrance and exit rooms, if any, are outside maze generation, topology, verification and difficulty-analysis scope.
Contract all construction modules in a reservation to one logical chamber node before topology generation. An equivalent deterministic construction sequence is acceptable only if it preserves this invariant and does not introduce unintended connectivity.

Do not erase existing maze walls to insert a chamber without independently validating the resulting physical and progression topology.

### 10.3 Physical area

Measure chamber area using actual usable interior floor space bounded by physical wall surfaces.

Preserve:

- Requested area semantics.
- Minimum and maximum permitted area.
- Construction increments.
- Physical wall thickness.
- Nonoverlapping reservations.
- Valid placement within the occupied footprint.
- A maximum 2:1 interior aspect ratio, with near-square dimensions preferred.

Do not treat the nominal footprint area, wall centerline polygon or metadata polygon as proof of usable chamber area.

If an exact requested area is incompatible with the configured construction increments, follow the approved area-selection contract or report infeasibility. Do not silently redefine the requested area as an approximate target.

### 10.4 Chamber connectivity

Each chamber must have intentional physical connections to the surrounding maze.

Validate:

- Every intended chamber entrance.
- Minimum entrance clearance.
- Actual chamber accessibility.
- Absence of unintended boundary openings.
- Absence of unintended corridor bypasses.
- Preservation of progression dependencies.

A chamber with multiple entrances may legitimately connect multiple passages, but those connections must be explicitly represented in the intended topology.

### 10.5 Chamber navigation

Semantic analysis may represent a chamber as a meaningful room rather than several artificial grid subdivisions.

However, physical route analysis must preserve actual movement distances between:

- Chamber entrances.
- Chamber exits.
- Objective locations.
- Door locations.
- Other meaningful movement anchors.

Do not collapse chamber traversal into zero-distance movement.

### 10.6 Stable identities

Preserve stable chamber identities and candidate-specific physical mappings.

Objectives associated with chambers must resolve to valid physical locations within the actual chamber.

A chamber reservation or metadata polygon alone does not establish a valid objective location.

## 11. Independent physical navigation reconstruction

### 11.1 Authority

Reconstruct physical navigation from actual physical geometry and the documented clearance model.

Do not derive authoritative connectivity solely from intended topology, construction metadata or candidate claims.

The reconstructed artifact must remain independently validated and subject to the existing trust-boundary requirements.

### 11.2 Topology correspondence

Validate correspondence between intended logical connectivity and reconstructed physical navigation.

This validation must detect:

- Missing intended connections.
- Unintended physical connections.
- Unintended shortcuts.
- Incorrect chamber connectivity.
- Invalid portal associations.
- Invalid entrance and exit associations.
- Unintended perimeter breaches.

Matching connected components alone is insufficient.

An unintended shortcut can exist without changing the number of connected components.

Validate the meaningful adjacency and passage relationships required by the intended design.

### 11.3 Geometric subdivisions

Do not require a one-to-one correspondence between logical topology cells and physical decomposition regions.

Continuous corridors may cross multiple logical cells.

Physical decomposition may introduce additional regions for geometric reasons.

These differences are acceptable when they preserve intended connectivity and physical movement semantics.

Preserve stable logical-to-physical mappings and meaningful passage identities.

Do not merge distinct passages merely because they share endpoints.

### 11.4 Physical route evidence

Retain deterministic, obstacle-avoiding movement evidence sufficient to support:

- Physical route distances.
- Passage traversal order.
- Objective-action locations.
- Repeated passage traversals.
- Verified completion-route overlays.
- Modification-impact analysis.
- Difficulty metrics.

Route waypoints must remain within clearance-valid movement space.

Waypoint-derived distances must agree with authoritative movement-distance evidence under the documented numerical validation contract.

A straight line between two valid endpoints is not necessarily a valid route.

### 11.5 Shortest-route claims

Distinguish between:

- A valid physical route.
- A shortest route in the authoritative navigation representation.
- A globally shortest physical route under the documented movement model.

Do not claim stronger shortest-route guarantees than the navigation representation establishes.

The authoritative route representation must satisfy the approved distance and difficulty contracts. If exact required evidence cannot be established, report the corresponding analysis as incomplete or unavailable.

Do not silently substitute approximate distances.

### 11.6 Verification independence

Do not weaken physical validation because previous validation assumptions reject revised geometry.

Replace obsolete assumptions with independently testable physical invariants.

Preserve artifact branding, immutable validated evidence and provenance boundaries.

## 12. Progression semantics

Preserve the approved progression model.

Requirements include:

- Explicit objective-action transitions.
- Required and optional objectives.
- Ordered and unordered progression.
- Mandatory dependency closure.
- Explicit typed dependencies.
- Monotone progression.
- Candidate-specific anchor resolution.
- Stable logical objective identities.
- Distinction between absent, invalid and explicitly empty progression.

Entering an objective location does not automatically complete the objective.

Completing an available objective may unlock additional actions or passages but must not invalidate previously legal actions, close previously available passages or consume required progression resources under the approved V1 monotone model.

Objectives must resolve to valid physical action locations.

Do not use logical cell membership or chamber metadata as sufficient proof of accessibility.

Preserve full-progression verification requirements for ranking and publication.

Navigation-only verification must remain distinguishable from full-progression verification.

## 13. Doors and portals

### 13.1 Physical placement

Doors must occupy meaningful physical passage interfaces.

A door may restrict an existing passage but must not create unintended connectivity.

Door geometry and metadata must correspond to the actual physical passage being controlled.

Do not retain artificial partial divider walls at every ordinary connection merely to support potential future door placement.

### 13.2 Portal semantics

Preserve the approved semantics for:

- Existing portal modifications.
- New door candidates on validated passages.
- Permanently inaccessible doors.
- Dependency-gated doors.
- Secret doors and other approved portal types.

Preserve explicitly configured dependencies.

Do not invent progression dependencies during optimization.

Permanently inaccessible doors must not declare objective dependencies.

### 13.3 Independent verification

Verify physical geometry and progression behavior independently for baseline and modified states.

A portal metadata change is not sufficient proof that the intended physical passage has been correctly restricted.

Preserve unrelated physical connectivity.

## 14. Designated walls and physical modification analysis

### 14.1 Designated-wall identity

A designated wall must correspond to an actual physical obstacle with stable identity.

Its removal must create the intended physical passage.

Where wall geometry is consolidated, preserve independently removable wall units or an equivalent representation that supports the approved single-wall modification semantics.

### 14.2 Modification locality

A single-wall modification must not unintentionally alter unrelated physical passages.

Validate both:

- The physical geometry difference.
- The resulting meaningful connectivity difference.

A difference of one wall entity is not sufficient proof of a single intended passage change.

Harmless changes in geometric decomposition are permitted, but unrelated physical adjacency must remain unchanged.

### 14.3 Toggle-pair verification

For the approved single-wall-removal mode:

- The wall-present baseline must be conclusively unsolvable under full progression.
- The wall-removed state must be conclusively solvable under full progression.
- Both states must independently satisfy applicable physical constraints.
- Both states must have matching state-specific verification provenance.
- The states must differ only through the intended physical modification.
- The modified state must produce complete eligible difficulty evidence for optimization ranking.

Reject invalid or incomplete pairs from ranking.

### 14.4 Publication and ranking

Rank qualifying toggle pairs using the solvable wall-removed state's difficulty metrics.

Publish the wall-present baseline truthfully as unsolvable.

Publish separately labeled toggle-pair verification and modified-state difficulty evidence.

Do not represent the unsolvable baseline as having a finite legal completion distance.

Preserve the approved solvable-only meaning of the fullyVerified flag.

### 14.5 Modification impact

For wall and door impact analysis, retain independently verified baseline and modified-state evidence.

Report:

- Verification results.
- Legal route timing evidence.
- Available raw difficulty snapshots.
- Available normalized difficulty snapshots.
- Per-metric deltas calculated as modified minus baseline.

A delta requires complete eligible evidence for both states.

Unavailable evidence must remain explicitly unavailable, with a reason.

Do not substitute zero for unavailable metrics.

Modification overlays remain informational and must not mutate the published baseline.

## 15. Difficulty and structural analysis

### 15.1 Mathematical contract preservation

Retain the approved difficulty metric definitions, normalization scales, configurable weights and deterministic ranking rules.

Do not modify mathematical formulas to compensate for incorrect physical geometry.

The approved difficulty metrics remain:

- Minimum legal completion distance.
- Decision complexity.
- Required backtracking.
- Misleading branches.
- Progression complexity.

The existing normative metric specifications govern their precise calculation.

### 15.2 Physical evidence

Difficulty analysis must consume validated physical and progression evidence.

Preserve:

- Physical movement distances.
- Canonical shortest-route selection.
- Stable passage identities.
- Explicit objective actions.
- Mandatory dependency closure.
- Validated corridor groups.
- Repeated traversal evidence.
- Subdivision invariance.

Logical cell boundaries must not create artificial:

- Junctions.
- Dead ends.
- Decision events.
- Backtracking events.
- Misleading branches.
- Progression complexity.

### 15.3 Structural metrics

Retain the approved structural metrics:

- Junction density.
- Branching degree.
- Dead-end density.
- Total corridor length.
- Loop structure.
- Alternative-route availability.

Derive these from validated physical navigation after appropriate semantic contraction.

Preserve distinct parallel corridors and meaningful self-loops.

Do not count geometric subdivisions as independent structural features.

Structural potential must remain distinguishable from progression-legal accessibility.

### 15.4 Configured weights

Candidate ranking must use the immutable submitted weight configuration.

Do not substitute default weights when custom weights were configured.

Keep raw metrics, normalized metrics, weights, contributions and composite scores consistent across ranking and user-facing presentation.

### 15.5 Scope and eligibility

Only candidates satisfying the applicable full-progression ranking contract may participate in preference optimization.

Preserve the separately approved toggle-pair eligibility rules.

Navigation-only results must not be promoted to full-progression verification.

Incomplete metric evidence must not be treated as a valid low or zero difficulty score.

## 16. Candidate generation and optimization

Preserve the approved generation strategies and candidate budgets:

| Strategy | Candidate budget |
|---|---:|
| Generate Once | 1 |
| Optimize — Fast | 10 |
| Optimize — Balanced | 50 |
| Optimize — Thorough | 200 |

Preserve the approved default strategy and explicit progression requirements.

Candidate generation must remain deterministic for identical complete inputs, candidate indices and compatible algorithm versions.

Preserve:

- Immutable submitted configuration snapshots.
- Stable candidate identity.
- Bounded worker scheduling.
- Incremental candidate evaluation.
- Deterministic ranking and tie-breaking.
- Worker-completion-order independence for completed searches.
- Explicit cancellation and supersession.
- Explicit incomplete and resource-exhausted outcomes.
- Explicit no-qualifying-candidate outcomes.

Do not silently relax mandatory constraints to obtain a candidate.

Do not silently reduce candidate budgets or topology targets to improve performance.

Partial searches must not be represented as completed optimization searches.

Any provisional best candidate must be labeled according to its actual evidence and search-completion status.

Additional generation algorithms, generation-bias controls and difficulty metrics are outside the immediate orthogonal remediation.

## 17. Viewport and publication

The viewport is a read-only consumer of authoritative published geometry and evidence.

It must not independently construct:

- Perimeter walls.
- Chamber boundaries.
- Navigation passages.
- Designated walls.
- Completion routes.
- Modification candidates.
- Verification results.

Render physical dimensions and wall extents consistently with the geometry model.

Preserve the approved signed circular-wall sweep convention for future curved geometry.

Overlays must accurately distinguish:

- Entrance and exit.
- Chambers.
- Objectives.
- Portals.
- Designated walls.
- Verified completion routes.
- Informational modification candidates.
- Baseline and modified states.

Presentation toggles must not mutate authoritative geometry or verification evidence.

If route geometry is unavailable, do not fabricate a straight-line approximation.

Unavailable route geometry must not invalidate an otherwise conclusive solvability result unless the missing evidence is itself required by that verification contract.

Report unavailable or incomplete evidence truthfully.

## 18. Extensibility to circular and mixed geometry

The architecture must not unnecessarily couple logical topology to rectangular cell geometry.

Where practical, represent the conceptual relationships between:

- Cell footprints.
- Shared interfaces.
- Intended connectivity.
- Physical boundary construction.
- Independent physical navigation.

Circular geometry may use concentric rings, angular cells, radial interfaces and curved boundaries.

Mixed geometry may require different footprint and boundary types within one design.

Do not assume that circular corridors can be constructed by directly transforming rectangular coordinates without reconsidering physical clearance.

Angular widths, radial widths and curved-wall thickness must be evaluated in physical units.

The existing signed arc convention must remain consistent across construction, validation and rendering.

### V1 circular and mixed construction

Circular geometry uses a concentric polar ring-sector topology with true circular arcs, radial walls, angular wraparound, and a circular physical perimeter. Sector counts vary with radius to permit a compact central hub and meaningful interior subdivisions while meeting minimum node targets and physical clearances. Reconstruct inter-ring adjacency independently from physical surfaces, including where sector boundaries differ. Circular mode exposes one diameter input and retains equal internal dimensions; rendered metrics report the actual occupied diameter and physical corridor-width range from authoritative geometry. Entrance and exit preferences resolve to cardinal angular sectors and relative positions within those sectors, with independent deterministic randomization and distinct openings.

Mixed geometry combines one polar region and one Cartesian region inside a rectangular perimeter. V1 uses one clearance-valid physical transition passage in the unmodified topology; multiple regions and transition passages are deferred. The regions share one topology with globally unique identities. Transitions must be physically constructed and validated rather than rendered as a coordinate transform.

Configured rectangular chambers retain their exact usable areas and minimum clearances. A candidate that cannot preserve a chamber, endpoint, increment, clearance, or transition constraint must be explicitly rejected; generation must not omit or reinterpret configuration.

Validate the narrowest angular-sector cross-section, radial clearance, construction increments, wall intersections, and polar/Cartesian transitions from authoritative wall surfaces. Independent navigation, progression, difficulty, determinism, identity, and export contracts apply unchanged.

Construction quantization is geometry-specific. Orthogonal construction preserves Cartesian increment alignment. Polar construction quantizes center coordinates, radii, radial dimensions, and wall thickness; Cartesian arc endpoints are derived deterministically from angular positions and need not lie on the Cartesian increment. Mixed construction applies the corresponding policy within each region and independently validates transition interfaces. These rules do not relax corridor-width, chamber, footprint, bounds, node-target, or physical-clearance constraints.

Validated passage witnesses are geometry-specific and versioned. Preserve the existing orthogonal axis-aligned witness behavior. Curved and mixed witnesses must retain their exact interface span, crossing position, oriented normal and tangent, independently measured clear width, and stable source-wall IDs. Route, progression, difficulty, wall-toggle, persistence, and provenance consumers must preserve and validate that evidence; curved interfaces must not be approximated as straight witnesses. Keep the application and persisted geometry contracts independent of the geometry-kernel library's types.

`@flatten-js/core` is the approved curved-kernel dependency for planar point, segment, arc, polygon, intersection, containment, and distance operations. Encapsulate it in the curved geometry module. Use explicit centralized tolerances, verify stable ordering and deterministic outputs, and do not let fuzzy predicates relax construction, bounds, or minimum-clearance constraints.

Avoid premature generalized geometry abstractions that are not justified by current requirements.

## 19. Future multi-level compatibility

Preserve the previously approved V2 migration direction.

V1 remains single-level.

Future multi-level support may:

- Redistribute an existing maze across levels.
- Introduce overpasses and underpasses.
- Expand a design with additional levels.
- Connect levels through explicit vertical navigation connections.

Keep physical geometry level-local and navigation conceptually independent of planar coordinates.

Identical planar coordinates on different levels must not imply physical intersection or connectivity.

Future vertical movement must use explicit validated navigation connections.

Do not introduce multi-level generation, conversion, rendering or configuration functionality as part of the current remediation.

## 20. Determinism, identity and versioning

### 20.1 Reproduction

Deterministic reproduction requires compatible:

- Complete configuration.
- Seed.
- Candidate index.
- Algorithm versions.
- Geometry and topology policies.
- Chamber reservations and anchor mappings.
- Applicable progression inputs.

A seed alone is not sufficient to guarantee reproduction across incompatible algorithm versions.

### 20.2 Algorithm versions

Version affected algorithms whenever their behavior, interpretation or output identity changes.

Audit:

- Topology sizing.
- Topology generation.
- Chamber allocation.
- Geometry construction.
- Physical navigation.
- Route evidence.
- Progression verification.
- Structural analysis.
- Difficulty evidence.
- Candidate identity.

Do not increment unrelated algorithm versions without justification.

### 20.3 Provenance

Verification and metric evidence must bind to the correct candidate, physical state, relevant configuration, progression inputs and applicable algorithm versions.

Baseline evidence must not be reused as modified-state evidence.

Evidence produced under incompatible geometry or navigation versions must not be accepted as current.

### 20.4 Caching

Cache compatibility keys must incorporate all inputs and versions relevant to the cached result.

Reject stale or incompatible cached evidence.

Cached results must not bypass authoritative validation requirements.

### 20.5 Persistence implications

Document compatibility implications for existing and future persisted designs.

Do not claim that prior seeds reproduce identical geometry under revised construction algorithms.

Distinguish:

- Loading explicitly persisted geometry.
- Regenerating geometry from a seed.
- Migrating older schemas.
- Revalidating previously generated evidence.

Do not silently reinterpret legacy configurations under incompatible semantics.

Implementation of unrelated persistence functionality remains outside the immediate remediation.

### 20.6 Seed and endpoint compatibility

Random is the default seed mode and creates a fresh base seed per submitted generation job. Resolve the seed before creating the immutable job snapshot. Fixed mode uses the supplied seed unchanged. Candidate seed derivation, optimization selection, identity, and provenance remain deterministic from the resolved base seed and candidate index. Display and copy the actual base seed retained by the rendered configuration; later pending edits must not change it.

Persist both seed mode and the resolved base seed. A reconstruction or share payload must use the resolved seed rather than generating another random seed. Endpoint preferences and resolved perimeter wall/position/logical-node results must be included in appropriate candidate identity, provenance, and persisted project/share data.

## 21. Independent geometric acceptance fixtures

Add independently specified geometric fixtures before or alongside remediation.

Expected results must not be derived from the implementation under test.

At minimum, establish the following cases.

### Corridor construction

1. A straight corridor spanning multiple connected cells has no intermediate divider or artificial bottleneck.
2. Blocked adjacency retains continuous physical separation.
3. A ninety-degree turn supports required clearance.
4. A T-junction has exactly the intended three connections.
5. A four-way junction has exactly the intended four connections.
6. A dead end is enclosed except for its intended approach.
7. Parallel corridors have no unintended connection.
8. Wall intersections and corners do not permit diagonal shortcuts.
9. Uniform corridor interiors maintain configured surface-to-surface width.
10. Nonuniform corridor dimensions follow the documented deterministic policy.

### Perimeter

11. A valid enclosed maze has intentional entrance and exit openings.
12. Missing perimeter geometry is detected.
13. An unintended perimeter breach is rejected.
14. An invalid entrance or exit opening is rejected.
15. Exterior traversal cannot bypass the interior maze.

### Chambers

16. A multi-cell chamber has correct usable floor area and physical boundaries.
17. A chamber with multiple entrances preserves exactly the intended connectivity.
18. Multiple chambers have nonoverlapping reservations.
19. Chamber placement does not introduce progression bypasses.
20. Chamber traversal retains meaningful physical movement distances.
21. Chamber subdivisions do not artificially satisfy topology targets or inflate semantic metrics.

### Doors and designated walls

22. A dependency-gated door correctly restricts a continuous corridor.
23. A permanently inaccessible door remains inaccessible.
24. A new door candidate preserves unrelated physical connectivity.
25. An existing portal modification preserves unrelated physical connectivity.
26. A designated-wall baseline and modified state satisfy the approved toggle-pair contract.
27. A wall modification that unintentionally opens multiple passages is rejected.

### Physical sizing and construction

28. Physical wall extents remain within configured bounds.
29. Construction increments are honored under the documented physical-coordinate contract.
30. Residual space does not create accessible bypasses.
31. Infeasible corridor, chamber and topology-target combinations are reported explicitly.
32. Resource-limited sizing remains distinguishable from proven infeasibility.

### Navigation and evidence

33. Missing intended connectivity is detected.
34. An unintended shortcut is detected even when connected-component counts remain unchanged.
35. Harmless geometric subdivisions preserve structural and difficulty evidence.
36. Verified completion-route waypoints follow clearance-valid movement space.
37. Objective-action ordering and repeated passage traversals remain represented.
38. Stale or mismatched provenance is rejected.
39. Incomplete evidence is not ranked or presented as complete.

### Determinism

40. Identical complete inputs and compatible versions reproduce identical candidate geometry and evidence.
41. Candidate selection remains deterministic across worker completion orders for completed searches.
42. Configuration edits after submission do not alter the active immutable job snapshot.
43. A chamber reservation is local, nonoverlapping, contracted to one logical node before topology generation and does not expand unrelated rows or columns.
44. A chamber with an aspect ratio greater than 2:1 is infeasible; a near-square feasible chamber preserves its exact configured usable area and construction increments.
45. Entrance and exit connect to ordinary corridor nodes, never chamber nodes; external rooms are excluded from maze generation and every downstream analysis.

These fixtures establish minimum coverage of the architectural risks. They do not replace existing behavioral, mathematical, property-based or integration tests.

## 22. Representative visual acceptance fixtures

Maintain deterministic representative designs that can be inspected through the actual production viewport.

Include:

1. A dense conventional orthogonal maze without chambers.
2. The complete default configuration with enabled internal chambers.
3. A larger maze with multiple chambers.
4. A uniform-width configuration.
5. A nonuniform-width configuration.
6. A branching maze.
7. A unicursal labyrinth.
8. A hybrid design.
9. A progression-gated maze with a verified completion-route overlay.
10. A single-wall-removal baseline and its solvable modified state.

For each fixture, record:

- Complete configuration.
- Seed.
- Applicable algorithm versions.
- Requested topology target.
- Achieved logical topology-node count.
- Occupied physical dimensions.
- Corridor width configuration.
- Chamber reservations and achieved areas.
- Expected verification scope and status.
- Expected overlay availability.
- Per-axis spatial utilization and chamber interior aspect ratios.

The live-acceptance viewport configurations are mandatory repeatable regressions: orthogonal mazes configured at 40 m × 40 m / 100 nodes, 40 m × 40 m / 300 nodes, 120 m × 80 m / 100 nodes, and 160 m × 80 m / 400 nodes. Each must demonstrate deterministic utilization-first allocation, bounded local chamber footprints, continuous corridor spacing, and entrance and exit openings attached to ordinary corridor nodes. Also verify the 80 m × 80 m design with 1 m uniform corridors, 1 m walls, no chambers and a 400-node minimum reaches the feasible 79 m × 79 m occupied footprint and 1521-node grid. There is no arbitrary per-axis percentage acceptance threshold: report explicit technical resource limits rather than silently shrinking feasible designs. Inspect the physical configuration controls, selected copyable display unit, resolved and copyable seed, actual dimensions, measured corridor width or range, and achieved topology-node count in the production application.

Visual fixtures must demonstrate recognizable maze geometry, continuous corridors, intentional perimeter openings and genuine chambers.

They must also be backed by independent geometric assertions.

Do not use visual snapshot approval as a substitute for physical correctness.

Do not use external proprietary maze images as repository-owned acceptance assets.

## 23. Performance and resource management

### 23.1 Benchmark configurations

Benchmark:

- The previous default for comparison where practical.
- The revised complete default.
- A dense no-chamber maze.
- Multiple-chamber configurations.
- Representative multiple-objective configurations.
- Large physically feasible inputs, including kilometer-scale designs, and explicit resource-bound inputs.
- Single-wall-removal verification.
- Preference optimization under supported effort levels.

Record the complete benchmark configuration and algorithm versions.

### 23.2 Measurements

Measure relevant execution costs for:

- Geometric sizing.
- Chamber reservation.
- Topology generation.
- Geometry construction.
- Physical decomposition.
- Navigation reconstruction.
- Formal progression verification.
- Route evidence construction.
- Difficulty analysis.
- Structural analysis.
- Modification-impact analysis.
- Candidate scheduling and ranking.
- Publication and viewport rendering.

Where practical, record:

- Elapsed time.
- Candidate throughput.
- Relevant graph sizes.
- Decomposition sizes.
- Explored progression-state counts.
- Peak or representative memory usage.
- Main-thread responsiveness.
- Cancellation responsiveness.
- Resource-limit outcomes.

Record the benchmark environment, including relevant hardware, runtime and build mode.

Do not compare measurements obtained under materially different conditions without qualification.

### 23.3 Resource policy

Preserve bounded resource usage.

Increasing topology resolution may substantially increase navigation and progression-state complexity.

Do not assume that performance scales linearly with topology-node count.

Do not silently reduce:

- Candidate budgets.
- Requested topology targets.
- Physical accuracy.
- Chamber requirements.
- Verification scope.
- Metric completeness requirements.

Prefer justified algorithmic improvements over weakened correctness guarantees.

If acceptable performance cannot be achieved within existing contracts, report the concrete bottleneck and present a proposed product or resource-policy decision.

## 24. Testing and release quality

### 24.1 Behavioral correctness

All behavioral regressions must be addressed.

Tests must exercise actual production behavior rather than exclusively testing isolated helpers.

A passing unit test does not establish that its functionality is correctly connected to the production pipeline.

### 24.2 Independent expected results

Use independently derived expectations for geometry, topology, physical clearance, movement distances, progression behavior and metric calculations.

Do not reproduce implementation logic inside tests merely to generate expected values.

Use property-based testing where appropriate to establish invariants across generated configurations.

### 24.3 Production integration

Verify the complete path from submitted configuration through:

- Feasible allocation.
- Topology generation.
- Physical construction.
- Independent navigation reconstruction.
- Anchor resolution.
- Formal verification.
- Difficulty and structural analysis.
- Candidate selection.
- Result publication.
- Viewport rendering.

Include actual worker execution and representative browser-level integration where applicable.

### 24.4 Coverage policy

Retain the existing repository-wide 100% coverage release requirement.

During implementation:

- Add meaningful tests alongside functionality.
- Do not lower thresholds.
- Do not add exclusions to conceal untested production code.
- Do not introduce superficial tests solely to inflate coverage.
- Investigate and explain coverage regressions.
- Preserve existing behavioral guarantees.

Existing known coverage-gate failures may remain temporarily during implementation under the approved development policy.

They must be resolved before V1 release.

Coverage is a necessary release requirement, not sufficient evidence of product correctness.

### 24.5 Live UI testing

Perform live UI acceptance after foundational geometry milestones.

Do not defer all visual and interactive testing until the end of development.

A generated maze that passes automated tests but fails the intended visual or physical product contract is not acceptable.

## 25. Immediate orthogonal remediation work package

This section describes the current remediation effort. It is an implementation work package rather than a permanent restriction on future development.

### Phase A — Contract reconciliation

- Audit the current implementation and affected OpenSpec artifacts.
- Reconcile this document with existing normative requirements.
- Resolve obsolete cell-divider and perimeter assumptions.
- Document deterministic sizing and corridor-width policies.
- Document chamber target accounting.
- Define physical clearance and quantization semantics.
- Reconcile random/fixed seed management, configurable perimeter endpoint placement, and physical configuration controls with the affected OpenSpec contracts.
- Add explicit tracked remediation tasks and dependencies.
- Preserve existing task IDs and completion history.

### Phase B — Independent acceptance fixtures

- Establish representative failing geometric regression cases.
- Establish expected physical widths, floor areas and connectivity.
- Establish representative visual acceptance configurations.
- Record current performance baselines where practical.

### Phase C — Physical construction

- Revise geometric allocation.
- Revise topology sizing.
- Reserve genuine chamber footprints.
- Represent unused portions of local chamber reservations as authoritative solid regions, distinct from removable walls.
- Construct continuous ordinary corridors.
- Construct physical chamber boundaries.
- Construct explicit perimeter enclosure.
- Preserve construction increments and physical constraints.
- Represent current orthogonal residual solids as tagged rectangular regions, extensible to future curved and mixed boundaries without implementing those modes in this work package.

The physical geometry envelope advances to schema version 2 because `solidRegions` is now required authoritative geometry. Version-1 geometry has no declared solid volume and must not be interpreted as version 2 by silently supplying an empty solid list. Any future persistence loader must explicitly migrate and revalidate such geometry or reject it; this remediation does not implement that loader.

### Phase D — Authoritative navigation

- Adapt independent physical reconstruction.
- Validate physical clearance.
- Validate intended topology correspondence.
- Validate perimeter enclosure and openings.
- Preserve stable logical-to-physical mappings.
- Preserve authoritative route evidence.

### Phase E — Dependent production integration

Adapt all directly affected production paths:

- Configuration snapshots.
- Anchor resolution.
- Progression verification.
- Door placement.
- Designated-wall selection.
- Toggle-pair verification.
- Modification-impact analysis.
- Difficulty evidence.
- Structural metrics.
- Candidate scheduling and ranking.
- Candidate publication.
- Verified route overlays.
- Physical viewport rendering.
- Seed resolution before immutable job snapshotting and rendered-seed presentation.
- Perimeter endpoint preference resolution and same-wall opening verification.
- Pending physical-configuration controls and authoritative generated-dimension readouts.

Do not leave required functionality implemented only as disconnected helpers.

### Phase F — Validation and benchmarking

Run:

- Behavioral test suite.
- Coverage reporting.
- Build and type-check.
- Lint.
- Strict OpenSpec validation.
- Git diff checks.
- Independent geometric fixtures.
- Representative production-path tests.
- Relevant browser-level tests.
- Performance benchmarks.

Report any incomplete, failed or resource-limited results accurately.

### Phase G — Live product acceptance

Provide reproducible configurations and seeds for inspection in the actual application.

Stop after orthogonal remediation and its directly necessary dependent integration.

Do not resume unrelated Section 7 work or advance into Sections 8 or 9 until the product owner accepts the revised orthogonal geometry through live testing.

## 26. Remediation completion report

The completion report must identify:

- Revised architectural contracts.
- Updated OpenSpec artifacts.
- Added remediation tasks and dependencies.
- Affected algorithms and versions.
- Physical construction changes.
- Navigation reconstruction changes.
- Production integration changes.
- Independent geometric fixture results.
- Representative visual fixture configurations and seeds.
- Performance measurements and benchmark environment.
- Behavioral test results.
- Coverage changes.
- Build, lint and specification validation results.
- Remaining limitations.
- Known defects.
- Unresolved product decisions.
- Deviations from the approved contracts.

Do not declare remediation complete solely because existing tests pass or task checkboxes are marked complete.

## 27. Decision-making authority

Resolve ordinary technical implementation decisions autonomously when they are consistent with approved contracts.

Escalate genuine unresolved product decisions, including:

- Changes to hard physical constraints.
- Changes to topology-mode semantics.
- Changes to requested target meaning.
- Changes to progression semantics.
- Changes to verification guarantees.
- Changes to mathematical metric definitions.
- Changes to ranking eligibility.
- Changes to persistence compatibility guarantees.
- Changes to candidate budgets.
- Changes to approved default behavior when feasibility cannot be established.

Do not request repeated approval for routine implementation choices already authorized by this document and OpenSpec.

Do not silently introduce new product semantics to resolve implementation difficulties.

## 28. Fundamental architectural invariants

The following principles summarize the permanent architectural intent:

1. Logical topology expresses intended connectivity; it does not establish physical traversability.
2. Logical cells are not inherently physical rooms.
3. Physical geometry represents actual construction, including wall thickness and obstacle extents.
4. Corridor width describes actual interior clearance, not merely opening width.
5. Physical enclosure must be established by actual perimeter geometry.
6. Chambers are genuine constructed spaces, not decorative metadata.
7. Physical navigation must be reconstructed independently.
8. Intended and reconstructed connectivity must agree at meaningful interfaces.
9. Progression verification must operate on authoritative physical navigation.
10. Difficulty metrics must derive from complete eligible physical and progression evidence.
11. Artificial subdivisions must not inflate structural or difficulty measurements.
12. Candidate identity and verification provenance must bind to the correct inputs and algorithm versions.
13. Optimization must never silently relax mandatory constraints.
14. Incomplete evidence must never be represented as conclusive.
15. Presentation must faithfully represent authoritative geometry and evidence.
16. Deterministic reproduction requires compatible complete inputs and versions.
17. Automated test success does not replace live product acceptance.
18. Physical correctness, verification integrity and product intent take precedence over implementation convenience.

The intended outcome is a conventional, visually recognizable maze or labyrinth that is physically dimensioned, independently verified, progression-aware and suitable for actual construction planning.