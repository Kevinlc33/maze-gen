import { describe, expect, it } from "vitest";
import { encloseFixture } from "../geometry/enclosedFixture.test-utils";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { allocatePhysicalGrid } from "../geometry/physicalAllocation";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { generateIntendedTopology } from "../topology/generator";
import type { MazeGeometry } from "../geometry/models";
import type { DoorType } from "../domain/types";
import type { IntendedTopology } from "../topology/generator";
import {
  isFullProgressionRankingEligible,
  verifySolvability,
  type ProgressionVerificationConfig,
} from "./finiteStateVerifier";
import {
  buildLegalCompletionRouteWitness,
  buildVerifiedCompletionRoute,
} from "./verifiedCompletionRoute";
import { resolveCandidateAnchorMappings } from "../generation/progressionAnchors";

function createReferenceCase(
  disconnectedExit = false,
  includeExitDoor = true,
  portalType: DoorType = "subgoal-dependent",
) {
  const topology: IntendedTopology = {
    mode: "maze",
    seed: "verified-search-fixture",
    nodes: [0, 1, 2].map((column) => ({
      id: `node-0-${column}`,
      row: 0,
      column,
      kind: "corridor",
      region: "branching",
    })),
    edges: [
      {
        id: "to-goal",
        from: "node-0-0",
        to: "node-0-1",
        kind: "corridor" as const,
      },
      ...(!disconnectedExit && portalType !== "permanently-inaccessible"
        ? [
            {
              id: "to-exit",
              from: "node-0-1",
              to: "node-0-2",
              kind: "corridor" as const,
            },
          ]
        : []),
    ],
  };
  const geometry: MazeGeometry = encloseFixture({
    schemaVersion: "2",
    levelId: "verified-search-fixture",
    boundsWidthMeters: 30,
    boundsDepthMeters: 10,
    walls: disconnectedExit
      ? [
          {
            id: "closed-exit-boundary",
            kind: "straight",
            start: { x: 20, y: 0.5 },
            end: { x: 20, y: 9.5 },
            thicknessMeters: 1,
          },
        ]
      : [],
    solidRegions: [],
    chambers: [],
    portals:
      disconnectedExit || !includeExitDoor
        ? []
        : [
            {
              id: "exit-door",
              kind: "portal",
              type: portalType,
              position: { x: 20, y: 5 },
              widthMeters: 1,
              connectedRegionIds: ["node-0-1", "node-0-2"],
              dependencies: ["goal"],
            },
          ],
    entrance: {
      id: "entrance",
      kind: "entrance",
      position: { x: 5, y: 5 },
      connectedRegionId: "node-0-0",
    },
    exit: {
      id: "exit",
      kind: "exit",
      position: { x: 25, y: 5 },
      connectedRegionId: "node-0-2",
    },
  });
  const validation = validatePhysicalCandidate(topology, geometry, 1);
  if (!validation.validatedNavigation) {
    throw new Error(
      "The independent physical-verification fixture must validate.",
    );
  }
  const progression: ProgressionVerificationConfig = {
    progressionMode: "unordered",
    objectives: [
      {
        id: "goal",
        anchorId: "goal-anchor",
        required: true,
        dependencies: [],
        regionId: "node-0-1",
      },
    ],
    exitDependencies: ["goal"],
    provenance: {
      schemaVersion: 1,
      anchorMappings: [
        {
          anchorId: "goal-anchor",
          kind: "objective-location",
          regionId: "node-0-1",
          position: { x: 15, y: 5 },
        },
      ],
    },
  };
  return {
    navigation: validation.validatedNavigation,
    progression,
    topology,
    geometry,
  };
}

describe("finite-state solvability verification", () => {
  it("finds a valid sequence through a physically validated objective-dependent door", () => {
    const { navigation, progression } = createReferenceCase();

    expect(verifySolvability(navigation, progression)).toMatchObject({
      status: "solvable",
      regionPath: ["node-0-0", "node-0-1", "node-0-2"],
      completedObjectiveIds: ["goal"],
    });
  });

  it("distinguishes navigation-only verification from explicit full-progression input", () => {
    const { navigation, progression } = createReferenceCase();
    const navigationOnly = verifySolvability(navigation, null);
    const fullProgression = verifySolvability(navigation, progression);

    expect(navigationOnly).toMatchObject({
      status: "solvable",
      scope: "navigation-reachability",
      provenance: {
        candidateId: navigation.candidateId,
        algorithmVersion: "finite-state-verifier-v7",
        progressionFingerprint: null,
        progressionSchemaVersion: null,
        anchorMappingFingerprint: null,
        secretAvailabilityPolicy: "configured-secrets-available",
      },
    });
    expect(navigationOnly.provenance?.configurationFingerprint).toMatch(
      /^[a-f0-9]{16}$/,
    );
    expect(fullProgression).toMatchObject({
      status: "solvable",
      scope: "full-progression",
      provenance: {
        candidateId: navigation.candidateId,
        algorithmVersion: "finite-state-verifier-v7",
      },
    });
    expect(fullProgression.provenance?.progressionFingerprint).toMatch(
      /^[a-f0-9]{16}$/,
    );
    expect(fullProgression.provenance?.anchorMappingFingerprint).toMatch(
      /^[a-f0-9]{16}$/,
    );
    if (fullProgression.status !== "solvable" || !fullProgression.provenance) {
      throw new Error(
        "The explicit full-progression reference fixture must be solvable.",
      );
    }
    if (!navigationOnly.provenance) {
      throw new Error(
        "Validated navigation-only results must include provenance.",
      );
    }

    expect(
      isFullProgressionRankingEligible(
        fullProgression,
        fullProgression.provenance,
      ),
    ).toBe(true);
    expect(
      isFullProgressionRankingEligible(
        navigationOnly,
        navigationOnly.provenance,
      ),
    ).toBe(false);

    const changedNavigation = createReferenceCase(false, false).navigation;
    const changedConfiguration = verifySolvability(
      changedNavigation,
      progression,
    );
    expect(changedConfiguration.provenance?.configurationFingerprint).not.toBe(
      fullProgression.provenance.configurationFingerprint,
    );

    const changedProgression = verifySolvability(navigation, {
      ...progression,
      exitDependencies: [],
    });
    expect(changedProgression.provenance?.configurationFingerprint).toBe(
      fullProgression.provenance.configurationFingerprint,
    );
    expect(changedProgression.provenance?.progressionFingerprint).not.toBe(
      fullProgression.provenance.progressionFingerprint,
    );

    const changedAnchorMapping = verifySolvability(navigation, {
      ...progression,
      objectives: progression.objectives.map((objective) => ({
        ...objective,
        regionId: "node-0-0",
      })),
      provenance: {
        schemaVersion: 1,
        anchorMappings: [
          {
            anchorId: "goal-anchor",
            kind: "objective-location",
            regionId: "node-0-0",
            position: { x: 5, y: 5 },
          },
        ],
      },
    });
    expect(changedAnchorMapping.provenance?.anchorMappingFingerprint).not.toBe(
      fullProgression.provenance.anchorMappingFingerprint,
    );
    expect(changedAnchorMapping.provenance?.progressionFingerprint).not.toBe(
      fullProgression.provenance.progressionFingerprint,
    );

    const changedOrderingAndDependencies = verifySolvability(navigation, {
      progressionMode: "ordered",
      objectives: [
        {
          id: "unlock",
          regionId: "node-0-0",
          required: true,
          dependencies: [],
        },
        {
          id: "goal",
          regionId: "node-0-1",
          required: true,
          dependencies: ["unlock"],
        },
      ],
      exitDependencies: ["goal"],
    });
    expect(
      changedOrderingAndDependencies.provenance?.progressionFingerprint,
    ).not.toBe(fullProgression.provenance.progressionFingerprint);
  });

  it("treats an explicit empty progression as full scope but not as a fallback", () => {
    const { navigation } = createReferenceCase(false, false);
    const navigationOnly = verifySolvability(navigation, null);
    const explicitEmpty = verifySolvability(navigation, {
      progressionMode: "unordered",
      objectives: [],
      exitDependencies: [],
    });

    expect(navigationOnly.scope).toBe("navigation-reachability");
    expect(navigationOnly.provenance?.progressionFingerprint).toBeNull();
    expect(explicitEmpty).toMatchObject({
      status: "solvable",
      scope: "full-progression",
    });
    expect(explicitEmpty.provenance?.progressionFingerprint).toMatch(
      /^[a-f0-9]{16}$/,
    );
  });

  it("keeps navigation-only reachability optimistic for dependency gates but honors permanent barriers", () => {
    const dependencyGate = createReferenceCase();
    const navigationOnly = verifySolvability(dependencyGate.navigation, null);
    expect(navigationOnly).toMatchObject({
      status: "solvable",
      scope: "navigation-reachability",
    });

    const permanentBarrier = createReferenceCase(
      false,
      true,
      "permanently-inaccessible",
    );
    expect(verifySolvability(permanentBarrier.navigation, null)).toMatchObject({
      status: "unsolvable",
      scope: "navigation-reachability",
    });
  });

  it("rejects mismatched provenance and non-solvable outcomes from ranking", () => {
    const { navigation, progression } = createReferenceCase();
    const result = verifySolvability(navigation, progression);
    if (result.status !== "solvable" || !result.provenance) {
      throw new Error(
        "The full-progression reference fixture must be solvable.",
      );
    }
    const expected = result.provenance;

    expect(
      isFullProgressionRankingEligible(result, {
        ...expected,
        candidateId: "different-candidate",
      }),
    ).toBe(false);
    expect(
      isFullProgressionRankingEligible(result, {
        ...expected,
        configurationFingerprint: "0000000000000000",
      }),
    ).toBe(false);
    expect(
      isFullProgressionRankingEligible(result, {
        ...expected,
        progressionFingerprint: "0000000000000000",
      }),
    ).toBe(false);
    expect(
      isFullProgressionRankingEligible(result, {
        ...expected,
        anchorMappingFingerprint: "0000000000000000",
      }),
    ).toBe(false);
    expect(
      isFullProgressionRankingEligible(result, {
        ...expected,
        algorithmVersion: "finite-state-verifier-v1",
      }),
    ).toBe(false);

    const unsolvable = verifySolvability(
      createReferenceCase(true).navigation,
      progression,
    );
    expect(unsolvable).toMatchObject({
      status: "unsolvable",
      scope: "full-progression",
    });
    expect(isFullProgressionRankingEligible(unsolvable, expected)).toBe(false);

    const incomplete = verifySolvability(navigation, progression, {
      maximumStates: 1,
    });
    expect(incomplete).toMatchObject({
      status: "verification-incomplete",
      reason: "resource-limit",
      scope: "full-progression",
    });
    expect(isFullProgressionRankingEligible(incomplete, expected)).toBe(false);
  });

  it("rejects non-finite resolved anchor coordinates", () => {
    const { navigation, progression } = createReferenceCase();
    const invalid = verifySolvability(navigation, {
      ...progression,
      provenance: {
        schemaVersion: 1,
        anchorMappings: [
          {
            anchorId: "goal-anchor",
            kind: "objective-location",
            regionId: "node-0-1",
            position: { x: Number.NaN, y: 5 },
          },
        ],
      },
    });

    expect(invalid).toMatchObject({
      status: "invalid-geometry",
      scope: "full-progression",
      reason:
        "Objective anchor goal-anchor does not match validated navigation.",
    });
  });

  it("does not complete an optional objective merely by passing through its location", () => {
    const { navigation } = createReferenceCase(false, false);

    expect(
      verifySolvability(navigation, {
        progressionMode: "unordered",
        objectives: [
          {
            id: "optional",
            required: false,
            dependencies: [],
            regionId: "node-0-1",
          },
        ],
        exitDependencies: [],
      }),
    ).toMatchObject({
      status: "solvable",
      regionPath: ["node-0-0", "node-0-1", "node-0-2"],
      completedObjectiveIds: [],
    });
  });

  it("allows a dependent objective action only after its prerequisite action", () => {
    const { navigation } = createReferenceCase(false, false);

    expect(
      verifySolvability(navigation, {
        progressionMode: "unordered",
        objectives: [
          {
            id: "prerequisite",
            required: true,
            dependencies: [],
            regionId: "node-0-0",
          },
          {
            id: "dependent",
            required: true,
            dependencies: ["prerequisite"],
            regionId: "node-0-1",
          },
        ],
        exitDependencies: ["dependent"],
      }),
    ).toMatchObject({
      status: "solvable",
      completedObjectiveIds: ["prerequisite", "dependent"],
    });
  });

  it("respects ordered actions when the next objective requires returning to its location", () => {
    const { navigation } = createReferenceCase(false, false);

    expect(
      verifySolvability(navigation, {
        progressionMode: "ordered",
        objectives: [
          {
            id: "first",
            required: true,
            dependencies: [],
            regionId: "node-0-1",
          },
          {
            id: "second",
            required: true,
            dependencies: [],
            regionId: "node-0-0",
          },
        ],
        exitDependencies: ["second"],
      }),
    ).toMatchObject({
      status: "solvable",
      regionPath: ["node-0-0", "node-0-1", "node-0-0", "node-0-1", "node-0-2"],
      completedObjectiveIds: ["first", "second"],
      routeSteps: [
        { kind: "movement", fromRegionId: "node-0-0", toRegionId: "node-0-1" },
        {
          kind: "objective-action",
          regionId: "node-0-1",
          objectiveId: "first",
        },
        { kind: "movement", fromRegionId: "node-0-1", toRegionId: "node-0-0" },
        {
          kind: "objective-action",
          regionId: "node-0-0",
          objectiveId: "second",
        },
        { kind: "movement", fromRegionId: "node-0-0", toRegionId: "node-0-1" },
        { kind: "movement", fromRegionId: "node-0-1", toRegionId: "node-0-2" },
      ],
    });
  });

  it("builds a provenance-bound physical route preserving action order and repeated passages", () => {
    const { navigation } = createReferenceCase(false, false);
    const progression: ProgressionVerificationConfig = {
      progressionMode: "ordered",
      objectives: [
        {
          id: "first",
          anchorId: "first-anchor",
          required: true,
          dependencies: [],
          regionId: "node-0-1",
        },
        {
          id: "second",
          anchorId: "second-anchor",
          required: true,
          dependencies: [],
          regionId: "node-0-0",
        },
      ],
      exitDependencies: ["second"],
      provenance: {
        schemaVersion: 1,
        anchorMappings: [
          {
            anchorId: "first-anchor",
            kind: "objective-location",
            regionId: "node-0-1",
            position: { x: 15, y: 5 },
          },
          {
            anchorId: "second-anchor",
            kind: "objective-location",
            regionId: "node-0-0",
            position: { x: 5, y: 5 },
          },
        ],
      },
    };
    const result = buildVerifiedCompletionRoute(navigation, progression);
    expect(result.status, JSON.stringify(result)).toBe("complete");
    if (result.status !== "complete")
      throw new Error("Expected physical route");
    expect(result).toMatchObject({ routeKind: "exact-canonical" });
    expect(result.provenance.candidateId).toBe(navigation.candidateId);
    expect(
      result.steps.filter((step) => step.kind === "objective-action"),
    ).toEqual([
      {
        kind: "objective-action",
        objectiveId: "first",
        position: { x: 15, y: 5 },
      },
      {
        kind: "objective-action",
        objectiveId: "second",
        position: { x: 5, y: 5 },
      },
    ]);
    const crossings = result.steps.filter((step) => step.kind === "passage");
    expect(crossings).toHaveLength(4);
    expect(crossings[0].connectionId).toBe(crossings[1].connectionId);
    expect(crossings[0].connectionId).toBe(crossings[2].connectionId);
    expect(result.steps[0]).toMatchObject({
      kind: "travel",
      waypoints: expect.arrayContaining([{ x: 0, y: 5 }]),
    });
    expect(result.steps[result.steps.length - 1]).toMatchObject({
      kind: "travel",
      waypoints: expect.arrayContaining([{ x: 30, y: 5 }]),
    });
    for (const step of result.steps) {
      if (step.kind === "objective-action") continue;
      const segmentLength = step.waypoints
        .slice(1)
        .reduce(
          (distance, point, index) =>
            distance +
            Math.hypot(
              point.x - step.waypoints[index]!.x,
              point.y - step.waypoints[index]!.y,
            ),
          0,
        );
      expect(segmentLength).toBeCloseTo(step.distanceMeters);
    }
    expect(result.distanceMeters).toBeCloseTo(40);
    expect(
      buildVerifiedCompletionRoute(navigation, progression, {
        maximumStates: 1,
      }),
    ).toMatchObject({ status: "unavailable", reason: "resource-limit" });
  });

  it("reconstructs only progression-legal portal crossings", () => {
    const { navigation, progression } = createReferenceCase();
    const available = buildLegalCompletionRouteWitness(navigation, progression);
    expect(available).toMatchObject({
      status: "complete",
      routeKind: "legal-witness",
      provenance: { candidateId: navigation.candidateId },
    });

    if (available.status !== "complete")
      throw new Error("Expected an available legal completion witness");
    expect(
      available.steps
        .filter((step) => step.kind === "passage")
        .map((step) => step.connectionId),
    ).toContain("to-exit-passage-1");

    expect(
      buildLegalCompletionRouteWitness(navigation, progression, {
        unavailablePortalIds: ["exit-door"],
      }),
    ).toEqual({ status: "unavailable", reason: "not-solvable" });
  });

  it("uses the same unavailable-portal policy for solvability and canonical distance", () => {
    const fullTopology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "unavailable-shortcut-canonical-route",
      loopChance: 1,
    });
    const shortcutEdge = fullTopology.edges.find(
      ({ from, to }) =>
        new Set([from, to]).has("node-0-0") &&
        new Set([from, to]).has("node-1-0"),
    );
    if (!shortcutEdge)
      throw new Error("Expected the adjacent endpoint shortcut edge");
    const topology = {
      ...fullTopology,
      edges: fullTopology.edges.filter(({ id }) => id !== shortcutEdge.id),
    };
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 40,
      depthMeters: 40,
      targetTopologyNodes: 4,
      entrancePlacement: { wall: "south" as const, position: "start" as const },
      exitPlacement: { wall: "west" as const, position: "start" as const },
    };
    const allocation = allocatePhysicalGrid(topology, config, []);
    if (!allocation) throw new Error("Expected a cycle allocation");
    const configuration = {
      schemaVersion: 1 as const,
      mode: "unordered" as const,
      anchors: [{ id: "shortcut-anchor", kind: "portal-location" as const }],
      objectives: [],
      portals: [
        {
          id: "shortcut",
          anchorId: "shortcut-anchor",
          type: "secret" as const,
          dependencies: [],
        },
      ],
      exitDependencies: [],
    };
    const construction = constructAllocatedGeometry(
      topology,
      config,
      allocation,
      [
        {
          id: "shortcut",
          fromRegionId: shortcutEdge.from,
          toRegionId: shortcutEdge.to,
          type: "secret",
          dependencies: [],
        },
      ],
    );
    if (!construction.geometry)
      throw new Error(
        `Expected physical shortcut construction: ${JSON.stringify(construction.issues)}`,
      );
    const physical = validatePhysicalCandidate(
      topology,
      construction.geometry,
      config.minimumPassageWidthMeters,
    );
    if (!physical.validatedNavigation)
      throw new Error("Expected validated shortcut navigation");
    const shortcutConnection = physical.validatedNavigation.connections.find(
      ({ portalId }) => portalId === "shortcut",
    );
    if (!shortcutConnection)
      throw new Error("Expected the validated shortcut connection");
    const resolved = resolveCandidateAnchorMappings(
      configuration,
      [
        {
          anchorId: "shortcut-anchor",
          kind: "portal-location",
          portalId: "shortcut",
          passageId: "typed-shortcut",
          fromRegionId: shortcutConnection.fromRegionId,
          toRegionId: shortcutConnection.toRegionId,
        },
      ],
      physical.validatedNavigation,
    );
    if (resolved.status !== "resolved")
      throw new Error("Expected progression mapping resolution");

    const available = buildVerifiedCompletionRoute(
      physical.validatedNavigation,
      resolved.progression,
    );
    const unavailable = buildVerifiedCompletionRoute(
      physical.validatedNavigation,
      resolved.progression,
      { unavailablePortalIds: ["shortcut"] },
    );
    expect(
      available.status,
      JSON.stringify({
        available,
        routeTravel: physical.validatedNavigation.routeTravel,
        routePassages: physical.validatedNavigation.routePassages,
        connections: physical.validatedNavigation.connections,
      }),
    ).toBe("complete");
    expect(unavailable.status, JSON.stringify(unavailable)).toBe("complete");
    if (available.status !== "complete" || unavailable.status !== "complete")
      throw new Error("Expected both availability policies to be solvable");
    expect(available).toMatchObject({ routeKind: "exact-canonical" });
    expect(unavailable).toMatchObject({ routeKind: "exact-canonical" });
    expect(
      available.steps.some(
        (step) =>
          step.kind === "passage" &&
          step.connectionId === shortcutConnection.id,
      ),
    ).toBe(true);
    expect(
      unavailable.steps.some(
        (step) =>
          step.kind === "passage" &&
          step.connectionId === shortcutConnection.id,
      ),
    ).toBe(false);
    expect(unavailable.distanceMeters).toBeGreaterThan(
      available.distanceMeters,
    );
  });

  it("does not present a route without validated, conclusive progression evidence", () => {
    const { navigation, progression } = createReferenceCase();
    expect(buildVerifiedCompletionRoute({}, progression)).toEqual({
      status: "unavailable",
      reason: "unvalidated-navigation",
    });
    expect(
      buildVerifiedCompletionRoute(navigation, progression, {
        isCancelled: () => true,
      }),
    ).toEqual({ status: "unavailable", reason: "cancelled" });
    const disconnected = createReferenceCase(true);
    expect(
      buildVerifiedCompletionRoute(
        disconnected.navigation,
        disconnected.progression,
      ),
    ).toEqual({ status: "unavailable", reason: "not-solvable" });
  });

  it("completes multiple co-located objectives through zero-distance actions", () => {
    const { navigation } = createReferenceCase(false, false);

    expect(
      verifySolvability(navigation, {
        progressionMode: "unordered",
        objectives: [
          {
            id: "first",
            required: true,
            dependencies: [],
            regionId: "node-0-1",
          },
          {
            id: "second",
            required: true,
            dependencies: [],
            regionId: "node-0-1",
          },
        ],
        exitDependencies: ["first", "second"],
      }),
    ).toMatchObject({
      status: "solvable",
      regionPath: ["node-0-0", "node-0-1", "node-0-2"],
      completedObjectiveIds: ["first", "second"],
    });
  });

  it("proves a physically reconstructed disconnected exit unsolvable", () => {
    const { navigation, progression } = createReferenceCase(true);

    expect(verifySolvability(navigation, progression)).toMatchObject({
      status: "unsolvable",
      exploredStates: 4,
    });
  });

  it("rejects invalid geometry and forged navigation before searching progression states", () => {
    const { topology, geometry, progression } = createReferenceCase();
    const invalidCandidate = validatePhysicalCandidate(
      topology,
      {
        ...geometry,
        exit: {
          ...geometry.exit,
          position: { x: 1000, y: geometry.exit.position.y },
        },
      },
      1,
    );
    const forgedNavigation = {
      geometryValid: true,
      minimumPassageWidthMeters: 1,
      regions: ["entrance", "exit"],
      connections: [
        { id: "forged-edge", fromRegionId: "entrance", toRegionId: "exit" },
      ],
      entranceRegionId: "entrance",
      exitRegionId: "exit",
    };
    expect(invalidCandidate.status).toBe("invalid");
    expect(invalidCandidate.validatedNavigation).toBeNull();
    expect(
      Reflect.apply(verifySolvability, undefined, [
        invalidCandidate.validatedNavigation,
        progression,
      ]),
    ).toMatchObject({ status: "invalid-geometry", exploredStates: 0 });
    expect(
      Reflect.apply(verifySolvability, undefined, [
        forgedNavigation,
        progression,
      ]),
    ).toMatchObject({
      status: "invalid-geometry",
      scope: "none",
      provenance: null,
      exploredStates: 0,
    });
    expect(
      Reflect.apply(verifySolvability, undefined, [null, progression]),
    ).toMatchObject({
      status: "invalid-geometry",
      scope: "none",
      provenance: null,
      exploredStates: 0,
    });
  });

  it("rejects progression objectives assigned outside validated physical regions", () => {
    const { navigation } = createReferenceCase();
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "goal",
          required: false,
          dependencies: [],
          regionId: "not-on-route",
        },
      ],
      exitDependencies: ["goal"],
    };

    expect(verifySolvability(navigation, progression)).toMatchObject({
      status: "invalid-geometry",
      reason: "Objective goal references an unknown navigation region.",
    });
  });

  it("rejects copied or mutated navigation artifacts at the production boundary", () => {
    const { navigation } = createReferenceCase();
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [],
      exitDependencies: [],
    };

    expect(
      Reflect.apply(verifySolvability, undefined, [
        { ...navigation, exitRegionId: "" },
        progression,
      ]),
    ).toMatchObject({
      status: "invalid-geometry",
      reason: "Physical navigation was not validated from candidate geometry.",
    });
  });

  it("distinguishes cancellation and state-limit exhaustion from unsolvability", () => {
    const { navigation, progression } = createReferenceCase();
    const cancelled = verifySolvability(navigation, progression, {
      isCancelled: () => true,
    });
    expect(cancelled).toMatchObject({
      status: "verification-incomplete",
      reason: "cancelled",
      scope: "full-progression",
      provenance: { progressionFingerprint: expect.any(String) },
    });
    if (!cancelled.provenance) {
      throw new Error("Cancelled verification must preserve its provenance.");
    }
    expect(
      isFullProgressionRankingEligible(cancelled, cancelled.provenance),
    ).toBe(false);
    expect(
      verifySolvability(navigation, progression, { maximumStates: 1 }),
    ).toMatchObject({
      status: "verification-incomplete",
      reason: "resource-limit",
      scope: "full-progression",
    });
    expect(
      verifySolvability(navigation, progression, { maximumStates: 2 }),
    ).toMatchObject({
      status: "verification-incomplete",
      reason: "resource-limit",
    });
  });
});
