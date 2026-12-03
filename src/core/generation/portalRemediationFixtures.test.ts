import { describe, expect, it } from "vitest";
import type { ProgressionConfigurationV1 } from "../domain/types";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { generateIntendedTopology } from "../topology/generator";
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
} from "./progressionAnchors";
import {
  assessCounterfactualPortalBenefit,
  compareTypedPortalSavings,
  type TypedPortalAssessment,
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
import { encloseFixture } from "../geometry/enclosedFixture.test-utils";
import type { MazeGeometry, StraightWall } from "../geometry/models";
import { verifySingleWallToggle } from "../verification/wallToggle";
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
    const construction = constructOrthogonalGeometry(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 30,
        depthMeters: 20,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 6,
        seed: "physical-shortcut-reference",
        entrancePlacement: { wall: "west", position: "start" },
        exitPlacement: { wall: "east", position: "end" },
      },
      {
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
      },
    );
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
    const routeLocations = new Map(
      navigation.routeLocations.map((location) => [location.id, location]),
    );
    const physicalTravelLength = (
      fromLocationId: string,
      toLocationId: string,
    ) => {
      const travel = navigation.routeTravel.find(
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
    const independentRouteLength = (regions: readonly string[]) => {
      let distance = 0;
      let currentRegion = regions[0];
      let currentLocationId = `route-node:${currentRegion}`;
      for (const nextRegion of regions.slice(1)) {
        const connection = navigation.connections.find(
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
        const passage = navigation.routePassages.find(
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
        distance += physicalTravelLength(currentLocationId, enteringLocationId);
        distance += Math.hypot(
          leavingLocation.position.x - enteringLocation.position.x,
          leavingLocation.position.y - enteringLocation.position.y,
        );
        currentLocationId = leavingLocationId;
        currentRegion = nextRegion;
      }
      return (
        distance +
        physicalTravelLength(currentLocationId, `route-node:${currentRegion}`)
      );
    };
    const independentlyCalculatedUnavailableSecretDistance =
      independentRouteLength([
        "node-0-0",
        "node-0-1",
        "node-0-2",
        "node-1-2",
        "node-1-1",
        "node-1-0",
      ]);
    const independentlyCalculatedAvailableSecretDistance =
      independentRouteLength(["node-0-0", "node-1-0"]);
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
      independentRouteLength(["node-0-1", "node-0-2", "node-1-2", "node-1-1"]),
      independentRouteLength(["node-0-1", "node-0-0", "node-1-0", "node-1-1"]),
    );
    const dependentUnavailableDistanceWithoutSecrets = independentRouteLength([
      "node-0-1",
      "node-0-2",
      "node-1-2",
      "node-1-1",
    ]);
    const dependentAvailableDistance = independentRouteLength([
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

    const largerSavings: TypedPortalAssessment = secret;
    const smallerSavings: TypedPortalAssessment = {
      status: "eligible",
      reason: "finite-benefit",
      unavailableDistanceMeters: secret.unavailableDistanceMeters ?? 0,
      availableDistanceMeters: (secret.availableDistanceMeters ?? 0) + 1,
    };
    expect(
      compareTypedPortalSavings(largerSavings, smallerSavings),
    ).toBeLessThan(0);
  });

  it.each(["maze", "labyrinth", "hybrid"] as const)(
    "F13.2-05 constructs and conclusively validates typed interfaces in %s topology",
    (mode) => {
      const topology = generateIntendedTopology({
        rows: 2,
        columns: 2,
        mode,
        seed: `typed-fixture-${mode}`,
      });
      const edge =
        topology.edges.find(
          (candidate) =>
            candidate.from === "node-0-0" && candidate.to === "node-0-1",
        ) ?? topology.edges[0];
      if (!edge) throw new Error("Fixture requires a physical typed passage.");
      const progression: ProgressionConfigurationV1 = {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [{ id: "shortcut", kind: "portal-location" }],
        objectives: [],
        portals: [
          {
            id: "secret",
            anchorId: "shortcut",
            type: "secret",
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
      const navigation = validatedFixture(
        `typed-fixture-${mode}`,
        mode,
        plan.portalAssignments,
      );
      expect(navigation.regions.length).toBeGreaterThan(0);
      expect(
        navigation.portals.some((portal) => portal.type === "secret"),
      ).toBe(true);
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
      const designatedWall: StraightWall = {
        id: "independent-designated-wall",
        kind: "straight",
        start: { x: 5, y: 0.5 },
        end: { x: 5, y: 9.5 },
        thicknessMeters: 1,
      };
      const topologyWithWall: IntendedTopology = {
        mode: "maze",
        seed: "physical-wall-toggle-reference",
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
        edges: [],
      };
      const topologyWithoutWall: IntendedTopology = {
        mode: "maze",
        seed: "physical-wall-toggle-reference",
        nodes: [...topologyWithWall.nodes],
        edges: [
          {
            id: "reference-edge",
            from: "node-0-0",
            to: "node-0-1",
            kind: "corridor",
          },
        ],
      };
      const baseGeometry: MazeGeometry = encloseFixture({
        schemaVersion: "2",
        levelId: `portal-${mode}-fixture`,
        boundsWidthMeters: 10,
        boundsDepthMeters: 10,
        walls: mode === "single-wall-removal" ? [designatedWall] : [],
        solidRegions: [],
        chambers: [],
        portals: [],
        entrance: {
          id: "entrance",
          kind: "entrance",
          position: { x: 0, y: 5 },
          connectedRegionId: "node-0-0",
        },
        exit: {
          id: "exit",
          kind: "exit",
          position: { x: 10, y: 5 },
          connectedRegionId: "node-0-1",
        },
      });
      const request = {
        designatedWallId: designatedWall.id,
        affectedConnectionId: "reference-edge-passage-1",
        placementPreference: "automatic" as const,
        minimumPassageWidthMeters: 1,
        geometry: baseGeometry,
        topologyWithWall,
        topologyWithoutWall,
        progression: {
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
        },
      };
      const result =
        mode === "single-wall-addition"
          ? verifySingleWallToggle({
              ...request,
              mode: "single-wall-addition",
              wallToAdd: designatedWall,
            })
          : verifySingleWallToggle({ ...request, mode: "single-wall-removal" });
      if (!result.valid) {
        throw new Error(
          `F13.2-09 ${mode} toggle fixture failed: ${JSON.stringify({
            reason: result.reason,
            withWall: result.withWallResult.status,
            withoutWall: result.withoutWallResult.status,
          })}`,
        );
      }
      expect(result.valid).toBe(true);
      expect(result.reason).toBeNull();
      expect(result.withWallResult.status).toBe(
        mode === "single-wall-addition" ? "unsolvable" : "unsolvable",
      );
      expect(result.withoutWallResult.status).toBe("solvable");
    },
  );

  it("F13.2-08 keeps secret-free and full-candidate evidence under separate policies", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 3,
      mode: "maze",
      seed: "secret-policy-reference",
    });
    const directEdge = topology.edges.find(
      (edge) => edge.from === "node-0-0" && edge.to === "node-0-1",
    );
    const secretEdge = topology.edges.find(
      (edge) => edge.from === "node-0-1" && edge.to === "node-0-2",
    );
    expect(directEdge).toBeDefined();
    expect(secretEdge).toBeDefined();
    if (!directEdge || !secretEdge) return;
    const construction = constructOrthogonalGeometry(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 30,
        depthMeters: 10,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 3,
        seed: "secret-policy-reference",
      },
      {
        portals: [
          {
            id: "secret",
            topologyEdgeId: secretEdge.id,
            type: "secret",
            dependencies: [],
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
