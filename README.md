# Maze Studio

Maze Studio is a client-side designer for physically dimensioned, single-level
orthogonal mazes and labyrinths. It generates geometry, reconstructs navigation
from physical surfaces, checks solvability, and lets you inspect, export, save
and share a completed design. Objectives and doors model puzzle progression;
they are design annotations and verification rules, not an interactive game.

**Developers:** see [development and verification](docs/development.md) for
setup, validation, testing and deployment instructions.

## Contents

- [Quick start](#quick-start)
- [Configuration reference](#configuration-reference)
- [Generation and difficulty weights](#generation-and-difficulty-weights)
- [Toolbar, saving, sharing and exports](#toolbar-saving-sharing-and-exports)
- [Viewport and overlays](#viewport-and-overlays)
- [Results, evidence and status](#results-evidence-and-status)
- [Example workflows](#example-workflows)
- [Troubleshooting and limitations](#troubleshooting-and-limitations)

## Quick start

In current stable Chrome, open a deployed instance or run the application locally:

```bash
npm install
npm run dev
```

Open the address printed by Vite. Choose dimensions and physical constraints,
then select **Generate**. Wait for a completed design and check its actual
dimensions, corridor widths and verification scope. Use **Fit**, the overlays
and the legend to inspect it; export or save only after inspecting the result.
For a reproducible design, choose **Fixed** seed mode before generation and
record the rendered seed and configuration.

The sidebar is **pending configuration**. A submitted job uses a frozen
snapshot; editing inputs during or after a job does not change the displayed
maze. The last completed design remains visible during generation, cancellation
or a failed submission. Readouts, exports, project files and share actions
describe the rendered design, not subsequent sidebar edits.

V1 targets current stable Chrome and requires no backend. It supports
orthogonal, single-level geometry only; multi-level (V2), hidden-message (V3),
and circular/mixed geometry (V4) are roadmap items, not current options. The
live product-owner acceptance gate is still open; see
[known limitations](#troubleshooting-and-limitations).

## Configuration reference

Numeric lengths use the selected display unit; areas use its square. Inputs
must be finite. Values that pass input validation can still be physically
infeasible or exceed a search/resource limit. There is no product-level
dimension cap; larger or more constrained designs can take substantially
longer.

### Design Area

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Display units | `m`; mm, cm, m, km, in, ft, yd, mi | Converts length and area inputs. Geometry is stored in meters; changing units does not physically resize it. Rendered annotations continue to use the rendered snapshot's unit until a new design is published. Difficulty distance values remain in meters. |
| Width, Depth | 40 m each; positive finite lengths | Outer design limits along horizontal and vertical axes. Increasing space can permit more nodes or larger corridors; actual generated bounds can be smaller and are reported separately. |

### Physical Construction

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Wall thickness | 1 m; positive finite length | Physical wall thickness, not a line-only style. Thicker walls consume space and may make a target infeasible. |
| Minimum passage width | 1 m; positive finite length | Hard minimum clear passage measured between physical surfaces. Larger values need more space; it is not an achieved-width measurement. |
| Use uniform corridor width | Off | When enabled, requires the specified width rather than allowing directional width variation. Enabling initializes the width to the current minimum passage width. |
| Uniform corridor width | Disabled until enabled; finite and at least the minimum passage width | Exact ordinary corridor width. Increasing it generally reduces capacity; it cannot override the minimum. With the option off, width can vary by direction, not independently per corridor. |
| Use construction increment | On | Constrains applicable physical placements and dimensions to an increment. Disabling removes that constraint. |
| Construction increment | 0.5 m; positive finite length when enabled | Construction module and grid spacing. A larger increment is coarser and can make exact areas, openings or dimensions impossible; re-enabling resets it to 0.5 m, expressed in the selected unit. |

See the [construction guide](docs/construction-guide.md) for clearance,
measurement and coordinate interpretation.

### Chambers

Chambers are optional, independent of objectives, and have stable IDs and
exact usable areas measured inside their walls. The initial list contains
`chamber-1` enabled at 16 m², `chamber-2` disabled at 24 m², and `chamber-3`
enabled at 36 m².

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Enable chamber | As above | Includes that chamber in the next design; disabling it does not remove its configuration. |
| Usable area | As above; positive finite square display units | Exact requested floor area, not outside wall area. Larger chambers occupy more space and can prevent placement or the node target. Even disabled entries must have valid area values. |
| Remove chamber | Available for each entry | Removes the pending entry. |
| Add chamber | Available below three entries | Adds an enabled chamber at 16 m² with a new ID; at most three entries, including disabled ones. |

Chambers are compact, with a maximum 2:1 aspect ratio, and must fit the
construction constraints. They are never silently dropped or shrunk.

### Topology

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Mode | Maze; Maze, Labyrinth, Hybrid | Maze has branching routes; Labyrinth has a unicursal base path; Hybrid combines branching and unicursal regions. Secret and dependent connectors may add legal connections without changing the labyrinth's base-path classification. |
| Minimum topology nodes | 100; safe integer ≥ 4 | Minimum active logical nodes, not a grid-cell count or difficulty score. Chamber subdivisions do not inflate it. Raising it usually increases detail, workload and pressure on space; achieved count may exceed the minimum. |

### Progression and solvability

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Solvability mode | Standard solvable; Single-wall addition; Single-wall removal | Standard publishes a solvable state. Addition publishes the solvable wall-absent state: adding the designated wall makes it unsolvable. Removal publishes the unsolvable wall-present state: removing that wall makes it solvable. Both states must be independently verified. |
| Designated-wall placement | Automatic; Early, Middle, Late | Applies to wall-toggle modes. Requests an encounter timing along verified completion routes, not a coordinate: early is the first third, middle the second, late the last. A matching wall may not exist within the bounded search. Automatic has no timing preference. |
| Configure progression | Initially absent | Creates an explicit empty, unordered configuration and reveals the controls below. This matters even with zero objectives: Generate Once without progression is navigation-only, whereas an explicit empty configuration can receive full-progression verification. |
| Remove progression configuration | Available when configured | Removes pending progression rather than setting its counts to zero. |

Single-wall modes need explicit progression for Generate Once; alternatively,
optimization turns absent progression into an explicit empty configuration.
The wall placement selector remains visible in standard mode but does not
affect standard generation. Wall-toggle difficulty, when available, describes
the solvable **wall-removed** counterpart, not the unsolvable displayed state.

After **Configure progression**:

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Required objectives / Optional objectives | 0 each; nonnegative safe integers, at most 32 total | Creates stable logical objectives. Required objectives must be completed; optional ones may be skipped unless an explicitly required dependency makes them necessary. More objectives can greatly increase verification state space. |
| Progression mode | Unordered; Ordered | Unordered allows any legal completion order. Ordered requires the listed required-objective actions in sequence, but allows encountering them in another order. Optional actions remain subject to dependencies. Switching to Ordered initializes the sequence from the current required-objective list. |
| Required objective sequence | Required IDs in creation order initially; each position chooses a required ID | Visible in ordered mode. Selecting an ID swaps it with the displaced ID; every required ID appears exactly once. A required prerequisite must precede its dependent. |
| Exit dependencies | None; check objective IDs | All checked objectives must be complete to finish, in addition to all required objectives. An optional objective checked here becomes necessary. |
| Ordinary, secret, permanently-inaccessible, subgoal-dependent portal count | 0 each; nonnegative safe integers, at most 128 portals total | Requests that many of each physical portal type. More portals constrain placement and increase work. |
| Find dependency target | Empty search text | Filters objective and portal targets by label; useful beyond the first 32 visible choices. |
| Dependency target | First available objective or portal | Chooses which entity the following checkboxes edit. |
| Target dependencies | None; check other objective IDs | Every checked prerequisite must be completed before the target objective action or dependent portal becomes available. Self-dependency, cycles, unknown or duplicate IDs and order conflicts are invalid. Only subgoal-dependent portals may have prerequisites, and each requires at least one. |

The aggregate limit is **512 explicit dependency relationships**, including
objective, portal and exit dependencies; the derived-anchor limit is 160.
There are at most 32 visible target choices at a time; search for other targets.
Decreasing counts removes later entities of that category and references to
removed objectives. Recheck dependencies and order after resizing.

Objectives are explicit, permanent actions, not automatically completed on
entry. Candidate-specific locations prefer chambers and distinct eligible
locations, with co-location as a fallback; entrances and exits are excluded.
There is no manual placement control. A spatial deadlock may reject an
otherwise syntactically valid candidate.

| Portal | Behavior and placement |
| --- | --- |
| Ordinary | Bidirectional and openable without prerequisites, on an existing passage of the final canonical completion route. |
| Secret | Bidirectional, no prerequisites; a real shortcut with positive measured benefit. Required completion must remain possible without secrets, although full-candidate route and difficulty use secrets available. Visibility in the authoring view does not simulate discovery. |
| Permanently inaccessible | A visible false shortcut, never legally traversable; hypothetical opening must offer a positive measured benefit. |
| Subgoal-dependent | Bidirectional gate or shortcut unlocked only after **all** its objective prerequisites. |

Shortcut placement is limited to eligible interfaces between directly
neighboring allocated cell owners; chamber-reserved boundaries and pairs
without such an interface are excluded. A valid request can still have no
eligible location.

#### Advanced JSON compatibility

Open **Advanced JSON compatibility** to view or edit the same pending
progression configuration as JSON; ordinary use does not require JSON. It must
be a version-1 object with `schemaVersion`, `mode`, `anchors`, `objectives`,
`portals`, and `exitDependencies`. Ordered mode also needs
`orderedRequiredObjectiveIds`, an exact permutation of required IDs; unordered
mode must omit it. Anchors use `objective-location` or `portal-location`;
objectives can share an objective anchor, but each portal anchor belongs to
exactly one portal. IDs are nonempty and unique within each type. Dependencies
are arrays of objective IDs. Invalid or empty text is an error, not absent
progression; use **Remove progression configuration** to make it absent.
Typed edits and JSON edit the same pending data. Fix or copy invalid JSON
before using typed controls: a typed edit while JSON is invalid starts from an
empty progression configuration and replaces the invalid text.

### Seed

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Seed mode | Random; Random or Fixed | Random resolves a fresh cryptographic base seed for every Generate/Regenerate job. Fixed reuses the supplied seed. Random mode needs browser cryptographic randomness. |
| Fixed seed | `maze-default`; nonblank text, enabled in Fixed mode | Same seed, full configuration and compatible algorithms reproduce candidate derivation and selection. A seed alone is not a portable project across algorithm versions. |

The rendered base seed and derived candidate seed are different. Copy the
**rendered generation seed**, set Fixed, and keep the same other settings,
strategy, effort and compatible version to reproduce the search.

### Entrance placement and Exit placement

Each has **Wall** (North, South, East, West, Random) and **Position**
(Start, Middle, End, Random). Defaults: entrance South/Middle, exit
North/Middle. Start/end display as Left/Right for north/south walls and
Top/Bottom for east/west; for a random wall they remain Start/End. Choices are
preferences resolved deterministically to feasible openings using the seed,
not exact coordinates. Entrance and exit must be distinct, on ordinary
corridors rather than chambers. Identical explicit wall and position choices
are rejected; even different preferences may prove infeasible.

## Generation and difficulty weights

| Control | Default; valid values | Effect |
| --- | --- | --- |
| Generation strategy | Generate Once; Optimize for Preferences | Generate Once evaluates one candidate; Optimize evaluates a bounded set and ranks eligible candidates by submitted weights. Neither relaxes physical or progression constraints. |
| Optimization effort | Balanced; Fast, Balanced, Thorough | For optimization, budgets are 10, 50 and 200 candidates respectively. More candidates cost more time and memory and can improve the best result, but cannot prove a global optimum. It does not change the one-candidate budget of Generate Once. |
| Difficulty weights | Distance 20, decisions 25, backtracking 20, misleading branches 25, progression 10 | Five finite nonnegative numbers; at least one must be positive, even for Generate Once. They are relative preferences, not target metric values. Increasing one increases its share relative to the others; zero removes its score contribution. Changes are pending until the next job. |

Weights are normalized proportionally to 100%. For example `20/25/20/25/10`
and `2/2.5/2/2.5/1` are equivalent. Each raw metric `x` uses a fixed
reference scale `S`: normalized value `x/(x+S)`. A score is the sum of each
normalized value times its normalized weight as a fraction. It is not a
probability, percentile or guarantee of human difficulty. Higher scores are
preferred **only among eligible candidates**; equal scores break ties by
stable candidate ID. Physical validation, progression verification, matching
provenance and complete difficulty evidence cannot be bought with a high
score.

Example: with distance 100 m and decisions 16 bits, both normalize to 0.5.
Weights `1/1/0/0/0` yield 50% each and contributions 0.25 + 0.25 = **0.5**.
Changing the weights to `3/1/0/0/0` yields 75% and 25%; with these equal
normalized values the score remains 0.5. See
[difficulty scoring](docs/difficulty-scoring.md) for scales, definitions,
examples and practical presets.

Optimize without authored progression uses an explicit empty progression for
full-progression ranking. Generate Once without progression remains
navigation-only. Generate Once does not display a submitted difficulty table;
the sidebar weight editor always shows its placeholder rather than live
rescoring the rendered design.

## Toolbar, saving, sharing and exports

| Action | Behavior |
| --- | --- |
| Generate | Submit current pending inputs, even while another job runs; a new job supersedes the older one. Input errors are reported and prevent scheduling, although the button itself remains enabled. |
| Regenerate | Submit current pending inputs again; enabled only with a completed design and no active job/import. Random mode uses a new seed. |
| Cancel | Stop the active generation; the previous completed design remains. It does not turn partial verification into a conclusion. |
| Export PNG / PNG resolution | Export the whole rendered design at 25, 50 (default), or 100 pixels per **meter**, regardless of display units, with padding and selected presentation overlays. Larger resolution increases pixel count roughly quadratically; canvas limits are 32,768 pixels per edge and 100 million total pixels, including padding. |
| Export SVG | Export the complete rendered geometry as scalable vector artwork with padding and selected presentation overlays, independent of current pan/zoom. |
| Save Project | Download `.maze.json` containing the rendered snapshot, candidate and physical geometry. Modification impact entries are omitted and regenerated on load. |
| Load Project | Select a JSON file; disabled while generating/importing. The app validates compatible data and reconstructs physical and derived evidence before publishing. Failed imports retain the current project. Import can take time and has indeterminate progress. |
| Copy Share Link | Copy a URL fragment containing the rendered configuration, resolved base seed, candidate index, identity and algorithm version. Opening it reconstructs that one candidate, not the whole optimization search. |
| Copy Share Text | Copy a concise rendered-design summary and share URL, including the submitted strategy and applicable effort, verified progression scope, available verified difficulty, progression/portal challenge summary, and the accurately evaluated wall-toggle state. |
| Copy rendered seed | Copy the actual base seed shown beside the result, not a later pending edit. |

Export/save/share actions require a completed design; clipboard and downloads
also depend on browser permissions. Exports use an opaque white background,
physical proportions and the current viewport overlay selections; SVG is
resolution independent. PNG resolution does not change geometry. Grid exports
include physical grid detail even if the zoomed viewport suppresses dense
lines. For construction, check dimensions and units rather than assuming an
image's printed size. See the [construction guide](docs/construction-guide.md).

Project JSON contains geometry; a share link is a compact **seeded
reconstruction**, not an embedded project. Share payloads are limited to
12,000 encoded characters and 16,000 decoded characters. Unsupported
schemas, incompatible generator versions, malformed data and resource
overruns are rejected; pre-release versions are not silently migrated. Keep a
project file as well as a link and record the application version. A known live
project-load failure is listed under [troubleshooting](#troubleshooting-and-limitations).

## Viewport and overlays

The viewport is read-only. **Fit** resets pan and zoom; **Zoom in/out** changes
zoom by 1.25 per click, between 1× and 16×; **Pan left/right/up/down** shifts
the view by one tenth of the visible width/depth. None edits the design.

| Control | Initial state | Meaning |
| --- | --- | --- |
| Grid | Off | Physical construction increment, or one rendered display unit when increment is disabled; major lines every five intervals. Dense lines can disappear at low zoom. Coordinates label actual bounds on all four sides: origin bottom-left, X right, Y up. Viewport label density uses a fixed 800-pixel-wide estimate, not measured responsive width; Grid off hides labels. |
| Scale | Off | Shows a scale indicator outside the drawing, in rendered units. |
| Dimensions | Off | Shows actual width × depth outside the drawing, in rendered units. |
| Entrance and exit | On | Shows green entrance and red exit markers. |
| Chambers | On | Shows chamber fill; hiding it does not remove chambers or their walls. |
| Objectives | On | Shows required square and optional diamond markers. Marker details identify the objective, sequence position and prerequisites when applicable. |
| Semantic marker legend | On | Enables an expandable legend/details section with IDs, portal orientations and prerequisites; also controls the export legend. |
| Secret doors | Off | Highlights/enlarges secret markers; it does **not** hide their ordinary-size symbols when off. |
| Restricted doors | Off | Highlights/enlarges permanently inaccessible and subgoal-dependent markers; it does not hide them when off. |
| Designated wall | Off; disabled without a wall | Highlights the verified wall in a toggle design. |
| Completion route | Off; disabled unless complete route geometry exists | Shows a physically verified entrance-to-exit route for navigation-only or configured-progression candidates. It never shows a route for an unsolvable published state; unavailable evidence includes its reason. |
| Difficulty candidates | Off; disabled without eligible overlays | Shows an informational wall/door modification, not a change to the baseline. |
| Candidate overlay | First available candidate | Selects which available modification to display; only appears when entries exist. |

Portal symbols are ordinary circle, secret diamond, permanently inaccessible
square and subgoal-dependent triangle, aligned to physical openings. Required
objectives are squares and optional objectives diamonds; use legend details
and color as well as shape to distinguish entities. Solid gray regions are
non-traversable material, not corridors. Presentation controls do not change
verification or candidate selection. Grid-coordinate implementation is
present, but its independent review and task 14.1 remain open.

## Results, evidence and status

The **Status** line reports operation success, failure, cancellation or
incomplete work. During generation, stage labels cover candidate generation,
topology screening, physical construction, geometry validation, solvability
verification, difficulty optimization and final rendering. Candidate counts
show completed/total when known; screened, scope/provenance-verified and
selected counts distinguish stages. Status can say evaluating, screened,
verified, selected, no qualifying candidate, budget exhausted, failed,
incomplete or cancelled. A percentage appears only when work totals are known;
otherwise progress is indeterminate.

| Readout | Interpretation |
| --- | --- |
| Rendered maze | Stable selected candidate ID, not a user-editable name. |
| Actual generated dimensions | Bounds of published physical geometry, which can differ from requested limits. Larger is neither inherently better nor harder. |
| Actual corridor width | Published width or minimum–maximum range, in rendered units; `Unavailable` means it was not supplied, not zero. Check it against your required clearance. |
| Achieved topology-node count | Actual logical nodes after chamber contraction. More generally means more structural detail, but is neither a difficulty score nor necessarily preferable. |
| Structural evidence provenance | Candidate ID and composed algorithm version associated with structural evidence. It is not a user-set weight or an independent certification of a physical build. |
| Rendered generation seed / candidate seed | Resolved base seed and derived indexed candidate seed. They identify reproduction inputs, not a quality ranking. |
| Verification | `solvable` or `unsolvable` for the stated `navigation-reachability` or `full-progression` scope and published physical state. A removal-mode displayed state is intentionally unsolvable; the toggle-pair line reports its solvable wall-removed counterpart. Navigation reachability alone does not verify objective progression. |
| Submitted-weight difficulty | Shown for optimized results when complete: raw values, normalized values, normalized submitted weights, weighted contributions and composite score. `selected` or `wall-removed` identifies the evaluated state. It uses submitted, not later pending, weights. |
| Completion route unavailable / Candidate analysis unavailable or incomplete | A reason for missing route geometry or modification evidence. It is not zero, and separate missing optional evidence need not overturn a conclusive solvability result. A navigation-only route retains navigation-reachability provenance and does not qualify the candidate for difficulty ranking or modification analysis. |

The six **achieved structural metrics** describe the selected state's
validated physical-potential graph, not the configured node minimum or
weighted score. Gated and secret potential passages are included; permanently
inaccessible ones are excluded. Higher is not automatically better:

| Metric | Meaning of higher / lower |
| --- | --- |
| Junction density | Fraction of semantic vertices with degree ≥ 3: more/fewer junctions per vertex. |
| Branching degree | Mean degree of junctions, or zero without junctions: more/fewer exits at junctions. |
| Dead-end density | Fraction of nonterminal vertices of degree 1: more/fewer dead ends. |
| Total corridor length | Sum of physical corridor-group lengths in rendered units: more/less constructed corridor, not shortest solution distance. |
| Loop structure | Independent cycle count `edges − vertices + components`: more/fewer loops. |
| Alternative-route availability | Maximum edge-disjoint entrance-to-exit routes minus one, floored at zero: more/fewer independent alternatives. It is physical potential, not a promise that every route is legally open during progression. |

The five **difficulty metrics** describe legal full-progression routes and
are scored separately from structural metrics. Bigger values generally
increase the weighted score, but whether they produce a better experience is
a design choice:

| Metric | Higher / lower means |
| --- | --- |
| Minimum completion distance (m) | Longer/shorter shortest legal completion route, including required actions and dependencies; actions themselves add no distance. |
| Decision complexity (bits) | More/fewer legal outgoing choices along the canonical shortest route, excluding the arrival passage; repeated visits count again. |
| Required backtracking (m) | More/less repeated logical corridor-group length on a shortest completion, minimized across tied shortest routes. |
| Misleading branches | More/fewer qualifying off-route dead-end or loop opportunities, respecting progression state and excluding shortest-route alternatives and objective locations as defined in the scoring guide. |
| Progression complexity | More/fewer mandatory objectives, relevant prerequisite arcs, gated passages and repeated corridor traversals under the defined formula. |

If structural analysis is invalid or incomplete, the interface says
**unavailable** with its reason. Invalid configuration, proven unsolvability,
no qualifying candidate and incomplete/resource-limited verification are
different outcomes; none is evidence that an unexamined design is impossible.

## Example workflows

These are starting points, not guarantees: physical allocation, semantic
placement and finite verification may reject a particular seed.

1. **Simple maze:** keep defaults, choose Maze and Generate Once, then
   **Generate**. Inspect the navigation-reachability result, actual bounds and
   clearance. Configure empty progression first if full-progression evidence
   is desired.
2. **Unicursal labyrinth:** choose Labyrinth, keep standard solvability and
   no portals, and generate. Its base topology is a single path; feasibility
   depends on endpoint and chamber placement.
3. **Hybrid:** choose Hybrid and generate to combine branching and unicursal
   base regions. Compare structural readouts with a Maze using the same
   physical constraints.
4. **Physical build:** enter site dimensions, measured wall thickness and
   minimum clear passage, choose an achievable construction increment and
   optionally a uniform width. Configure chambers, generate, then check
   actual bounds, widths, grid and dimensions before transferring the plan.
5. **Enshrouded build:** there is no Enshrouded preset or game integration.
   Measure your available in-game building area and the actual dimensions of
   your chosen pieces; enter those values and a compatible increment, generate
   and inspect the grid/export. Verify in-game snapping, build permissions and
   clearance yourself; the app does not simulate the game.
6. **Objective-dependent maze:** Configure progression, set two required
   objectives, choose Ordered if desired, add one subgoal-dependent portal,
   select that portal as Dependency target and check the first objective.
   Generate and inspect the legend and full-progression status. If placement
   fails, try another seed or more space.
7. **Single-wall addition:** Configure progression (an empty configuration is
   sufficient), choose Single-wall addition and Automatic placement, then
   generate. Inspect the designated-wall overlay and verified pair: the
   displayed wall-absent design is solvable; adding the marked wall blocks
   completion.
8. **Single-wall removal:** Configure progression, choose Single-wall removal
   and generate. The displayed wall-present design is intentionally
   unsolvable; removing the designated wall gives the verified solvable
   counterpart. Timing preferences can narrow the available choices.

## Troubleshooting and limitations

- **Invalid inputs:** fix visible errors: dimensions, thickness, clearance,
  increment and chamber areas must be positive; uniform width must be at
  least the minimum; node count must be an integer ≥ 4; fixed seed must be
  nonblank; weights cannot all be zero. The Generate button remains enabled
  but validation rejects invalid submissions.
- **Progression errors:** check count budgets, unique IDs, existing
  prerequisites, cycles and ordering. Dependent portals need prerequisites;
  other portal types cannot have them. All prerequisites are AND conditions.
- **No candidate / infeasible:** reduce node count, chamber size/count, portal
  count, uniform width or increment, enlarge the area, relax a timing
  preference, or try a different seed. A single rejected candidate or a
  bounded no-match is not a proof that every possible design is impossible.
- **Incomplete or resource limit:** reduce complexity, particularly objective
  count and dependencies, or cancel and try a smaller design. The verifier has
  a 250,000-state ceiling; separate construction, placement, route and
  modification budgets also apply. Cancellation and exhausted analysis are
  not unsolvability proofs. Increase effort only when you can afford more
  work; it does not lift verification limits.
- **Missing difficulty or route:** Generate Once does not publish the
  optimization difficulty table. Generate Once with absent progression gives
  navigation-only evidence but can still show a verified physical route when
  continuous route evidence is complete. Configure progression explicitly for
  full progression analysis. Optimize for Preferences normalizes absent
  progression to an explicit empty full-progression configuration. Route
  geometry or modification analysis can independently be unavailable or
  incomplete, and an unsolvable published state never receives a route.
- **Save/load or share failure:** check compatibility, file integrity,
  clipboard permission and payload size. Failed loads and imports preserve the
  current rendered project.
- **Export too large:** choose a lower PNG resolution or use SVG. Very fine
  grids and large geometry can also be expensive to export.
