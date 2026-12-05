import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import { deriveCandidateId, deriveCandidateSeed } from "../config/seed";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import type { ProgressionConfigurationV1 } from "../domain/types";
import { constructOrthogonalGeometry } from "../geometry/orthogonalConstruction";
import { generateIntendedTopology } from "../topology/generator";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import {
  enumerateTypedPortalPlacementAlternatives,
  finalizeOrdinaryPortalMappings,
  planCandidateAnchorMappings,
  resolveCandidateAnchorMappings,
} from "./progressionAnchors";

const progression: ProgressionConfigurationV1 = {
  schemaVersion: 1,
  mode: "unordered",
  anchors: [
    { id: "goal-anchor", kind: "objective-location" },
    { id: "gate-anchor", kind: "portal-location" },
  ],
  objectives: [
    { id: "goal", anchorId: "goal-anchor", required: true, dependencies: [] },
  ],
  portals: [
    {
      id: "gate",
      anchorId: "gate-anchor",
      type: "subgoal-dependent",
      dependencies: ["goal"],
    },
  ],
  exitDependencies: ["goal"],
};

function snapshot(indexSeed = "anchor-seed"): ConfigurationSnapshot {
  return {
    config: { ...DEFAULT_MAZE_CONFIG, seed: indexSeed },
    chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "configured", configuration: progression },
    editRevision: 0,
  };
}

function physicalCandidate(candidateIndex: number) {
  const configuration = snapshot();
  const candidateSeed = deriveCandidateSeed(
    configuration.config.seed,
    candidateIndex,
  );
  const topology = generateIntendedTopology({
    rows: 2,
    columns: 2,
    mode: "maze",
    seed: configuration.config.seed,
    candidateIndex,
  });
  const plan = planCandidateAnchorMappings(
    progression,
    topology,
    candidateSeed,
  );
  if (plan.status !== "resolved") {
    throw new Error(`Could not plan anchor ${plan.anchorId}: ${plan.reason}`);
  }
  const construction = constructOrthogonalGeometry(
    topology,
    configuration.config,
    {
      portals: [...plan.portalAssignments],
    },
  );
  if (!construction.geometry)
    throw new Error("Expected physical fixture construction to succeed.");
  construction.geometry.levelId = `anchor-candidate-${candidateIndex}`;
  const validation = validatePhysicalCandidate(
    topology,
    construction.geometry,
    configuration.config.minimumPassageWidthMeters,
  );
  if (!validation.validatedNavigation) {
    throw new Error(
      JSON.stringify({
        issues: validation.navigation.issues,
        mismatches: validation.connectivityMismatches,
        portalValidations: validation.navigation.portalValidations,
        portals: construction.geometry.portals,
        boundaries: validation.navigation.boundaryEvidence,
      }),
    );
  }
  return {
    configuration,
    topology,
    plan,
    navigation: validation.validatedNavigation,
  };
}

describe("candidate progression anchor resolution", () => {
  it("places ordinary portals on exact canonical membership, not a BFS-only mapping", () => {
    const ordinaryProgression: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [{ id: "ordinary-anchor", kind: "portal-location" }],
      objectives: [],
      portals: [
        {
          id: "ordinary",
          anchorId: "ordinary-anchor",
          type: "ordinary",
          dependencies: [],
        },
      ],
      exitDependencies: [],
    };
    const topology = {
      mode: "maze" as const,
      seed: "ordinary-canonical-placement",
      nodes: [
        {
          id: "start",
          row: 0,
          column: 0,
          kind: "corridor" as const,
          region: "branching" as const,
        },
        {
          id: "bfs-only",
          row: 0,
          column: 1,
          kind: "corridor" as const,
          region: "branching" as const,
        },
        {
          id: "canonical",
          row: 1,
          column: 0,
          kind: "corridor" as const,
          region: "branching" as const,
        },
      ],
      edges: [
        {
          id: "bfs-edge",
          from: "start",
          to: "bfs-only",
          kind: "corridor" as const,
        },
        {
          id: "canonical-edge",
          from: "start",
          to: "canonical",
          kind: "corridor" as const,
        },
      ],
    };
    const initialMapping = {
      anchorId: "ordinary-anchor",
      kind: "portal-location" as const,
      portalId: "ordinary",
      passageId: "bfs-edge",
      fromRegionId: "start",
      toRegionId: "bfs-only",
    };
    const finalized = finalizeOrdinaryPortalMappings(
      ordinaryProgression,
      [initialMapping],
      topology,
      new Set(["canonical-connection"]),
      {
        connections: [
          {
            id: "bfs-connection",
            fromRegionId: "start",
            toRegionId: "bfs-only",
          },
          {
            id: "canonical-connection",
            fromRegionId: "start",
            toRegionId: "canonical",
          },
        ],
      },
    );

    expect(finalized.status).toBe("resolved");
    if (finalized.status !== "resolved")
      throw new Error("Expected canonical ordinary portal placement");
    expect(finalized.mappings).toContainEqual({
      anchorId: "ordinary-anchor",
      kind: "portal-location",
      portalId: "ordinary",
      passageId: "canonical-edge",
      fromRegionId: "start",
      toRegionId: "canonical",
    });
    expect(finalized.mappings).not.toContainEqual(initialMapping);
  });

  it("bounds and deterministically enumerates dependent base gates and new shortcuts", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "dependent-placement-alternatives",
    });
    const excludedEdge = topology.edges[0];
    if (!excludedEdge) throw new Error("Expected base topology passages.");
    const excludedPair = [excludedEdge.from, excludedEdge.to].sort().join("|");
    const choices = enumerateTypedPortalPlacementAlternatives(
      progression,
      topology,
      "gate",
      "dependent-placement-candidate",
      new Set(),
      8,
    );
    const repeated = enumerateTypedPortalPlacementAlternatives(
      progression,
      topology,
      "gate",
      "dependent-placement-candidate",
      new Set(),
      8,
    );

    expect(choices).toEqual(repeated);
    expect(choices).toHaveLength(4);
    expect(
      choices.some((choice) => choice.assignment.topologyEdgeId !== undefined),
    ).toBe(true);
    expect(
      choices.some((choice) => choice.assignment.fromRegionId !== undefined),
    ).toBe(true);
    expect(
      enumerateTypedPortalPlacementAlternatives(
        progression,
        topology,
        "gate",
        "dependent-placement-candidate",
        new Set([excludedPair]),
        8,
      ).some((choice) => choice.assignment.topologyEdgeId === excludedEdge.id),
    ).toBe(false);
  });

  it("reproduces identical mappings for identical candidate inputs and varies mappings across candidates", () => {
    const first = physicalCandidate(0);
    const repeated = physicalCandidate(0);
    const signatures = new Set(
      Array.from({ length: 16 }, (_, index) => {
        const candidate = physicalCandidate(index);
        return JSON.stringify(candidate.plan.mappings);
      }),
    );

    expect(first.plan).toEqual(repeated.plan);
    expect(signatures.size).toBeGreaterThan(1);
  });

  it("binds candidate identity to canonical progression IDs and candidate-specific mappings", () => {
    const candidate = physicalCandidate(2);
    const repeated = physicalCandidate(2);
    const identity = deriveCandidateId(
      candidate.configuration,
      2,
      "anchor-resolution-v1",
      candidate.plan.mappings,
    );
    const repeatedIdentity = deriveCandidateId(
      repeated.configuration,
      2,
      "anchor-resolution-v1",
      repeated.plan.mappings,
    );
    const changedMapping = candidate.plan.mappings.map((mapping) =>
      mapping.kind === "objective-location"
        ? { ...mapping, regionId: `${mapping.regionId}-other` }
        : mapping,
    );
    const changedIdentity = deriveCandidateId(
      candidate.configuration,
      2,
      "anchor-resolution-v1",
      changedMapping,
    );

    expect(identity).toBe(repeatedIdentity);
    expect(identity).not.toBe(changedIdentity);
  });

  it("resolves objective and portal anchors only against authoritative validated navigation", () => {
    const candidate = physicalCandidate(3);
    const resolution = resolveCandidateAnchorMappings(
      progression,
      candidate.plan.mappings,
      candidate.navigation,
    );

    expect(resolution.status, JSON.stringify(resolution)).toBe("resolved");
    if (resolution.status !== "resolved") return;
    expect(resolution.mappings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          anchorId: "goal-anchor",
          kind: "objective-location",
        }),
        expect.objectContaining({
          anchorId: "gate-anchor",
          kind: "portal-location",
        }),
      ]),
    );
    expect(resolution.progression.objectives).toEqual([
      {
        id: "goal",
        anchorId: "goal-anchor",
        regionId: expect.any(String),
        required: true,
        dependencies: [],
      },
    ]);
    expect(resolution.progression.provenance).toMatchObject({
      schemaVersion: 1,
      anchorMappings: resolution.mappings,
    });
  });

  it("preserves the explicit required-objective order through anchor resolution", () => {
    const candidate = physicalCandidate(4);
    const orderedConfiguration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "ordered",
      anchors: [
        { id: "later-anchor", kind: "objective-location" },
        { id: "first-anchor", kind: "objective-location" },
      ],
      objectives: [
        {
          id: "later",
          anchorId: "later-anchor",
          required: true,
          dependencies: [],
        },
        {
          id: "first",
          anchorId: "first-anchor",
          required: true,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: ["later", "first"],
      orderedRequiredObjectiveIds: ["first", "later"],
    };
    const plan = planCandidateAnchorMappings(
      orderedConfiguration,
      candidate.topology,
      deriveCandidateSeed(candidate.configuration.config.seed, 4),
    );
    if (plan.status !== "resolved") {
      throw new Error(`Could not plan ordered anchors: ${plan.reason}`);
    }
    const resolution = resolveCandidateAnchorMappings(
      orderedConfiguration,
      plan.mappings,
      candidate.navigation,
    );

    expect(resolution.status).toBe("resolved");
    if (resolution.status !== "resolved") return;
    expect(resolution.progression.orderedRequiredObjectiveIds).toEqual([
      "first",
      "later",
    ]);
    expect(resolution.progression.objectives.map(({ id }) => id)).toEqual([
      "later",
      "first",
    ]);
  });

  it("reports structured failures for unvalidated navigation and unresolved candidate mappings", () => {
    const candidate = physicalCandidate(5);
    const unvalidated = resolveCandidateAnchorMappings(
      progression,
      candidate.plan.mappings,
      {},
    );
    expect(unvalidated).toMatchObject({
      status: "unresolved",
      reason: "unvalidated-navigation",
    });

    const objectiveMapping = candidate.plan.mappings.find(
      (mapping) => mapping.kind === "objective-location",
    );
    if (!objectiveMapping || objectiveMapping.kind !== "objective-location") {
      throw new Error("Expected an objective anchor mapping.");
    }
    const missingRegion = resolveCandidateAnchorMappings(
      progression,
      candidate.plan.mappings.map((mapping) =>
        mapping === objectiveMapping
          ? { ...mapping, regionId: "missing-region" }
          : mapping,
      ),
      candidate.navigation,
    );
    expect(missingRegion).toMatchObject({
      status: "unresolved",
      anchorId: "goal-anchor",
      reason: "missing-navigation-region",
    });

    const portalMapping = candidate.plan.mappings.find(
      (mapping) => mapping.kind === "portal-location",
    );
    if (!portalMapping || portalMapping.kind !== "portal-location") {
      throw new Error("Expected a portal anchor mapping.");
    }
    const missingPortalPassage = resolveCandidateAnchorMappings(
      progression,
      candidate.plan.mappings.map((mapping) =>
        mapping === portalMapping
          ? { ...mapping, passageId: "missing-passage" }
          : mapping,
      ),
      candidate.navigation,
    );
    expect(missingPortalPassage).toMatchObject({
      status: "unresolved",
      anchorId: "gate-anchor",
      reason: "missing-physical-passage",
    });
  });

  it("rejects portal plans when the physical topology has no passages", () => {
    const topology = {
      mode: "maze" as const,
      seed: "isolated",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor" as const,
          region: "branching" as const,
        },
      ],
      edges: [],
    };
    const plan = planCandidateAnchorMappings(
      progression,
      topology,
      "isolated-seed",
    );

    expect(plan).toMatchObject({
      status: "unresolved",
      anchorId: "gate-anchor",
      reason: "no-available-passage",
    });
  });
});
