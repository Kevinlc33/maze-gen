# Spec Delta

## Purpose

Defines formal objective progression and finite-state solvability for one entrance, one final exit, and explicit logical dependencies.

## ADDED Requirements

### Requirement: Required and optional objectives

The application SHALL support required and optional subgoals with stable identifiers and permanent completion flags.

#### Scenario: Optional objective is omitted

- **WHEN** the completion search reaches the exit without visiting an optional subgoal
- **THEN** the sequence SHALL remain eligible

#### Scenario: Required objective is omitted

- **WHEN** no legal sequence visits every required subgoal
- **THEN** the design SHALL be classified using exhaustive verification rather than as geometry failure

### Requirement: Completion routes preserve verification scope
The application SHALL reconstruct a completion route from validated physical navigation when progression is genuinely absent, without changing the candidate's navigation-reachability scope or making it eligible for difficulty ranking or modification analysis. Explicitly empty progression SHALL retain full-progression scope, and configured objectives SHALL appear as legal completion actions on the route.

#### Scenario: Navigation-only candidate has complete physical route evidence
- **WHEN** a Generate Once candidate has absent progression, conclusive entrance-to-exit navigation reachability, and complete continuous obstacle-avoiding route evidence
- **THEN** its completion route SHALL be available and bound to that candidate's navigation-reachability verification provenance
- **AND** its authored configuration, verification scope, difficulty eligibility, and modification-analysis eligibility SHALL remain unchanged

#### Scenario: Route evidence is incomplete
- **WHEN** any travel segment or validated physical passage needed by the completion route is missing or incomplete
- **THEN** the route SHALL remain unavailable with an explicit evidence or resource reason, without publishing partial route geometry

#### Scenario: Unused route metrics are incomplete
- **WHEN** aggregate route-metric analysis is incomplete but every travel segment and physical passage required by the verified completion route has complete evidence
- **THEN** the route MAY be reconstructed from those required segments without treating unrelated missing metrics as route evidence
- **AND** missing evidence on any required segment SHALL still make the route unavailable

#### Scenario: Missing legal-witness travel is reconstructed from physical domains
- **WHEN** a required completion-witness travel segment is absent from aggregate route evidence
- **THEN** reconstruction SHALL derive its movement domain from independently validated physical geometry, clearance, and legal region interfaces rather than logical cell bounds alone
- **AND** every travel segment SHALL remain in its validated physical region and SHALL NOT cross a region interface
- **AND** each passage crossing SHALL use the exact validated connection identity and opening interval, including at chamber transitions and overlapping boundary representations
- **AND** chamber transitions and passage crossings SHALL be validated independently, without crossing obstacles, unrelated regions, or unavailable portals
- **AND** deterministic bounded reconstruction SHALL reuse validated segments where possible and report cancellation, resource exhaustion, and invalid or missing evidence distinctly
- **AND** the resulting legal witness SHALL NOT be represented as exact shortest or canonical route evidence

#### Scenario: Published physical state is unsolvable
- **WHEN** the selected published physical state is conclusively unsolvable
- **THEN** no completion route SHALL be drawn through a hypothetical or removed designated wall

#### Scenario: Route geometry is consumed by presentation and persistence
- **WHEN** a route is rendered, exported, reconstructed from a seed, or restored from a project
- **THEN** viewport, SVG, PNG, seeded reconstruction, and project reload SHALL use matching candidate-bound physical route evidence

### Requirement: Ordered and unordered progression

The application SHALL support unordered and explicitly ordered objective progression.

#### Scenario: Unordered progression

- **WHEN** unordered progression is configured
- **THEN** every legally permitted subgoal order SHALL be considered

#### Scenario: Ordered progression

- **WHEN** ordered progression is configured
- **THEN** the generator SHALL assign and verify a valid completion sequence or report failure

### Requirement: Door and exit dependencies

The verification engine SHALL include subgoal-dependent doors, gated regions, and exit requirements in state-space search.

#### Scenario: Dependency is unsatisfied

- **WHEN** a required subgoal has not been completed
- **THEN** traversal through a dependent door SHALL be unavailable

### Requirement: Verification status

The application SHALL distinguish Solvable, Unsolvable, Invalid Geometry, and Verification Incomplete outcomes.

#### Scenario: Solvable result

- **WHEN** a legal completion sequence is found
- **THEN** the result SHALL include that sequence

#### Scenario: Exhaustive unsolvable result

- **WHEN** finite-state search exhausts the reachable progression states without completion
- **THEN** the result SHALL be Unsolvable only if the validated geometry is complete

#### Scenario: Verification resources are exhausted

- **WHEN** cancellation or technical resource limits stop verification before an exhaustive result
- **THEN** the result SHALL be Verification Incomplete and SHALL not claim unsolvability

### Requirement: Single-wall solvability toggles

The application SHALL support an exact designated wall addition or removal toggle when configured.

#### Scenario: Single-wall addition

- **WHEN** addition toggle mode is selected
- **THEN** the initial state SHALL be solvable and the designated-wall state SHALL be formally verified unsolvable

#### Scenario: Single-wall removal

- **WHEN** removal toggle mode is selected
- **THEN** the initial state SHALL be unsolvable and removal of the designated wall SHALL restore verified solvability

### Requirement: Progression classification

The application SHALL classify required progression as Early, Middle, Late, or Variable using three equal normalized bands.

#### Scenario: Encounter timing spans bands

- **WHEN** alternative legal subgoal orders produce legal encounter positions in multiple bands
- **THEN** the candidate SHALL be classified as Variable

#### Scenario: Placement preference is not met

- **WHEN** a configured Early, Middle, or Late preference excludes the candidate classification
- **THEN** the application SHALL report the mismatch or reject the candidate according to mandatory configuration

### Requirement: Entrance and final exit verification

Every verified completion sequence SHALL begin at the one entrance and SHALL finish by satisfying exit dependencies at the one final exit.

#### Scenario: Exit dependency is unsatisfied

- **WHEN** the player state reaches the exit before required objectives or dependencies are satisfied
- **THEN** the sequence SHALL not complete

### Requirement: Subgoal dependency state

Subgoals SHALL carry stable IDs, required or optional classification, permanent completion state, and optional dependencies.

#### Scenario: Impossible dependency is detected

- **WHEN** a subgoal or door dependency cannot become reachable from the entrance
- **THEN** the verification result SHALL classify the candidate or dependency configuration as unsolvable or invalid instead of proceeding silently

### Requirement: Completion state never reverts

Once a subgoal completion flag is set, later traversal SHALL keep that flag set.

#### Scenario: The player revisits earlier regions

- **WHEN** a completed subgoal's region or route is revisited
- **THEN** the completion state SHALL remain permanent

### Requirement: Standard solvability mode

The application SHALL support standard generation of a verified solvable maze.

#### Scenario: Standard mode selects a candidate

- **WHEN** standard solvable mode is configured
- **THEN** the selected candidate SHALL include a verified legal completion sequence

### Requirement: Designated-wall toggle validity

A designated toggle wall SHALL be physically valid, completely block a traversable passage in the relevant state, and satisfy construction and progression placement rules.

#### Scenario: Addition toggle is valid

- **WHEN** a wall is designated for wall-addition mode
- **THEN** both the initially solvable state and the wall-added unsolvable state SHALL be formally verified

#### Scenario: Removal toggle is valid

- **WHEN** a wall is designated for wall-removal mode
- **THEN** the wall-present unsolvable state and wall-removed solvable state SHALL be formally verified

#### Scenario: A wall modifies unrelated passages

- **WHEN** removing or adding the designated physical wall changes unrelated meaningful physical adjacency
- **THEN** the toggle pair SHALL be rejected even if the geometry difference contains only one wall entity

#### Scenario: A removal toggle is ranked and published

- **WHEN** a valid wall-present unsolvable baseline and wall-removed solvable state form a matching-provenance pair
- **THEN** ranking SHALL use complete eligible wall-removed difficulty evidence, while publication SHALL identify the baseline as unsolvable and SHALL NOT mark it fully verified as solvable

### Requirement: Door accessibility types

Doors SHALL distinguish ordinary, secret, permanently inaccessible, and subgoal-dependent accessibility.

#### Scenario: Permanently inaccessible door is generated

- **WHEN** a barrier door is represented
- **THEN** it SHALL remain unavailable in every progression state

#### Scenario: Secret door is traversable

- **WHEN** a secret door is physically and logically traversable
- **THEN** concealment SHALL affect presentation only

### Requirement: Door generation

Door configuration SHALL be parameter-driven and SHALL select only physically clear locations with consistent logical dependencies.

#### Scenario: Door is generated
- **WHEN** an ordinary, secret, inaccessible, or dependent door is selected
- **THEN** its portal geometry, state, connected regions, and dependencies SHALL persist and participate in verification

#### Scenario: A typed shortcut has no allocated interface
- **WHEN** a candidate portal pair is separated by a chamber reservation or otherwise has no directly neighboring allocated cell interface
- **THEN** placement SHALL exclude that pair before applying the alternative budget, SHALL NOT open a chamber boundary, and SHALL report no eligible placement if no supported alternative remains

### Requirement: Explicit objective completion actions

Objective flags SHALL change only through an explicit completion action available at the objective's mapped navigable location when its dependency and ordering rules permit it. The V1 action SHALL add no physical distance or modeled puzzle-solving effort.

#### Scenario: Player enters an objective location

- **WHEN** the player enters or passes through a region containing an incomplete objective
- **THEN** the objective SHALL remain incomplete until its explicit action is taken

#### Scenario: Player completes an available objective action

- **WHEN** the player is at an objective's mapped location and all dependencies and ordering rules permit completion
- **THEN** the action SHALL set its permanent completion flag without adding physical travel distance

#### Scenario: Objective action is dependency-gated

- **WHEN** the player is at an objective location but a required predecessor is incomplete
- **THEN** the objective completion action SHALL not be available

### Requirement: Verification scope and provenance

Every verification result SHALL identify its scope and bind the claim to the candidate, algorithm version, configuration, and authoritative progression input used.

#### Scenario: Navigation-only verification

- **WHEN** verification proves only entrance-to-exit reachability over validated physical navigation
- **THEN** its scope SHALL be `navigation-reachability` and SHALL NOT claim full progression verification
- Objective-dependent portals SHALL be treated as potentially traversable without simulating objective completion; clearance and permanently inaccessible portal constraints SHALL still apply.
- This optimistic structural reachability result SHALL NOT imply that the configured progression can legally realize the route or qualify the candidate for full-progression ranking.

#### Scenario: Full-progression verification

- **WHEN** verification evaluates a complete, explicitly supplied progression configuration
- **THEN** its scope SHALL be `full-progression` and its provenance SHALL identify all configured objectives, ordering rules, door dependencies, and exit requirements

#### Scenario: Progression input is absent

- **WHEN** a caller supplies no authoritative progression configuration or only an implicit empty fallback
- **THEN** verification SHALL NOT claim `full-progression`

### Requirement: Verification provenance fingerprints

Provenance SHALL include the candidate ID, verifier algorithm version, a stable fingerprint of the candidate's validated physical-navigation configuration and evidence, and a progression fingerprint binding objective locations, required flags, dependency arcs, ordering mode, and exit dependencies.

#### Scenario: Explicit empty progression is fingerprinted

- **WHEN** an explicitly supplied progression configuration contains no objectives or exit dependencies
- **THEN** its progression fingerprint SHALL be non-null and distinct in meaning from absent progression input

#### Scenario: Progression input is absent

- **WHEN** no progression configuration is supplied
- **THEN** the progression fingerprint SHALL be null

#### Scenario: Exhaustive unsolvability is established

- **WHEN** full-progression search exhausts all legal states without a completion sequence
- **THEN** the result SHALL be conclusive `Unsolvable` verification while remaining ineligible as a verified-solvable candidate

#### Scenario: Verification is incomplete

- **WHEN** cancellation or resource limits prevent a conclusive result
- **THEN** provenance SHALL identify the incomplete outcome and SHALL NOT claim `fullyVerified`

### Requirement: Effective mandatory objective closure

The mandatory objective set SHALL be the intersection of completed objective IDs across all valid completion states at the exit.

#### Scenario: An optional objective is outside the mandatory closure

- **WHEN** a valid completion state exists in which an optional objective is incomplete
- **THEN** successful completion SHALL NOT require completing it

#### Scenario: An optional objective is a mandatory prerequisite

- **WHEN** an objective is completed in every valid completion state because of required objectives, dependencies, or candidate-specific route constraints
- **THEN** it SHALL be included in the effective mandatory closure and its completion SHALL be required

#### Scenario: Alternative optional objectives open different valid routes

- **WHEN** optional objectives X and Y each open a different valid route to the exit and either route is sufficient
- **THEN** either completion state SHALL be accepted, neither X nor Y SHALL be individually mandatory, and completion SHALL NOT require both

### Requirement: Ordered progression honors explicit dependencies

Ordered required objectives SHALL follow their configured sequence; dependencies involving optional objectives SHALL still gate actions independently.

#### Scenario: Required prerequisites follow the configured sequence

- **WHEN** a required objective depends on another required objective in ordered mode
- **THEN** its prerequisite SHALL appear earlier in `orderedRequiredObjectiveIds` and SHALL be completed first

#### Scenario: An optional prerequisite is outside the configured sequence

- **WHEN** an objective depends on an optional objective
- **THEN** the optional prerequisite SHALL remain outside `orderedRequiredObjectiveIds` but its action SHALL be required before the dependent action

### Requirement: Spatial progression deadlocks are candidate-specific

Deadlocks caused by candidate geometry interacting with valid progression dependencies SHALL be resolved by formal verification, not pre-generation configuration validation.

#### Scenario: An objective is behind its own dependent portal

- **WHEN** a candidate places an objective beyond a portal that requires that objective
- **THEN** exhaustive search SHALL report candidate-specific `Unsolvable`, while cancellation or resource exhaustion SHALL report an incomplete outcome

### Requirement: Absent and invalid progression remain distinct

Only genuinely absent progression input SHALL permit navigation-only verification; invalid, incomplete, or unresolved input SHALL never trigger that fallback.

#### Scenario: Progression input is invalid or incomplete

- **WHEN** a configured progression fails schema, dependency, or anchor validation
- **THEN** the result SHALL be an explicit configuration or candidate-verification failure and SHALL NOT be labeled navigation-only

### Requirement: Anchor-bound verification provenance

Full-progression provenance SHALL bind the progression schema version, stable logical anchor IDs, and each candidate-specific mapping to validated navigation locations.

#### Scenario: Candidate anchor mapping changes

- **WHEN** an anchor resolves to a different validated navigation location for another candidate
- **THEN** the progression fingerprint SHALL differ even if the logical anchor ID is unchanged

### Requirement: Progression resource limits preserve truthful outcomes

Configuration validation and production generation SHALL enforce the centralized technical budgets of 32 total objectives, 128 total portals, and 512 explicit dependency relationships before cloning or scheduling candidate work. Inputs exceeding these budgets SHALL produce an explicit resource-limit outcome, not invalid geometry, infeasibility, or unsolvability. The existing 250,000-state verification budget and existing wall-toggle and modification-candidate scan budgets SHALL remain unchanged.

#### Scenario: A progression resource budget is exceeded

- **WHEN** a validly shaped progression exceeds an entity or dependency budget
- **THEN** generation SHALL stop before worker scheduling and report resource exhaustion without claiming a conclusive solvability result

#### Scenario: Progression budgets are at their boundaries
- **WHEN** progression contains exactly 32 objectives, 128 portals, and 512 dependency relationships
- **THEN** configuration validation SHALL accept the resource counts, leaving physical feasibility, deterministic placement, and verification to their existing authoritative stages

### Requirement: Portal dependencies are type-specific
Only subgoal-dependent portals SHALL consume objective prerequisites, and every such portal SHALL declare at least one prerequisite. Ordinary, secret, and permanently inaccessible portals SHALL declare no objective prerequisites. Every declared prerequisite SHALL resolve to a configured objective, and configuration validation SHALL reject unsupported or empty dependencies before candidate scheduling.

#### Scenario: A dependent portal has no prerequisite
- **WHEN** a subgoal-dependent portal is configured with an empty prerequisite list
- **THEN** configuration validation SHALL reject it rather than treating it as freely traversable

#### Scenario: A nondependent portal declares a prerequisite
- **WHEN** an ordinary, secret, or permanently inaccessible portal declares an objective prerequisite
- **THEN** configuration validation SHALL reject the unsupported dependency

### Requirement: Portal placement has type-specific semantic eligibility
Portal placement SHALL enforce type-specific semantic eligibility and physical clearance before applying preferences. Ordinary portals SHALL lie on the final canonical shortest legal completion route. Secret and inaccessible connectors SHALL satisfy their respective meaningful same-endpoint benefit contracts. Dependent portals SHALL be meaningful gates or unlockable shortcuts. Preferences SHALL rank only eligible placements.

#### Scenario: Ordinary portal is placed on a completion route
- **WHEN** all objectives and portals for a candidate have been placed and the candidate has a canonical shortest legal completion route
- **THEN** every ordinary portal SHALL occupy a passage traversed by that final route and SHALL NOT create a new physical connection

#### Scenario: Toggle candidate has a verified solvable counterpart
- **WHEN** a wall-toggle candidate is evaluated for ordinary portal placement
- **THEN** route eligibility SHALL be evaluated in its verified solvable counterpart, with the selected wall state and matching provenance identified

#### Scenario: Secret portal has counterfactual distance benefit
- **WHEN** a secret connector is evaluated with the same endpoints and equivalent objective flags unavailable and available
- **THEN** it SHALL be eligible only if both distances are finite and the available distance is smaller by more than the existing numerical distance tolerance

#### Scenario: Secret portals do not establish required progression
- **WHEN** the candidate contains one or more secret portals
- **THEN** required progression SHALL remain achievable with all secret portals unavailable in the intended solvable candidate or verified solvable toggle counterpart

#### Scenario: Inaccessible portal provides no meaningful false shortcut
- **WHEN** hypothetically opening an inaccessible portal does not produce finite, positive same-endpoint distance savings greater than the existing numerical distance tolerance
- **THEN** that portal placement SHALL be rejected

#### Scenario: Dependent portal is a meaningful gate or shortcut
- **WHEN** a dependent portal is considered for placement
- **THEN** it SHALL either expose an objective or exit progression location only after its explicit prerequisites, or provide the specified finite positive same-endpoint distance benefit after those prerequisites, without making optional objectives mandatory outside their authored dependency closure

### Requirement: Objective anchors prefer meaningful interior locations
Objective anchors SHALL use stable IDs, SHALL not resolve to entrance or exit locations, and SHALL prefer eligible chamber interiors over nonchamber locations. Among eligible locations, placement SHALL prefer distinct, meaningful locations deterministically; co-location SHALL be permitted as a fallback when distinct eligible locations are unavailable. Ordered progression SHALL govern completion actions rather than spatial discovery order.

#### Scenario: Chamber locations are available
- **WHEN** one or more eligible chamber interiors can host an objective
- **THEN** the deterministic placement preference SHALL select an eligible chamber location before a nonchamber location

#### Scenario: Distinct eligible locations are scarce
- **WHEN** the configured objective count exceeds the number of distinct eligible locations
- **THEN** placement MAY co-locate objectives at an eligible location without changing their stable IDs or completion actions

### Requirement: Flexible chamber anchors bind to achieved physical geometry
Progression SHALL resolve chamber objectives against the realized chamber floor and actual physical entrances, not nominal preference targets. Anchor and route evidence SHALL be bound to the candidate geometry and independently reconstructed navigation.

#### Scenario: A flexible chamber contains an objective
- **WHEN** an objective is assigned inside or at the entrance of a flexible Labyrinth chamber
- **THEN** its mapping SHALL lie on the realized chamber floor or validated physical entrance and SHALL match the independently reconstructed navigation for that candidate

#### Scenario: A preference is not exactly achieved
- **WHEN** the realized chamber dimensions differ from its target
- **THEN** objective, route, and difficulty evidence SHALL use achieved physical geometry and SHALL NOT retain stale target-derived locations

### Requirement: Portal modifications revalidate chamber interfaces
Any portal or designated-wall modification adjacent to a chamber SHALL be independently checked against the actual chamber geometry, reservation-derived solids, and surrounding physical interfaces.

#### Scenario: A portal changes a chamber-adjacent opening
- **WHEN** a portal or wall toggle changes a chamber-adjacent opening
- **THEN** physical clearance, chamber-interface connectivity, and finite-state verification SHALL be recomputed before progression validity is declared

#### Scenario: Ordered objectives are encountered out of order
- **WHEN** a later ordered objective is encountered before its predecessor
- **THEN** its completion action SHALL remain unavailable until the preceding required objective actions are complete, without rejecting the candidate solely for discovery order

### Requirement: Secret availability policies have distinct evidence and provenance
Verification SHALL distinguish secret-free solvability evidence from full-candidate shortest-route and difficulty evidence. Required progression needs a witness with secrets unavailable; route and all five metrics use the full-candidate policy with secrets available. Bind each claim to its availability policy. Reuse a full-candidate witness only when it traverses no secret; otherwise run one bounded secret-free search under existing limits.

#### Scenario: Full-candidate witness avoids every secret portal
- **WHEN** a full-candidate completion witness traverses no secret portal
- **THEN** that same verified witness MAY establish secret-free solvability without a second search, while full-candidate route and difficulty evidence remain bound to the full-candidate policy

#### Scenario: Full-candidate canonical route uses a secret portal
- **WHEN** the canonical shortest completion route traverses a secret portal
- **THEN** the verifier SHALL obtain a separate secret-free completion witness under the existing verification-state limit, and SHALL NOT substitute that witness for full-candidate shortest-route or difficulty evidence

#### Scenario: Secret-free verification is incomplete
- **WHEN** the secret-free search is cancelled or reaches an existing technical resource limit before finding a completion witness
- **THEN** the candidate SHALL remain incomplete or ineligible for solvable-candidate ranking and SHALL NOT claim secret-free solvability
