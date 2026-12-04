# Task 12.4 Live Product-Owner Acceptance

## Gate

- Initial repository baseline reported for acceptance: `5a95dca` (individual live batch build provenance is unverified)
- Branch: `main`
- Worktree before acceptance: clean
- Build: `npm run build` passed
- Runtime: Windows x64, Node `24.22.3`, npm `11.19.1`
- Preview: `http://127.0.0.1:4173`
- Browser opened for live review: Chrome
- Browser identification: recorded separately for every batch
- Acceptance status: **Pending product-owner approval**
- Task 12.5 remains deferred
- User-reported Batch 4 live checks: **8/8 passed**. Build and browser provenance were not supplied in this update; the report does not constitute overall 12.4 approval.
- F-99 and F-100 were independently accepted after the Batch 4 review. Their historical failure evidence is preserved below and in the result log; acceptance of those findings does not approve task 12.4 by itself.
- Workspace HEAD advanced from the stated starting baseline `5a95dca` to `4a86092` during this shared acceptance session. The source commit corresponding to each later live batch is not established; rows labeled with the initial baseline must not be treated as verified build provenance without reconciliation.
- After reverting my project-persistence attempt and regression test, `npm run build` passed on current HEAD `4a86092`; `git diff --check` passed. No source diffs from that attempt remain.
- Automated baseline reported: `7ed26d0`; the exact build provenance of the recorded runs has not been independently established.
- Automated verification: 528/528 Vitest tests passed across 46/46 files; 11/11 Chrome tests passed; Vitest coverage was 89.64% statements, 83.60% branches, 95.68% functions, and 90.62% lines. The unchanged 100% per-file thresholds remain unmet and 12.5 remains deferred.

## Automated verification reconciliation

The following 12.4 areas are already demonstrated by the completed automated and recorded Chrome evidence. Do not repeat them unless the product owner wants a new visual spot check:

- Fixed-seed representative progression and all four portal types; stable candidate, geometry, configuration, anchor, and verification identity.
- 32-objective, 128-portal, and 512-dependency boundaries, including over-budget rejection.
- Wall-addition/wall-removal states, designated-wall overlays, completion-route/difficulty overlays, and unavailable navigation-only overlays.
- Project save/load, valid import, tampered physical import rejection with prior-state preservation, share-link reconstruction, and import/share identity.
- SVG and PNG export fidelity, 25/50 px/m decoding and 600 px layout behavior.
- Large-job cancellation and responsiveness were exercised. The recorded 580 ms is total test duration, not isolated cancellation latency; 13.5 s generation and the 4.3 minute all-portal workflow were also recorded.

Remaining product-owner checks are visual/subjective or were not measured in the automated evidence: the complete 12.4 geometry matrix, entrance/exit and chamber visual inspection, 100 px/m PNG visual review, live 160 m x 80 m cancellation/Optimize timing, and explicit approval.

## Known limitations

- Coverage is not a live-acceptance gate: 472 behavioral tests passed with `--testTimeout=180000`, but the unchanged 100% per-file coverage threshold remains unmet and remediation is deferred to 12.5.
- Curved, polar, mixed, multi-level, and hidden-message work remains outside V1.
- Open 12.4 correctness blocker pending retest and independent review: a saved project failed to load after pending configuration was changed and a new design generated. The UI reported `Project load failed: The project candidate identity does not match its inputs.` The currently rendered candidate remained visible.

## Batch 1 - Core generation and representative geometry

Automated fixture coverage does not replace this live visual matrix. Preserve the prior successful PO cases below and do not rerun them unless scope changes.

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

Automated exhaustive boundary and production-portal evidence is complete; reuse it without rerunning the full matrix. The remaining live checks are representative visual/product-owner confirmation only.

Reuse the completed 10.7 automated evidence for exhaustive resource-budget boundaries. Live-test representative cases using the Configure progression dialog:

1. Generate with unordered required objectives and inspect objective and dependency behavior.
2. Generate with ordered required objectives and a repeated-order edit.
3. Verify ordinary, secret, permanently inaccessible, and subgoal-dependent portals.
4. Reduce objective count and confirm removed dependencies do not dangle.
5. At the 32-objective, 128-portal, and 512-dependency boundaries and on over-budget input, rely on the 10.7 automated evidence for exhaustive checks; live-confirm one representative boundary and one representative over-budget rejection.

Record whether stable IDs, deterministic placements, and selected-candidate progression provenance survive repeated configuration and regeneration.

## Batch 3 - Verification, overlays, and truthful outcomes

Automated Chrome evidence is complete for selected-candidate metrics, completion and difficulty overlays, wall toggles, and navigation-only unavailable evidence. Live-check visual truthfulness and preserve previously accepted nonblocking limitations.

For a successful candidate:

1. Inspect all achieved structural metrics and distinguish them from configured targets.
2. Enable the completion route and confirm its route belongs to the selected candidate.
3. Enable difficulty candidates and confirm overlay boundaries.
4. Inspect wall-addition and wall-removal toggle states and designated-wall placement.
5. Verify an unavailable/incomplete result is labeled truthfully and is not presented as proven solvable.

## Batch 4 - Transactional import, sharing, and export

Automated evidence is complete for valid/tampered project round trips, share reconstruction, and SVG/PNG export. Repeat only representative live checks not already product-owner reviewed; do not rerun the exhaustive automated matrix.

Reuse the completed automated evidence for exhaustive valid, tampered, stale, malformed, unsupported, and physically inconsistent import variants.

1. Save a project, reload it, and confirm atomic revalidation and identical geometry.
2. Import a valid project and confirm it preserves geometry and progression.
3. Live-test one representative tampered or physically inconsistent import and confirm rejection leaves the previously rendered project unchanged.
4. Copy Share Link and Share Text; reconstruct by opening the link in a new tab.
5. Export SVG and inspect resolution-independent physical geometry, proportions, and selected overlays.
6. Export PNG at 25, 50, and 100 px/m; inspect physical proportions and overlays.
7. Repeat in a 600 px wide embedded layout and confirm no page overflow or state corruption.

### F-101 - Coordinate annotation follow-up

F-101 adds shared viewport/SVG/PNG coordinate annotations after the reported Batch 4 live checks; it does not change the recorded 8/8 result or close the 12.4 product-owner gate. Automated regressions cover the bottom-left origin, display-unit conversion, construction-grid alignment, actual geometry bounds, adaptive label density, chamber grid visibility, viewport pan/zoom alignment, and SVG/PNG consistency. The independent implementation review identified intermediate-label density, short-axis endpoint, and screen-reader exposure gaps; follow-up fixes are implemented. Task 14.1 remains open pending independent confirmation of those fixes.

### F-99 retest after independent review

Record the exact source commit, any worktree changes, build command and browser version before testing; the source commit of the original failure is not established.

1. Load the original saved `candidate-0-f0fd10da56a5373a` if available. Otherwise recreate the recorded Batch 3.2 setup: fixed seed `maze-default`, 40 m x 40 m, 300-node minimum, unordered progression, all four portal types and single-wall addition. Record any settings not captured in the original log rather than assuming them.
2. Save candidate A and immediately load it. Record its ID, index, seed, geometry, progression and toggle verification before and after the round trip.
3. Change pending configuration, generate candidate B, and load A. Confirm A's saved configuration, identity, geometry and verification are restored rather than B's pending values.
4. Generate B again. In copies of A's project JSON, separately alter `candidate.metadata.id` and the `passageId` of an entry with `kind` `portal-location` in `candidate.progression.provenance.anchorMappings`. Attempt each import and confirm the error leaves B and its pending and rendered configuration unchanged.
5. Repeat with standard solvability and single-wall removal, recording each configuration and outcome. This procedure records new observations; it does not itself approve task 12.4.

### F-100 import feedback review

With a completed design visible, select a project and confirm that indeterminate loading and validation status appears before revalidation, while the existing design remains visible. Confirm that generation and additional imports cannot overlap the load, and that success or failure clears the indicator and reports the result. Main-thread revalidation can still make the interface unresponsive after the indicator is painted; evaluate that limitation separately.

## Batch 5 - Chrome acceptance and performance

Run representative manual smoke tests in current stable Chrome. Record the build, browser version, OS, representative seed/configuration, and pass/failure. Cover generation, one typed progression case, export, share reconstruction or copy feedback, cancellation, and truthful incomplete/error presentation.

Performance observations:

- Large 160 m x 80 m generation with cancellation
- Responsive UI while a large generation job is running
- Generate Once navigation-only timing
- Optimize for Preferences timing
- Any resource-limit or incomplete outcome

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
| 2.2 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | Fixed seed `maze-default`; 40 m x 40 m; Maze; 300-node minimum; default chambers; Optimize for Preferences/Balanced; ordered; 2 required/0 optional; exit depends on required-2; all four portal types, one each | Candidate `candidate-0-a668f1eea83ecfcd`; actual 39 m x 39 m; corridor 1-1 m; achieved 339 nodes; all four portal types retained in typed configuration; generation complete. User reported Pass. Rendered provenance used algorithm versions including orthogonal-construction-v13, physical-navigation-v12, progression-anchor-resolution-v4, progression-semantics-v3, typed-portal-placement-v3, finite-state-verifier-v7, difficulty-evidence-adapter-v2. | Pass | Kevinlc33 / 2026-12-02 |
| 2.3 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | Fixed seed `maze-default`; Maze; 40 m x 40 m; 300-node minimum; unordered; 2 required/0 optional; required-2 depends on required-1; exit depends on required-2; all four portal types, one each | Candidate `candidate-0-5e57574bbe160774`; actual 39 m x 39 m; corridor 1-1 m; achieved 339 nodes; provenance confirms same algorithm versions as 2.2. User reported Pass. No separate verification line was supplied in the observation; verification evidence remains unrecorded for this case. | Pass; verification detail to confirm in Batch 3 | Kevinlc33 / 2026-12-02 |
| 3 |  |  |  |  |  |
| 3.1 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | `maze-default`; candidate `candidate-0-5e57574bbe160774`; 40 m x 40 m; 300-node minimum; unordered; 2 required objectives; four portal types | Verification explicitly `solvable (full-progression)`; structural metrics and provenance match the selected candidate. Semantic marker legend reports all four portal shapes and types; selected candidate overlay is available (`17: door add`). Product owner retracted the earlier difficulty-overlay concern and accepted the overlay. Candidate analysis reports `Modification candidate resource limit reached.` | Pass with nonblocking resource limitation | Kevinlc33 / 2026-12-02 |
| 3.2 | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | Fixed seed `maze-default`; 40 m x 40 m; Maze; 300-node minimum; unordered progression; single-wall addition | Candidate `candidate-0-f0fd10da56a5373a`; 39 m x 39 m; corridor 1-1 m; achieved 339 nodes; verification `solvable (full-progression)`; toggle pair verified: wall present unsolvable, wall removed solvable. Completion route displayed. Designated-wall control enabled in single-wall mode. Candidate analysis still explicitly incomplete due modification-candidate resource limit. | Pass with nonblocking resource limitation | Kevinlc33 / 2026-12-02 |
| 2 automated / remaining PO | Chrome / build `7ed26d0`; Windows | `maze-default`; 40 m x 40 m; Maze; 300-node minimum; optimize-preferences/balanced; all four portal types; subgoal-dependent prerequisite `objective-required-1`; fixed-seed other portal/import fixtures as listed above | Automated boundary and browser evidence passed: 32-objective/128-portal/512-dependency rejection, all-portal mapping, candidate/geometry/progression identity, wall-toggle round trips, unavailable evidence, project/share. | Automated pass; representative live PO confirmation and explicit PO result remain | Pending |
| 3 automated / remaining PO | Chrome / build `7ed26d0`; Windows | selected-candidate representative cases | Automated selected-candidate metrics, route/difficulty overlays, designated-wall overlay, and navigation-only unavailable states passed. | Automated pass; live visual truthfulness review remains | Pending |
| 4 automated / remaining PO | Chrome / build `7ed26d0`; Windows | fixed-seed project/share/export fixtures | Automated save/load, valid/tampered import, share reconstruction, SVG/PNG export, and 600 px layout passed. | Automated pass; remaining PO visual export/import spot checks remain | Pending |
| 4.1 live | Chrome / build `5a95dca`; Windows, Node 24.22.3, npm 11.19.1 | Saved candidate `candidate-0-f0fd10da56a5373a`; then changed a pending value and generated `candidate-0-477b61595524408c` (39 m x 49 m, 434 nodes, 1-1 m corridors) | Loading the saved project failed with `Project load failed: The project candidate identity does not match its inputs.` The current candidate remained rendered. Product owner directed documenting only; no fix attempted after that direction. This is an open correctness blocker to 12.4. | Fail / blocker | Kevinlc33 / 2026-12-02 |
| 5 | Chrome / build `7ed26d0`; Windows | representative fixed-seed generation, typed progression, export/share/cancellation | Automated Chrome acceptance passed; current stable Chrome product-owner smoke and live build/browser details remain separate from this automated reconciliation. | Manual PO pending | Pending |

## Product-owner decision

- [ ] Approve 12.4
- [ ] Reject/hold 12.4 for demonstrated correctness defects

Task 12.4 may be checked complete only after the product owner records explicit approval above or in the acceptance record.
