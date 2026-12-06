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

The approved product roadmap is:

- V1: orthogonal, single-level maze and labyrinth generation.
- V2: multi-level mazes.
- V3: hidden message mazes.
- V4: circular and mixed geometry.

Circular and mixed geometry are not V1 requirements. Do not retain V1 controls, configuration, implementation branches, verification accommodations, or acceptance criteria for those modes.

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

For V1 progression placement, distinguish three connectivity representations:

- **Base topology** is the selected mode's generated structure before portal-only connectors. A labyrinth's base topology is a nontrivial finite simple undirected spanning path: its two distinct resolved endpoints have degree exactly one, every interior node has degree exactly two, and every active contracted node occurs once. Check these invariants before authorized portal modifications.
- **Physical-potential connectivity** is independently reconstructed from actual geometry with constructed portal interfaces treated hypothetically as open. It includes typed secret, dependent-shortcut, and permanently inaccessible counterfactual connectors.
- **Progression-legal connectivity** is derived from physical-potential connectivity, portal type, objective state, prerequisites, and the explicit secret-availability policy. Permanently inaccessible connections are never legal.

Only explicitly typed secret and subgoal-dependent connectors may augment legal connectivity beyond base topology. Permanently inaccessible connectors are counterfactual-only. Ordinary portals occupy existing base passages and cannot add branches.

### 5.3 Geometric allocation

The physical footprints, shared interfaces, chamber reservations and construction modules used to realize logical topology.

Geometric allocation translates structural intent into physically meaningful space. Do not conflate construction reservations, clear chamber-floor cells, physical wall footprints, or contracted logical chamber nodes. A reservation is an allocation/construction aid; actual usable dimensions and area come from clear floor bounded by physical wall surfaces; walls are physical geometry; exactly one contracted node represents each logical chamber in topology.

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

Reconstruct physical-potential connectivity independently, then derive legal connectivity separately for each configured progression state and secret-availability policy. Treat a physically constructed but permanently inaccessible connector as potential-only. Explicitly typed secret and dependent connectors are permitted intentional additions; all untyped or ordinary unexpected adjacency remains invalid.

### 5.8 Progression-state navigation

The legal movement and objective-action state space derived from authoritative physical navigation and explicitly configured progression.

It determines which physical passages and actions are legally available under particular progression states.

Bind each verification claim to the availability policy used. A full-candidate policy makes configured secret portals available; a secret-free policy makes every secret portal unavailable. The latter can prove required-progression solvability but cannot establish full-candidate shortest distance or difficulty.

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

Preserve unicursality in the labyrinth's base topology. Explicitly typed secret or subgoal-dependent shortcuts may augment physical-potential and legal progression connectivity without changing that base topology. Permanently inaccessible false-shortcut connectors remain physical-potential-only; ordinary portals cannot add branches. Do not permit arbitrary untyped or ordinary branches.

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

Support zero to three independently configured chambers. Each chamber has a stable unique identity. Labyrinth chambers use one enabled `Standard`, `Larger`, or `Grand` preference; Maze and Hybrid chambers retain exact usable-area configuration. Every enabled chamber is mandatory and must be realized. Labyrinth categories are soft targets, not guarantees about achieved-size ordering across different configurations. Chamber geometry and allocation do not carry general, subgoal or final-goal classifications; progression anchors and objectives are resolved independently.

A chamber is not merely:

- A decorative polygon.
- A colored overlay.
- A collection of ordinary cells counted independently.
- A zero-distance navigation point.

### 10.2 Chamber construction and topology

Use compact, nonoverlapping chamber footprints and do not expand complete rows or columns to accommodate a chamber. Path-first contraction and direct chamber-aware composition are both valid constructive approaches. Do not require a chamber to be reserved before every internal topology operation; the final topology and physical evidence are authoritative.

Do not assign a chamber to an entrance or exit node. External entrance and exit rooms, if any, are outside maze generation, topology, verification and difficulty-analysis scope.
Each realized chamber maps to exactly one contracted logical chamber node, and construction subdivisions do not inflate active topology counts. The mapping does not make the construction reservation, clear floor cells, or wall footprints interchangeable.

Do not erase existing maze walls to insert a chamber without independently validating the resulting physical and progression topology.

### 10.3 Physical area

Measure chamber area using actual usable interior floor space bounded by physical wall surfaces.

Maze and Hybrid preserve:

- Requested area semantics.
- Minimum and maximum permitted area.
- Construction increments.
- Physical wall thickness.
- Nonoverlapping reservations.
- Valid placement within the occupied footprint.
- A maximum 2:1 interior aspect ratio, with near-square dimensions preferred.

Labyrinth chambers use the approved flexible contract:

- Preference factors are `Standard=2`, `Larger=3`, and `Grand=4`.
- For each candidate, measure clear widths of actual legal adjacent ordinary corridor interfaces between opposing physical wall surfaces. Let `r_i` be their exact median, using the arithmetic mean of the middle two values for an even count; let `m_i` be their exact maximum.
- Compute exact target area `T_i=(k_i*r_i)^2`. Realized clear dimensions align to the construction increment when configured; realized area excludes wall footprints.
- Require the minimum clear side to be at least `2*m_i` and the clear-side aspect ratio to be at most 2:1.
- Apply no aggregate chamber-area cap beyond actual physical fit and other hard constraints.
- A preference is a soft target. Report achieved dimensions and area; do not omit a chamber or promise cross-configuration achieved-size ordering.

Represent measured finite IEEE-754 values as exact binary rationals for median, target derivation, and ranking. For positive realized area `A_i`, define `R_i=max(A_i/T_i,T_i/A_i)`. Sort all chamber ratios descending and minimize lexicographically with exact cross multiplication. This is equivalent to minimizing `abs(ln(A_i/T_i))`; logarithmic deviation is reporting-only. Keep category and stable chamber identity attached to evidence.

The reference is candidate-relative. A change to an actual adjacent ordinary corridor width changes that candidate's `r_i`, `m_i`, target and recognition result even if chamber floor geometry is unchanged. The preference comparator intentionally uses these actual widths; independently test width changes that improve preference fit without changing the chamber. Never substitute configured minimum, global axis, nominal cell pitch, or a reference from another candidate.

There is no aggregate chamber-area cap. Do not treat nominal footprint area, wall centerline polygons, construction reservations or metadata polygons as proof of usable chamber area.

If an exact Maze/Hybrid requested area is incompatible with configured construction increments, report the established exact-area outcome. Flexible Labyrinth may realize a different area only when all hard physical and recognition constraints pass; report the achieved area and exact preference ratio. Bounded failure to find a candidate is unresolved or resource-limited unless infeasibility is conclusively established.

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

Validate correspondence between the generated base topology, independently reconstructed physical-potential connectivity and progression-legal connectivity. A physically reconstructed connector may augment base topology only when its explicit portal semantics permit it.

This validation must detect:

- Missing intended connections.
- Unconfigured physical connections and shortcuts.
- Typed connectors whose physical opening, portal identity, or legal availability is inconsistent.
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

For completion-witness reconstruction, derive movement domains from independently
validated physical geometry, clearance evidence, and legal region interfaces.
Logical cell bounds alone are not authoritative physical domains. Validate
chamber-to-corridor transitions and passage crossings independently; ordinary
travel segments must remain in their validated region and must not cross an
unrelated interface, obstacle, or unavailable portal. A legal completion
witness may reconstruct only the required missing travel segments with bounded,
deterministic work, reusing validated travel evidence where possible. Report
resource exhaustion, cancellation, and invalid or missing physical evidence as
distinct unavailable outcomes.

#### Route-domain correctness audit

The required movement domain for a validated region is its connected component
of physical free space after applying the V1 clearance behavior and excluding
the exterior. A route segment is legal only if every point remains in that
region; each region transition uses the exact validated physical opening and
connection identity; and the progression verifier permits that connection in
the route's current state and availability policy. Physical clearance,
interface identity, and progression availability are separate obligations.

The current implementation expands each axis-aligned wall footprint and solid
rectangle independently in X and Y by the clearance radius
`max(0, minimumPassageWidth / 2 - epsilon)`. This is square (L-infinity)
clearance, not Euclidean disk clearance. The physical-navigation decomposition,
route metrics, and legal-witness segment checks use this same obstacle model.
The active physical-navigation specification now normatively defines the
clearance radius as half the configured minimum passage width, with the
existing geometry-epsilon and boundary-contact semantics preserved. The small
epsilon offset in the implementation is part of that existing tolerance
behavior, not a different metric. Route distance remains Euclidean polyline
length and is independent of the clearance metric.

At baseline `098a636`, `buildRouteMovementDomains` stored one axis-aligned
bounding rectangle per region, formed by merging allocated bounds, rectangular
chamber bounds, route locations, and passage witnesses. These rectangles are
over-approximations, not exact representations, and no completeness or
full-domain equivalence claim is made. For supported V1 orthogonal geometry
and rectangular chambers, soundness of a published witness follows from the
separate validators: every complete travel segment lies in its region's
movement rectangle, avoids square-expanded wall/solid obstacles and the
exterior, and cannot cross a validated region interface; each passage step
crosses at the verifier-selected connection's physical witness. Since every
point of a segment is joined continuously to its validated starting point,
the obstacle and interface barriers prevent that segment from entering
another region. Overlapping region rectangles do not themselves create a
transition. Chamber contraction and nonuniform corridor widths do not alter
this argument because the test is against actual physical obstacles and
validated boundaries, not nominal width or cell membership. This is a
soundness argument for accepted witnesses, conditional on successful
independent physical-navigation validation; it does not show that every legal
physical route is representable. Non-rectangular chambers are outside this
closeout's supported scope.

The metric distinction has a concrete counterexample, but does not demonstrate
an unsafe route: for clearance radius 0.5 m, an offset of 0.4 m in each axis
from a rectangular obstacle corner has Euclidean distance
`sqrt(0.4^2 + 0.4^2) = 0.566... m` but L-infinity distance 0.4 m. Square
clearance rejects that point while Euclidean clearance permits it. The
conservative exclusion of this Euclidean-clearance-valid corner movement is
intentional V1 behavior; the models must not be silently switched or conflated.

F-118's former interface exemption matched every interface with the selected
connection's region pair, axis, and coordinate. With boundary `x=5`, opening A
on `[1, 2]`, sibling B on `[8, 9]`, and segment `(4, 8.5) -> (6, 8.5)`, the
old helper accepted a crossing through B while validating A. The corrected
predicate binds the exemption to the selected connection and requires the
entire boundary intersection to lie in that connection's validated opening
interval. It still treats overlapping representations of the same region
boundary consistently. The passage validator retains its witness-position and
interval checks, and completion routes still take transitions only from
`verifySolvability`; an unavailable portal therefore cannot be published as a
legal passage.

The exact 80 x 120 regression retains its candidate identity, 2,000,000-unit
work cap, navigation-only scope, persistence, and export behavior. Its
independent route assertions now check wall/solid clearance, that travel
segments do not cross validated openings, that passages use the exact
connection witness and interval, that their order matches an independent
solvability run, chamber transitions, continuity, and exported polyline
evidence. These tests are regression evidence supporting the soundness
argument, not a proof of domain completeness or formal verification.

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

Preserve the approved progression model and keep objective completion order separate from spatial discovery order.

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

Objectives must resolve to valid physical action locations. Prefer eligible chamber interiors, exclude entrance and exit locations, and prefer distinct meaningful locations with co-location only as a fallback. Chambers remain optional and retain no implicit progression role. Do not use logical cell membership or chamber metadata as sufficient proof of accessibility.

Ordered mode constrains completion actions. Encountering a later ordered objective before its predecessor is legal; its completion action remains unavailable until its predecessors are complete.

Preserve full-progression verification requirements for ranking and publication. Navigation-only verification must remain distinguishable from full-progression verification.

## 13. Doors and portals

### 13.1 Physical placement

Every portal must map to an independently validated physical opening or existing base passage, with clearance measured from actual wall surfaces and orientation derived from the opening.

Ordinary portals occupy existing base-topology passages and never create connectivity. Explicitly typed secret and subgoal-dependent connectors may add physical-potential and legal progression connections beyond the base topology. Permanently inaccessible connectors are counterfactual physical-potential connections only. No untyped or ordinary branch may be added.

Door geometry and metadata must correspond to the actual physical passage being controlled. Do not retain artificial partial divider walls at every ordinary connection merely to support potential future door placement.

### 13.2 Portal semantics

Ordinary portals have no objective prerequisites and must occupy passages on the final canonical shortest legal completion route after behavior-changing placements are resolved. Toggle candidates use the verified solvable counterpart.

Secret portals have no objective prerequisites. They are genuine physical connections whose availability produces finite, positive same-endpoint distance savings exceeding the existing numerical distance tolerance under equivalent progression state. Prefer greater savings; do not require reduced global completion distance. Required progression must remain achievable with all secret portals unavailable in the intended solvable candidate or verified solvable toggle counterpart.

Permanently inaccessible portals have no objective prerequisites and remain unavailable in every legal state. They are solvability-preserving false shortcuts in V1; their hypothetical availability must produce finite, positive same-endpoint distance savings exceeding the existing numerical tolerance. They do not provide a V1 mechanism for making an otherwise solvable candidate unsolvable.

Subgoal-dependent portals require at least one explicit configured objective prerequisite. No other portal type consumes objective dependencies. A dependent portal is eligible only as a meaningful progression gate or an unlockable shortcut with finite, positive same-endpoint savings after its prerequisites. Preserve optional-objective closure and do not invent dependencies during optimization.

### 13.3 Independent verification

Verify physical geometry and progression behavior independently for baseline and modified states. A portal metadata change is not sufficient proof that the intended physical passage has been correctly restricted. Preserve unrelated physical connectivity.

Keep full-candidate canonical shortest-route and difficulty evidence separate from a secret-free required-progression witness. The full-candidate evidence uses configured secrets available. A full-candidate completion witness may also establish secret-free solvability only if it traverses no secret passage; otherwise use a separate bounded search. Bind each claim to its availability policy, candidate and algorithm provenance.

### 13.4 Canonical analysis and published route evidence

Exact canonical completion analysis is internal evidence for ordinary-portal eligibility and import membership. It uses the approved exact-distance and deterministic tie-breaking contract; a BFS solvability witness is not a substitute for canonical membership.

Published candidate completion routes and project reconstruction may continue to use a physically validated legal witness. A legal witness proves traversability, not shortestness or canonical membership. Keep its provenance and route kind distinct from exact-canonical analysis.

Exact-route reconstruction must validate each physical travel and passage leg against the independently validated geometry and its corresponding canonical segment distance. Preserve the approved difficulty metric formula: the canonical metric distance is not replaced by a longer legal witness or relabeled as the display polyline's aggregate length.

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

Preserve the current structural graph definition: include validated secret and dependency-gated passages as potential physical structure, exclude permanently inaccessible passages, and do not treat structural potential or alternative-route availability as proof of progression legality.

#### Live labyrinth investigation, F-125–F-127 (baseline `ef12a37`)

This is investigation evidence and a proposed remediation, not an accepted algorithm or a relaxation of the existing specifications. Package A and B behavior, candidate budgets, difficulty formulas, ranking eligibility, and the live acceptance gate remain unchanged.

**F-125 — bounded search is not an infeasibility certificate.** Sizing evaluates allocations in utilization order, but discards a topology generation issue without recording that its optimality or feasibility remains unresolved. The labyrinth generator first tries one row-serpentine order, then 64 seeded, greedy, non-backtracking Hamiltonian attempts. A failed attempt proves neither that the contracted adjacency graph has no Hamiltonian path nor that its physical geometry cannot be constructed. Consequently, a selected smaller allocation is not necessarily utilization-optimal, and an `infeasible` result following such failures is not justified. A proven obstruction may be rejected; an unresolved allocation that could outrank the best, or could satisfy an otherwise unsuccessful search, must instead produce the existing resource-limit outcome. Retain the ordering and active-node target.

The graph here is finite, undirected and simple: vertices are active corridor cells or contracted chambers; an edge exists only when a shared interface passes the generator's local chamber-width filter. That filter is not a substitute for independent physical validation. The requested distinct corridor endpoints are fixed. In a chamber-free rectangular grid the checkerboard coloring is bipartite, so every path alternates colors: for even vertex count its endpoints must have opposite colors, and for odd count both endpoints must have the majority color. For example, the rejected 19 × 19 no-chamber grid with south/north middle nodes `(18,9)` and `(0,9)` has 361 vertices and both endpoints on the minority color, so that *particular* rejection is proved. Chamber contraction, inactive cells and filtered interfaces can invalidate the uncontracted-grid parity argument; no general chamber infeasibility follows from it.

Two counterexamples establish actual implementation defects:

- On a 9 × 7 m area, 1 m walls and uniform corridors, 0.5 m increment, no chambers, target 12, seed `physical-witness-1`, north-middle entrance and west-end exit resolve to `(0,1)` and `(2,0)`. The generator fails and sizing reports infeasible, but this explicit 3 × 4 path visits all 12 distinct nodes exactly once with orthogonally adjacent steps: `(0,1),(0,0),(1,0),(1,1),(1,2),(0,2),(0,3),(1,3),(2,3),(2,2),(2,1),(2,0)`. A separate exhaustive DFS over small rectangular grids discovered a failing case; the stated witness was independently checked and constructed, and the production physical validator returned valid with the same resolved endpoints. This refutes the sizing result, not a general Hamiltonian theorem.
- On 80 × 80 m, with the same physical widths and increment, no chambers, seed `witness-1`, north-start to north-end, the 39 × 39 allocation has fixed endpoints `(0,0)` and `(0,38)`. The generator rejects it. A 1,521-vertex witness starts down column 0, then traverses rows 38 through 0 alternately across columns 1–38, ending at `(0,38)`. Every vertex is unique and successive vertices are adjacent. Constructing it gives 79 × 79 m and independent physical validation returns valid. Thus a larger feasible allocation really is discarded, although the timed-out sizing run does not establish what it would eventually publish. This example does not prove that the reported two-chamber case admits a 79 × 79 m path.

**Diagnostic scope.** Development-only Vite instrumentation recorded topology rejection dimensions, active nodes, resolved endpoint IDs, chamber bounds and reserved cells, and the generator issue; it did not alter production files. For the 80 × 80 m two-chamber middle-endpoint case at seed `maze-default`, the first rejected grid was 39 × 39, 79 × 79 m, 1,489 active nodes, entrance `(38,19)`, exit `(0,19)`; the 16 m² room bounds were `[37.5,37.5,41.5,41.5]` and the 36 m² room bounds `[4.5,4.5,10.5,10.5]`. Later alternatives included 1,499 active nodes and differently shaped 36 m² rooms. The instrumented issue was the same failed single-route search for each recorded rejection, not a proof of physical impossibility. The live observation did not include its seed, so its exact 47 × 31 m / 323-node output was not reproduced.

All cases below use labyrinth mode, standard solvability, absent progression, 1 m walls and minimum/uniform corridor width, 0.5 m increment and Generate Once configuration. `middle` means south-middle to north-middle; `west–east` means west-start to east-end; `same` means north-start to north-end. The diagnostic calls production sizing and then independently constructs and physically validates a selected topology; it is **not** a browser or complete production-pipeline acceptance test. Times are single sizing samples, not benchmarks. Turns count direction changes at ordinary degree-two nodes using the directed cell interfaces; chamber interiors are excluded, and straight counts use the same convention. External-process watchdogs were 25 s including Vite startup and shutdown; timeout means unknown, not infeasible. Some processes produced results before timing out during shutdown.

| Area m | Chambers | Endpoint / seed / target | Sizing outcome | Occupied m / nodes / area utilization | Turns / straight / chamber interiors | Sizing ms |
|---|---|---|---|---|---|---:|
| 40 × 40 | no | middle / `maze-default` / 100 | selected, physical valid | 39 × 37 / 342 / 90.19% | 107 / 233 / 0 | 251 |
| 40 × 40 | yes | middle / `maze-default` / 100 | selected, physical valid; 10 search failures | 37 × 37 / 302 / 85.56% | 112 / 186 / 2 | 465 |
| 40 × 40 | yes | west–east / `witness-1` / 300 | reported infeasible after 15 search failures; unproven | — | — | 407 |
| 80 × 80 | no | same / `witness-1` / 100 | watchdog timeout; 79 × 79 rejected despite witness above | — | — | — |
| 80 × 80 | yes | middle / `maze-default` / 100 | watchdog timeout; larger grid search failures recorded | — | — | — |
| 80 × 80 | yes | middle / `witness-1` / 1,200 | reported infeasible after 114 search failures; unproven; process later timed out | — | — | 11,968 |
| 80 × 80 | no | middle / `maze-default` / 1,400 | reported infeasible after 10 search failures; unproven | — | — | 1,156 |
| 80 × 120 | no | west–east / `maze-default` / 100 | selected, physical valid | 79 × 119 / 2,301 / 97.93% | 116 / 2,183 / 0 | 4,889 |
| 80 × 120 | yes | same / `witness-1` / 100 | watchdog timeout; larger grid search failures recorded | — | — | — |
| 160 × 80 | no | middle / `witness-1` / 100 | watchdog timeout; larger grid search failures recorded | — | — | — |
| 160 × 80 | yes | west–east / `maze-default` / 100 | watchdog timeout; larger grid search failures recorded | — | — | — |

Additional bounded probes also timed out for 80 × 80 with chambers, west–east / `witness-1`; 80 × 120 with chambers, west–east / `maze-default`; and 160 × 80 without chambers, west–east / `maze-default`, and with chambers, middle / `witness-1`. The last chamber-free case timed out without a recorded topology rejection; timeouts cannot be attributed solely to the path search. No dimensions, turn distributions or success rates are inferred for incomplete cases. Rejected-allocation logs sampled the first three detailed examples per process and counted all failures only when sizing returned; they do not capture all other allocation rejection categories. Do not treat these samples as a complete feasibility matrix.

**F-126 — construction options and obligations.** Rectangular fixed-endpoint constructive paths can exploit parity and strip decompositions, as the 39 × 39 witness demonstrates, with linear output size. A deterministic seed can select among valid orientations and strip layouts, but these constructions do not automatically cover arbitrary endpoints, holes or contracted chambers. A path-preserving local repair can exchange opposite edges of a 2 × 2 face only after proving the replacements are available physical interfaces and checking that the resulting graph remains one connected, spanning, degree-at-most-two path with the original endpoints; an unchecked exchange can instead produce a disconnected cycle. Seeded, bounded sequences of such moves can improve winding without changing endpoints or adding branches, but can get trapped and do not prove optimal winding or existence. Chamber-aware local repair needs explicit entry/exit interface clearance checks and may require reconstructing geometry. Bounded backtracking or a constrained residual search can complement constructive methods for small unresolved regions; exhaustion remains unknown. Compare alternatives on the same fixed inputs and budgets using turn/run distributions, physical validity, utilization, deterministic identity and elapsed time. No retry-count increase, semantic relaxation or assumed universal Hamiltonian construction is authorized.

**F-127 — physical length evidence.** The current structural adapter sums `passageLengthMeters`, the tiny validated crossing segment at each interface, rather than the intervening within-region travel. In the 3 × 4 witness, 11 crossings sum to approximately 0.0022 m, while existing validated anchor-to-anchor passage distances sum to 22 m. In the 40 × 40 no-chamber sample, 341 crossings produce approximately 0.0682 m; the reported 0.0644 m likewise equals 322 × 0.0002 m, subject to confirming that candidate's actual crossing evidence. The metric specification requires the sum of *physical corridor-group lengths*, not crossing lengths.

Length must be derived from complete, candidate-bound validated physical movement/geometry evidence and must count each constituent physical corridor span once, including within-region travel and crossing spans, while retaining distinct parallel corridors and self-loops and respecting portal inclusion/exclusion. Harmless region subdivision must leave the result invariant; a traversal repeated by a solution must not multiply structural length. Summing existing anchor-to-anchor `distanceMeters` is a useful diagnostic but is not a generally established correction: neighboring groups may share junction or chamber-anchor segments, and shortest movement paths through a chamber need not define a unique physical corridor centerline. The existing specifications do not specify a unique junction/chamber partition or whether endpoint stubs to perimeter openings are included: for the small witness, 22 m is the center-anchor-to-center-anchor sum, while adding both 1.5 m endpoint stubs yields 25 m. A precise canonical segment ownership, endpoints, junction and chamber policy must be agreed before implementation; do not silently select one or change repeated-traversal difficulty formulas. Missing or ambiguous physical evidence must remain incomplete, not be replaced by zero.

**Bounded remediation proposal for review.** First add reproducible independent small-grid witnesses and explicit sizing outcome classification; then implement a proved constructive subset plus bounded, checked path-preserving transformations, retaining explicit unknown for the remainder. Integrate with allocation, resolved endpoints, chamber footprints and actual interface validation, and version every output-affecting generator/sizing identity. Separately settle the F-127 physical-span ownership contract and implement complete validated group lengths with appropriate cache/version and persistence compatibility, without changing difficulty formulas. Before closing, add representative production integration and physically independent regressions for parity, false-negative witnesses, higher-ranked unresolved allocations, chamber transitions, endpoint variants, path/clearance invariants, subdivision, shared junctions, chambers, portal policy, parallel edges, self-loops, endpoint stubs and incomplete evidence. Measure winding and bounded elapsed time against the baseline table; preserve Package A/B and all existing regressions. Live acceptance remains a product-owner gate, not a consequence of these diagnostics.

#### F-125/F-126 implementation evidence (tasks remain open)

The coordinated implementation preserves utilization-first sizing and the active-node minimum. Generation now distinguishes graph-level obstructions that are necessary to reject the requested graph instance (disconnected active graph, absent/equal endpoints, or a violated bipartite endpoint/color-count condition) from bounded search exhaustion. Parity is evaluated on the actual contracted adjacency graph; it is not inferred from the uncontracted grid when chambers or filtered interfaces change that graph. A completed residual DFS below its visit cap can certify no path for that finite graph; greedy failure, a visit cap, incomplete chamber assignment, or incomplete physical validation remains unresolved. Sizing retains unresolved candidates and returns `resource-limit` rather than claiming infeasibility or publishing a lower-ranked layout when an unresolved higher-ranked layout could change the result. The exact no-chamber uniform-width ordering still permits an immediate resource-limit result when its first unresolved candidate has no feasible incumbent.

For complete canonical rectangles, the generator retains row/column snakes and strip constructions and adds a high-winding construction for odd column counts and row counts congruent to 3 modulo 4 (at least 7 rows). Each two-row band is a Hamilton path: for odd width, the sequence alternates between the two rows at each column and ends at the opposite corner. Horizontally mirrored bands alternate their exit side, so consecutive bands join by one vertical edge. The final three rows use a row-serpentine path; because the number of preceding two-row bands is even, its entry is adjacent to the previous band's exit. This directly proves vertex coverage, uniqueness, orthogonal adjacency and the selected opposite-corner endpoints in this case. Reflections, rotations where square, and path reversal supply other endpoint orientations. Candidate selection maximizes turns among the available constructive paths and uses the seed to select deterministically among equal-winding paths; it does not add a maze difficulty metric.

Seeded bounded 2-opt/3-opt repairs reverse only internal path segments and are admitted only when each newly joined pair is an edge in the actual adjacency map. The original endpoints and vertex sequence are unchanged except for reversal within segments, so the resulting ordered sequence remains connected and spanning, with degree at most two and no detached cycle or branch. Bounded neutral moves are cycle-checked; small residual DFS has explicit visit caps. These checks do not prove a global winding optimum. Rectangular winding constructions and repairs that parse canonical cell IDs do not apply to contracted chamber nodes; chamber paths use the contracted graph and its filtered interfaces, and successful candidates still undergo independent physical validation. If the existing greedy chamber assignment cannot produce an assignment, sizing treats that result as incomplete rather than as proof that no assignment exists.

Final bounded comparison (single-run wall-clock samples; same declared configuration/seed/endpoints as the investigation when available). Straight-run entries are `{run length: count}`. Baseline values are from the investigation table above; a dash means baseline sizing did not complete or did not record that metric.

| Area / layout | Baseline: occupied footprint; nodes; area utilization; turns / density; straight runs; sizing ms | Remediation: occupied footprint; nodes; area utilization; turns / density; straight runs; sizing ms; physical result |
|---|---|---|
| 40 × 40, no chambers, middle, target 100 | 39 × 37 m; 342; 90.19%; 107 / 0.3147; distribution not recorded (233 straight nodes); 251 | 39 × 37 m; 342; 90.19%; 107 / 0.3147; `{1:62,2:8,3:11,4:1,5:6,6:4,7:2,8:2,9:5,10:2,11:1,16:2,17:2}`; 255.2; valid |
| 40 × 40, two chambers, middle, target 100 | 37 × 37 m; 302; 85.56%; 112 / not recorded; distribution not recorded (186 straight nodes); 465; valid | `resource-limit` on unresolved 19 × 19 / 18 × 19 chamber layouts; no selected footprint/topology metrics; 3,185.5; no physical candidate selected |
| 80 × 80, no chambers, same-side endpoints, target 100 | Sizing timed out/rejected the 39 × 39 allocation. An independent witness establishes 79 × 79 m, 1,521 nodes and 97.52% utilization; baseline winding/time were not recorded. | 79 × 79 m; 1,521; 97.52%; 77 / 0.0507; `{1:38,37:38,38:2}`; 2,201.8; valid |
| 80 × 120, no chambers, west–east, target 100 | 79 × 119 m; 2,301; 97.93%; 116 / 0.0505; `{1:58,38:59}`; 4,889; valid | 79 × 119 m; 2,301; 97.93%; 2,133 / 0.9278; `{1:2103,2:1,3:27,38:3}`; 5,089.2; valid |
| 160 × 80, no chambers, middle, target 100 | Sizing timed out; no selected result or topology metrics. | `resource-limit` because the higher-ranked 39 × 78 allocation remains unresolved; no selected footprint/topology metrics; 48; no physical candidate selected |

The 80 × 120 result improves winding while preserving its prior area utilization and dimensions, with about 4.1% higher single-run sizing time. The 80 × 80 fixed-endpoint witness is now selected and independently physically validated. The 160 × 80 result is an explicit bounded outcome, not a proof of infeasibility. The 40 × 40 two-chamber case no longer inherits the investigation's selected result: its higher-ranked unresolved layouts prevent an optimality claim. A separate production sizing regression continues to select and physically validate the small default two-chamber layout at the requested minimum. The existing chamber placement helper is heuristic; its inability to produce an assignment is now propagated as incomplete, and general larger chamber feasibility remains unsupported.

Compatibility identities are `topology-generator-v4` and `topology-sizing-v11`; they flow into the existing candidate generator compatibility identity used by persistence/cache checks. Structural metric definitions, F-127's physical-length defect and ownership questions, Package A/B, difficulty contracts and exact-route requirements are unchanged. Tasks 14.8 and 14.9 remain open for independent review and explicit approval; no Package C work is authorized here.

#### F-128/F-129 follow-up (implementation evidence; tasks remain open)

The product owner approved F-129 before implementation. The approved contract allows publication of a physically validated feasible allocation when bounded search leaves potentially higher-ranked allocations unresolved, but only with explicit `best-known` status. `proven-optimal` means all allocations that could outrank the selected allocation were conclusively resolved under the deterministic ordering. If search stops without any validated feasible allocation, the outcome remains `resource-limit`; unresolved work is never converted into infeasibility. The status is carried in candidate metadata, checked during project revalidation, shown in the rendered metrics and share text, and reconstructed by deterministic share links. These changes supersede the preceding section's historical statement that any unresolved higher-ranked layout blocks publication.

The endpoint-aware full-rectangle construction applies when the row count is even and at least four, the two distinct endpoints occupy opposite top/bottom boundaries in one column, and at least two columns lie on each side. The entire rectangle has equal checkerboard classes, and these endpoints have opposite colors, satisfying the necessary parity condition. For each side, widths are partitioned into bands of two or three columns. For an even-height band, traverse one boundary column, the bottom edge, then snake over the remaining columns and rows, closing across the top; this visits each band cell once and forms a Hamiltonian cycle. Remove one vertical edge on the cycle's inner boundary and replace a vertical path edge on the adjacent existing boundary by the two horizontal connectors and the remaining cycle path. This adds exactly the band cells, preserves a single spanning path and its original endpoints, and does not add branches. The construction proceeds outward band-by-band; the two- and three-column cycle forms provide available vertical attachment edges. The seed selects seam rows deterministically. This proves sufficiency only for the stated endpoint class; it is not a general rectangular-grid theorem and does not apply to contracted chamber graphs.

For the primary south/north-middle 80 × 80 m regression with 1 m walls, 1 m uniform/minimum corridors, 0.5 m increments and no chambers, the ordered 39 × 39 allocation is rejected by a certificate: it has 1,521 vertices with color classes 761 and 760, while both endpoints `(38,19)` and `(0,19)` lie in the minority class. A spanning path on this odd grid must have both endpoints in the 761-vertex majority class. The next 38 × 39 rectangle has 1,482 vertices, equal color classes, and endpoints of opposite colors `(37,19)` and `(0,19)`; the constructive proof above supplies a path. Production sizing selects and independently physically validates that same 38 × 39 layout for both the 300- and 1,400-node minima. Occupied bounds are 79 × 77 m, 95.05% area utilization and 96.25% minimum-axis utilization. Sizing took 3.23 s and 2.94 s respectively in the focused integration run.

The seeded path-preserving winding stage is retained. Candidate ranking now evaluates turn count, maximum straight-run length, straight-run variance and repeated eight-edge direction motifs, rather than turns alone. The 38 × 39 witness has 800 turns (54.05% of its 1,480 internal vertices). Its straight-run histogram is `{1:726,2:36,3:1,14:5,15:4,16:7,18:7,20:7,21:4,22:4}` (maximum run 22); the 1,474 overlapping eight-edge windows contain 70 distinct direction motifs and 1,404 repeats. This is a reproducible quality measurement and the remaining motif repetition is a limitation, not a claim of aesthetically optimal winding.

Additional bounded production checks pass. The 80 × 80 labyrinth with enabled 16 and 36 m² chambers selects a physically validated 22 × 15 contracted allocation with 323 active nodes and 76 × 78 m occupied bounds, marked `best-known`; sizing took 23.57 s. The 160 × 80 chamber-free case selects and physically validates 38 × 79 / 3,002 nodes with 159 × 77 m occupied bounds, also `best-known`; sizing took 11.85 s. The small 9 × 7 false-infeasibility witness, the 79 × 79 high-target witness, 39 × 39 parity rejection, and higher-ranked unresolved allocation behavior remain regression coverage. Chamber assignment is still bounded and heuristic; these successes do not establish feasibility for every chamber arrangement or endpoint pairing. Unresolved higher-ranked allocations outside the established construction class remain best-known or resource-limited according to whether a validated incumbent exists.

Compatibility identities are now `topology-generator-v5` and `topology-sizing-v12`, incorporated into the composed candidate-generator identity. Project JSON schema is now version 2 because candidate metadata records allocation optimality; older project schemas and candidates generated with earlier topology/sizing identities are rejected by the existing compatibility checks. Share links retain their compact schema and deterministically reconstruct the new status, while pre-v5/v12 generator links are incompatible. Package A/B, physical verification, canonical-route analysis, difficulty definitions and ranking eligibility are unchanged. Tasks 14.8 and 14.9 remain open for independent review; F-127 remains deferred.

#### F-130–F-132 randomized-construction investigation (baseline `8b71ef4`; research only)

The best-known F-129 publication direction is accepted provisionally for live use. This investigation neither closes nor changes F-129; tasks 14.8 and 14.9 remain open. No production topology algorithm, generator identity, candidate budget, endpoint policy, physical constraint, utilization rule, or Package A/B behavior changed.

**F-130 — strip-template diversity.** The current endpoint-aware `rectangularBoundaryPath` constructs a centerline and inserts full-height side-band cycles with seeded attachment rows. Its varied attachment positions change local details but retain a small family of global strip arrangements. Different candidate IDs, seed hashes, or seed strings count as no diversity unless the normalized undirected topology edge sets differ.

**F-131 — winding is not visual diversity.** `improvePathWinding` primarily accepts local two-/three-edge changes by turning gain and returns immediately at 90% turn density. The measured chamber-free paths were below that early-exit threshold (0.658 and 0.540 turn density), yet repeated eight-edge direction motifs remained high. Exact enumeration found zero legal 2-opt exchanges across the 20 sampled production paths; 10,000 randomized three-edge-cut/two-segment-reversal proposals per seed also accepted no move. This supports a 2-opt local-optimum observation for these finite paths, not a global-optimum claim. The 90% early exit was not the cause of their observed repetition.

**Measurement protocol.** The development-only harness in [the labyrinth research tools](../tools/labyrinth_research/README.md) uses the current production generator and sizing (`topology-generator-v5`, `topology-sizing-v12`) with the existing 1 m wall, 1 m corridor, 0.5 m construction increment, south-middle entrance and north-middle exit. Each chamber-free case uses the ten fixed seeds `labyrinth-diversity-01` through `labyrinth-diversity-10`, one fixed allocation, and the exact edge sets of the returned Hamilton paths. The 40 × 40 m case allocates 18 × 19 / 342 nodes over 39 × 37 m; the 80 × 80 m case allocates 38 × 39 / 1,482 nodes over 79 × 77 m. Edge-set Jaccard distance is `1 - intersection / union`; straight runs are maximal consecutive equal directions; eight-edge motifs use overlapping windows; motif repeats equal window count minus distinct motifs. Timings are local single-run measurements, not performance guarantees.

| Chamber-free case | Unique edge sets / 10 | Mean pairwise Jaccard distance (min–max) | Mean turns / density | Mean max straight run | Mean distinct / repeated 8-edge motifs | Horizontal / vertical edge fraction | Mean topology ms (max) |
|---|---:|---:|---:|---:|---:|---:|---:|
| 40 × 40 m, 18 × 19 | 10 | 0.1059 (0.0402–0.1315) | 223.8 / 0.6582 | 11.8 | 63.4 / 270.6 | 0.387 / 0.613 | 24.87 (30.58) |
| 80 × 80 m, 38 × 39 | 10 | 0.0581 (0.0214–0.0729) | 799.8 / 0.5404 | 21.9 | 69.5 / 1,404.5 | 0.294 / 0.706 | 302.99 (323.85) |

The pooled straight-run histograms over the ten paths were:

- 40 × 40: `{1:1900, 2:203, 4:16, 5:19, 6:26, 7:2, 8:37, 9:4, 10:20, 11:9, 12:12}`.
- 80 × 80: `{1:7260, 2:363, 4:1, 5:1, 6:3, 14:41, 15:32, 16:68, 17:16, 18:79, 19:18, 20:65, 21:23, 22:38}`.

Both cases had ten genuinely distinct edge sets, but their small mean pairwise distances and high motif-repeat counts show that distinct seeds alone do not provide substantial global variation. Exact 2-opt enumeration found no legal move for these paths; the bounded random three-edge-cut prototype also left all 20 outputs unchanged. The two-edge stochastic walk took a mean 0.91 ms / 2.87 ms and the 10,000-proposal three-edge prototype took 167.03 ms / 696.61 ms for 40 × 40 / 80 × 80. A fast-check property run passed 40 small even-row/odd-column fixtures, checking fixed endpoints, unique node coverage and orthogonal adjacency; its generated cases admitted no moves, so a separate 3 × 3 witness was added and verified one actual 2-opt change. This is finite implementation evidence, not a proof over all rectangles.

**Random coarse-tree / refined-cycle prototype.** A separate NetworkX 3.7 / Python 3.13.17 prototype builds a 19 × 13 coarse simple grid, generates ten trees per method, assigns each coarse vertex a 2 × 3 tile perimeter cycle, then splices adjacent cycles along each tree edge. The tested methods were Wilson loop-erased random walks, randomized Prim and randomized Kruskal. Every result was independently checked to have all 1,482 refined vertices, 1,482 edges, degree exactly two and one connected component. This gives a Hamiltonian cycle, not an accepted labyrinth path.

| Coarse tree method | Unique cycle edge sets / 10 | Mean pairwise Jaccard distance (min–max) | Mean turns / density | Mean max straight run | Mean distinct / repeated 8-edge motifs | Horizontal / vertical fraction | Mean cycle construction ms (max) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Wilson | 10 | 0.5462 (0.5158–0.5757) | 716.0 / 0.4831 | 18.3 | 465.5 / 1,016.5 | 0.662 / 0.338 | 18.91 (27.58) |
| Randomized Prim | 10 | 0.5540 (0.5246–0.5866) | 729.6 / 0.4923 | 18.8 | 449.5 / 1,032.5 | 0.646 / 0.354 | 10.66 (13.92) |
| Randomized Kruskal | 10 | 0.5459 (0.5158–0.5866) | 716.6 / 0.4835 | 15.2 | 461.7 / 1,020.3 | 0.657 / 0.343 | 27.49 (31.24) |

The cycle prototype's pooled straight-run histograms are recorded in its JSON output. For each tree edge, one perimeter edge is removed from each of two distinct cycle components and replaced with the two aligned cross-interface edges. Processing the edges of a coarse spanning tree therefore merges two components at each step; each splice preserves degree two. At completion, the refined graph is connected and 2-regular, hence one cycle. This justifies cycle coverage and connectivity for the implemented tile domain. Wilson, Prim and Kruskal produce diverse cycles in this finite experiment, but their output distributions are not asserted equivalent.

A cycle can become a fixed-endpoint path by deleting one cycle edge only when the two resolved endpoints are adjacent along that edge. The live south/north-middle endpoints are separated by the full design, so this simple cycle-to-path integration does not apply. A valid next construction must integrate designated terminal path tiles or use a proved recursive two-terminal path decomposition; those methods remain unproved and unimplemented. The 2 × 3 tiling also does not model contracted chambers. A chamber-aware construction would need a stable two-port chamber tile, exact admissible interfaces, preserved contracted node count and independent physical validation. Until these obligations are discharged, retain current constructive paths as feasibility fallbacks and return unresolved outside established cases.

Randomized recursive spatial decomposition remains an analytical candidate, not an executed prototype. Its usable invariant would require every subrectangle to have a proved spanning path with specified entry/exit ports; child paths could then be concatenated only across one available cross-interface edge, preserving the two outer terminals. Random cut placement could vary global structure, but each split must satisfy child checkerboard endpoint parity and actual adjacency, and a bounded failure to find valid ports is unresolved rather than infeasible. A split crossing a contracted chamber additionally needs chamber-aware ports and physical clearances. Those requirements prevent treating arbitrary randomized cuts or a spanning-tree cycle as a fixed-endpoint construction.

**Chambered representatives and physical checks.** The same harness physically validated selected current-generator outputs: the 40 × 40 m, 16-node-minimum case with the 16/36 m² chambers (15 × 11 grid, 149 contracted nodes, 39.5 × 38.5 m, `best-known`) and the 80 × 80 m, 100-node-minimum case with the same chambers (22 × 15 grid, 323 contracted nodes, 76 × 78 m, `best-known`). Each path covered all contracted nodes with exactly one fewer edge and passed independent physical validation. Sizing/topology/physical-validation timings were respectively 9.545 s / 13.66 ms / 65.62 ms and 24.479 s / 393.03 ms / 160.66 ms. The two chambered cases used the established `maze-default` seed and are representative checks, not a multi-seed chamber-diversity claim. A selected chamber-free stochastic 2-opt output also passed physical validation; it was unchanged because the baseline path had no legal 2-opt moves. Cycle prototypes were not physically validated or published because they do not satisfy the labyrinth path contract.

**Recommended next work and measurable acceptance criteria.** After independent review and explicit approval, prioritize a randomized tile-tree or recursive spatial-decomposition **path** construction with endpoint-specific terminal handling; do not further tune strip attachments or select solely by turn count. Compare the candidate and fallback on identical physical allocations, resolved endpoints and fixed seeds. Before publication or versioning:

1. Prove the constructor's exact supported endpoint/rectangle domain and each splice/decomposition invariant. For every generated path, check one connected spanning path, exact fixed endpoints, one visit per active corridor or contracted chamber node, degree at most two, and every edge against the actual contracted adjacency/interface map. Outside the proved domain, retain fallback or explicit unresolved status.
2. On each chamber-free 40 × 40 and 80 × 80 fixture, use at least ten fixed seeds and canonical edge sets. Require at least 8 distinct edge sets and mean pairwise Jaccard edge distance of at least 0.15; require the mean overlapping eight-edge motif-repeat rate to improve by at least 0.15 absolute from the same-fixture baseline (baseline rates 0.810 and 0.953); require the smaller horizontal/vertical fraction to be at least 0.35. Report turn density, complete straight-run histograms, motif counts and orientation balance separately; do not collapse them into a turn-only score.
3. Use at least three fixed seeds on each representative 16/36 m² chambered layout. Verify the contracted-node target, endpoints, chamber interfaces and physical clearance; independently physically validate each selected representative output. A failed chamber assignment or topology search remains unresolved, not infeasible.
4. On the same runner, keep mean topology-generation time within 2× the measured baseline mean (24.87 ms for 40 × 40; 302.99 ms for 80 × 80) and within existing resource limits. Do not increase candidate, DFS, route or physical-validation budgets to meet diversity targets.
5. Preserve deterministic reproduction for identical full inputs, stable edge identities, allocation ordering and best-known/proven-optimal semantics. Maintain the existing constructive path fallback; no candidate ID, seed hash, relaxed endpoint, node-coverage, physical-validation, unicursal or utilization requirement may count as acceptance.

**F-132 — completion-route resource limit.** The live report supplied for this investigation says the 80 × 80 m, 1,482-node labyrinth is navigation-reachability solvable, but exact completion-route reconstruction reaches its resource limit. This route-reconstruction observation was not reproduced or investigated here. Preserve it for targeted follow-up; do not increase the route budget arbitrarily or conflate navigation reachability with exact route reconstruction.

#### F-130/F-131 follow-up: randomized path-cycle splicing

The subsequent focused implementation is authorized for its proved construction class only. It adds `topology-generator-v6`; the earlier F-130/F-131 and coarse-cycle findings above remain historical evidence. F-127 and F-132 are unchanged, and tasks 14.8/14.9 remain open for independent review.

**Construction and proof scope.** The graph is finite, undirected and simple. The geometric candidate domain is a complete chamber-free rectangular grid of canonical `node-row-column` cells, an even row count of at least four, an odd column count of at least eleven, and distinct endpoints at the middle column of opposite top/bottom boundaries. Every orthogonal grid interface must be present in the actual adjacency map. The constructor also requires its generated strip path to have an available vertical host edge aligned to a 2-row tile band on each side; those guards are explicit, and failure declines this constructor. It chooses the least odd centered-strip width `s >= 5` for which `(columns - s)` is divisible by six; each side then has `(columns - s) / 2` columns, a positive multiple of three. For every odd column count at least eleven, this partitions both side regions into disjoint 2 × 3 tiles. The centered strip endpoints have at least two columns on either side, so the existing even-height rectangular path construction supplies its endpoint-bearing path. Its winding transformation preserves path endpoints and actual adjacency.

The strip path contains a vertical edge on each outer strip boundary: the fixed endpoints are not in those boundary columns, and the Hamilton path must cover all vertices of each boundary column. The implementation additionally requires at least one such edge aligned to a 2-row tile band on each side; this exact root-interface condition is checked, and failure declines the constructor. Each 2 × 3 tile is a six-vertex perimeter cycle. A seeded randomized Prim traversal makes a spanning tree over each side's tile grid. For the root tile, remove the selected strip edge and one inward perimeter edge of the cycle; add the two actual cross-interface edges and the remaining five-edge cycle arc. For each later tree edge, remove one existing path edge on the parent tile and the corresponding perimeter edge on the disjoint child cycle, then add the two checked cross-interface edges and the child's remaining cycle arc. A tile has at most one neighbor on each side, so a tree edge consumes a distinct perimeter interface; earlier splices cannot consume the edge needed for another neighbor on that same side.

Inductively, each splice replaces one path edge with a path through all six vertices of a previously disjoint cycle. It adds six vertices and six net edges, preserves simplicity, connectedness and the two original path endpoints, and leaves a single spanning path. The strip and tile regions are disjoint and partition the rectangle; the tile tree visits every tile exactly once. Thus completion covers every active cell. Every host edge, cycle edge, cross-interface edge and final consecutive path edge is checked against actual adjacency. No cycle is cut to create the requested endpoints: they are present in the initial strip path. Unsupported input, or a failed strip/interface guard, declines this constructor and retains the existing constructors; contracted chambers are outside this theorem.

The proof establishes correctness, not a diversity distribution. Seeded Prim selection and splice-interface choices are deterministic for the same effective seed. Output-changing behavior is versioned; allocation order, endpoint resolution, physical constraints, candidate budgets, best-known/proven-optimal status, and difficulty metrics are unchanged.

**Chamber-free measurements.** The development harness compares production v6 against frozen v5 results measured from baseline `d95f887`. Both use the same proven-optimal allocations, endpoint IDs, configuration, and ten seeds `labyrinth-diversity-01` through `labyrinth-diversity-10`. It also reconstructs each prototype path and asserts exact canonical edge-set equality with the production path, independently validates all 20 production outputs through physical geometry/navigation, and enforces 10/10 uniqueness, mean Jaccard distance ≥0.15, motif-repeat improvement ≥0.15 absolute, and topology time ≤2× the frozen baseline.

| Fixture / allocation / endpoints | Unique edge sets | Mean pairwise Jaccard, v5 → v6 | Mean 8-edge motif-repeat rate, v5 → v6 (absolute reduction) | Mean topology time, v5 → v6 (ratio) | v6 mean turns / density | v6 mean max straight run | v6 horizontal / vertical fraction |
|---|---:|---:|---:|---:|---:|---:|---:|
| 40 × 40 m; 18 × 19 / 342 nodes; `node-17-9` → `node-0-9` | 10/10 | 0.1059 → 0.3734 | 0.8102 → 0.3503 (0.4599) | 26.30 → 23.61 ms (0.90×) | 199 / 0.5853 | 11.5 | 0.4915 / 0.5085 |
| 80 × 80 m; 38 × 39 / 1,482 nodes; `node-37-19` → `node-0-19` | 10/10 | 0.0581 → 0.4652 | 0.9528 → 0.6469 (0.3059) | 301.68 → 343.54 ms (1.14×) | 633.6 / 0.4281 | 29.8 | 0.4840 / 0.5160 |

Both measured fixtures pass every hard gate. Orientation is diagnostic only; the close horizontal/vertical fractions are reported, not used as a rejection criterion. The complete pooled v6 straight-run histograms (run length: count over all ten paths) are:

- 40 × 40: `{1:1439,2:208,3:159,4:91,5:47,6:15,7:9,8:3,9:9,10:9,11:2,12:8,13:1}`.
- 80 × 80: `{1:3928,2:828,3:608,4:408,5:162,6:99,7:71,8:26,9:14,10:13,11:6,12:9,13:6,14:31,15:14,16:14,17:17,18:10,19:19,20:13,21:12,22:22,23:1,24:4,26:2,28:1,30:4,34:2,36:2}`.

The maximum observed run is 13 edges on 40 × 40 and 36 edges on 80 × 80; the latter is a visible long-run limitation despite meeting the diversity and motif gates. The harness also runs 40 seeded property cases over the 18 × 19 and 38 × 39 supported fixtures, checking endpoints, unique full coverage, actual orthogonal adjacency and deterministic reproduction. These finite checks supplement, but do not replace, the construction proof.

**Chambered layouts and fallbacks.** Contracted chamber interfaces do not form the proven 2 × 3 tile regions, so v6 declines this constructor and uses existing chamber-aware production logic. The 40 × 40 representative is 15 × 11 / 149 nodes (`best-known`); the 80 × 80 representative is 22 × 15 / 323 nodes (`best-known`). Each was exercised with `maze-default`, `path-cycle-chamber-02`, and `path-cycle-chamber-03`. For both layouts, `maze-default` produced a complete path and passed independent physical validation; the other two seeds remained explicitly unresolved in the existing chamber-aware constructor. These outcomes demonstrate preserved fallback behavior, not improved chamber diversity. General chamber feasibility and chambered multi-seed diversity remain unsupported.

**Compatibility and validation.** The output-changing topology identity advanced from `topology-generator-v5` to `topology-generator-v6`; existing composed candidate compatibility checks reject earlier topology identities. Project schema and sizing identity are unchanged by this path-construction change. Focused generator invariants/diversity/determinism, the 40 × 40 physical-validation regression, both 80 × 80 high-target physical regressions (300 and 1,400 nodes), project-sharing incompatibility, and candidate-identity tests pass. `tsc -b`, cached lint and cached format checks pass. Full suites, coverage and browser acceptance were not run. The later v7 identity and its independent validation are recorded below.

#### F-133 and chambered-search follow-up (baseline `57eee6b`)

This focused follow-up retains the v6 constructor as a guarded fallback and changes no allocation ordering, chamber assignment, node target, candidate/search budget, physical constraint, Package A/B behavior, difficulty contract, F-127, or F-132. The output-changing topology identity is now `topology-generator-v7`; project schema and topology-sizing identity are unchanged. Existing composed-generator compatibility checks reject prior topology identities.

**F-125/F-129 chamber-failure classification.** Reproduction of the six prior representative seed/layout combinations confirms sizing selects the same allocations: 40 × 40 m uses 15 × 11 / 149 contracted nodes with 16/36 m² chambers; 80 × 80 m uses 22 × 15 / 323 contracted nodes with those same chamber areas. Chamber assignment therefore did not fail. For the four previously unresolved seed cases, topology reported `unresolved`, not `proven-infeasible`; the actual contracted graphs passed connectivity and bipartite endpoint/color-count checks. Both sizes are below the 512-node cutoff for residual DFS. The generator's 64 greedy attempts found no path and its 100,000-visit residual search exhausted, so these were bounded Hamiltonian-search exhaustion, not certified graph obstructions. The successful `maze-default` path on each unchanged graph independently establishes that those graph instances are feasible.

For contracted graphs only, v7 uses a stable canonical (`maze-default`) search ordering and still applies the submitted candidate seed to path-preserving winding. It uses the existing 64 greedy-attempt and 100,000-visit limits; no budget is raised. All six original seed/layout cases now produce exactly one edge per contracted-node transition, preserve their resolved ordinary-corridor endpoints, cover every corridor and contracted chamber once, and pass independent physical validation including chamber interfaces and clearance. This resolves the four fixture failures without proving general chamber feasibility or multi-seed chamber diversity. Other chamber layouts can remain unresolved or prove a graph obstruction under the existing outcome contract.

**F-133 narrow mixed-width cycle tiling.** For a complete chamber-free rectangular grid with an even row count ≥4, odd column count ≥9, opposite top/bottom middle endpoints, complete orthogonal adjacency, and a constructible endpoint-bearing five-column strip, v7 first partitions each side into 2×2 and 2×3 tiles. The side width is `(columns - 5) / 2`; the constructor requires it to be an integer ≥2 and representable as a sum of widths 2 and 3. The same ordered tile widths are repeated in every two-row band, so each tile is a disjoint 2×2 or 2×3 region and the regions partition both side rectangles exactly. Their perimeter edges form simple cycles.

The five-column strip contains both fixed endpoints. On each side, a seeded randomized Prim tree spans the rectangular graph of tiles. The root is adjacent to the strip and its chosen vertical host edge is checked against actual adjacency; each tree edge removes one unconsumed parent-path perimeter edge and one edge of the disjoint child cycle, then adds the two actual cross-interface edges. Each tile has at most one neighbor in each cardinal direction, so the tree cannot consume the same tile-side perimeter interface twice. Vertical neighboring tiles have equal widths because the width sequence repeats by row band; horizontal neighboring tiles meet along the two-row boundary. Each splice joins the remaining child-cycle arc to the host path after removing the host and cycle edges. Inductively the result remains one connected spanning path with the original endpoints; the final sequence is checked for unique coverage and every edge is checked against the actual adjacency map. Unsupported dimensions, missing interfaces, or a failed strip guard decline this constructor and retain the prior v6 path-cycle constructor and existing fallbacks. This proof covers the stated guarded construction class, not arbitrary endpoints, holes, or contracted chambers.

**Chamber-free acceptance measurements.** The independent prototype checks side partition coverage, compatible splice interfaces, endpoint preservation and exact canonical edge-set equality with production. Forty fast-check seeds over the two established rectangles check full coverage, actual adjacency, endpoints and deterministic reconstruction. The original fixed ten-seed gates remain unchanged: 10/10 distinct edge sets, mean Jaccard distance ≥0.15, ≥0.15 absolute eight-edge motif-repeat improvement, topology time ≤2× frozen v5, and independent physical validation.

| Allocation | Backbone width / node share | Mean Jaccard distance | Eight-edge motif-repeat reduction vs v5 | Mean topology ms / v5 ratio | Mean / max-of-seeds maximum straight run | Localized motif repeats |
|---|---:|---:|---:|---:|---:|---:|
| 18 × 19 / 342 nodes; 39 × 37 m | 5 / 19 = 26.32% | 0.4859 | 0.4731 | 10.71 / 0.41× | 14.3 / 17 edges | Mean per-path local rate 0.0883; mean maximum 5×5-bin rate 0.2837 |
| 38 × 39 / 1,482 nodes; 79 × 77 m | 5 / 39 = 12.82% (190 of 1,482 nodes) | 0.5309 | 0.3586 | 88.13 / 0.29× | 31.4 / 36 edges | Mean per-path local rate 0.1052; mean maximum 5×5-bin rate 0.4933 |

Both layouts retain their prior allocations, active-node counts and area utilization (90.19% and 95.05% respectively); all 20 production outputs match the independent prototype and pass physical validation. Final timing includes direct ordered emission of the already-unique consecutive Hamilton-path edges, avoiding a repeated linear duplicate scan; edge IDs, ordering and interfaces are unchanged. The rerun remains within the original performance gate and is faster than frozen v5 on both fixtures. The former 9-column backbone occupied 23.08% of the 38 × 39 nodes; the new 5-column strip occupies 12.82%. Localized rates attribute each overlapping eight-edge direction motif to the 5×5 spatial bin containing its starting node; these are new diagnostics, not acceptance thresholds, and no baseline localized rate exists. Maximum straight-run length did not improve: the 80 × 80 mean per-seed maximum is 31.4 edges and the observed maximum remains 36. Reducing the strip width did not degrade established diversity or utilization, but long straight runs and localized repetition remain measurable limitations.

Focused production tests and the research harness cover the six chambered cases and the v7 chamber-free comparison. The final 38 × 39 two-seed diversity regression passes its existing 1,000 ms per-test limit; the six chambered physical regressions pass, and the chamber-free harness passes 40 property cases. Quick validation passes build, lint, formatting, strict OpenSpec validation and diff checks. The former v6 metrics and unresolved chamber outcomes above are historical; this section records the later v7 result. Tasks 14.8 and 14.9 remain open for independent review. F-127/14.10 and F-132/14.11 remain deferred and unchanged; full-suite, coverage and browser acceptance remain unrun.

#### Live labyrinth investigation, F-134/F-135 (baseline `d59b73f`)

The measurements below are bounded baseline investigation evidence. On 2026-12-05 the product owner approved the F-134 physical allocation contract and the F-135 development-only research scope recorded after the evidence. Approval authorizes Phase A production remediation and Phase B prototypes, but not production integration of a replacement chambered constructor. Tasks 14.8, 14.9, 14.12, and 14.13 remain open for independent acceptance; F-127/14.10, F-132/14.11 and F-133 also remain open.

**F-134 — nonuniform physical allocation quality.** The fixed-endpoint, chamber-free production sizing cases reproduce the reported layouts with no uniform corridor width configured:

| Request | Grid / active nodes | Occupied dimensions | Measured ordinary corridor-width range | Minimum-axis / area utilization | Status |
|---|---:|---:|---:|---:|---|
| 80 × 120 m | 59 × 2 / 118 | 80 × 119 m | 1–38.5 m | 99.17% / 99.17% | `proven-optimal` |
| 80 × 80 m | 26 × 4 / 104 | 79 × 79 m | 2–18.5 m | 98.75% / 97.52% | `proven-optimal` |

The allocation maximizes the current physical ranking, not useful topology density or balanced corridor widths. For 80 × 120, the 59-cell axis uses the 1 m minimum and the two-column axis absorbs almost all remaining width as 38.5 m passages. For 80 × 80, 4 × 26 attains the same 79 × 79 m physical envelope as several denser grids; `compareDimensions` breaks equal-quality ties toward fewer nodes, selecting 104 rather than higher-node alternatives. `compareAllocationQuality` is lexicographic: minimum-axis utilization, area utilization, then aspect difference. It does not rank maximum passage width, width balance, or topology density. A 38.5 m ordinary passage is room-like, contrary to the existing geometry contract's prohibition on oversized ordinary cells and broad unused interiors; the spec does not yet quantify that boundary or precisely order density and width balance. This is a normative acceptance ambiguity and an implementation quality defect, not evidence that the measured clearances are physically invalid.

The `proven-optimal` labels are sound only relative to the implemented deterministic ranking for the two reported 0.5 m-increment cases: every strictly higher physical-quality envelope is evaluated, and unresolved same-envelope topologies with more nodes do not outrank the selected result under the current tie-break. They do not prove that the result is balanced, topology-dense, or optimal under a revised product objective. `approximateAllocation` is called an approximation but, for the four user-requested cases, its dimensions exactly match `enumeratePhysicalGridAllocations`; both quantize the same axis-specific maximum clear widths, apply the same minimum enabled chamber `sqrt(area)` cap, make the same equal-width adjustment, and derive the same physical spans. The diagnostic matched the production enumerator on the selected grid and the first twelve ranked grids in each case.

The estimate is **not a valid upper bound for every accepted configuration**. A bounded boundary counterexample uses a 2 × 2 grid, no chambers, a 1 m minimum passage and wall, construction increment `9.000000090000001e-8` m, and 5.000000158400002 m square bounds. The diagnostic's estimate is 5.000000180000002 × 5 m, while `enumeratePhysicalGridAllocations` returns 5.000000180000002 × 5.000000180000002 m. `topologySizing.ts` uses a strict `< epsilon` equality test and subtracts a positive variation unconditionally; `physicalAllocation.ts` uses `<= epsilon` and suppresses that subtraction unless the variation exceeds epsilon. This disproves the estimator's general upper-bound invariant. The minimal witness has only one eligible grid and therefore does not itself demonstrate a wrong selected result or a false `proven-optimal` label from the full sizing search; such a selection regression remains unestablished. Nevertheless, the early-break proof is incomplete for accepted sub-epsilon increments. Before relying on it generally, align the tolerance/variation rules or supply a conservative bound for all accepted inputs, then add an independently derived pruning regression. The current early break also does not account for future width-balance or density criteria unless those are incorporated into the estimate and ordering.

**F-135 — chambered utilization and diversity.** With one 16 m² chamber, uniform 1 m corridors, 1 m walls, 0.5 m increment, minimum 100 nodes and south-middle/north-middle endpoints, the deterministic result for both 80 × 80 m and 40 × 80 m requests is a 27 × 19 grid, 505 contracted nodes and 39 × 55 m occupied dimensions. The 4 × 4 m chamber reserves nine grid cells which contract to one logical node (513 raw grid cells to 505 active nodes). Area utilization is 33.52% of 80 × 80 and 67.03% of 40 × 80; the 80 × 80 minimum-axis utilization is only 48.75%. Both are reported `best-known`, not `proven-optimal`.

The higher-ranked 39 × 39 chamber allocation is physically enumerable at 79 × 79 m with 1,513 active nodes, but topology generation returns `unresolved`. The reason is the fixed `nodeIds.length > 512` cutoff: after the guarded path-cycle and rectangular constructors decline the contracted graph, generation returns before the 64 greedy attempts and 100,000-visit residual search. In 40 × 80, the 39 × 19 / 733-node candidate hits the same cutoff. A 31 × 19 / 581-node allocation is also unresolved, sufficient to keep the smaller incumbent `best-known`; several nearby candidates report `proven-infeasible` from graph prechecks rather than search exhaustion. Those statuses are distinct: precheck results are not the cutoff, and unresolved does not establish that no path exists. At 505 nodes the bounded fallback is reachable and the selected topology is found and independently physically validated. Search-path/visit counters are not exposed, so the exact successful fallback branch for that 505-node path is not established by this diagnostic.

For the selected 505-node layout, five fixed seeds all generated the same 504-edge canonical topology (SHA-256 prefix `fa4e0666393580b9`; 1/5 unique edge sets; mean pairwise Jaccard distance 0). The 40 × 80 request with a different seed produced the same dimensions, chamber cells, resolved endpoint nodes and edge-set hash. Chamber assignment is seed-independent and the Hamilton search deliberately substitutes a fixed canonical seed whenever a contracted chamber is present. `improvePathWinding` still receives the submitted seed, but it does not produce different edge sets in these cases. Its numeric-ID guard is not the blocker here: every contracted node ID matches `node-<row>-<column>`. Nor is its 90% turn-density early exit: measured density is 0.2803. The bounded evidence establishes lack of effective seed diversity, but does not distinguish whether no legal seed-sensitive rewiring exists or different tie choices converge to the same final path.

Existing chambered acceptance evidence can conceal this underutilization. The v7 chambered fixtures establish successful physical validation for the six selected seed/layout cases, while `runChamberedLayout` reports unresolved seeds without asserting a minimum footprint utilization or distinct canonical edge sets. Sizing tests primarily enforce the minimum active-node target and physical bounds; they do not gate the large chambered 80 × 80 utilization or diversity demonstrated here. These are fixture/acceptance gaps, not proof that the current selected candidate is invalid. The 80 × 80 chamber-free density and ten-seed diversity gates remain untouched.

**Mathematically justified construction directions.** Do not treat arbitrary chamber-cell contraction as a supported rectangular tile decomposition. A scalable constructive subset can use a finite catalog of chamber-aware macro-patches: each special patch must have an explicitly verified Hamilton cycle/path through its contracted chamber node, with designated and physically valid boundary interfaces. Ordinary 2 × 2 and 2 × 3 perimeter cycles can be attached by a checked two-edge splice: remove one edge from the existing spanning path and one edge from the disjoint tile cycle, add the two actual cross-interface edges, and verify the resulting sequence is connected, spanning, endpoint-preserving and degree-at-most-two. Induction over a tree of patch adjacencies proves the invariant, with linear work in the emitted path once a valid partition/tree is selected. Unsupported chamber footprints or missing interfaces must remain unresolved; the proof must preserve interface identity and may not assume that contracting a multi-cell region automatically preserves a Hamilton path.

A separate exact alternative is frontier dynamic programming on a bounded-width decomposition, with states recording selected degree (0–2), endpoint use and connectivity partitions so closed subcycles are rejected and the final object is one path. A complete DP gives an exact result for its stated graph and width; its exponential dependence on frontier width means it must have a fixed supported width/resource bound and return `unresolved` outside it. Neither alternative authorizes a budget increase or a universal chamber-feasibility claim.

**Approved F-134 decisions (2026-12-05).** The effective maximum ordinary clear passage width defaults dynamically to `2 × minimumPassageWidthMeters` and remains derived until the user explicitly overrides it. The maximum applies only when uniform width is disabled; uniform width remains exact, and equal-width layouts remain eligible in nonuniform mode. Nonuniform ordinary widths are measured between opposing wall surfaces. Chamber interiors and genuinely localized expansions at actual junctions/turns are excluded from this maximum but retain independent physical checks; an extended or straight ordinary corridor cannot escape the cap by being labeled a junction or turning space. Conflicting or infeasible constraints fail explicitly; no minimum width, maximum width, increment, chamber requirement or target is relaxed.

Feasible allocations use the following deterministic lexicographic order: (1) maximize minimum-axis utilization; (2) maximize area utilization; (3) maximize active topology-node count after chamber contraction; (4) minimize ordinary width disparity, defined as maximum minus minimum ordinary clear passage width and excluding chambers and localized incidental expansions; (5) minimize footprint aspect-ratio deviation; (6) stable deterministic tie-breaks. This allocation ordering does not alter candidate difficulty formulas or ranking eligibility.

The `approximateAllocation` estimate is not a valid general upper bound. Preserve the exact sub-epsilon witness recorded above; no arbitrary epsilon adjustments or input-domain restrictions may be used to hide it. Pruning must be justified for every lexicographic component under accepted finite numeric inputs, construction quantization and JavaScript floating-point semantics. An estimate without a conservative bound is not a pruning basis. Bounded selection must be checked against an independent exhaustive small-case oracle, including boundary, sub-epsilon, chamber, equal-envelope, density-tie and width-disparity-tie cases. `best-known`, `proven-optimal`, unresolved, resource-limit and infeasible remain evidence-distinct; any unresolved candidate capable of outranking the selected allocation prohibits `proven-optimal`.

The maximum-width override and its derived-default state are part of the immutable submitted/rendered configuration, candidate identity, persistence, sharing, validation and worker input. Affected schema and algorithm identities must follow existing compatibility policy. The approved change preserves the existing physical validator and Package A/B route contracts, difficulty formulas and ranking eligibility.

**Approved F-135 research boundary (2026-12-05).** The primary development-only research prototype is chamber-aware macro-patch path/cycle splicing on the actual contracted adjacency graph, partitioned into compatible constructive regions and bounded irregular chamber patches. Every patch and splice requires explicit chamber entry/exit clearance, available physical boundary edges, local connectivity and compatible interface contracts. A mathematical composition argument must preserve one connected spanning path, distinct fixed resolved endpoints of degree exactly one, unique coverage of every active node and degree-two interior vertices. Exact bounded-width frontier dynamic programming is a secondary local solver only where the graph-width domain and complete degree/endpoint/connectivity state model are justified. Neither approach may increase existing budgets; physical validation, determinism and unresolved outcomes remain mandatory. The separately approved Package B implementation may reuse successful guarded research approaches; it does not close F-135/14.13 or satisfy independent acceptance.

The fixed research set includes the exact 80 × 80 and 40 × 80 one-chamber F-135 cases, unresolved 1,513-node and 733-node allocations, established 1,502-/1,497-node two-/three-chamber fixtures, and representative 80 × 120 and 160 × 80 cases. Use bounded staged experiments; independently establish feasibility; report every fixed seed, failure and unresolved outcome. The accepted representative benchmark is 100% physical validity and Hamiltonian invariant compliance for published candidates, 100% deterministic reproduction, at least 90% requested-area utilization, 10/10 distinct canonical edge sets over ten independent fixed seeds, mean pairwise Jaccard distance at least 0.15, every enabled chamber realized with achieved dimensions and areas, Maze/Hybrid exact-area preservation, endpoint preservation, and no regression against chamber-free diversity, motif-repetition, physical-validation, runtime or resource gates. For the retained 39 × 39 cases, preserve the 1,502-/1,497-node results at 79 × 79 m with approximately 97.515625% area and 98.75% minimum-axis utilization and the established ten-seed diversity evidence. The 90% target is not a universal constraint. Report success, utilization, active nodes, diversity, straight runs, localized motif repetition, elapsed time, resource consumption and unresolved cases; keep proofs distinct from finite empirical evidence and do not omit unsuccessful seeds.

F-133 remains open. Research whether spatially distributed endpoint-bearing regions can resolve it without a deterministic full-height central strip; do not merely narrow the existing strip. Do not close 14.8, 14.9, 14.12 or 14.13, reopen 12.4/12.5, or change F-127/F-132, Package A/B, difficulty, ranking eligibility or physical verification contracts under this authorization.

F-133 remains a separate visual limitation: do not further narrow the same five-column strip; investigate spatially distributed endpoint-bearing backbones in a later package. The reproducible bounded diagnostic is `node tools\labyrinth_research\physical_allocation_diagnostics.mjs`; it compares four fixed requests, five fixed chamber seeds, twelve ranked estimate/enumerator cases per allocation, and nearby higher-ranked chamber topologies without changing production code or search limits.

#### F-134 implementation and F-135 bounded prototype evidence

The approved F-134 contract is implemented in production. The effective ordinary clear-width maximum is dynamically derived as twice the minimum until explicitly overridden, is enforced for nonuniform allocations, and does not change exact uniform-width behavior. The value and derived/override state flow through validation, the sidebar, immutable snapshots, candidate identity, worker inputs, persistence and sharing. Allocation ranking now follows all six approved lexicographic criteria. The former approximate estimator is ordering-only; it no longer prunes, so no unproved estimate or floating-point adjustment can eliminate an allocation. The independent small-case oracle retains the exact sub-epsilon counterexample and tests boundary, chamber, equal-envelope, density and disparity cases. The maximum width is measured as ordinary clear passage width; physical validation remains independently authoritative for chambers and localized expansions.

The fixed-seed production reproductions are:

| Request | Grid / contracted active nodes | Occupied dimensions | Ordinary clear-width range | Minimum-axis / area utilization | Allocation status | Sizing / total elapsed |
|---|---:|---:|---:|---:|---|---:|
| 80 × 80 m | 26 × 39 / 1,014 | 79 × 79 m | 1–2 m | 98.75% / 97.52% | `proven-optimal` | 1.91 s / 3.07 s |
| 80 × 120 m | 58 × 39 / 2,262 | 79 × 117 m | 1–1 m | 97.50% / 96.28% | `best-known` | 6.42 s / 11.23 s |

No measured ordinary width exceeded the derived 2 m maximum. Equal-envelope density and width-disparity ties are included in ranking regressions. The 80 × 120 result remains `best-known`; it is not represented as a global optimum. Compatibility identities advanced to `topology-sizing-v13` and project/share schema version 3. Tasks 14.8, 14.9 and 14.12 remain open for independent acceptance; this evidence does not change Package A/B, difficulty, ranking eligibility or physical verification.

The F-135 work remains a development-only prototype in `tools/labyrinth_research/chamber_macro_patches.mjs`; it is not integrated into production. In a finite simple undirected graph, deleting one host-path edge splits the host into two path components, while deleting one edge from a vertex-disjoint cycle leaves a third path component. Adding two distinct available cross-edges, one from each cut host endpoint to a different cycle-path endpoint, joins the three components into one spanning path. The original host endpoints and internal degrees are preserved, conditional on both inputs already being valid and all interfaces existing in the actual graph. A 6 × 6 contracted-graph witness composes a 20-node host path with a 13-node cycle patch containing one contracted 2 × 2 chamber node; the resulting 33-node path has unique coverage and uses only available graph edges. This synthetic witness has no physical geometry or clearance evidence. An exact degree/connectivity frontier DP separately solved a 36-node 6 × 6 graph at frontier width 7, with fixed endpoints in one column and coverage across all six columns. This is a finite F-133 witness, not evidence for large-grid construction. The seeded abstract composition property passed 40 orientation/rotation cases. The DP has a width limit of 8 and an 8,192-state frontier limit; unsupported cases return `unresolved`.

On the exact one-chamber 80 × 80 and 40 × 80 requests, sizing selected 27 × 19 / 505 contracted nodes at 39 × 55 m, with one 16 m² chamber and `best-known` status. Area utilization was 33.52% and 67.03%, respectively. For each request, ten fixed-seed production baselines were deterministic and physically validated 10/10 times, but all ten produced the same canonical edge set (1/10 unique; mean Jaccard distance 0). The 64-patch local rewrite found no distinct path for any seed (0/10 modified prototype candidates); therefore prototype success, prototype diversity and pairwise distance are not established. Baseline contracted-centroid direction metrics were 140 turns, 141 straight runs with histogram `{1:88, 2:8, 3:8, 4:2, 5:4, 6:2, 7:7, 8:5, 9:8, 10:1, 17:1, 18:1, 19:1, 20:2, 23:1, 24:2}`, maximum run 24 and localized motif repetition 158. These are not physical corridor lengths. Mean sizing times were 2.66 s and 1.67 s; mean baseline topology times 15.5 ms and 19.1 ms; mean patch-search times 4.74 ms and 4.67 ms. Both complete contracted graphs exceed the DP width limit (width 21).

The 1,513-node 80 × 80 and 733-node 40 × 80 allocation enumerations completed at 79 × 79 m and 39 × 79 m, respectively, but topology generation was unresolved; graph frontier widths 41 and 21 exceed the DP limit. No infeasibility or physical candidate is claimed for either. The existing two-chamber 80 × 80 fixture generated and independently physically validated 482 nodes at 49 × 43 m (16/24 m² chambers, 32.92% utilization; 36.1 s; width 26). The two-chamber 80 × 120 case generated and physically validated 478 nodes at 41 × 51 m (16/24 m² chambers, 21.78%; 77.0 s; width 22). Two repeated 160 × 80 sizing attempts returned `resource-limit` after 55.5 s and 50.8 s; neither established an allocation or proves infeasibility. The matrix records bounded frontier transition counts; peak memory was not measured, and cancellation was not experimentally exercised. These outcomes fail the representative utilization/diversity research benchmarks and leave F-135 and F-133 open.

#### Joint placement follow-up and F-134 soundness audit (baseline `ca0b7a5`)

The supplied live three-chamber regression is 80 × 80 m, 1 m walls, uniform 1 m passages, 0.5 m increment, 16/24/36 m² chambers, labyrinth mode, at least 100 active nodes, south-middle entrance and north-middle exit, standard solvability, Generate Once and absent progression. Its reported output is 39 × 41 m, 344 active nodes, candidate `candidate-0-13eb2231cd921c8a`, and 24.984375% area utilization. The exact seed is absent from available evidence; it was not reconstructed or replaced. The research-seed 39 × 41 m experiment below produced 334 nodes and is not a reproduction of that candidate.

A separate exact live regression is reproducible from seed `3ec0ee77a0d084e0359e26261cf2f172`; it is not the earlier 16/24/36 m² case. With three enabled 16 m² chambers and the same 80 × 80 m physical settings, production provenance is `topology-generator-v7` / `topology-sizing-v13` (candidate identity `candidate-0-b5683f07e691db69`). Sizing selects a 21 × 11 grid with 207 active nodes at 23 × 43 m, `best-known`, and 15.453125% area utilization. Production geometry construction reports no issues and independent physical navigation validates the candidate. The supplied 0.0412 m corridor-length value remains an F-127 observation and was not recomputed. The exact reproduction is captured by `physical_allocation_diagnostics.mjs --exact-live-three-chamber`.

The exact run's complete candidate algorithm identity is `seed-resolution-v1+endpoint-placement-v1+topology-generator-v7+orthogonal-construction-v13+physical-navigation-v12+topology-sizing-v13+progression-anchor-resolution-v4+progression-semantics-v3+typed-portal-placement-v3+finite-state-verifier-v7+difficulty-evidence-adapter-v2+canonical-completion-route-v2+structural-complexity-v2+designated-wall-selection-v2+modification-candidates-v2`. Its submitted configuration was labyrinth / standard-solvable / Generate Once, 80 × 80 m, 1 m wall and minimum/uniform passage, 0.5 m increment, minimum 100 active nodes, south-middle entrance, north-middle exit, absent progression, and three enabled 16 m² chambers.

The development-only `--joint-bands` experiment used production physical-allocation enumeration and construction/validation, four placement trials per case, at most 64 local solver calls per placement, frontier width 8, 8,192 states and band height 4. It did not increase search budgets. All five constructor cases remained unresolved; no new candidate passed physical validation.

| Case / seed | Baseline allocation and utilization | Placement work / local states | Elapsed | Outcome |
|---|---|---:|---:|---|
| 1,513 nodes, 80 × 80 / `maze-default` | 79 × 79 m; 97.515625%; frontier width 41 | 4 × 64 calls; 1,287,364 states | 4.983 s | All four placements hit the local-call cap |
| 733 nodes, 40 × 80 / `maze-default` | 39 × 79 m; 96.28125%; frontier width 21 | 4 × 64 calls; 552,388 states | 1.891 s | All four placements hit the local-call cap |
| 505 nodes, 80 × 80 / `maze-default` | 39 × 55 m; 33.515625%; frontier width 21 | 4 × 64 calls; 417,816 states | 2.157 s | All four placements hit the local-call cap |
| 482 nodes, two chambers, 80 × 80 / `f135-macro-patch-research` | 49 × 43 m; 32.921875%; frontier width 26 | 4 × 64 calls; 492,186 states | 4.765 s | All four placements hit the local-call cap |
| Three chambers, fixed 39 × 41 m shape / `f135-macro-patch-research` | Sampled allocation had 334 nodes; 24.984375% | 4 placement tuples; two had no physical allocation, two had no bounded band/interface partition; 0 DP calls | 27 ms | Unresolved; not the supplied 344-node candidate |

The ten selected-stage seeds for each one-chamber 80 × 80 and 40 × 80 case were `maze-default` and `f135-macro-seed-02` through `f135-macro-seed-10`. In both cases the prototype produced 0/10 distinct candidates; the production baseline was deterministic and physically valid 10/10 times, but all ten runs shared one canonical edge set (1/10 unique, mean Jaccard distance 0). For the five joint-band cases, the unsuccessful seeds are the ones shown in the table; their outcome is unresolved, not infeasible. The cancellation probe cancelled on its first frontier check with zero states visited. Peak Node-process RSS was 720,780 KB; this includes the Vite harness and is not an isolated solver measurement.

For a finite simple undirected graph with a Hamiltonian path `P` and a vertex set `S` contracted to one vertex, the projection of `P` is a Hamiltonian path in the quotient only if `S` is one contiguous interval in `P`; this condition is also sufficient for that particular path projection. If `S` is visited in multiple separated intervals, its image repeats the contracted vertex. Lifting a quotient path back through a chamber patch additionally requires a spanning path through the patch between the exact selected entry and exit interface vertices (one interface for a path endpoint), with all interface edges present and compatible. A rectangular shape or connected induced subgraph alone does not establish those terminal-constrained Hamilton paths. Checkerboard endpoint parity is necessary on rectangular grid patches, not sufficient for arbitrary ports. Physical wall, clearance, chamber-area, overlap, endpoint and navigation validation remains an independent obligation; no joint prototype candidate satisfied it.

The F-134 audit identified two soundness gaps beyond removal of estimate-based pruning. First, rounded floating-point sums and products can both overstate or understate the exact binary-rational area comparison. The production guard compares finite chamber areas and the design-area product exactly as represented by their IEEE-754 inputs; no length-valued geometry epsilon is added to this square-metre comparison. Focused regressions cover exact equality, adjacent representable chamber areas, floating-point overflow, reversed rounded ordering and rounded equality hiding an exact excess. Geometric coordinate tolerances remain unchanged and continue to apply to their established geometric predicates. Second, `assignChambersToTopology` selects one deterministic location per chamber rather than enumerating all allowed locations, and a single generated topology failing construction or physical validation does not prove that no alternative topology/placement is feasible. Sizing marks chamber-bearing allocation enumeration incomplete and treats candidate-specific construction/physical failures as unproven, preserving `best-known`/`resource-limit` semantics without changing allocation ranking or budgets. Focused regressions cover both area boundaries, placement incompleteness and candidate-specific physical failure.

The approved necessary area predicate is:

`Σ enabled chamber areaMetersSquared ≤ config.widthMeters × config.depthMeters`

Each finite JavaScript `number` is interpreted as its exact IEEE-754 binary-rational value for this comparison. It is not a physical packing certificate: overlap, wall footprints, chamber placement, usable interiors and constructability remain separately checked. In particular, exact equality or floating-point overflow in the ordinary rounded sum/product does not change the result of this necessary-area comparison.

The remaining early exclusions are: validated input-domain checks; the necessary minimum-cell-span rectangular capacity bound; the necessary total-chamber-area versus design-area bound; and, when construction increments are configured, an increment-aligned chamber-dimension search that returns `infeasible` only after complete enumeration. Grid, cell, allocation, room-combination and physical-check caps, non-enumerated chamber placements, generator search exhaustion, and incomplete physical verification remain `resource-limit`, `unresolved` or `best-known`, not infeasibility. The allocation estimate is still ordering-only. No conservative admissible bound was established for all six ranking components, so no additional production pruning or search-budget increase was made. Extreme IEEE-754 and geometry-epsilon interactions outside the regression remain a review limitation.

#### Exact regression, exact-area review and cycle-tree alternative

The bounded joint-band prototype was also run on the exact 207-node, three-chamber live regression using its supplied seed and the production allocation enumerator. Of four placement trials, the first reproduced a 23 × 43 m / 207-node allocation, but its local constructor exhausted the unchanged 64-call limit after 33 attempted compositions and 19,506 visited states (32 local compositions were conclusively infeasible); it returned `unresolved`, not a path. The other three placements had no physical allocation under the enumerator. No prototype candidate reached geometry construction or independent physical validation. This is a separate exact-seed failure result, not a reconstruction of the earlier 344-node candidate.

The approved correction removes the dimensionally inconsistent length epsilon from the exact area predicate. `chamberAreasExceedDesignArea` now compares the exact binary-rational sum of accepted finite chamber-area inputs directly with the exact binary-rational product of the configured width and depth. The focused regressions check equality, the adjacent representable values below and above 1 m², ordinary floating-point sum/product overflow, rounded equality hiding a positive exact excess, and the previous rounded-order reversal. For the rounded-equality witness, the chamber areas are `1`, `2^-53`, and `2^-53` m²: ordinary summation rounds to exactly `1`, while the exact sum is `1 + 2^-52` m². An independent Python `fractions.Fraction.from_float` check confirmed the exact comparison. For the overflow equality witness, both ordinary JS operations produce `Infinity` while the exact rational values are equal. No geometry-coordinate tolerance changed. This remains a necessary area screen, not proof of packing or physical feasibility.

The separate NetworkX cycle-tree prototype uses a seeded spanning tree of compatible 2 × 3 patches. Each patch is a six-node perimeter cycle. For every tree link, it removes one distinct cycle edge from each of the two patch components and adds two actual orthogonal crossing edges, paired so every splice endpoint retains degree two. Inductively, each splice merges two disjoint cycles into one cycle; a spanning tree over a complete, disjoint patch partition therefore gives one connected spanning 2-regular graph, hence a Hamiltonian cycle. This proof is conditional on every patch cycle spanning all its assigned active nodes, every paired interface existing, and no removed edge or node being reused. At completion, verify exact coverage, connectivity and degree two independently; physical clearance and chamber feasibility are separate checks.

On the 38 × 39 chamber-free grid, ten fixed seeds for each of Wilson, randomized Prim and randomized Kruskal produced 10/10 distinct cycles, with mean pairwise Jaccard distances 0.5462, 0.5540 and 0.5459. This is cycle-only empirical diversity, not a maze-candidate success or a comparison against endpoint-bearing V7 output. The tile catalog requires dimensions aligned to 2 × 3 and contains only six-node patches; it neither covers arbitrary odd active-node totals nor supplies mixed-size, chamber-compatible or terminal-path patches. Joint placement, actual chamber interfaces and physical validation were not performed by this constructor.

A single cycle-edge deletion cannot select arbitrary prescribed endpoints: the resulting path endpoints are exactly the endpoints of the deleted edge. The checked 2 × 3 witness has a valid Hamilton path from `(0,0)` to nonadjacent `(1,2)` but no edge between those terminals; no cycle cut can produce that path. A fixed-endpoint construction therefore needs specialized endpoint path patches or a separate proof-preserving path composition, not an arbitrary cycle cut. On an uncontracted rectangular grid, bipartite parity is necessary: an even-order Hamilton path has opposite-color endpoints, while an odd-order one has both endpoints in the larger color class. For contracted chamber graphs, do not import those grid parity conclusions without checking whether the actual contracted adjacency is bipartite and computing its color classes; contraction can change that property. Every proposed patching still must prove full active-node coverage, connectivity, endpoint preservation, interior degree two, and exact interface adjacency before independent physical validation.

Compared with V7, the cycle-tree experiment does not satisfy the fixed south/north endpoint path contract and does not address the exact three-chamber allocation. V7 produces the exact live candidate above but at only 15.453125% area utilization. The earlier bounded local macro-patch rewrite produced no distinct one-chamber outputs, and the joint-band method remained unresolved on its fixed cases; its exact-seed run exhausted the unchanged call cap. The 1,513-node and 733-node allocations remained unresolved at frontier widths 41 and 21, beyond the DP width limit 8; the cycle-tree prototype was not shown to construct paths on either chambered graph. The second-pass checks and current status are recorded next; no constructor is integrated, and 14.13/F-133 acceptance gates remain open.

#### Second-pass constructive patch research (baseline `33f8603`)

**Conditional composition proof.** Let `P` be a Hamiltonian path on a finite vertex set `A`, with fixed endpoints `s,t`, and let `Q` be a vertex-disjoint Hamiltonian path on `B`, with endpoints `a,b`. Delete an internal edge `uv` of `P`; this splits `P` into two disjoint path components containing `s` and `t`. If the actual graph has either pair of distinct cross-edges `{ua,vb}` or `{ub,va}`, adding that pair and all of `Q` joins the three path components into one path on `A ∪ B`. The result has endpoints exactly `s,t`, visits every vertex once, is connected, and has degree 1 at `s,t` and degree 2 at every other vertex. For a cycle patch `C`, delete one cycle edge to obtain `Q`; its two endpoints must match the two cross-edges. This proof assumes the input paths/cycle are already spanning and valid, the patch vertex sets are disjoint, and the selected edges are present in the actual contracted adjacency with physically valid interfaces. It proves composition only after those premises are established; it does not prove that a suitable cut or interface pair exists.

**Independent finite oracle.** `python tools\labyrinth_research\constructive_patch_oracle.py` ran under Python 3.13.17, NetworkX 3.7, and Z3 5.4.1, with a 5 s Z3 timeout per query. Z3 classified 2 × 2 and 2 × 3 rectangle cycles satisfiable, the 3 × 3 cycle unsatisfiable, and a 3 × 3 prescribed-endpoint path satisfiable for same-color terminals but unsatisfiable for opposite-color terminals. NetworkX independently checked every returned witness. On a 4 × 4 grid with the central 2 × 2 cells contracted into one chamber node, the 13-node graph had a Hamiltonian cycle and a Hamiltonian path between `r0c0` and `r0c3`; the contracted chamber's eight neighboring logical nodes retained their raw cell-boundary interface pairs in the report. These synthetic interface records contain no wall, width, or clearance evidence.

For a fixed four-node host path and disjoint four-cycle, the oracle exhausted all 16 subsets of the four possible edges joining the cut host endpoints to the cut cycle endpoints. The composition rule predicted 7 satisfiable interface subsets; Z3 independently returned exactly 7 satisfiable Hamiltonian-path cases, with zero mismatches, and NetworkX verified the constructed endpoint-preserving witness. This finite check validates that model only; the general invariant follows from the three-component path argument above.

The 5 × 6 odd-residual example was tiled arithmetically by four 2 × 3 cycle patches and one 1 × 6 path strip. Z3 verified each patch and the strip path. The whole 5 × 6 graph has a directly constructed snake Hamilton path from `(0,0)` to `(4,5)`, independently validated by NetworkX. Z3's separate whole-grid query timed out at 5 s (`unknown`), not `unsat`. The residual strip's only two perimeter crossings to the upper 4 × 6 region are at `(3,0)` and `(3,5)`, which are not adjacent; therefore this particular one-cycle-edge-cut composition cannot attach the strip endpoints. This is a counterexample to that naive port choice, not a counterexample to Hamilton-path existence or to all possible mixed-patch compositions. The 3 × 3 result demonstrates why odd-node regions need endpoint-bearing path patches rather than cycles. Bipartite parity was not applied to the contracted chamber graph.

**V7 comparison and fixed-case outcomes.** On the exact 80 × 80 and 40 × 80 one-chamber requests, the V7 baseline selected the same 27 × 19 / 505-node, 39 × 55 m, 16 m²-chamber allocation (`best-known`) at 33.515625% and 67.03125% area utilization. The fixed ten-seed set was `maze-default` and `f135-macro-seed-02` through `f135-macro-seed-10`. Each baseline was physically valid and reproducible in 10/10 runs, but each request had only one canonical edge set. The bounded patch rewrite changed 0/10 paths and published 0/10 alternatives; all outcomes were `unresolved` for diversity, not physical failures. Mean V7 topology times were 19.94 ms / 16.12 ms and patch-search times 6.11 ms / 5.18 ms; 14.1 patches and 74 frontier states were examined on average. Contracted-coordinate baseline metrics were 140 turns, 141 straight runs, maximum run 24 and localized motif repetition 158. Process maximum RSS was 578,104 KB including Vite.

The 1,513-node 80 × 80 and 733-node 40 × 80 allocations were completely enumerated at 79 × 79 m and 39 × 79 m. Current outcomes remain `unresolved`, with frontier widths 41 and 21 against the unchanged width-8 bound; 0 frontier states were explored because each width exceeded the supported bound. The run did not establish infeasibility, produce a candidate, or permit physical validation; elapsed diagnostic time was 47.4 ms and 10.0 ms.

For exact seed `3ec0ee77a0d084e0359e26261cf2f172`, the research run preserved the 21 × 11 / 207-node, 23 × 43 m allocation and its 15.453125% area utilization. Of four placement trials, one matched the production allocation but exhausted the unchanged cap of 64 local calls after 33 compositions and 19,506 states (32 local cases were conclusively infeasible); three placements had no physical allocation. The overall result was `unresolved`, no alternative reached physical validation, and no infeasibility is inferred. Elapsed time was 219.4 ms; maximum process RSS was 369,364 KB including Vite. The retained V7 candidate remains independently physically valid; the prototype did not reproduce or improve it.

**Established construction and next steps.** The Wilson/Prim/Kruskal 2 × 3 cycle-tree method was rerun on 38 × 39 (1,482 nodes), ten seeds per method: all three methods produced 10/10 distinct Hamiltonian cycles with mean pairwise Jaccard distances 0.5462, 0.5540 and 0.5459. This establishes cycle diversity only; these cycles do not satisfy the fixed-endpoint path contract and the method does not handle chamber contraction, odd residual strips, or physical validation. The 2 × 3 nonadjacent-terminal counterexample remains decisive against deleting an arbitrary cycle edge to meet prescribed endpoints.

Recommended next research is a port-indexed finite patch catalog on the actual contracted graph: store each chamber's entry/exit vertices and every physical boundary-interface identity separately; enumerate exact endpoint-constrained paths and cycles for each patch; and compose only when the chosen cut and both interfaces match. Add mixed-size/residual regions only with a proved port rule, and use small exhaustive/SMT oracles to check coverage, endpoint identity, connectivity, degrees and interface existence independently. Pass all assembled candidates through existing physical construction and navigation validation. Continue to treat exhausted bounds as unresolved, retain current budgets and ranking/physical contracts, and keep every acceptance gate open. No production constructor integration is authorized by this evidence; stop here for independent review.

#### Boundary-connectivity-state follow-up (baseline `51b0fc8`)

**Research basis and applicability.** Itai, Papadimitriou and Szwarcfiter give necessary-and-sufficient endpoint conditions and a constructive strip-stripping/splitting algorithm for rectangular grid graphs (SIAM Journal on Computing 11(4), 676–686, 1982, [Theorem 3.2 and §3.3](https://doi.org/10.1137/0211056)). They also show Hamilton path/cycle NP-completeness for general grid graphs in §2. Their rectangular theorem applies to a complete rectangular grid with the stated endpoints, not to an arbitrary hole pattern or a graph where a multi-cell chamber has been contracted to one logical vertex. The general NP-completeness result does not by itself prove hardness for this repository's narrower chamber-contracted graph class.

Transfer-matrix methods count Hamiltonian walks on rectangular strips by retaining connectivity information at a moving boundary; Jensen's exact enumeration reached width 15 (Computer Physics Communications 142(1–3), 109–113, 2001, [DOI](https://doi.org/10.1016/S0010-4655(01)00340-X)). Bounded-treewidth dynamic programming provides the corresponding decision framework (Bodlaender, LNCS 317, 105–118, 1988, [DOI](https://doi.org/10.1007/3-540-19488-6_110)); connectivity-state improvements still have exponential dependence on width (Cygan et al., ACM Transactions on Algorithms 18(2), Article 17, 2022, [DOI](https://doi.org/10.1145/3506707)). These sources support degree/endpoint/connectivity states and exactness for a bounded decomposition, not an unrestricted-width or chamber-feasibility claim. In a hierarchical two-dimensional split, separator interfaces grow with region scale unless a restricted constructive grammar bounds the ports; a generic connectivity partition table cannot be assumed constant-size.

**Composition contract.** Partition the actual contracted graph into disjoint patch vertex sets whose union is exactly the active vertex set. A patch state is a spanning forest of vertex-disjoint simple paths covering its patch; every path end is identified either as one of the two resolved global terminals or as a named boundary port. Each port names the exact neighboring patch, contracted edge and physical interface, and each patch state records the pairing of its path ends. A composition may consume a port pair only when both sides name the same actual edge and its physical opening/clearance is valid. Every nonterminal vertex must finish at degree two; the two fixed terminals must finish at degree one; all ports must be consumed exactly once. Maintain a disjoint-set over partial path components and reject any join whose endpoints are already in one component. If all joins only merge distinct path components and the final union has one component, the union is connected, covers every active vertex, has exactly two degree-one vertices and all remaining degrees two; therefore it is one Hamilton path with the original endpoints. This is a conditional composition proof: it does not establish that a compatible selection exists, that a chamber has a usable physical interface, or that a contracted chamber route lifts to valid constructed geometry.

**Exhaustive and solver check.** Run `.venv-math\Scripts\python.exe tools\labyrinth_research\boundary_state_composition.py --models 10 --timeout-ms 5000`. Under Python 3.13.17, NetworkX 3.7 and Z3 5.4.1, exhaustive local catalogs visited 16, 128 and 4,096 edge subsets for 2 × 2, 2 × 3 and 3 × 3 patches and found 81, 347 and 1,900 distinct port-pairing states, respectively; the largest represented five disjoint path segments. A Z3 model with degree constraints, an integral connectivity flow and acyclic local patch edges found ten distinct 24-node Hamilton paths on a 4 × 6 grid partitioned into four 2 × 3 patches. Each used at least two disjoint segments in the designated top-left patch; all ten retained fixed endpoints, covered every vertex exactly once, passed the explicit port-pairing/union-find check and were independently reconstructed and validated by NetworkX. Their mean pairwise Jaccard distance was 0.3994; turns ranged 11–18, maximum straight runs 3–5 edges, and the 5 × 5-bin eight-edge motif-repetition count was zero on this tiny graph. A repeated run reproduced all ten canonical edge-set hashes. This demonstrates that seeded solver model selection can produce genuinely different paths without prescribing a central strip on this small synthetic graph; it is not evidence that a scalable seeded patch-selection algorithm exists.

The local pairing-state counts grew from 347 at 2 × 3 to 1,900 at 3 × 3; these are finite measured catalogs, not an asymptotic proof. The oracle took 5.57 s total, mean Z3 query time 22.3 ms (maximum 23.3 ms), and 557,669 bytes peak Python-traced allocation; `tracemalloc` excludes native Z3 memory. Its cancellation probe returned `cancelled` after two catalog checks and discarded partial results. The graph contains raw grid edges only: physical validity, chamber area/utilization and clearance are not applicable to these witnesses, and the localized-motif number is not comparable to production-scale measurements.

**Same-configuration comparison and limitation.** At this baseline, the retained V7 selected-stage rerun again used the exact 80 × 80 and 40 × 80 one-chamber configurations, `maze-default` plus `f135-macro-seed-02` through `f135-macro-seed-10`. Each selected the 27 × 19 / 505-node, 39 × 55 m, 16 m²-chamber allocation (`best-known`), at 33.515625% and 67.03125% area utilization. V7 was physically valid and deterministic for 10/10 seeds on each request, but all ten paths had the same canonical edge-set hash (`fa4e0666393580b9`). The retained local patch rewrite changed 0/10 paths in either case. Rerun mean topology / local-patch times were 14.30 / 4.42 ms and 13.01 / 3.91 ms; it examined 14.1 patches and visited 74.5 frontier states per seed on average. The retained path's contracted-coordinate metrics were 140 turns, maximum run 24 and localized motif repetition 158; its previously recorded complete straight-run histogram remains `{1:88, 2:8, 3:8, 4:2, 5:4, 6:2, 7:7, 8:5, 9:8, 10:1, 17:1, 18:1, 19:1, 20:2, 23:1, 24:2}`. These centroid-coordinate runs are not physical passage lengths.

On the exactly enumerable 1,513-node 80 × 80 and 733-node 40 × 80 allocations, the retained frontier solver returned `unresolved` before exploring any state: measured widths were 41 and 21 against the unchanged width-eight cap. The joint-placement band prototype used four placements and 64 local calls per placement, visiting 1,287,364 and 552,388 states respectively, but produced no path. Its repeated 505-node and 482-node two-chamber cases likewise exhausted four 64-call placement trials (417,816 and 492,186 states) without a candidate. All remain unresolved, not infeasible.

For exact live seed `3ec0ee77a0d084e0359e26261cf2f172`, the production V7 candidate `candidate-0-b5683f07e691db69` was independently rechecked as physically valid: 21 × 11 / 207 nodes, 23 × 43 m and 15.453125% area utilization. The retained joint-placement prototype remained unresolved: one of four placements reached 64 calls / 19,506 states after 33 compositions; three had no physical allocation. The existing two-chamber 80 × 80 baseline generated and physically validated 482 nodes at 49 × 43 m (32.921875% utilization, frontier width 26; 38.0 s). The two-chamber 80 × 120 baseline generated and physically validated 478 nodes at 41 × 51 m (21.78125% utilization), but its frontier width 22 is outside the width-eight solver (62.0 s). The two-chamber 160 × 80 sizing run returned `resource-limit` after 51.2 s; no allocation or infeasibility conclusion follows. Node-process peak RSS, including Vite, was 357,596 KB for the 1,513/733-node matrix, 407,572 KB for the joint-band matrix, 366,332 KB for the live-seed prototype, 846,464 KB for the 80 × 80 two-chamber run, 1,053,840 KB for the 80 × 120 run and 1,441,536 KB for the 160 × 80 run.

The new boundary-state oracle was not run as a candidate constructor on those physical configurations. Its model has neither chamber-placement variables nor wall-derived interface eligibility, so the ten small witnesses cannot be counted as physical successes, utilization, or F-135 seed diversity. The existing joint-band prototype does choose placements using production allocation enumeration and checks assembled results with geometry construction and physical navigation, but its single-path band states are not the new multi-segment composition model and all target chamber cases above remained unresolved. Thus the results establish a useful finite state representation and composition invariant, but do not make this approach viable for the approved large cases under existing limits.

**Recommendation and gates.** Do not expand the frontier width, state cap, placement count, local-call cap or candidate budget. The limiting issue is not a counterexample to Hamilton-path existence; it is that exact port-pairing composition must preserve global connectivity across growing separators, while no complete bounded-port grammar for the actual contracted chamber graphs has been established. A materially different next research direction is a global degree-constrained Hamilton-path branch-and-cut/CP-SAT oracle over the actual allocated contracted graph, with only physically eligible chamber interfaces admitted, seeded edge costs for diversity, dynamically added subtour/connectivity cuts, and the existing fixed resource/cancellation outcome contract. Use independent exhaustive/Z3 fixtures first and keep solver `unknown`/timeout as unresolved; require the existing independent physical validator for every candidate. This is a proposal for research, not an approved production design. The exact chamber-area correction remains accepted as previously recorded; this follow-up provides no new evidence about it and does not reopen or close its existing acceptance gate. F-135, F-133 and all other acceptance/review gates remain open; stop for independent review.

#### Parity-aware chamber composition follow-up (baseline `27eca724`)

**F-139 normative audit.** A chamber is one active logical node; the geometry-generation contract requires independently established physical navigation through constructed geometry, but does not require the unicursal path to visit every underlying chamber floor cell in a Hamiltonian order. Requiring a Hamiltonian lift through all chamber cells is therefore a proof-specific sufficient condition, not a product requirement. The retained finite counterexample is a 4 × 4 grid with its central 2 × 2 cells contracted: the 13-node simple quotient has a verified fixed-endpoint Hamilton path using same-color raw interface cells, although parity rules out a Hamilton lift through all four raw chamber cells between those ports. This supports removing the lift gate while retaining quotient coverage, exact interfaces and independent physical navigation.

**Parity scope.** In an uncontracted complete `R × C` grid, color `(r,c)` by `(r+c) mod 2`. A Hamilton path must alternate colors, so equal-sized classes require opposite-color endpoints; when `R*C` is odd, both endpoints must lie in the larger class. The 27 × 19 host has 513 vertices, class sizes 257/256, and fixed endpoints `(26,9)` and `(0,9)` both in the minority class. The 39 × 39 and 39 × 19 hosts similarly have 1,521 and 741 vertices with endpoints both in the minority class. These are conclusive obstructions for those *uncontracted* grids only. Contracting a 3 × 3 chamber replaces nine vertices with one (eight fewer active vertices) and removes internal loops/parallel incidences in the simple quotient. Its external top-side neighbors include an adjacent pair both joined to the chamber node, producing a triangle; the actual quotient is non-bipartite. For example, the 505-node quotient has 968 simple edges. Do not apply the rectangular-grid endpoint rule to that graph.

**Constructive template and proof scope.** For the targeted odd rectangles, the prototype selects a seed-ordered physical chamber option with a 3 × 3 floor footprint in the central column, even top/bottom band heights of at least four, and even left/right strip widths of at least two. The chamber floor side is sized on the configured increment to touch all nine floor cells; its wall reservation is separately checked. Each even-height, full-width top and bottom band has a fixed-endpoint Hamilton path between its outer terminal and the chamber-side port. Each side strip is a 3 × `w` Hamilton cycle for even `w`: start `(0,0),(0,1),(1,1)`, alternate across rows 0/1 through columns 2 to `w-1`, descend to `(2,w-1)`, return along row 2 to `(2,0),(1,0)`, and close to `(0,0)`. The builder cuts a matching band edge and cycle edge and joins their four endpoints with the two actual orthogonal interfaces; the remaining cycle edges form a path through every strip cell while preserving the original band endpoints. It applies this splice once to each band, then joins the bands through the chamber node. Thus the composed quotient path covers all active nodes once, has the original resolved terminals, and uses only actual contracted interfaces. The template checks these invariants and passes each candidate through production geometry construction and independent physical navigation. It is a proved constructive subset, not a general chamber theorem; a missing compatible splice or failed physical check remains unresolved/invalid and does not trigger a global post-reservation path search or more placement trials.

**Reproducible physical matrix.** Run `node tools\labyrinth_research\variable_rectangle_research.mjs --matrix` from baseline `27eca724d76fefcc5492c3ed9c875c13c3eb4b1a`. All five direct-template cases returned `best-known`, passed the contracted-path invariant, used one reservation and no global post-reservation search, and were independently physically validated:

| Request | Active nodes | Area / minimum-axis utilization | Actual chamber clear area; target; absolute log deviation | Elapsed |
|---|---:|---:|---|---:|
| 80 × 80, 505-node allocation | 505 | 33.5156% / 48.75% | 9 m²; 4 m²; 0.81093 | 400 ms |
| 40 × 80, 505-node allocation | 505 | 67.0313% / 68.75% | 9 m²; 4 m²; 0.81093 | 314 ms |
| 80 × 80, 1,513-node allocation | 1,513 | 97.5156% / 98.75% | 9 m²; 4 m²; 0.81093 | 1,316 ms |
| 40 × 80, 733-node allocation | 733 | 96.2813% / 97.50% | 9 m²; 4 m²; 0.81093 | 356 ms |
| 160 × 80, Grand allocation | 967 | 70.0625% / 73.75% | 64 m²; 64 m²; 0 | 620 ms |

For the four `standard` cases, the actual clear chamber is 3 × 3 m (9 m²) against a 2 × 2 m (4 m²) preference target; this is reported, not hidden or treated as preference-optimal. The Grand case has no area deviation. The retained 80 × 120 two-chamber path-first regression remains physically valid at 486 active nodes, 48.2917% area utilization and 63.3333% minimum-axis utilization; its 5 × 5 m chamber is 25 m² against 16 m² (deviation 0.44629), and its 11 × 8 m chamber is 88 m² against 64 m² (deviation 0.31845), with 357 ms elapsed. This run's outcome is not the historical 478-node target count. The 80 × 80 two-chamber case remains `host-path-unresolved` (500-node host allocation; 32.6719% utilization; 911 ms), not infeasible. The exact live seed `3ec0ee77a0d084e0359e26261cf2f172` remains `resource-limit` without a candidate after four bounded placement trials (231-node host allocation; 15.4531% utilization; 19 ms); no infeasibility or physical success is claimed.

**Seed diversity and resource limits.** `node tools\labyrinth_research\variable_rectangle_research.mjs --505-diversity` independently generated and physically validated 10/10 distinct canonical edge sets for each 505-node request, using `maze-default` and `f135-flex-seed-02` through `f135-flex-seed-10`, with mean pairwise Jaccard distance 0.541512 for both. No shared path history or prior-edge exclusions are used. The matrix process reported 438,492 KiB maximum RSS; the diversity process reported 497,680 KiB. Both measurements include Vite SSR and are not constructor-only memory. Cancellation remains unsupported because production topology generation, geometry construction and navigation validation are synchronous. These fixed cases establish constructive feasibility and seeded diversity, not universal feasibility or acceptance. F-135 and the applicable OpenSpec task remain open; no production integration or gate change is authorized, and the work stops here for independent review.

**2026-12-06 reproduction** (requested comparison anchor `33f8603`; working checkout `5e70bfa`, research only). `node tools\labyrinth_research\variable_rectangle_research.mjs --matrix` and an identical rerun constructed physically valid path-first candidates for the 1,513-node 39 × 39 and 733-node 39 × 19 hosts. Their area utilizations were 97.515625% and 96.28125%, respectively; total times were 1,161.96 ms and 297.45 ms. Both repeated runs produced identical canonical edge-set hashes on these cases. These flexible-`Standard` research cases use 9 m² actual clear chambers against 4 m² preference targets; they are not equivalent to the V7 exact-16 m² request and do not satisfy or close its acceptance gate.

`node tools\labyrinth_research\chamber_macro_patches.mjs --matrix-f135` reproduced the V7 exact-16 m² allocation outcomes: the 1,513- and 733-node graphs have frontier widths 41 and 21, beyond the unchanged width-eight solver, so zero DP states were explored and both remain unresolved, not infeasible. `--f135-selected` reproduced 10/10 physically valid and deterministic V7 baselines on each 505-node layout, all with the same canonical edge set; the bounded local rewrite published 0/10 alternatives. The separate flexible `--505-diversity` run produced 10/10 physically valid distinct paths per layout, with mean pairwise Jaccard distance 0.541512; those category cases also are not exact-area acceptance evidence.

The exact live seed `3ec0ee77a0d084e0359e26261cf2f172` was independently revalidated as V7 candidate `candidate-0-b5683f07e691db69`: 207 nodes at 23 × 43 m, three exact 16 m² chambers, with independent physical validation valid. `--joint-exact-live-three-chamber` remained unresolved after four placements: one reached the unchanged 64-call limit after 33 compositions / 19,506 states (32 local compositions conclusively infeasible); three placements had no physical allocation. No alternative candidate was physically validated and no infeasibility conclusion follows.

Measured maximum resident set sizes were 447,240 KB for the path-first matrix, 495,872 KB for its diversity run, 579,308 KB for the selected V7/local-rewrite run and 390,060 KB for the exact-live joint-placement run; all Node measurements include Vite SSR. The path-first production construction/validation path still has no cancellation input. The small boundary-state oracle's explicit cancellation probe did cancel and discard its partial catalog. No production constructor, search cap, ranking rule, physical constraint or acceptance gate changed; F-135 / 14.13 and all existing gates remain open.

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

Semantic placement eligibility is a hard candidate gate before the existing five-metric ranking. Preferences operate only among eligible placements; they do not add a metric or change formulas, weights, normalization, or structural definitions. Ordinary portals must lie on the final canonical shortest legal completion route after behavior-changing placements are resolved; toggle designs use their verified solvable counterpart. Generate Once and Optimize for Preferences use the same semantic-validity rules.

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

Overlays must accurately distinguish:

- Entrance and exit.
- Chambers.
- Objectives.
- Portals.
- Designated walls.
- Verified completion routes.
- Informational modification candidates.
- Baseline and modified states.
- Required and optional objectives, including stable labels.
- Ordinary, secret, permanently inaccessible, and subgoal-dependent portals.

Portal symbols must be distinct without relying on color alone, align with the physical opening orientation, and expose prerequisite details accessibly. Ordered objective labels show completion order, not discovery order. Viewport, SVG and PNG marker semantics must agree. An optional export legend is enabled by default when semantic markers are exported and may be disabled.

Presentation toggles must not mutate authoritative geometry or verification evidence.

If route geometry is unavailable, do not fabricate a straight-line approximation.

A verified entrance-to-exit route may also be reconstructed for a candidate
whose progression is genuinely absent, but it retains navigation-reachability
scope and does not make the candidate eligible for difficulty ranking or
modification analysis. Explicitly empty progression remains full-progression
verification. Route waypoints and passage crossings must come from validated
physical navigation and continuous obstacle-avoiding geometry; incomplete
route evidence and unsolvable published states remain unavailable, including
wall-present removal-mode designs. Viewport, SVG and PNG consume the same
candidate-bound route result.

An incomplete aggregate route-metric summary does not by itself invalidate a
completion route: reconstruction must require and validate every travel segment
and passage used by that particular route. Missing or resource-limited evidence
for any required segment still makes the route unavailable; this does not
upgrade unrelated structural or difficulty metrics.

Unavailable route geometry must not invalidate an otherwise conclusive solvability result unless the missing evidence is itself required by that verification contract.

Report unavailable or incomplete evidence truthfully.

## 18. Future geometry roadmap and extension boundaries

V1 supports orthogonal physical geometry only. Circular and mixed geometry are deferred to V4; multi-level mazes are deferred to V2; hidden message mazes are planned for V3.

Keep logical topology, physical construction, independent navigation, progression, analysis, persistence, and presentation separate. This separation is the architectural extension point; V1 does not require placeholder curved geometry types, geometry-mode configuration, generalized witness variants, or a curved-geometry kernel.

Future geometry work must define and independently validate its own physical construction, clearance, navigation, deterministic identity, persistence, and export contracts before implementation. Do not infer traversability from intended topology or add curved/mixed verification exceptions to the orthogonal reconstruction.

Where useful to orthogonal V1 implementation, retain the conceptual relationships between:

- Cell footprints.
- Shared interfaces.
- Intended connectivity.
- Physical boundary construction.
- Independent physical navigation.

Keep V1 geometry contracts orthogonal and concrete. Avoid speculative abstractions until a later roadmap version is approved.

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
- Canonical completion-route analysis when it changes ordinary portal placement or import membership.
- Progression verification.
- Structural analysis.
- Difficulty evidence.
- Candidate identity.
- Semantic objective/portal placement and typed-connector construction.

Do not increment unrelated algorithm versions without justification.

### 20.3 Provenance

Verification and metric evidence must bind to the correct candidate, physical state, relevant configuration, progression inputs and applicable algorithm versions.

Each solvability, route, and metric claim must also identify its secret-availability policy. A secret-free witness does not establish full-candidate shortest-route or difficulty evidence. Reuse a full-candidate witness for secret-free solvability only if it traverses no secret passage. Serialized evidence must bind that policy through existing provenance/fingerprint data; otherwise discard the claim and recompute it on import.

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

Reject incompatible pre-release V1 composed generator versions explicitly. Do not add a legacy loader or schema redesign unless implementation demonstrates it is necessary and the user approves that expansion. Imports must independently recompute required evidence under the applicable availability policies; do not persist an unbound secret-free claim as authoritative.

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
46. A labyrinth's base topology remains unicursal when typed secret or dependent shortcut connectors augment physical-potential connectivity.
47. An ordinary portal adds no physical adjacency and lies on the final canonical completion route; a toggle uses its verified solvable counterpart.
48. Secret and dependent connectors are clearance-valid in maze, labyrinth, and hybrid modes; an inaccessible counterfactual connector remains unavailable legally.
49. Secret and inaccessible shortcut fixtures have finite same-endpoint distances and savings greater than the existing numerical tolerance; equality at or below tolerance is rejected.
50. Required progression has a secret-free witness while full-candidate route and difficulty evidence remain bound to the secrets-available policy.
51. Empty prerequisites for dependent portals and dependencies on nonconsuming portal types are rejected.
52. Objective anchors prefer eligible chambers, exclude endpoints, prefer distinct meaningful locations, and co-locate only when distinct eligible locations are unavailable.
53. Ordered objective discovery may be nonsequential while completion actions remain ordered; unordered objectives do not imply a spatial sequence.
54. SVG and PNG exports preserve accessible portal/objective identity and orientation, with the optional legend enabled by default when semantic markers are exported.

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
- Represent current orthogonal residual solids as tagged rectangular regions; do not introduce placeholder curved or mixed shapes.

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

#### Approved flexible Labyrinth chamber contract (2026-12-06)

The product owner approved Labyrinth-only flexible preferences with factors
2/3/4, actual candidate-relative interface widths, exact rational target and
ratio comparison, recognition floor `min(clear width, clear depth) >= 2*m_i`,
maximum aspect ratio 2:1, increment-aligned feasible dimensions without
mandatory target rounding, no aggregate chamber-area cap, and utilization-first
ranking. Maze and Hybrid retain exact areas; chamber-free Labyrinth behavior is
unchanged. The full normative contract and Package B implementation tasks are
in the active V1 OpenSpec change.

The research report and retained prototypes remain development evidence, not
proof of arbitrary feasibility. Package B may implement guarded one-, two-,
and three-chamber constructions using path-first contraction or direct
chamber-aware composition, with bounded fallbacks and truthful unresolved
outcomes. Independent physical validation and complete placement ranking are
required; F-133/F-135/14.13 and live acceptance remain open. Package C owns
public UI, persistence, sharing, and worker integration.

The current internal Package B implementation adds exact-rational preference
ranking and a bounded sizing entry point in
`src/core/topology/topologySizing.ts`. It enumerates physical host allocations,
constructs one deterministic seeded base path per allocation, tries compatible
one-to-three-chamber contractions, and independently validates physical
geometry and navigation. The retained direct chamber-aware constructor has not
yet been integrated, and generic physical validity does not establish that
allocation-derived chamber dimensions and interface widths are actual
wall-surface measurements. Placement-ranking completeness remains unresolved
because preliminary and final stable tie-breaks differ. Results are best-known
rather than globally optimal across unenumerated base paths; interval,
placement, allocation and physical-validation limits remain explicit. This
internal path does not alter chamber-free Labyrinth or exact-area Maze/Hybrid
sizing and does not integrate public controls, persistence, sharing or
workers.