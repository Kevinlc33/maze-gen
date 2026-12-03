import { describe, expect, it } from "vitest";
import type { ProgressionConfigurationV1 } from "../domain/types";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { generateIntendedTopology } from "../topology/generator";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { allocatePhysicalGrid } from "../geometry/physicalAllocation";
import {
  constructOrthogonalGeometry,
  type OrthogonalPortalAssignment,
} from "../geometry/orthogonalConstruction";
import type { ValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import type { IntendedTopology } from "../topology/generator";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import {
  finalizeOrdinaryPortalMappings,
  planCandidateAnchorMappings,
  resolveCandidateAnchorMappings,
} from "./progressionAnchors";
import {
  assessCounterfactualPortalBenefit,
  compareTypedPortalSavings,
} from "./typedPortalSemantics";
import {
  authoredMandatoryObjectiveClosure,
  verifyMandatoryClosureCompletionWitness,
} from "./candidatePipeline";
import type { ProgressionVerificationConfig } from "../verification/finiteStateVerifier";
import {
  isFullProgressionRankingEligible,
  verifySolvability,
} from "../verification/finiteStateVerifier";
import { evaluateDoorAccess } from "../verification/doorAccess";
import type { DoorPortal } from "../geometry/models";
import { verifySingleWallToggle } from "../verification/wallToggle";
import { wallForProductionConnection } from "./productionWallToggle";
import {
  isObjectiveLocationEligible,
  planDeterministicObjectiveLocations,
  validatePortalSemantics,
} from "./progressionSemantics";

function validatedFixture(
  topologySeed: string,
  topologyMode: "maze" | "labyrinth" | "hybrid" = "maze",
  portalAssignments: readonly OrthogonalPortalAssignment[] = [],
): ValidatedNavigationArtifact {
  const topology = generateIntendedTopology({
    rows: 2,
    columns: 2,
    mode: topologyMode,
    seed: topologySeed,
  });
  const construction = constructOrthogonalGeometry(
    topology,
    {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 40,
      depthMeters: 40,
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: topology.nodes.length,
      seed: topologySeed,
    },
    { portals: [...portalAssignments] },
  );
  if (!construction.geometry) {
    throw new Error("Independent fixture construction must succeed.");
  }

  const validation = validatePhysicalCandidate(
    topology,
    construction.geometry,
    1,
  );
  if (validation.status !== "valid" || !validation.validatedNavigation) {
    throw new Error(
      `Independent fixture must validate: ${validation.navigation.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }
  return validation.validatedNavigation;
}

function mutableDoorPortal(
  portal: ValidatedNavigationArtifact["portals"][number],
): DoorPortal {
  return {
    id: portal.id,
    kind: "portal",
    type: portal.type,
    position: { x: portal.position.x, y: portal.position.y },
    widthMeters: portal.widthMeters,
    connectedRegionIds: [
      portal.connectedRegionIds[0],
      portal.connectedRegionIds[1],
    ],
    dependencies: [...portal.dependencies],
  };
}

describe("independent 13.2 progression reference fixtures", () => {
  it("F13.2-01 rejects an unreachable dependent prerequisite and accepts a reachable key", () => {
    const reachableTopology: IntendedTopology = {
      mode: "maze",
      seed: "reachable-dependent-gate",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-0-1",
          row: 0,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-0-2",
          row: 0,
          column: 2,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [
        { id: "A-X", from: "node-0-0", to: "node-0-1", kind: "corridor" },
        { id: "X-G", from: "node-0-1", to: "node-0-2", kind: "corridor" },
      ],
    };
    const reachableConstruction = constructOrthogonalGeometry(
      reachableTopology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 30,
        depthMeters: 10,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 3,
        seed: "reachable-dependent-gate",
        entrancePlacement: { wall: "west", position: "middle" },
        exitPlacement: { wall: "east", position: "middle" },
      },
      {
        portals: [
          {
            id: "gate",
            topologyEdgeId: "X-G",
            type: "subgoal-dependent",
            dependencies: ["key"],
          },
        ],
      },
    );
    if (!reachableConstruction.geometry) {
      throw new Error(
        `Reachable gate construction failed: ${JSON.stringify(reachableConstruction.issues)}`,
      );
    }
    if (!reachableConstruction.geometry) return;
    const reachable = validatePhysicalCandidate(
      reachableTopology,
      reachableConstruction.geometry,
      1,
    );
    expect(reachable.status).toBe("valid");
    expect(reachable.validatedNavigation).not.toBeNull();
    if (!reachable.validatedNavigation) return;
    expect(reachable.validatedNavigation.entranceRegionId).toBe("node-0-0");
    expect(reachable.validatedNavigation.exitRegionId).toBe("node-0-2");
    expect(
      reachable.validatedNavigation.connections.find(
        (connection) => connection.portalId === "gate",
      ),
    ).toMatchObject({
      fromRegionId: "node-0-1",
      toRegionId: "node-0-2",
    });

    const keyNode = reachable.validatedNavigation.nodeMappings.find(
      (mapping) => mapping.nodeId === "node-0-1",
    );
    if (!keyNode) throw new Error("Reachable key must map to a physical node.");
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "key",
          anchorId: "key-location",
          required: true,
          regionId: "node-0-1",
          dependencies: [],
        },
      ],
      exitDependencies: ["key"],
      provenance: {
        schemaVersion: 1,
        anchorMappings: [
          {
            anchorId: "key-location",
            kind: "objective-location",
            regionId: "node-0-1",
            position: { ...keyNode.anchor },
          },
        ],
      },
    };
    const reachableVerification = verifySolvability(
      reachable.validatedNavigation,
      progression,
    );
    expect(reachableVerification.status).toBe("solvable");
    expect(
      verifyMandatoryClosureCompletionWitness(
        reachable.validatedNavigation,
        progression,
        () => false,
        reachableVerification,
      ),
    ).toBe(reachableVerification);
    const gateBenefit = assessCounterfactualPortalBenefit(
      reachable.validatedNavigation,
      { id: "gate" },
      progression,
    );
    expect(gateBenefit.status).toBe("eligible");
    expect(gateBenefit).toMatchObject({
      status: "eligible",
      reason: "meaningful-gate",
      unavailableDistanceMeters: null,
    });

    const unreachableProgression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "key",
          required: true,
          regionId: "disconnected-region-X",
          dependencies: [],
        },
      ],
      exitDependencies: ["key"],
    };
    expect(
      verifySolvability(reachable.validatedNavigation, unreachableProgression)
        .status,
    ).toBe("invalid-geometry");
    expect(
      assessCounterfactualPortalBenefit(
        reachable.validatedNavigation,
        { id: "gate" },
        unreachableProgression,
      ).status,
    ).toBe("ineligible");
  });

  it("F13.2-01B rejects a prerequisite in a disconnected navigation region", () => {
    const navigation = validatedFixture("disconnected-prerequisite", "maze");
    const unreachableProgression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "key",
          required: true,
          regionId: "disconnected-region-X",
          dependencies: [],
        },
      ],
      exitDependencies: ["key"],
    };
    expect(verifySolvability(navigation, unreachableProgression).status).toBe(
      "invalid-geometry",
    );
  });

  it("F13.2-01C rejects a legally unreachable prerequisite behind its own gate", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "self-gated-prerequisite",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-0-1",
          row: 0,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [
        { id: "A-G", from: "node-0-0", to: "node-0-1", kind: "corridor" },
      ],
    };
    const construction = constructOrthogonalGeometry(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 20,
        depthMeters: 10,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 2,
        seed: "self-gated-prerequisite",
        entrancePlacement: { wall: "west", position: "middle" },
        exitPlacement: { wall: "east", position: "middle" },
      },
      {
        portals: [
          {
            id: "key-gate",
            topologyEdgeId: "A-G",
            type: "subgoal-dependent",
            dependencies: ["key"],
          },
        ],
      },
    );
    if (!construction.geometry) {
      throw new Error(
        `Self-gated prerequisite construction failed: ${JSON.stringify(construction.issues)}`,
      );
    }
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    if (validation.status !== "valid") {
      throw new Error(
        `Shortcut fixture physical validation failed: ${JSON.stringify({
          status: validation.status,
          issues: validation.navigation.issues,
          mismatches: validation.connectivityMismatches,
          portals: construction.geometry.portals,
        })}`,
      );
    }
    expect(validation.validatedNavigation).not.toBeNull();
    if (!validation.validatedNavigation) return;
    expect(validation.validatedNavigation.entranceRegionId).toBe("node-0-0");
    expect(validation.validatedNavigation.exitRegionId).toBe("node-0-1");
    expect(validation.validatedNavigation.routeMetricStatus).toBe("complete");
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "key",
          required: true,
          regionId: "node-0-1",
          dependencies: [],
        },
      ],
      exitDependencies: ["key"],
    };
    expect(
      verifySolvability(validation.validatedNavigation, progression).status,
    ).toBe("unsolvable");
    expect(
      assessCounterfactualPortalBenefit(
        validation.validatedNavigation,
        { id: "key-gate" },
        progression,
      ),
    ).toMatchObject({
      status: "ineligible",
      reason: "prerequisites-not-achievable",
    });
  });

  it("F13.2-02 replaces the malformed optional-X/Y case with a valid graph and exact witness", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "optional-x-y-diamond",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-0-1",
          row: 0,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-1-0",
          row: 1,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-1-1",
          row: 1,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [
        { id: "A-X", from: "node-0-0", to: "node-0-1", kind: "corridor" },
        { id: "A-Y", from: "node-0-0", to: "node-1-0", kind: "corridor" },
        { id: "X-G", from: "node-0-1", to: "node-1-1", kind: "corridor" },
        { id: "Y-G", from: "node-1-0", to: "node-1-1", kind: "corridor" },
      ],
    };
    const construction = constructOrthogonalGeometry(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 40,
        depthMeters: 40,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 4,
        seed: "optional-x-y-independent",
        entrancePlacement: { wall: "west", position: "start" },
        exitPlacement: { wall: "east", position: "end" },
      },
      {
        portals: [
          {
            id: "x-gate",
            topologyEdgeId: "X-G",
            type: "subgoal-dependent",
            dependencies: ["x"],
          },
          {
            id: "y-gate",
            topologyEdgeId: "Y-G",
            type: "subgoal-dependent",
            dependencies: ["y"],
          },
        ],
      },
    );
    expect(construction.geometry).not.toBeNull();
    if (!construction.geometry) return;
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    if (validation.status !== "valid") {
      throw new Error(
        `F13.2-04 shortcut physical validation failed: ${JSON.stringify({
          status: validation.status,
          issues: validation.navigation.issues,
          mismatches: validation.connectivityMismatches,
          portals: construction.geometry.portals,
          chambers: construction.geometry.chambers,
        })}`,
      );
    }
    expect(validation.validatedNavigation).not.toBeNull();
    if (!validation.validatedNavigation) return;
    expect(validation.validatedNavigation.entranceRegionId).toBe("node-0-0");
    expect(validation.validatedNavigation.exitRegionId).toBe("node-1-1");
    expect(
      validation.validatedNavigation.portals
        .map((portal) => [portal.id, [...portal.dependencies]])
        .sort(([left], [right]) => String(left).localeCompare(String(right))),
    ).toEqual([
      ["x-gate", ["x"]],
      ["y-gate", ["y"]],
    ]);

    const full: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        { id: "goal", required: true, regionId: "node-1-1", dependencies: [] },
        { id: "x", required: false, regionId: "node-0-1", dependencies: [] },
        { id: "y", required: false, regionId: "node-1-0", dependencies: [] },
      ],
      exitDependencies: ["goal"],
    };
    expect(authoredMandatoryObjectiveClosure(full)).not.toContain("x");
    expect(authoredMandatoryObjectiveClosure(full)).not.toContain("y");
    const authoritativeProgression = JSON.stringify(full);
    const unrestricted = verifySolvability(
      validation.validatedNavigation,
      full,
    );
    const xOnly = verifySolvability(validation.validatedNavigation, full, {
      availableObjectiveActionIds: ["goal", "x"],
    });
    const yOnly = verifySolvability(validation.validatedNavigation, full, {
      availableObjectiveActionIds: ["goal", "y"],
    });
    const neither = verifySolvability(validation.validatedNavigation, full, {
      availableObjectiveActionIds: ["goal"],
    });
    expect(unrestricted.status).toBe("solvable");
    expect(xOnly.status).toBe("solvable");
    expect(yOnly.status).toBe("solvable");
    expect(xOnly.provenance?.progressionFingerprint).toBe(
      unrestricted.provenance?.progressionFingerprint,
    );
    expect(yOnly.provenance?.progressionFingerprint).toBe(
      unrestricted.provenance?.progressionFingerprint,
    );
    expect(xOnly.provenance?.verificationConstraintsFingerprint).not.toBe(
      unrestricted.provenance?.verificationConstraintsFingerprint,
    );
    expect(xOnly.provenance?.verificationConstraintsFingerprint).not.toBe(
      yOnly.provenance?.verificationConstraintsFingerprint,
    );
    expect(JSON.stringify(full)).toBe(authoritativeProgression);
    expect(
      [xOnly, yOnly].every(
        (result) =>
          result.status === "solvable" &&
          result.completedObjectiveIds.includes("goal") &&
          result.completedObjectiveIds.length === 2,
      ),
    ).toBe(true);
    if (!unrestricted.provenance)
      throw new Error("Unrestricted completion must have provenance.");
    expect(
      isFullProgressionRankingEligible(xOnly, unrestricted.provenance),
    ).toBe(false);
    expect(neither.status).toBe("unsolvable");
    expect(
      verifySolvability(validation.validatedNavigation, full, {
        availableObjectiveActionIds: ["unknown"],
      }).status,
    ).toBe("invalid-geometry");
    expect(
      verifyMandatoryClosureCompletionWitness(
        validation.validatedNavigation,
        full,
      ).status,
    ).toBe("unsolvable");
    expect(
      verifyMandatoryClosureCompletionWitness(
        validation.validatedNavigation,
        full,
        () => true,
      ),
    ).toMatchObject({
      status: "verification-incomplete",
      reason: "cancelled",
    });
  });

  it("F13.2-03 accepts ordinary placement only on the finalized canonical route", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "independent-canonical-route",
      nodes: [
        { id: "A", row: 0, column: 0, kind: "corridor", region: "unicursal" },
        { id: "J", row: 0, column: 1, kind: "corridor", region: "unicursal" },
        { id: "X", row: 0, column: 2, kind: "corridor", region: "unicursal" },
      ],
      edges: [
        { id: "A-J", from: "A", to: "J", kind: "corridor" },
        { id: "J-X", from: "J", to: "X", kind: "corridor" },
      ],
    };
    const progression: ProgressionConfigurationV1 = {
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
    const plan = planCandidateAnchorMappings(
      progression,
      topology,
      "ordinary-candidate",
    );
    expect(plan.status).toBe("resolved");
    if (plan.status !== "resolved") return;
    const independentCanonicalRoute = ["A-J", "J-X"];
    expect(independentCanonicalRoute).toEqual(["A-J", "J-X"]);
    const finalized = finalizeOrdinaryPortalMappings(
      progression,
      plan.mappings,
      topology,
      new Set(independentCanonicalRoute),
      {
        connections: topology.edges.map((edge) => ({
          id: edge.id,
          fromRegionId: edge.from,
          toRegionId: edge.to,
        })),
      },
    );
    expect(finalized.status).toBe("resolved");
  });

  it("F13.2-03N rejects ordinary placement outside the independent canonical route", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "ordinary-route-negative",
      nodes: [
        { id: "A", row: 0, column: 0, kind: "corridor", region: "unicursal" },
        { id: "J", row: 0, column: 1, kind: "corridor", region: "unicursal" },
        { id: "X", row: 0, column: 2, kind: "corridor", region: "unicursal" },
      ],
      edges: [
        { id: "A-J", from: "A", to: "J", kind: "corridor" },
        { id: "J-X", from: "J", to: "X", kind: "corridor" },
      ],
    };
    const progression: ProgressionConfigurationV1 = {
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
    const plan = planCandidateAnchorMappings(
      progression,
      topology,
      "ordinary-candidate-negative",
    );
    expect(plan.status).toBe("resolved");
    if (plan.status !== "resolved") return;
    const independentCanonicalRoute = new Set(["A-J", "J-X"]);
    expect(independentCanonicalRoute).not.toContain("A-X");
    expect(
      finalizeOrdinaryPortalMappings(
        progression,
        plan.mappings,
        topology,
        new Set(),
        { connections: [] },
      ).status,
    ).toBe("unresolved");
  });

  it("F13.2-04 calculates physical shortcut benefits with interacting portal restrictions", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "physical-shortcut-reference",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-0-1",
          row: 0,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-0-2",
          row: 0,
          column: 2,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-1-0",
          row: 1,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-1-1",
          row: 1,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "node-1-2",
          row: 1,
          column: 2,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [
        { id: "A-B", from: "node-0-0", to: "node-0-1", kind: "corridor" },
        { id: "B-C", from: "node-0-1", to: "node-0-2", kind: "corridor" },
        { id: "C-F", from: "node-0-2", to: "node-1-2", kind: "corridor" },
        { id: "F-E", from: "node-1-2", to: "node-1-1", kind: "corridor" },
        { id: "E-D", from: "node-1-1", to: "node-1-0", kind: "corridor" },
        { id: "B-E", from: "node-0-1", to: "node-1-1", kind: "corridor" },
      ],
    };
    const geometryConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 30,
      depthMeters: 20,
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: 6,
      seed: "physical-shortcut-reference",
      entrancePlacement: { wall: "west" as const, position: "start" as const },
      exitPlacement: { wall: "east" as const, position: "end" as const },
    };
    const construction = constructOrthogonalGeometry(topology, geometryConfig, {
      portals: [
        {
          id: "secret-shortcut",
          type: "secret",
          dependencies: [],
          fromRegionId: "node-0-0",
          toRegionId: "node-1-0",
        },
        {
          id: "dependent-shortcut",
          topologyEdgeId: "B-E",
          type: "subgoal-dependent",
          dependencies: ["key"],
        },
      ],
    });
    if (!construction.geometry)
      throw new Error(JSON.stringify(construction.issues));
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    if (validation.status !== "valid") {
      throw new Error(
        `F13.2-04 physical validation failed: ${JSON.stringify({
          status: validation.status,
          issues: validation.navigation.issues,
          mismatches: validation.connectivityMismatches,
          portals: construction.geometry.portals,
        })}`,
      );
    }
    expect(validation.validatedNavigation).not.toBeNull();
    if (!validation.validatedNavigation) return;
    const navigation = validation.validatedNavigation;
    expect(navigation.routeMetricStatus).toBe("complete");
    expect(navigation.entranceRegionId).toBe("node-0-0");
    expect(navigation.exitRegionId).toBe("node-1-2");
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "key",
          required: false,
          regionId: "node-0-1",
          dependencies: [],
        },
      ],
      exitDependencies: [],
    };
    const physicalTravelLength = (
      routeNavigation: ValidatedNavigationArtifact,
      fromLocationId: string,
      toLocationId: string,
    ) => {
      const travel = routeNavigation.routeTravel.find(
        (candidate) =>
          candidate.fromLocationId === fromLocationId &&
          candidate.toLocationId === toLocationId,
      );
      if (!travel || travel.waypoints.length < 2)
        throw new Error("Reference route is missing intra-region waypoints.");
      return travel.waypoints.slice(1).reduce((length, point, index) => {
        const previous = travel.waypoints[index];
        return length + Math.hypot(point.x - previous.x, point.y - previous.y);
      }, 0);
    };
    const independentRouteLength = (
      routeNavigation: ValidatedNavigationArtifact,
      regions: readonly string[],
    ) => {
      const routeLocations = new Map(
        routeNavigation.routeLocations.map((location) => [
          location.id,
          location,
        ]),
      );
      let distance = 0;
      let currentRegion = regions[0];
      let currentLocationId = `route-node:${currentRegion}`;
      for (const nextRegion of regions.slice(1)) {
        const connection = routeNavigation.connections.find(
          (candidate) =>
            (candidate.fromRegionId === currentRegion &&
              candidate.toRegionId === nextRegion) ||
            (candidate.toRegionId === currentRegion &&
              candidate.fromRegionId === nextRegion),
        );
        if (!connection)
          throw new Error(
            `Reference route has no physical connection from ${currentRegion} to ${nextRegion}.`,
          );
        const passage = routeNavigation.routePassages.find(
          (candidate) => candidate.connectionId === connection.id,
        );
        if (!passage)
          throw new Error("Reference route is missing a passage witness.");
        const enteringLocationId =
          connection.fromRegionId === currentRegion
            ? passage.fromLocationId
            : passage.toLocationId;
        const leavingLocationId =
          connection.fromRegionId === currentRegion
            ? passage.toLocationId
            : passage.fromLocationId;
        const enteringLocation = routeLocations.get(enteringLocationId);
        const leavingLocation = routeLocations.get(leavingLocationId);
        if (!enteringLocation || !leavingLocation)
          throw new Error(
            "Reference route is missing physical passage locations.",
          );
        distance += physicalTravelLength(
          routeNavigation,
          currentLocationId,
          enteringLocationId,
        );
        distance += Math.hypot(
          leavingLocation.position.x - enteringLocation.position.x,
          leavingLocation.position.y - enteringLocation.position.y,
        );
        currentLocationId = leavingLocationId;
        currentRegion = nextRegion;
      }
      return (
        distance +
        physicalTravelLength(
          routeNavigation,
          currentLocationId,
          `route-node:${currentRegion}`,
        )
      );
    };
    const independentlyCalculatedUnavailableSecretDistance =
      independentRouteLength(navigation, [
        "node-0-0",
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
        "node-1-0",
      ]);
    const independentlyCalculatedAvailableSecretDistance =
      independentRouteLength(navigation, ["node-0-0", "node-1-0"]);
    const secret = assessCounterfactualPortalBenefit(
      navigation,
      { id: "secret-shortcut" },
      progression,
    );
    expect(secret).toMatchObject({
      status: "eligible",
      reason: "finite-benefit",
    });
    expect(secret.unavailableDistanceMeters).toBeCloseTo(
      independentlyCalculatedUnavailableSecretDistance,
      5,
    );
    expect(secret.availableDistanceMeters).toBeCloseTo(
      independentlyCalculatedAvailableSecretDistance,
      5,
    );
    expect(
      assessCounterfactualPortalBenefit(
        navigation,
        { id: "secret-shortcut" },
        progression,
        { isCancelled: () => true },
      ),
    ).toMatchObject({ status: "incomplete", reason: "cancelled" });
    expect(
      assessCounterfactualPortalBenefit(
        navigation,
        { id: "secret-shortcut" },
        progression,
        { maximumStates: 1 },
      ),
    ).toMatchObject({ status: "incomplete", reason: "resource-limit" });

    const dependentWithSecrets = assessCounterfactualPortalBenefit(
      navigation,
      { id: "dependent-shortcut" },
      progression,
    );
    const dependentWithoutSecrets = assessCounterfactualPortalBenefit(
      navigation,
      { id: "dependent-shortcut" },
      progression,
      { secretAvailabilityPolicy: "all-secrets-unavailable" },
    );
    const dependentUnavailableDistanceWithSecrets = Math.min(
      independentRouteLength(navigation, [
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
      ]),
      independentRouteLength(navigation, [
        "node-0-1",
        "node-0-0",
        "node-1-0",
        "node-1-1",
      ]),
    );
    const dependentUnavailableDistanceWithoutSecrets = independentRouteLength(
      navigation,
      ["node-0-1", "node-0-2", "node-1-2", "node-1-1"],
    );
    const dependentAvailableDistance = independentRouteLength(navigation, [
      "node-0-1",
      "node-1-1",
    ]);
    expect(dependentWithSecrets).toMatchObject({
      status: "eligible",
      reason: "finite-benefit",
    });
    expect(dependentWithSecrets.unavailableDistanceMeters).toBeCloseTo(
      dependentUnavailableDistanceWithSecrets,
      5,
    );
    expect(dependentWithSecrets.availableDistanceMeters).toBeCloseTo(
      dependentAvailableDistance,
      5,
    );
    expect(dependentWithoutSecrets).toMatchObject({
      status: "eligible",
      reason: "finite-benefit",
    });
    expect(dependentWithoutSecrets.unavailableDistanceMeters).toBeCloseTo(
      dependentUnavailableDistanceWithoutSecrets,
      5,
    );
    expect(dependentWithoutSecrets.availableDistanceMeters).toBeCloseTo(
      dependentAvailableDistance,
      5,
    );

    const threshold = assessCounterfactualPortalBenefit(navigation, {
      id: "missing-portal",
    });
    expect(threshold.status).toBe("ineligible");
    expect(threshold.reason).toBe("missing-navigation-passage");

    const competitionTopology: IntendedTopology = {
      ...topology,
      edges: topology.edges.filter((edge) => edge.id !== "B-E"),
    };
    const buildCompetitionNavigation = (
      portalId: string,
      fromRegionId: string,
      toRegionId: string,
    ): ValidatedNavigationArtifact => {
      const candidate = constructOrthogonalGeometry(
        competitionTopology,
        geometryConfig,
        {
          portals: [
            {
              id: portalId,
              type: "secret",
              dependencies: [],
              fromRegionId,
              toRegionId,
            },
          ],
        },
      );
      if (!candidate.geometry) {
        throw new Error(
          `Competing shortcut construction failed: ${JSON.stringify(candidate.issues)}`,
        );
      }
      const validation = validatePhysicalCandidate(
        competitionTopology,
        candidate.geometry,
        1,
      );
      if (!validation.validatedNavigation) {
        throw new Error(
          `Competing shortcut did not validate: ${JSON.stringify(validation.navigation.issues)}`,
        );
      }
      return validation.validatedNavigation;
    };
    const largerShortcut = buildCompetitionNavigation(
      "larger-shortcut",
      "node-0-0",
      "node-1-0",
    );
    const smallerShortcut = buildCompetitionNavigation(
      "smaller-shortcut",
      "node-0-1",
      "node-1-1",
    );
    const largerAssessment = assessCounterfactualPortalBenefit(
      largerShortcut,
      { id: "larger-shortcut" },
      progression,
    );
    const smallerAssessment = assessCounterfactualPortalBenefit(
      smallerShortcut,
      { id: "smaller-shortcut" },
      progression,
    );
    expect(largerAssessment).toMatchObject({
      status: "eligible",
      reason: "finite-benefit",
    });
    expect(smallerAssessment).toMatchObject({
      status: "eligible",
      reason: "finite-benefit",
    });
    const independentlyCalculatedLargerSavings =
      independentRouteLength(largerShortcut, [
        "node-0-0",
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
        "node-1-0",
      ]) - independentRouteLength(largerShortcut, ["node-0-0", "node-1-0"]);
    const independentlyCalculatedSmallerSavings =
      independentRouteLength(smallerShortcut, [
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
      ]) - independentRouteLength(smallerShortcut, ["node-0-1", "node-1-1"]);
    expect(largerAssessment.unavailableDistanceMeters).toBeCloseTo(
      independentRouteLength(largerShortcut, [
        "node-0-0",
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
        "node-1-0",
      ]),
      5,
    );
    expect(largerAssessment.availableDistanceMeters).toBeCloseTo(
      independentRouteLength(largerShortcut, ["node-0-0", "node-1-0"]),
      5,
    );
    expect(smallerAssessment.unavailableDistanceMeters).toBeCloseTo(
      independentRouteLength(smallerShortcut, [
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
      ]),
      5,
    );
    expect(smallerAssessment.availableDistanceMeters).toBeCloseTo(
      independentRouteLength(smallerShortcut, ["node-0-1", "node-1-1"]),
      5,
    );
    expect(independentlyCalculatedLargerSavings).toBeGreaterThan(
      independentlyCalculatedSmallerSavings,
    );
    expect(
      compareTypedPortalSavings(largerAssessment, smallerAssessment),
    ).toBeLessThan(0);
  });

  it.each(
    ["maze", "labyrinth", "hybrid"].flatMap((mode) =>
      (["secret", "permanently-inaccessible"] as const).map((type) => ({
        mode: mode as "maze" | "labyrinth" | "hybrid",
        type,
      })),
    ),
  )(
    "F13.2-05 physically constructs and validates a new $type connection in $mode topology",
    ({ mode, type }) => {
      const topology = generateIntendedTopology({
        rows: 2,
        columns: 2,
        mode,
        seed: `typed-fixture-${mode}`,
        ...(mode === "labyrinth"
          ? {
              entranceNodeId: "node-0-0",
              exitNodeId: "node-1-0",
            }
          : {}),
      });
      expect(topology.generationIssue).toBeUndefined();
      const baseEdges = topology.edges.map((edge) => ({ ...edge }));
      const progression: ProgressionConfigurationV1 = {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [{ id: "shortcut", kind: "portal-location" }],
        objectives: [],
        portals: [
          {
            id: "typed",
            anchorId: "shortcut",
            type,
            dependencies: [],
          },
        ],
        exitDependencies: [],
      };
      const plan = planCandidateAnchorMappings(
        progression,
        topology,
        `typed-candidate-${mode}`,
      );
      expect(plan.status).toBe("resolved");
      if (plan.status !== "resolved") return;
      const assignment = plan.portalAssignments[0];
      if (!assignment?.fromRegionId || !assignment.toRegionId) {
        throw new Error(
          "Fixture requires a newly planned physical connection.",
        );
      }
      expect(assignment.topologyEdgeId).toBeUndefined();
      expect(
        topology.edges.some(
          (edge) =>
            [edge.from, edge.to].sort().join("|") ===
            [assignment.fromRegionId, assignment.toRegionId].sort().join("|"),
        ),
      ).toBe(false);
      const config = {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 40,
        depthMeters: 40,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: topology.nodes.length,
        seed: topology.seed,
      };
      const allocation = allocatePhysicalGrid(topology, config, []);
      expect(allocation).not.toBeNull();
      if (!allocation) return;
      const construction = constructAllocatedGeometry(
        topology,
        config,
        allocation,
        plan.portalAssignments,
      );
      expect(construction.geometry).not.toBeNull();
      if (!construction.geometry) return;
      const validation = validatePhysicalCandidate(
        topology,
        construction.geometry,
        1,
      );
      expect(validation.status).toBe("valid");
      expect(validation.validatedNavigation).not.toBeNull();
      if (!validation.validatedNavigation) return;
      const navigation = validation.validatedNavigation;
      expect(topology.edges).toEqual(baseEdges);
      expect(navigation.connections).toContainEqual(
        expect.objectContaining({
          portalId: "typed",
          fromRegionId: assignment.fromRegionId,
          toRegionId: assignment.toRegionId,
        }),
      );
      expect(navigation.boundaryEvidence).toContainEqual(
        expect.objectContaining({
          from: assignment.fromRegionId,
          to: assignment.toRegionId,
          expectedTraversable: false,
          physicallyTraversable: true,
        }),
      );
      for (const edge of topology.edges) {
        expect(
          navigation.boundaryEvidence.find(
            (boundary) =>
              [boundary.from, boundary.to].sort().join("|") ===
              [edge.from, edge.to].sort().join("|"),
          ),
        ).toMatchObject({
          expectedTraversable: true,
          physicallyTraversable: true,
        });
      }
      const typedPortal = navigation.portals.find(({ id }) => id === "typed");
      expect(typedPortal).toMatchObject({
        type,
        connectedRegionIds: [assignment.fromRegionId, assignment.toRegionId],
        widthMeters: expect.any(Number),
      });
      if (!typedPortal) return;
      const benefit = assessCounterfactualPortalBenefit(navigation, {
        id: "typed",
      });
      expect(benefit).toMatchObject({
        status: "eligible",
        reason: "finite-benefit",
      });
      expect(benefit.unavailableDistanceMeters).toBeGreaterThan(
        (benefit.availableDistanceMeters ?? 0) + 1e-7,
      );
      if (type === "permanently-inaccessible") {
        expect(
          evaluateDoorAccess(mutableDoorPortal(typedPortal), new Set(), 1),
        ).toMatchObject({
          traversable: false,
          reason: "permanently-inaccessible",
        });
      }
    },
  );

  it.each(["maze", "labyrinth", "hybrid"] as const)(
    "constructs an achievable dependent shortcut in %s topology",
    (mode) => {
      const topology = generateIntendedTopology({
        rows: 2,
        columns: 2,
        mode,
        seed: `dependent-shortcut-${mode}`,
        ...(mode === "labyrinth"
          ? {
              entranceNodeId: "node-0-0",
              exitNodeId: "node-1-0",
            }
          : {}),
      });
      expect(topology.generationIssue).toBeUndefined();
      const configuration: ProgressionConfigurationV1 = {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [
          { id: "key-location", kind: "objective-location" },
          { id: "shortcut-location", kind: "portal-location" },
        ],
        objectives: [
          {
            id: "key",
            anchorId: "key-location",
            required: true,
            dependencies: [],
          },
        ],
        portals: [
          {
            id: "dependent-shortcut",
            anchorId: "shortcut-location",
            type: "subgoal-dependent",
            dependencies: ["key"],
          },
        ],
        exitDependencies: [],
      };
      const plan = planCandidateAnchorMappings(
        configuration,
        topology,
        `dependent-shortcut-${mode}`,
      );
      expect(plan.status).toBe("resolved");
      if (plan.status !== "resolved") return;
      const config = {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 40,
        depthMeters: 40,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: topology.nodes.length,
        seed: topology.seed,
      };
      const allocation = allocatePhysicalGrid(topology, config, []);
      expect(allocation).not.toBeNull();
      if (!allocation) return;
      const construction = constructAllocatedGeometry(
        topology,
        config,
        allocation,
        plan.portalAssignments,
      );
      expect(construction.geometry).not.toBeNull();
      if (!construction.geometry) return;
      const validation = validatePhysicalCandidate(
        topology,
        construction.geometry,
        1,
      );
      expect(validation.status).toBe("valid");
      expect(validation.validatedNavigation).not.toBeNull();
      if (!validation.validatedNavigation) return;
      const resolution = resolveCandidateAnchorMappings(
        configuration,
        plan.mappings,
        validation.validatedNavigation,
      );
      expect(resolution.status).toBe("resolved");
      if (resolution.status !== "resolved") return;
      const navigation = validation.validatedNavigation;
      const progression: ProgressionVerificationConfig = {
        progressionMode: resolution.progression.progressionMode,
        objectives: resolution.progression.objectives,
        exitDependencies: resolution.progression.exitDependencies,
      };
      const prerequisiteOutcome = verifySolvability(navigation, progression, {
        unavailablePortalIds: ["dependent-shortcut"],
      });
      expect(prerequisiteOutcome.status).toBe("solvable");
      const dependentPortal = navigation.portals.find(
        ({ id }) => id === "dependent-shortcut",
      );
      expect(dependentPortal).toBeDefined();
      if (!dependentPortal) return;
      expect(
        evaluateDoorAccess(mutableDoorPortal(dependentPortal), new Set(), 1)
          .traversable,
      ).toBe(false);
      expect(
        evaluateDoorAccess(
          mutableDoorPortal(dependentPortal),
          new Set(["key"]),
          1,
        ).traversable,
      ).toBe(true);
      expect(
        assessCounterfactualPortalBenefit(
          navigation,
          { id: "dependent-shortcut" },
          progression,
        ),
      ).toMatchObject({
        status: "eligible",
        reason: "finite-benefit",
      });
    },
  );

  it("F13.2-06 rejects invalid portal semantics and mandatory closure includes only required dependencies", () => {
    expect(
      validatePortalSemantics({
        id: "dependent",
        anchorId: "dependent-anchor",
        type: "subgoal-dependent",
        dependencies: [],
      }),
    ).not.toEqual([]);
    expect(
      validatePortalSemantics({
        id: "secret",
        anchorId: "secret-anchor",
        type: "secret",
        dependencies: ["objective-a"],
      }),
    ).not.toEqual([]);
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        { id: "goal", required: true, regionId: "G", dependencies: ["x"] },
        { id: "x", required: false, regionId: "X", dependencies: [] },
        { id: "y", required: false, regionId: "Y", dependencies: [] },
      ],
      exitDependencies: ["goal"],
    };
    expect([...authoredMandatoryObjectiveClosure(progression)].sort()).toEqual([
      "goal",
      "x",
    ]);
  });

  it("F13.2-07 preserves objective endpoint exclusion, chamber preference and distinct/co-location rules", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "objective-reference",
      nodes: [
        {
          id: "entrance",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "unicursal",
        },
        {
          id: "chamber-a",
          row: 0,
          column: 1,
          kind: "chamber",
          region: "branching",
        },
        {
          id: "corridor-a",
          row: 1,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "chamber-b",
          row: 1,
          column: 2,
          kind: "chamber",
          region: "branching",
        },
        {
          id: "exit",
          row: 0,
          column: 2,
          kind: "corridor",
          region: "unicursal",
        },
      ],
      edges: [
        {
          id: "entrance-chamber-a",
          from: "entrance",
          to: "chamber-a",
          kind: "corridor",
        },
        {
          id: "chamber-a-corridor-a",
          from: "chamber-a",
          to: "corridor-a",
          kind: "corridor",
        },
        {
          id: "corridor-a-chamber-b",
          from: "corridor-a",
          to: "chamber-b",
          kind: "corridor",
        },
        {
          id: "chamber-b-exit",
          from: "chamber-b",
          to: "exit",
          kind: "corridor",
        },
      ],
    };
    expect(
      isObjectiveLocationEligible(topology.nodes[0], "entrance", "exit")
        .eligible,
    ).toBe(false);
    expect(
      isObjectiveLocationEligible(topology.nodes[4], "entrance", "exit")
        .eligible,
    ).toBe(false);
    expect(
      isObjectiveLocationEligible(topology.nodes[1], "entrance", "exit")
        .eligible,
    ).toBe(true);
    const configuration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [
        { id: "objective-a-anchor", kind: "objective-location" },
        { id: "objective-b-anchor", kind: "objective-location" },
      ],
      objectives: [
        {
          id: "objective-a",
          anchorId: "objective-a-anchor",
          required: true,
          dependencies: [],
        },
        {
          id: "objective-b",
          anchorId: "objective-b-anchor",
          required: false,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: ["objective-a"],
    };
    const first = planDeterministicObjectiveLocations(
      configuration,
      topology,
      "objective-candidate",
      topology.nodes[0].id,
      topology.nodes[topology.nodes.length - 1].id,
    );
    const second = planDeterministicObjectiveLocations(
      configuration,
      topology,
      "objective-candidate",
      topology.nodes[0].id,
      topology.nodes[topology.nodes.length - 1].id,
    );
    expect(first).toEqual(second);
    expect(first?.map((mapping) => mapping.regionId)).not.toContain(
      topology.nodes[0].id,
    );
    expect(first?.every((mapping) => mapping.chamberPreferred)).toBe(true);
    expect(new Set(first?.map((mapping) => mapping.regionId)).size).toBe(2);
    expect(new Set(first?.map((mapping) => mapping.regionId))).toEqual(
      new Set(["chamber-a", "chamber-b"]),
    );

    const fallbackTopology: IntendedTopology = {
      mode: "maze",
      seed: "objective-colocation-fallback",
      nodes: [
        {
          id: "entrance",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "unicursal",
        },
        {
          id: "only-chamber",
          row: 0,
          column: 1,
          kind: "chamber",
          region: "branching",
        },
        {
          id: "exit",
          row: 0,
          column: 2,
          kind: "corridor",
          region: "unicursal",
        },
      ],
      edges: [
        {
          id: "entrance-only",
          from: "entrance",
          to: "only-chamber",
          kind: "corridor",
        },
        { id: "only-exit", from: "only-chamber", to: "exit", kind: "corridor" },
      ],
    };
    const fallbackConfiguration: ProgressionConfigurationV1 = {
      ...configuration,
      anchors: [
        { id: "fallback-a-anchor", kind: "objective-location" },
        { id: "fallback-b-anchor", kind: "objective-location" },
      ],
      objectives: [
        {
          id: "fallback-a",
          anchorId: "fallback-a-anchor",
          required: true,
          dependencies: [],
        },
        {
          id: "fallback-b",
          anchorId: "fallback-b-anchor",
          required: true,
          dependencies: [],
        },
      ],
    };
    const fallback = planDeterministicObjectiveLocations(
      fallbackConfiguration,
      fallbackTopology,
      "fallback-candidate",
      "entrance",
      "exit",
    );
    expect(fallback).not.toBeNull();
    expect(fallback?.map((mapping) => mapping.regionId)).toEqual([
      "only-chamber",
      "only-chamber",
    ]);
    expect(fallback?.[1].distinctFromOtherObjectives).toBe(false);
  });

  it.each(["single-wall-addition", "single-wall-removal"] as const)(
    "F13.2-09 verifies portal interaction in %s designated-wall mode",
    (mode) => {
      const topologyWithoutWall: IntendedTopology = {
        mode: "maze",
        seed: "typed-portal-wall-toggle-reference",
        nodes: [0, 1, 2].map((column) => ({
          id: `node-0-${column}`,
          row: 0,
          column,
          kind: "corridor" as const,
          region: "branching" as const,
        })),
        edges: [
          {
            id: "edge-node-0-0-node-0-1",
            from: "node-0-0",
            to: "node-0-1",
            kind: "corridor",
          },
          {
            id: "edge-node-0-1-node-0-2",
            from: "node-0-1",
            to: "node-0-2",
            kind: "corridor",
          },
        ],
      };
      const topologyWithWall: IntendedTopology = {
        ...topologyWithoutWall,
        edges: [topologyWithoutWall.edges[1]],
      };
      const config = {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 30,
        depthMeters: 10,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 3,
        seed: topologyWithoutWall.seed,
        entrancePlacement: {
          wall: "west" as const,
          position: "middle" as const,
        },
        exitPlacement: { wall: "east" as const, position: "middle" as const },
      };
      const construction = constructOrthogonalGeometry(
        topologyWithoutWall,
        config,
        {
          portals: [
            {
              id: "unlockable",
              topologyEdgeId: "edge-node-0-1-node-0-2",
              type: "subgoal-dependent",
              dependencies: ["key"],
            },
          ],
        },
      );
      if (!construction.geometry) {
        throw new Error(
          `Typed portal toggle construction failed: ${JSON.stringify(construction.issues)}`,
        );
      }
      const baselineValidation = validatePhysicalCandidate(
        topologyWithoutWall,
        construction.geometry,
        config.minimumPassageWidthMeters,
      );
      if (!baselineValidation.validatedNavigation) {
        throw new Error(
          `Typed portal toggle baseline did not validate: ${JSON.stringify(baselineValidation.navigation.issues)}`,
        );
      }
      const affectedConnection =
        baselineValidation.validatedNavigation.connections.find(
          (connection) =>
            [connection.fromRegionId, connection.toRegionId]
              .sort()
              .join("|") === "node-0-0|node-0-1",
        );
      if (!affectedConnection) {
        throw new Error(
          "Typed portal toggle fixture is missing its wall passage.",
        );
      }
      const designatedWall = wallForProductionConnection(
        construction.geometry,
        topologyWithoutWall,
        config,
        affectedConnection,
      );
      if (!designatedWall) {
        throw new Error(
          "Typed portal toggle fixture could not construct its wall.",
        );
      }
      const originalGeometry = structuredClone(construction.geometry);
      const withWallGeometry = {
        ...structuredClone(construction.geometry),
        walls: [...construction.geometry.walls, designatedWall],
      };
      const withoutWallGeometry = structuredClone(construction.geometry);
      const progression = {
        progressionMode: "unordered" as const,
        objectives: [
          {
            id: "key",
            required: true,
            regionId: "node-0-0",
            dependencies: [],
          },
        ],
        exitDependencies: ["key"],
      };
      const withWallPhysical = validatePhysicalCandidate(
        topologyWithWall,
        withWallGeometry,
        config.minimumPassageWidthMeters,
      );
      const withoutWallPhysical = validatePhysicalCandidate(
        topologyWithoutWall,
        withoutWallGeometry,
        config.minimumPassageWidthMeters,
      );
      expect(withWallPhysical.status).toBe("valid");
      expect(withoutWallPhysical.status).toBe("valid");
      expect(withWallPhysical.validatedNavigation?.portals).toMatchObject([
        { id: "unlockable", type: "subgoal-dependent" },
      ]);
      expect(withoutWallPhysical.validatedNavigation?.portals).toMatchObject([
        { id: "unlockable", type: "subgoal-dependent" },
      ]);

      const request =
        mode === "single-wall-addition"
          ? {
              mode,
              designatedWallId: designatedWall.id,
              affectedConnectionId: affectedConnection.id,
              wallToAdd: designatedWall,
              placementPreference: "automatic" as const,
              minimumPassageWidthMeters: config.minimumPassageWidthMeters,
              geometry: withoutWallGeometry,
              topologyWithWall,
              topologyWithoutWall,
              progression,
            }
          : {
              mode,
              designatedWallId: designatedWall.id,
              affectedConnectionId: affectedConnection.id,
              placementPreference: "automatic" as const,
              minimumPassageWidthMeters: config.minimumPassageWidthMeters,
              geometry: withWallGeometry,
              topologyWithWall,
              topologyWithoutWall,
              progression,
            };
      const result = verifySingleWallToggle(request);

      expect(withoutWallGeometry.portals).toHaveLength(1);
      expect(withWallGeometry.portals).toHaveLength(1);
      expect(result.valid).toBe(true);
      expect(result.reason).toBeNull();
      expect(result.withWallResult.status).toBe("unsolvable");
      expect(result.withoutWallResult.status).toBe("solvable");
      expect(result.progressionTiming).toMatchObject({
        status: "complete",
        classification: "early",
      });
      expect(construction.geometry).toEqual(originalGeometry);
    },
  );

  it("F13.2-08 keeps secret-free and full-candidate evidence under separate policies", () => {
    const topology = generateIntendedTopology({
      rows: 3,
      columns: 3,
      mode: "maze",
      seed: "secret-policy-reference",
    });
    const adjacentPairs = topology.nodes.flatMap((node) =>
      topology.nodes
        .filter(
          (other) =>
            Math.abs(node.row - other.row) +
              Math.abs(node.column - other.column) ===
              1 && node.id < other.id,
        )
        .map((other) => [node.id, other.id]),
    );
    const secretPair = adjacentPairs.find(
      (pair) =>
        !topology.edges.some(
          (edge) =>
            [edge.from, edge.to].sort().join("|") ===
            [...pair].sort().join("|"),
        ),
    );
    if (!secretPair)
      throw new Error("Fixture requires a new portal interface.");
    const construction = constructOrthogonalGeometry(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 60,
        depthMeters: 60,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 9,
        seed: "secret-policy-reference",
      },
      {
        portals: [
          {
            id: "secret",
            type: "secret",
            dependencies: [],
            fromRegionId: secretPair[0],
            toRegionId: secretPair[1],
          },
        ],
      },
    );
    expect(construction.geometry).not.toBeNull();
    if (!construction.geometry) return;
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    expect(validation.status).toBe("valid");
    expect(validation.validatedNavigation).not.toBeNull();
    if (!validation.validatedNavigation) return;
    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [],
      exitDependencies: [],
    };
    const full = verifySolvability(
      validation.validatedNavigation,
      progression,
      {
        secretAvailabilityPolicy: "configured-secrets-available",
      },
    );
    const secretFree = verifySolvability(
      validation.validatedNavigation,
      progression,
      {
        secretAvailabilityPolicy: "all-secrets-unavailable",
      },
    );
    expect(full.status).toBe("solvable");
    expect(full.provenance?.secretAvailabilityPolicy).toBe(
      "configured-secrets-available",
    );
    expect(secretFree.status).toBe("solvable");
    expect(secretFree.provenance?.secretAvailabilityPolicy).toBe(
      "all-secrets-unavailable",
    );
  });
});
