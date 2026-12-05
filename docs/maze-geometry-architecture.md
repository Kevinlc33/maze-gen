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

- **Base topology** is the selected mode's generated structure before portal-only connectors. A labyrinth's base topology remains one continuous nonbranching traversal.
- **Physical-potential connectivity** is independently reconstructed from actual geometry with constructed portal interfaces treated hypothetically as open. It includes typed secret, dependent-shortcut, and permanently inaccessible counterfactual connectors.
- **Progression-legal connectivity** is derived from physical-potential connectivity, portal type, objective state, prerequisites, and the explicit secret-availability policy. Permanently inaccessible connections are never legal.

Only explicitly typed secret and subgoal-dependent connectors may augment legal connectivity beyond base topology. Permanently inaccessible connectors are counterfactual-only. Ordinary portals occupy existing base passages and cannot add branches.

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