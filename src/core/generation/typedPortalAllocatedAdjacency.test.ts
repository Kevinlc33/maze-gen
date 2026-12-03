import { describe, expect, it } from "vitest";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { useConfigurationStore } from "../config/configurationStore";
import {
  constructAllocatedGeometry,
  findAllocatedPortalInterface,
} from "../geometry/allocatedConstruction";
import type { PhysicalAllocation } from "../geometry/physicalAllocation";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { deriveTopologyDimensions } from "../topology/topologySizing";
import { buildCandidate } from "./candidateWorker";
import { verifySolvability } from "../verification/finiteStateVerifier";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import {
  enumerateTypedPortalPlacementAlternatives,
  resolveCandidateAnchorMappings,
} from "./progressionAnchors";
import { assessCounterfactualPortalBenefit } from "./typedPortalSemantics";
import type { ProgressionConfigurationV1 } from "../domain/types";

const productionCandidates = new Map<
  string,
  ReturnType<typeof buildCandidate>
>();

const PORTAL_TYPES = [
  "ordinary",
  "secret",
  "permanently-inaccessible",
  "subgoal-dependent",
] as const;

const REPRESENTATIVE_PROGRESSION: ProgressionConfigurationV1 = {
  schemaVersion: 1,
  mode: "unordered",
  anchors: [
    { id: "anchor-objective-required-1", kind: "objective-location" },
    ...PORTAL_TYPES.map((type) => ({
      id: `anchor-portal-${type}-1`,
      kind: "portal-location" as const,
    })),
  ],
  objectives: [
    {
      id: "objective-required-1",
      anchorId: "anchor-objective-required-1",
      required: true,
      dependencies: [],
    },
  ],
  portals: PORTAL_TYPES.map((type) => ({
    id: `portal-${type}-1`,
    anchorId: `anchor-portal-${type}-1`,
    type,
    dependencies: type === "subgoal-dependent" ? ["objective-required-1"] : [],
  })),
  exitDependencies: ["objective-required-1"],
};

function representativeConfiguration(): ConfigurationSnapshot {
  const snapshot = useConfigurationStore.getState().snapshotPending();
  return {
    ...snapshot,
    config: {
      ...snapshot.config,
      widthMeters: 40,
      depthMeters: 40,
      seedMode: "fixed",
      seed: "maze-default",
      targetTopologyNodes: 300,
      strategy: "optimize-preferences",
    },
    progressionInput: {
      status: "configured",
      configuration: REPRESENTATIVE_PROGRESSION,
    },
  };
}

function buildProductionCandidate(
  configuration: ConfigurationSnapshot,
  candidateIndex: number,
) {
  const dimensions = deriveTopologyDimensions(configuration);
  if (dimensions.status !== "selected") throw new Error("Expected grid");
  const key = `${candidateIndex}:${JSON.stringify(configuration)}`;
  let result = productionCandidates.get(key);
  if (!result) {
    result = buildCandidate(
      {
        configuration,
        candidateIndex,
        rows: dimensions.rows,
        columns: dimensions.columns,
        allocation: dimensions.allocation,
        totalCandidates: 1,
      },
      () => undefined,
    );
    productionCandidates.set(key, result);
  }
  return { result, dimensions };
}

describe("typed portal placement against allocated physical boundaries", () => {
  // A 2x2 chamber whose anchor cell (0,0) is not Manhattan-adjacent to "c".
  const minimalAllocation = {
    gridNodeIds: [
      ["room", "room", "a", "b"],
      ["room", "room", "c", "d"],
    ],
    chambers: [{ nodeId: "room" }],
  } as unknown as PhysicalAllocation;

  it("finds interfaces from allocated cell ownership, not node anchors", () => {
    expect(findAllocatedPortalInterface(minimalAllocation, "a", "b")).toEqual({
      first: { row: 0, column: 2 },
      second: { row: 0, column: 3 },
    });
    expect(
      findAllocatedPortalInterface(minimalAllocation, "b", "c"),
    ).toBeNull();
  });

  it("never opens a chamber boundary with a typed shortcut", () => {
    expect(
      findAllocatedPortalInterface(minimalAllocation, "room", "a"),
    ).toBeNull();
    expect(
      findAllocatedPortalInterface(minimalAllocation, "c", "room"),
    ).toBeNull();
  });

  it("omits unplaceable shortcut pairs before applying the alternative limit", () => {
    const topology = {
      nodes: [],
      edges: [],
      gridNodeIds: [["a", "b", "c"]],
    } as never;
    const progression: ProgressionConfigurationV1 = {
      ...REPRESENTATIVE_PROGRESSION,
      portals: [REPRESENTATIVE_PROGRESSION.portals[1]],
      anchors: REPRESENTATIVE_PROGRESSION.anchors.slice(0, 3),
    };
    const pairs = (accept: (from: string, to: string) => boolean) =>
      enumerateTypedPortalPlacementAlternatives(
        progression,
        topology,
        "portal-secret-1",
        "seed",
        new Set(),
        8,
        accept,
      ).map(({ mapping }) => `${mapping.fromRegionId}|${mapping.toRegionId}`);
    expect(pairs(() => true).sort()).toEqual(["a|b", "b|c"]);
    expect(pairs((from) => from !== "a")).toEqual(["b|c"]);
    expect(pairs(() => false)).toEqual([]);
  });

  function reassessFinalized(
    configuration: ConfigurationSnapshot,
    candidateIndex: number,
  ) {
    const { result, dimensions } = buildProductionCandidate(
      configuration,
      candidateIndex,
    );
    const geometry = result.geometry;
    if (!geometry) return { result, dimensions, ineligible: null };
    const physical = validatePhysicalCandidate(
      result.topology,
      geometry,
      configuration.config.minimumPassageWidthMeters,
    );
    if (!physical.validatedNavigation) throw new Error("Expected navigation");
    const objectiveRegion = result.anchorMappings.find(
      (mapping) => mapping.kind === "objective-location",
    );
    if (objectiveRegion?.kind !== "objective-location")
      throw new Error("Expected objective mapping");
    const progression = {
      progressionMode: "unordered" as const,
      objectives: [
        {
          id: "objective-required-1",
          regionId: objectiveRegion.regionId,
          required: true,
          dependencies: [],
        },
      ],
      exitDependencies: ["objective-required-1"],
    };
    const ineligible = geometry.portals
      .filter(({ type }) => type !== "ordinary")
      .filter(
        (portal) =>
          assessCounterfactualPortalBenefit(
            physical.validatedNavigation!,
            portal,
            progression,
          ).status !== "eligible",
      )
      .map(({ id }) => id);
    return { result, dimensions, ineligible };
  }

  it("builds the original maze-default all-portal candidates from allocated interfaces", () => {
    const configuration = representativeConfiguration();
    const { result, dimensions } = reassessFinalized(configuration, 0);

    // Candidate 0's planner proposed a chamber-adjacent shortcut (node-3-3|node-5-5)
    // that previously poisoned every other typed-portal trial.
    expect(result.issues).toEqual([]);
    expect(result.geometry).not.toBeNull();
    const geometry = result.geometry!;
    expect(geometry.portals.map(({ type }) => type).sort()).toEqual(
      [...PORTAL_TYPES].sort(),
    );
    expect(
      result.portalPlacementDiagnostics?.map(({ portalId, outcome }) => [
        portalId,
        outcome,
      ]),
    ).toEqual([
      ["portal-permanently-inaccessible-1", "selected"],
      ["portal-secret-1", "selected"],
      ["portal-subgoal-dependent-1", "selected"],
    ]);
    const physical = validatePhysicalCandidate(
      result.topology,
      geometry,
      configuration.config.minimumPassageWidthMeters,
    );
    if (!physical.validatedNavigation) throw new Error("Expected navigation");
    const resolution = resolveCandidateAnchorMappings(
      REPRESENTATIVE_PROGRESSION,
      result.anchorMappings,
      physical.validatedNavigation,
    );
    if (resolution.status !== "resolved") throw new Error("Expected anchors");
    // Typed physical shortcuts must pass provenance verification.
    const verification = verifySolvability(
      physical.validatedNavigation,
      resolution.progression,
    );
    expect(verification.status).toBe("solvable");
    // Difficulty evidence must accept typed shortcut boundary evidence.
    expect(
      buildValidatedDifficultyEvidence(
        physical.validatedNavigation,
        resolution.progression,
        verification,
      ).status,
    ).toBe("complete");
    for (const portal of geometry.portals) {
      const [from, to] = portal.connectedRegionIds;
      expect(
        findAllocatedPortalInterface(dimensions.allocation, from, to) !==
          null ||
          result.topology.edges.some(
            (edge) =>
              [edge.from, edge.to].sort().join("|") ===
              [from, to].sort().join("|"),
          ),
      ).toBe(true);
    }
  }, 60_000);

  it("reassesses typed portals on finalized geometry, exposing later-placement invalidation", () => {
    const configuration = representativeConfiguration();
    const outcomes = [0, 1, 2].map(
      (index) => reassessFinalized(configuration, index).ineligible,
    );
    // Later placements can invalidate an earlier portal's measured benefit;
    // the downstream finalized-geometry reassessment must see that.
    expect(outcomes.some((ineligible) => ineligible?.length)).toBe(true);
    expect(outcomes.some((ineligible) => ineligible?.length === 0)).toBe(true);
  }, 60_000);

  it("rejects a chamber-adjacent typed assignment in construction instead of corrupting other trials", () => {
    const configuration = representativeConfiguration();
    const { result, dimensions } = buildProductionCandidate(configuration, 0);
    const construction = constructAllocatedGeometry(
      result.topology,
      configuration.config,
      dimensions.allocation,
      [
        {
          id: "portal-subgoal-dependent-1",
          fromRegionId: "node-3-3",
          toRegionId: "node-5-5",
          type: "subgoal-dependent",
          dependencies: ["objective-required-1"],
        },
      ],
    );
    expect(construction.geometry).toBeNull();
    expect(construction.issues[0]?.message).toContain(
      "no allocated cell interface",
    );
  }, 60_000);
});
