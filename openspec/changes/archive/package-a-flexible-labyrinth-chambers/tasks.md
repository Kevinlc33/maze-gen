# Tasks

> **Superseded and consolidated (2026-12-06):** retain these original task IDs and checkbox states as historical evidence. Current Package A/B progress and ownership are recorded in `implement-labyrinth-software-v1/tasks.md`; this archived task list is not authoritative for current completion.

## A. Normative contracts and mathematics

- [ ] A.1 Finalize flexible Labyrinth reference-width, target, quantization and deviation equations and verify exact binary-rational examples. Verification: normative examples and fast-check/property tests produce the documented `r_i`, `m_i`, `T_i`, `A_i`, and `d_i`.
- [ ] A.2 Resolve product-approved factors, recognition threshold, aspect-ratio policy and quantization rounding. Verification: approved values are recorded in OpenSpec and documentation before code exposes them.
- [ ] A.3 Approve or reject an aggregate chamber-share cap independently of utilization targets. Verification: if approved, exact usable-floor-area semantics, bounds and versioning are specified; otherwise the absence is explicit.
- [ ] A.4 Define the flexible allocation comparator and record it as Labyrinth-only. Verification: exhaustive small comparator fixtures preserve utilization-first priority, worst-first deviation and stable tie-breaks.
- [ ] A.5 Define truthful outcome semantics for invalid, incomplete, infeasible, resource-limit, unresolved, `best-known` and `proven-optimal`. Verification: unit and integration cases prove no outcome conflates search exhaustion with infeasibility.
- [ ] A.6 Preserve F-133/F-135/14.13 open and record F-141/F-142 as blocking findings. Verification: task and evidence references remain unchanged and the two findings appear in acceptance artifacts.

## B. Production constructor, allocation and endpoint generalization

- [ ] B.1 Implement per-interface clear-width evidence and achieved chamber dimensions on actual wall surfaces. Verification: geometry and navigation tests agree on `r_i`, `m_i`, width, depth and area.
- [ ] B.2 Implement flexible preference allocation and preference deviation without changing exact-area Maze/Hybrid logic. Verification: focused sizing tests cover Standard/Larger/Grand, missed targets, quantization and exact-area regressions.
- [ ] B.3 Implement complete or conservatively bounded placement ranking, addressing F-142. Verification: independent exhaustive fixtures show the selected placement is the highest-ranked resolved candidate or `best-known` is truthful.
- [ ] B.4 Count and bound independent physical validation attempts correctly, addressing F-141. Verification: diagnostics report actual attempts across preceding and independent validation stages.
- [ ] B.5 Implement guarded endpoint-aware constructive domains for one, two and three chambers only where proof guards pass. Verification: contracted path, degree, coverage, endpoint and interface properties pass for every published candidate.
- [ ] B.6 Generalize supported endpoints beyond the retained central-strip or fixed-strip assumptions. Verification: small and representative fixtures demonstrate only proved endpoint classes and leave unsupported classes unresolved.
- [ ] B.7 Expand supported constructive domains only with explicit guards and bounded fallback. Verification: supported-domain tables and unsupported-domain tests distinguish valid, unsupported and resource-limited outcomes.
- [ ] B.8 Integrate physical navigation, chamber interfaces and real movement anchors. Verification: independent reconstruction matches topology and rejects nominally adjacent but inaccessible placements.

## C. Configuration, UI, persistence, sharing and worker integration

- [ ] C.1 Add Labyrinth-only Standard/Larger/Grand configuration and immutable submitted state. Verification: configuration tests cover zero-to-three chambers, duplicate IDs and Maze/Hybrid exact-area separation.
- [ ] C.2 Display target, achieved dimensions, area, deviation and recognition status. Verification: component tests show truthful values for exact, missed and unresolved candidates.
- [ ] C.3 Integrate flexible evidence into worker inputs, progress, cancellation and stale-job prevention. Verification: worker tests verify identical evidence across execution paths and no partial candidate publication.
- [ ] C.4 Persist flexible preferences and achieved evidence in project JSON. Verification: round-trip tests reconstruct target, achieved geometry and outcome status.
- [ ] C.5 Include flexible evidence in share-link payload validation and reconstruction. Verification: missing or incompatible evidence is rejected or marked incomplete without fabrication.
- [ ] C.6 Add flexible Labyrinth sizing, constructor and candidate compatibility versions. Verification: candidate/project compatibility tests reject incompatible identities and accept unchanged exact-area behavior.
- [ ] C.7 Integrate no-chamber and portal-modification behavior into UI and verification surfaces. Verification: chamber-free and portal regressions show unchanged topology/progression evidence.

## D. Independent verification and acceptance

- [ ] D.1 Add finite property tests for target monotonicity samples, deviation symmetry, worst-first vectors and chamber identity. Verification: property suite passes independently derived oracles without using the implementation as expected output.
- [ ] D.2 Add allocation exhaustive fixtures covering boundary, sub-epsilon, chamber, equal-envelope, density-tie and width-disparity-tie cases. Verification: independent enumeration agrees with ranking and no unsound estimate prunes a candidate.
- [ ] D.3 Add retained high-utilization one-, two- and three-chamber production regressions. Verification: established fixtures pass independent geometry/navigation; 1,502-/1,497-node and 505-node evidence are reported with status and seeds.
- [ ] D.4 Add seed-diversity, determinism and worker-independent selection regressions. Verification: fixed seeds reproduce candidate identities and edge sets while worker completion order cannot alter ranking.
- [ ] D.5 Add chamber-free Labyrinth, Maze and Hybrid exact-area regression protection. Verification: targeted suites prove no flexible ranking or preference behavior changes those modes.
- [ ] D.6 Add progression, difficulty, portal and real-distance integration regressions. Verification: objective, route, portal and difficulty evidence bind to the same realized physical candidate.
- [ ] D.7 Run targeted affected tests and `npm run validate:quick`; full suites, coverage, browser acceptance and expensive benchmark matrices remain manual. Verification: quick validation passes and any remaining coverage gate or live acceptance gap is reported.

## Workflow follow-up

- Keep F-133, F-135 and 14.13 open for independent review and do not close them in this change.
- Archive this change only after independent review accepts the planning artifacts and product decisions are explicitly resolved.
