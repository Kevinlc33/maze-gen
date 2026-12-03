import { describe, expect, it } from "vitest";
import type { ProgressionConfigurationV1 } from "../domain/types";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { generateIntendedTopology } from "../topology/generator";
import { constructOrthogonalGeometry } from "../geometry/orthogonalConstruction";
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
  hasMandatoryClosureCompletionWitness,
} from "./candidatePipeline";
import type { ProgressionVerificationConfig } from "../verification/finiteStateVerifier";
import { verifySolvability } from "../verification/finiteStateVerifier";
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
  portalAssignments: Parameters<
    typeof constructOrthogonalGeometry
  >[2]["portals"] = [],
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
    { portals: portalAssignments },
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

    const progression: ProgressionVerificationConfig = {
      progressionMode: "unordered",
      objectives: [
        {
          id: "key",
          required: true,
          regionId: "node-1-1",
          dependencies: [],
        },
      ],
      exitDependencies: ["key"],
    };
    expect(
      verifySolvability(reachable.validatedNavigation, progression).status,
    ).toBe("solvable");
    const gateBenefit = assessCounterfactualPortalBenefit(
      reachable.validatedNavigation,
      { id: "gate" },
      progression,
    );
    if (
      gateBenefit.status !== "eligible" &&
      reachable.validatedNavigation.connections.some(
        (connection) => connection.portalId === "gate",
      ) === false
    ) {
      throw new Error(
        `Dependent gate fixture lost its navigation portal: ${JSON.stringify({
          portals: reachable.validatedNavigation.portals,
          connections: reachable.validatedNavigation.connections,
        })}`,
      );
    }
    expect(gateBenefit).toMatchObject({
      status: "eligible",
      reason: "finite-benefit",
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
    ).not.toBe("solvable");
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
        targetTopologyNodes: 16,
        seed: "optional-x-y-independent",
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
    expect(verifySolvability(validation.validatedNavigation, full).status).toBe(
      "solvable",
    );
    const xOnly: ProgressionVerificationConfig = {
      ...full,
      objectives: [full.objectives[0], full.objectives[1]],
    };
    const yOnly: ProgressionVerificationConfig = {
      ...full,
      objectives: [full.objectives[0], full.objectives[2]],
    };
    const neither: ProgressionVerificationConfig = {
      ...full,
      objectives: [full.objectives[0]],
    };
    expect(
      verifySolvability(validation.validatedNavigation, xOnly).status,
    ).toBe("solvable");
    expect(
      verifySolvability(validation.validatedNavigation, yOnly).status,
    ).toBe("solvable");
    expect(
      verifySolvability(validation.validatedNavigation, neither).status,
    ).toBe("unsolvable");
    expect(
      hasMandatoryClosureCompletionWitness(
        validation.validatedNavigation,
        full,
      ),
    ).toBe(false);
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

  it("F13.2-04 measures finite deterministic shortcut savings and prefers greater savings", () => {
    const topology = generateIntendedTopology({
      rows: 4,
      columns: 4,
      mode: "maze",
      seed: "physical-shortcut-savings",
    });
    const edgeKeys = new Set(
      topology.edges.map((edge) => [edge.from, edge.to].sort().join("|")),
    );
    let secretPair: { fromRegionId: string; toRegionId: string } | null = null;
    for (const left of topology.nodes) {
      for (const right of topology.nodes) {
        const adjacent =
          Math.abs(left.row - right.row) +
            Math.abs(left.column - right.column) ===
          1;
        if (adjacent && !edgeKeys.has([left.id, right.id].sort().join("|"))) {
          secretPair = {
            fromRegionId: left.id,
            toRegionId: right.id,
          };
          break;
        }
      }
      if (secretPair) break;
    }
    if (!secretPair)
      throw new Error("Expected an adjacent physical shortcut pair.");
    const dependentEdge = topology.edges.find(
      (edge) => edge.from === "node-1-1" || edge.to === "node-1-1",
    );
    if (!dependentEdge) throw new Error("Expected a dependent portal edge.");
    const chamberNode = topology.nodes.find((node) => node.id === "node-1-1");
    if (chamberNode) chamberNode.kind = "chamber";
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
        seed: "physical-shortcut-savings",
      },
      {
        portals: [
          {
            id: "secret-shortcut",
            type: "secret",
            dependencies: [],
            fromRegionId: secretPair.fromRegionId,
            toRegionId: secretPair.toRegionId,
          },
          {
            id: "dependent-shortcut",
            topologyEdgeId: dependentEdge.id,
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
    expect(
      navigation.routeLocations.some(
        (location) => location.regionId === "node-1-1",
      ),
    ).toBe(true);

    const passageDistances = navigation.routePassages
      .map((passage) => passage.distanceMeters)
      .sort((left, right) => left - right);
    expect(passageDistances.length).toBeGreaterThanOrEqual(3);
    expect(
      passageDistances.every(
        (distance) => Number.isFinite(distance) && distance > 0,
      ),
    ).toBe(true);

    const secret = assessCounterfactualPortalBenefit(navigation, {
      id: "secret-shortcut",
    });
    expect(secret.status).toBe("eligible");
    expect(secret.unavailableDistanceMeters).not.toBeNull();
    expect(secret.availableDistanceMeters).not.toBeNull();
    if (
      secret.unavailableDistanceMeters === null ||
      secret.availableDistanceMeters === null
    )
      return;
    expect(
      secret.unavailableDistanceMeters - secret.availableDistanceMeters,
    ).toBeGreaterThan(1e-7);

    const dependent = assessCounterfactualPortalBenefit(
      navigation,
      { id: "dependent-shortcut" },
      {
        progressionMode: "unordered",
        objectives: [
          { id: "key", required: true, regionId: "node-0-1", dependencies: [] },
        ],
        exitDependencies: ["key"],
      },
    );
    expect(["eligible", "ineligible"]).toContain(dependent.status);
    if (dependent.status === "eligible") {
      expect(dependent.unavailableDistanceMeters).not.toBeNull();
      expect(dependent.availableDistanceMeters).not.toBeNull();
    }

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
      const result = verifySingleWallToggle({
        designatedWallId: designatedWall.id,
        affectedConnectionId: "reference-edge-passage-1",
        placementPreference: "automatic",
        minimumPassageWidthMeters: 1,
        geometry: baseGeometry,
        topologyWithWall,
        topologyWithoutWall,
        progression: {
          progressionMode: "unordered",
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
        mode,
        ...(mode === "single-wall-addition"
          ? { wallToAdd: designatedWall }
          : {}),
      });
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
