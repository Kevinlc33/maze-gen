# Task 12.4 Live Product-Owner Acceptance

## Gate

- Repository baseline: `5a95dca`
- Branch: `main`
- Worktree before acceptance: clean
- Build: `npm run build` passed
- Runtime: Windows x64, Node `24.22.3`, npm `11.19.1`
- Preview: `http://127.0.0.1:4173`
- Browser opened for live review: Chrome
- Browser identification: recorded separately for every batch
- Acceptance status: **Pending product-owner approval**
- Task 12.5 remains deferred

## Known limitations

- Automated Firefox Axe analysis is explicitly skipped because Axe causes a reproducible Firefox browser crash after analysis. Firefox functional workflows still require live or Playwright functional review; Axe is not assumed to have passed on Firefox.
- Coverage is not a live-acceptance gate: 472 behavioral tests passed with `--testTimeout=180000`, but the unchanged 100% per-file coverage threshold remains unmet and remediation is deferred to 12.5.
- Curved, polar, mixed, multi-level, and hidden-message work remains outside V1.

## Batch 1 - Core generation and representative geometry

Use fixed seed `maze-default` unless a case explicitly says otherwise. Record the resolved seed, topology mode, dimensions, minimum nodes, chamber settings, measured corridor width/range, achieved node count, actual result status, and whether the last rendered candidate remained unchanged on a pending or failed submission.

### 1.1 Topology smoke matrix

Run the complete default physical configuration at `40 m x 40 m` / 100 nodes once in each topology mode:

1. Maze
2. Labyrinth
3. Hybrid

Default settings: 1 m wall, 1 m minimum passage, construction increment 0.5 m, default chambers enabled as currently shown, standard solvability, Generate Once, fixed seed `maze-default`.

Expected: three visually and structurally distinct orthogonal results with successful, truthful publication; no mixed or curved geometry; each entrance/exit is attached to an ordinary corridor; pending configuration changes do not alter the prior rendered candidate.

### 1.2 Five representative configurations

1. Dense: `40 m x 40 m`, Maze, 300 nodes, standard solvability. Determine feasibility after chamber reservations and grid contraction; do not reduce the target or chamber requirements to force success.
2. Wide: `120 m x 80 m`, Maze, 100 nodes.
3. Large: `160 m x 80 m`, Maze, 400 nodes.
4. Uniform: `80 m x 80 m`, Maze, 400 nodes, 1 m wall, 1 m minimum passage, uniform corridor 1 m.
5. Labyrinth/hybrid coverage: use a representative design in each mode only after the topology smoke matrix, retaining the fixed seed and unchanged physical constraints.

Expected: continuous corridors, intentional perimeter openings, genuine bounded chamber footprints, ordinary-corridor entrance/exit interfaces, explicit measured widths or ranges, and no silently reduced topology target or relaxed chamber requirements.

### 1.3 Deliberately infeasible control

Use `40 m x 40 m`, 400-node minimum, 1 m wall, 1 m minimum passage, uniform corridor width `20 m`, no chambers, fixed seed `maze-default`, Maze, Generate Once.

Expected: explicit infeasible/resource-limit feedback before or during scheduling; no silently relaxed 400-node target, wall thickness, minimum passage, uniform corridor width, or replacement publication. The last successfully rendered candidate must remain unchanged.

Accept only if rendered geometry is continuous, the perimeter and openings are intentional, chambers have genuine bounded footprints, entrance/exit attach to ordinary corridors, and displayed dimensions/node/corridor values match the rendered configuration.

## Batch 2 - Typed progression and portal workflows

Reuse the completed 10.7 automated evidence for exhaustive resource-budget boundaries. Live-test representative cases using the Configure progression dialog:

1. Generate with unordered required objectives and inspect objective and dependency behavior.
2. Generate with ordered required objectives and a repeated-order edit.
3. Verify ordinary, secret, permanently inaccessible, and subgoal-dependent portals.
4. Reduce objective count and confirm removed dependencies do not dangle.
5. At the 32-objective, 128-portal, and 512-dependency boundaries and on over-budget input, rely on the 10.7 automated evidence for exhaustive checks; live-confirm one representative boundary and one representative over-budget rejection.

Record whether stable IDs, deterministic placements, and selected-candidate progression provenance survive repeated configuration and regeneration.

## Batch 3 - Verification, overlays, and truthful outcomes

For a successful candidate:

1. Inspect all achieved structural metrics and distinguish them from configured targets.
2. Enable the completion route and confirm its route belongs to the selected candidate.
3. Enable difficulty candidates and confirm overlay boundaries.
4. Inspect wall-addition and wall-removal toggle states and designated-wall placement.
5. Verify an unavailable/incomplete result is labeled truthfully and is not presented as proven solvable.

## Batch 4 - Transactional import, sharing, and export

Reuse the completed automated evidence for exhaustive valid, tampered, stale, malformed, unsupported, and physically inconsistent import variants.

1. Save a project, reload it, and confirm atomic revalidation and identical geometry.
2. Import a valid project and confirm it preserves geometry and progression.
3. Live-test one representative tampered or physically inconsistent import and confirm rejection leaves the previously rendered project unchanged.
4. Copy Share Link and Share Text; reconstruct by opening the link in a new tab.
5. Export SVG and inspect resolution-independent physical geometry, proportions, and selected overlays.
6. Export PNG at 25, 50, and 100 px/m; inspect physical proportions and overlays.
7. Repeat in a 600 px wide embedded layout and confirm no page overflow or state corruption.

## Batch 5 - Browser and performance matrix

Reuse the completed cross-browser Playwright matrix. Run representative manual smoke tests in Chrome, Firefox, and Edge rather than duplicating the entire matrix. For each browser, record build, stable browser version, OS, representative seed/configuration, and pass/failure. Cover generation, one typed progression case, export, share reconstruction or copy feedback, cancellation, and truthful incomplete/error presentation.

Performance observations:

- Large 160 m x 80 m generation with cancellation
- Responsive UI while a large generation job is running
- Generate Once navigation-only timing
- Optimize for Preferences timing
- Any resource-limit or incomplete outcome

Known limitation: Firefox automated Axe is skipped after the reproducible browser crash. This is a limitation to document, not a Firefox functional failure.

## Result log

| Batch | Browser/build | Seed/configuration | Observed outcome | Pass/fail/blocker | PO initials/date |
| --- | --- | --- | --- | --- | --- |
| 1 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Maze; 100-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; default chambers; Generate Once | Candidate `candidate-0-8404f40ff54da809`; actual 39 m x 40 m; corridor 1-2 m; achieved 225 nodes; structural metrics displayed with selected-candidate provenance. Maze passed live review. | Pass | Kevinlc33 / 2026-12-02 |
| 1.1b | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Labyrinth; 100-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; default chambers; Generate Once | Candidate `candidate-0-10ba2470cf2dd052`; actual 39.5 m x 38.5 m; corridor 1.5-2.5 m; achieved 149 nodes; junction 0, branching 0, dead ends 0, zero loops and alternate routes; selected-candidate structural provenance displayed. Labyrinth passed live review. | Pass | Kevinlc33 / 2026-12-02 |
| 1.1c | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Hybrid; 100-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; default chambers; Generate Once | Candidate `candidate-0-8321930ff74ad9da`; actual 39 m x 40 m; corridor 1-2 m; achieved 225 nodes; structural metrics displayed with selected-candidate provenance. Hybrid passed live review. | Pass | Kevinlc33 / 2026-12-02 |
| 1.2a | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Maze; 300-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; uniform corridor off; default chambers; Generate Once | Candidate `candidate-0-88392d0c40e4f899`; actual 39 m x 39 m; corridor 1-1 m; achieved 339 nodes. Chamber reservations remained feasible and did not silently lower the 300-node target. | Pass | Kevinlc33 / 2026-12-02 |
| 1.2b | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 120 m x 80 m; Maze; 100-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; uniform corridor off; default chambers; Generate Once | Candidate `candidate-0-c5a460637be70d46`; actual 120 m x 79 m; corridor 2-2.5 m; achieved 868 nodes. | Pass | Kevinlc33 / 2026-12-02 |
| 1.2c | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 160 m x 80 m; Maze; 400-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; uniform corridor off; default chambers; Generate Once | Candidate `candidate-0-bbe0f9f509c69fa5`; actual 160 m x 79 m; corridor 1-2 m; achieved 2045 nodes. Structural metrics were explicitly unavailable with `route-metrics-incomplete`, with no false solved measurement. | Pass with documented nonblocking limitation | Kevinlc33 / 2026-12-02 |
| 1.2d | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 80 m x 80 m; Maze; 400-node minimum; 1 m wall; 1 m minimum passage; 0.5 m increment; uniform corridor 1 m; no chambers; Generate Once | Candidate `candidate-0-3c443dd2bc60a348`; 79 m x 79 m actual allocation; exact 1-1 m corridor; achieved 1499 nodes; navigation-reachability solvable; structural metrics and candidate analysis unavailable/explicit. | Pass with documented nonblocking limitation | Kevinlc33 / 2026-12-02 |
| 1.3 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Maze; 400-node minimum; 1 m wall; 1 m minimum passage; uniform corridor 20 m; no chambers; Generate Once | Explicit `Generation failed`: "No rectangular topology with at least two rows and columns fits the physical dimensions." Initial rerun showed a moving indeterminate progress bar; terminal-state reporting was corrected and a second rebuilt rerun passed quickly with no progress bar and no candidate rendered. | Pass after fix | Kevinlc33 / 2026-12-02 |
| 2.1-initial | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Maze; 100-node minimum; ordered; 2 required/1 optional; objective dependencies; all four portal types; exit dependencies on both required objectives | Explicit conclusive unsolvable result: "No candidate passed physical navigation validation and formal solvability verification. Candidate 0 was exhaustively verified as unsolvable." No candidate rendered. This observation needs a simpler representative graph recheck; it did not demonstrate a worker or publication crash. | Setup held for simpler rerun | Kevinlc33 / 2026-12-02 |
| 2.1-simple-100 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; 40 m x 40 m; Maze; 100-node minimum; ordered; 2 required/0 optional; no objective dependencies; all four portal types; exit depends on required-2 | Explicit conclusive unsolvable result: "No candidate passed physical navigation validation and formal solvability verification. Candidate 0 was exhaustively verified as unsolvable." No candidate rendered. Rerun with higher resolution and isolated objective/portal counts required. | Held — resolution/graph isolation pending | Kevinlc33 / 2026-12-02 |
| 2.1-isolation-300 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | Random resolved seed `77b7820b3309f869514a140aeb0aa88c`; 40 m x 39 m actual; Maze; 300-node minimum; Optimize for Preferences/Balanced; ordered; 2 required/0 optional; no portals; exit dependencies observed on both required objectives | Candidate `candidate-10-06a6ab77c28cf501`; achieved 361 nodes; corridor 1-1 m; verification `solvable (full-progression)`; composite difficulty 0.6019971693414783; candidate modification analysis explicitly incomplete due resource limit. Random seed differed from the requested fixed seed. Rapidly changing progress heading text also produced distracting flicker. | Pass with documented nonblocking limitations | Kevinlc33 / 2026-12-02 |
| 3 |  |  |  |  |  |
| 4 |  |  |  |  |  |
| 5 |  |  |  |  |  |

## Product-owner decision

- [ ] Approve 12.4
- [ ] Reject/hold 12.4 for demonstrated correctness defects

Task 12.4 may be checked complete only after the product owner records explicit approval above or in the acceptance record.
