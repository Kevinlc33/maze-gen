import { describe, expect, it } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import type { ProgressionVerificationConfig } from "../verification/finiteStateVerifier";
import { verifySolvability } from "../verification/finiteStateVerifier";
import { constructOrthogonalGeometry } from "../geometry/orthogonalConstruction";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { allocatePhysicalGrid } from "../geometry/physicalAllocation";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { generateIntendedTopology } from "../topology/generator";
import { analyzeDifficultyMetrics } from "./difficultyMetrics";
import {
  buildValidatedDifficultyEvidence,
  deriveValidatedCorridorGroups,
} from "./validatedDifficultyEvidence";

function referenceCandidate() {
  const topology = generateIntendedTopology({
    rows: 2,
    columns: 2,
    mode: "maze",
    seed: "validated-difficulty-reference",
  });
  const construction = constructOrthogonalGeometry(topology, {
    ...DEFAULT_MAZE_CONFIG,
    seed: "validated-difficulty-reference",
  });
  if (!construction.geometry) {
    throw new Error(
      "Expected the independent physical metric fixture to construct.",
    );
  }
  construction.geometry.levelId = "validated-difficulty-reference";
  const validation = validatePhysicalCandidate(
    topology,
    construction.geometry,
    DEFAULT_MAZE_CONFIG.minimumPassageWidthMeters,
  );
  if (!validation.validatedNavigation) {
    throw new Error("Expected the physical metric fixture to validate.");
  }
  const progression: ProgressionVerificationConfig = {
    progressionMode: "unordered",
    objectives: [],
    exitDependencies: [],
    provenance: { schemaVersion: 1, anchorMappings: [] },
  };
  const verification = verifySolvability(
    validation.validatedNavigation,
    progression,
  );
  return {
    navigation: validation.validatedNavigation,
    progression,
    verification,
  };
}

describe("validated difficulty evidence adapter", () => {
  it("groups an entire physical corridor when the first ordered connection is internal", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      entrancePlacement: { wall: "west" as const, position: "start" as const },
      exitPlacement: { wall: "east" as const, position: "end" as const },
    };
    const topology = {
      ...generateIntendedTopology({
        rows: 2,
        columns: 4,
        mode: "maze",
        seed: "group-middle",
      }),
      edges: [
        {
          id: "entrance",
          from: "node-0-0",
          to: "node-1-0",
          kind: "corridor" as const,
        },
        {
          id: "approach",
          from: "node-1-0",
          to: "node-1-1",
          kind: "corridor" as const,
        },
        {
          id: "direct",
          from: "node-1-1",
          to: "node-1-2",
          kind: "corridor" as const,
        },
        {
          id: "exit",
          from: "node-1-2",
          to: "node-1-3",
          kind: "corridor" as const,
        },
        {
          id: "branch-start",
          from: "node-1-1",
          to: "node-0-1",
          kind: "corridor" as const,
        },
        {
          id: "branch-middle",
          from: "node-0-1",
          to: "node-0-2",
          kind: "corridor" as const,
        },
        {
          id: "branch-end",
          from: "node-0-2",
          to: "node-1-2",
          kind: "corridor" as const,
        },
      ],
    };
    const allocation = allocatePhysicalGrid(topology, config, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const construction = constructAllocatedGeometry(
      topology,
      config,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    const physical = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    if (!physical.validatedNavigation)
      throw new Error(JSON.stringify(physical.navigation.issues));
    const grouping = deriveValidatedCorridorGroups(
      physical.validatedNavigation,
      [],
    );
    expect(grouping?.groups).toHaveLength(4);
    const branch = grouping?.groups.find(
      (group) => group.connectionIds.length === 3,
    );
    expect([branch?.fromRegionId, branch?.toRegionId].sort()).toEqual([
      "node-1-1",
      "node-1-2",
    ]);
    expect(branch?.connectionIds).toEqual(
      expect.arrayContaining([
        "branch-start-passage-1",
        "branch-middle-passage-1",
        "branch-end-passage-1",
      ]),
    );
  });

  it("keeps a disconnected closed corridor as one physical group", () => {
    const topology = {
      ...generateIntendedTopology({
        rows: 4,
        columns: 4,
        mode: "maze",
        seed: "group-loop",
      }),
      edges: [
        {
          id: "a",
          from: "node-1-1",
          to: "node-1-2",
          kind: "corridor" as const,
        },
        {
          id: "b",
          from: "node-1-2",
          to: "node-2-2",
          kind: "corridor" as const,
        },
        {
          id: "c",
          from: "node-2-2",
          to: "node-2-1",
          kind: "corridor" as const,
        },
        {
          id: "d",
          from: "node-2-1",
          to: "node-1-1",
          kind: "corridor" as const,
        },
      ],
    };
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const construction = constructAllocatedGeometry(
      topology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    const physical = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    if (!physical.validatedNavigation)
      throw new Error(JSON.stringify(physical.navigation.issues));
    const grouping = deriveValidatedCorridorGroups(
      physical.validatedNavigation,
      [],
    );
    expect(grouping?.groups).toHaveLength(1);
    expect(grouping?.groups[0].connectionIds).toHaveLength(4);
    expect(grouping?.groups[0].fromRegionId).toBe(
      grouping?.groups[0].toRegionId,
    );
  });

  it("derives physical-distance evidence from validated navigation and full progression provenance", () => {
    const candidate = referenceCandidate();
    const result = buildValidatedDifficultyEvidence(
      candidate.navigation,
      candidate.progression,
      candidate.verification,
    );

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.evidence.states.length).toBeGreaterThan(0);
    expect(result.evidence.completionStateIds).toHaveLength(1);
    const connection = candidate.navigation.connections[0];
    if (!connection)
      throw new Error("Expected the physical fixture to contain a passage.");
    const movement = result.evidence.transitions.find(
      (transition) =>
        transition.kind === "movement" &&
        transition.passageId === connection.id &&
        transition.fromLocationId === connection.fromRegionId,
    );
    const passage = candidate.navigation.routePassages.find(
      ({ connectionId }) => connectionId === connection.id,
    );
    const fromPassageLocation = passage
      ? candidate.navigation.routeLocations.find(
          ({ id }) => id === passage.fromLocationId,
        )
      : undefined;
    const toPassageLocation = passage
      ? candidate.navigation.routeLocations.find(
          ({ id }) => id === passage.toLocationId,
        )
      : undefined;
    const fromTravel = fromPassageLocation
      ? candidate.navigation.routeTravel.find(
          ({ fromLocationId, toLocationId }) =>
            fromLocationId === `route-node:${connection.fromRegionId}` &&
            toLocationId === fromPassageLocation.id,
        )
      : undefined;
    const toTravel = toPassageLocation
      ? candidate.navigation.routeTravel.find(
          ({ fromLocationId, toLocationId }) =>
            fromLocationId === toPassageLocation.id &&
            toLocationId === `route-node:${connection.toRegionId}`,
        )
      : undefined;
    expect(
      movement?.kind === "movement" ? movement.distanceMeters : Number.NaN,
    ).toBe(
      (fromTravel?.distanceMeters ?? Number.NaN) +
        (passage?.distanceMeters ?? Number.NaN) +
        (toTravel?.distanceMeters ?? Number.NaN),
    );
    const metrics = analyzeDifficultyMetrics(result.evidence);
    expect(metrics.status).toBe("complete");
    if (metrics.status !== "complete") return;
    expect(metrics.raw.distanceMeters).toBeGreaterThan(0);
  });

  it("models explicit objective actions and permanent completion flags at mapped locations", () => {
    const candidate = referenceCandidate();
    const objectiveRegion = candidate.navigation.regions.find(
      (regionId) =>
        regionId !== candidate.navigation.entranceRegionId &&
        regionId !== candidate.navigation.exitRegionId,
    );
    if (!objectiveRegion)
      throw new Error("Expected an interior objective fixture location.");
    const routeLocation = candidate.navigation.routeLocations.find(
      (location) => location.id === `route-node:${objectiveRegion}`,
    );
    if (!routeLocation)
      throw new Error("Expected a physically mapped objective location.");
    const anchorMapping = {
      anchorId: "goal-anchor",
      kind: "objective-location" as const,
      regionId: objectiveRegion,
      position: { ...routeLocation.position },
    };
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "goal",
          anchorId: anchorMapping.anchorId,
          regionId: objectiveRegion,
          required: true,
          dependencies: [],
        },
      ],
      exitDependencies: ["goal"],
      provenance: { schemaVersion: 1, anchorMappings: [anchorMapping] },
    };
    const verification = verifySolvability(candidate.navigation, progression);
    if (verification.status !== "solvable") {
      throw new Error(
        "Expected the explicitly configured objective to be reachable.",
      );
    }
    const result = buildValidatedDifficultyEvidence(
      candidate.navigation,
      progression,
      verification,
    );

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.evidence.transitions).toContainEqual(
      expect.objectContaining({
        kind: "objective-action",
        objectiveId: "goal",
      }),
    );
    expect(result.evidence.completionStateIds).toHaveLength(1);
    expect(result.evidence.completionStateIds[0]).not.toBe(
      result.evidence.startStateId,
    );
    const completionState = result.evidence.states.find(
      ({ id }) => id === result.evidence.completionStateIds[0],
    );
    expect(completionState?.completionFlags.goal).toBe(true);
  });

  it("preserves explicit required-objective order for optimized difficulty analysis", () => {
    const candidate = referenceCandidate();
    const objectiveRegion = candidate.navigation.regions.find(
      (regionId) =>
        regionId !== candidate.navigation.entranceRegionId &&
        regionId !== candidate.navigation.exitRegionId,
    );
    if (!objectiveRegion)
      throw new Error("Expected an interior objective fixture location.");
    const routeLocation = candidate.navigation.routeLocations.find(
      (location) => location.id === `route-node:${objectiveRegion}`,
    );
    if (!routeLocation)
      throw new Error("Expected a physically mapped objective location.");
    const anchorMappings = [
      {
        anchorId: "goal-a-anchor",
        kind: "objective-location" as const,
        regionId: objectiveRegion,
        position: { ...routeLocation.position },
      },
      {
        anchorId: "goal-b-anchor",
        kind: "objective-location" as const,
        regionId: objectiveRegion,
        position: { ...routeLocation.position },
      },
    ];
    const progression: ProgressionVerificationConfig = {
      progressionMode: "ordered",
      orderedRequiredObjectiveIds: ["goal-b", "goal-a"],
      objectives: [
        {
          id: "goal-a",
          anchorId: "goal-a-anchor",
          regionId: objectiveRegion,
          required: true,
          dependencies: ["goal-b"],
        },
        {
          id: "goal-b",
          anchorId: "goal-b-anchor",
          regionId: objectiveRegion,
          required: true,
          dependencies: [],
        },
      ],
      exitDependencies: ["goal-a"],
      provenance: { schemaVersion: 1, anchorMappings },
    };
    const verification = verifySolvability(candidate.navigation, progression);
    if (verification.status !== "solvable") {
      throw new Error("Expected the ordered objectives to be reachable.");
    }

    const result = buildValidatedDifficultyEvidence(
      candidate.navigation,
      progression,
      verification,
    );

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.evidence.orderedRequiredObjectiveIds).toEqual([
      "goal-b",
      "goal-a",
    ]);
    expect(analyzeDifficultyMetrics(result.evidence).status).toBe("complete");
  });

  it("rejects unvalidated or navigation-only evidence before metric analysis", () => {
    const candidate = referenceCandidate();
    const navigationOnly = verifySolvability(candidate.navigation, null);

    expect(
      buildValidatedDifficultyEvidence(
        {},
        candidate.progression,
        candidate.verification,
      ),
    ).toEqual({ status: "invalid", reason: "unvalidated-navigation" });
    expect(
      buildValidatedDifficultyEvidence(
        candidate.navigation,
        candidate.progression,
        navigationOnly,
      ),
    ).toEqual({
      status: "invalid",
      reason: "missing-full-progression-provenance",
    });
    expect(
      buildValidatedDifficultyEvidence(
        candidate.navigation,
        {
          ...candidate.progression,
          exitDependencies: ["unverified-objective"],
        },
        candidate.verification,
      ),
    ).toEqual({
      status: "invalid",
      reason: "missing-full-progression-provenance",
    });
  });

  it("returns explicit cancellation and state-budget outcomes", () => {
    const candidate = referenceCandidate();

    expect(
      buildValidatedDifficultyEvidence(
        candidate.navigation,
        candidate.progression,
        candidate.verification,
        { isCancelled: () => true },
      ),
    ).toEqual({ status: "incomplete", reason: "cancelled" });
    expect(
      buildValidatedDifficultyEvidence(
        candidate.navigation,
        candidate.progression,
        candidate.verification,
        { maximumStates: 1 },
      ),
    ).toEqual({ status: "incomplete", reason: "resource-limit" });
  });
});
