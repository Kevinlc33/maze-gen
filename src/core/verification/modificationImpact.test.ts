import { describe, expect, it } from "vitest";
import { encloseFixture } from "../geometry/enclosedFixture.test-utils";
import type {
  CircularWall,
  MazeGeometry,
  StraightWall,
  Wall,
} from "../geometry/models";
import type { IntendedTopology } from "../topology/generator";
import { analyzePhysicalModificationImpact } from "./modificationImpact";

const divider: StraightWall = {
  id: "impact-divider",
  kind: "straight",
  start: { x: 10, y: 0.5 },
  end: { x: 10, y: 9.5 },
  thicknessMeters: 1,
};

function topology(open: boolean): IntendedTopology {
  return {
    mode: "maze",
    seed: "modification-impact-reference",
    nodes: [0, 1].map((column) => ({
      id: `node-0-${column}`,
      row: 0,
      column,
      kind: "corridor",
      region: "branching",
    })),
    edges: open
      ? [
          {
            id: "edge-node-0-0-node-0-1",
            from: "node-0-0",
            to: "node-0-1",
            kind: "corridor",
          },
        ]
      : [],
  };
}

function geometry(
  walls: Wall[] = [],
  portals: MazeGeometry["portals"] = [],
): MazeGeometry {
  return encloseFixture({
    schemaVersion: "2",
    levelId: "modification-impact-reference",
    boundsWidthMeters: 20,
    boundsDepthMeters: 10,
    walls: walls.map((wall) =>
      wall.kind === "straight"
        ? { ...wall, start: { ...wall.start }, end: { ...wall.end } }
        : { ...wall, center: { ...wall.center } },
    ),
    solidRegions: [],
    chambers: [],
    portals: structuredClone(portals),
    entrance: {
      id: "entrance",
      kind: "entrance",
      position: { x: 5, y: 5 },
      connectedRegionId: "node-0-0",
    },
    exit: {
      id: "exit",
      kind: "exit",
      position: { x: 15, y: 5 },
      connectedRegionId: "node-0-1",
    },
  });
}

function progression() {
  return {
    progressionMode: "unordered" as const,
    objectives: [
      {
        id: "goal",
        required: true,
        dependencies: [],
        regionId: "node-0-0",
        anchorId: "goal-anchor",
      },
    ],
    exitDependencies: ["goal"],
    provenance: {
      schemaVersion: 1 as const,
      anchorMappings: [
        {
          anchorId: "goal-anchor",
          kind: "objective-location" as const,
          regionId: "node-0-0",
          position: { x: 5, y: 5 },
        },
      ],
    },
  };
}

const connectionId = "edge-node-0-0-node-0-1-passage-1";
const curvedWall: CircularWall = {
  id: "curved-wall",
  kind: "circular",
  center: { x: 2, y: 2 },
  radiusMeters: 1,
  startAngleRadians: 0,
  endAngleRadians: Math.PI,
  thicknessMeters: 1,
};

describe("physical modification impact analysis", () => {
  it("rejects objective dependencies when making an existing door permanently inaccessible", () => {
    const door: MazeGeometry["portals"][number] = {
      id: "existing",
      kind: "portal",
      type: "ordinary",
      position: { x: 10, y: 5 },
      widthMeters: 1,
      connectedRegionIds: ["node-0-0", "node-0-1"],
      dependencies: [],
    };
    const result = analyzePhysicalModificationImpact({
      geometry: geometry([], [door]),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "existing",
        type: "permanently-inaccessible",
        dependencies: ["goal"],
      },
    });
    expect(result).toEqual({
      status: "invalid",
      reason:
        "Permanently inaccessible doors cannot declare objective dependencies.",
    });
  });

  it("adds a door to an independently validated passage and reports verified metric deltas", () => {
    const baselineGeometry = geometry();
    const originalGeometry = structuredClone(baselineGeometry);
    const result = analyzePhysicalModificationImpact({
      geometry: baselineGeometry,
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "candidate-door",
        connectionId,
        type: "subgoal-dependent",
        dependencies: ["goal"],
      },
    });

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.baseline.physicalValidation.status).toBe("valid");
    expect(result.modified.physicalValidation.status).toBe("valid");
    expect(result.baseline.verification?.status).toBe("solvable");
    expect(result.modified.verification?.status).toBe("solvable");
    expect(result.baseline.routeTiming?.status).toBe("complete");
    expect(result.modified.routeTiming?.status).toBe("complete");
    expect(result.baseline.metrics).toMatchObject({
      status: "available",
      raw: { distanceMeters: 10 },
    });
    expect(result.modified.metrics).toMatchObject({
      status: "available",
      raw: { distanceMeters: 10, progressionComplexity: 4 },
    });
    expect(result.metricDeltas).toMatchObject({
      status: "available",
      raw: { distanceMeters: 0, progressionComplexity: 2 },
    });
    expect(result.candidateOverlay.role).toBe("informational");
    expect(result.modifiedGeometry.portals.map(({ id }) => id)).toEqual([
      "candidate-door",
    ]);
    expect(baselineGeometry).toEqual(originalGeometry);
  });

  it("validates both actual wall states and keeps unsolvable-state metrics unavailable", () => {
    const baselineGeometry = geometry();
    const originalGeometry = structuredClone(baselineGeometry);
    const result = analyzePhysicalModificationImpact({
      geometry: baselineGeometry,
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.baseline.physicalValidation.status).toBe("valid");
    expect(result.modified.physicalValidation.status).toBe("valid");
    expect(result.baseline.verification?.status).toBe("solvable");
    expect(result.modified.verification?.status).toBe("unsolvable");
    expect(result.baseline.metrics.status).toBe("available");
    expect(result.modified.metrics).toMatchObject({
      status: "unavailable",
      reason: "verification-not-solvable",
    });
    expect(result.metricDeltas).toMatchObject({
      status: "unavailable",
      reason: "modified-metrics-unavailable",
    });
    expect(result.modified.routeTiming?.status).toBe("invalid");
    expect(result.modifiedGeometry.walls).toEqual([
      ...baselineGeometry.walls,
      divider,
    ]);
    expect(baselineGeometry).toEqual(originalGeometry);
  });

  it("rejects unknown dependencies before applying a door modification", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "candidate-door",
        connectionId,
        type: "subgoal-dependent",
        dependencies: ["unknown-objective"],
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason: "Door dependencies must reference configured objective IDs.",
    });
  });

  it("rejects duplicate dependencies and meaningless permanently inaccessible dependencies", () => {
    const duplicate = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "duplicate-dependency-door",
        connectionId,
        type: "subgoal-dependent",
        dependencies: ["goal", "goal"],
      },
    });
    const inaccessible = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "inaccessible-door",
        connectionId,
        type: "permanently-inaccessible",
        dependencies: ["goal"],
      },
    });

    expect(duplicate).toMatchObject({ status: "invalid" });
    expect(inaccessible).toMatchObject({
      status: "invalid",
      reason:
        "Permanently inaccessible doors cannot declare objective dependencies.",
    });
  });

  it("rejects missing passage IDs, duplicate portal IDs, and already-occupied passages", () => {
    const existingDoor = geometry(
      [],
      [
        {
          id: "existing-door",
          kind: "portal",
          type: "ordinary",
          position: { x: 10, y: 5 },
          widthMeters: 1,
          connectedRegionIds: ["node-0-0", "node-0-1"],
          dependencies: [],
        },
      ],
    );
    const cases = [
      {
        geometry: geometry(),
        portalId: "missing-passage-door",
        connectionId: "missing-passage",
      },
      {
        geometry: existingDoor,
        portalId: "another-door",
        connectionId,
      },
      {
        geometry: existingDoor,
        portalId: "existing-door",
        connectionId,
      },
      {
        geometry: geometry(),
        portalId: " ",
        connectionId,
      },
    ] as const;
    const results = cases.map((item) =>
      analyzePhysicalModificationImpact({
        geometry: item.geometry,
        topology: topology(true),
        progression: progression(),
        minimumPassageWidthMeters: 1,
        modification: {
          kind: "door",
          action: "add",
          portalId: item.portalId,
          connectionId: item.connectionId,
          type: "permanently-inaccessible",
          dependencies: [],
        },
      }),
    );

    expect(results).toHaveLength(4);
    for (const result of results) expect(result.status).toBe("invalid");
  });

  it("rejects restricted doors without dependencies", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "ungated-door",
        connectionId,
        type: "subgoal-dependent",
        dependencies: [],
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason:
        "A restricted door requires at least one configured objective dependency.",
    });
  });

  it("rejects an existing portal identifier that is not configured in physical geometry", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "missing-portal",
        type: "subgoal-dependent",
        dependencies: ["goal"],
      },
    });

    expect(result).toMatchObject({ status: "invalid" });
  });

  it("rejects malformed baseline dimensions and a topology that changes multiple passages", () => {
    const invalidDimensions = geometry();
    invalidDimensions.levelId = "  ";
    const invalid = analyzePhysicalModificationImpact({
      geometry: invalidDimensions,
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });
    const changedGrid = topology(false);
    changedGrid.nodes[0].row = 1;
    const multipleChanges = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: changedGrid,
      },
    });

    expect(invalid).toMatchObject({ status: "invalid" });
    expect(multipleChanges).toMatchObject({
      status: "invalid",
      reason: "Wall modification must change exactly one topology passage.",
    });
    const unchangedTopology = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(true),
      },
    });
    expect(unchangedTopology).toMatchObject({
      status: "invalid",
      reason: "Wall modification must change exactly one topology passage.",
    });
    const changedEdgeKind = topology(true);
    changedEdgeKind.nodes.reverse();
    changedEdgeKind.edges[0].kind = "unicursal";
    const edgeReplacement = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: changedEdgeKind,
      },
    });
    const reversedEdge = topology(true);
    reversedEdge.edges[0] = {
      ...reversedEdge.edges[0],
      from: "node-0-1",
      to: "node-0-0",
    };
    const reversedEndpoints = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: reversedEdge,
      },
    });
    const duplicateIdsBefore = topology(false);
    duplicateIdsBefore.nodes[1].id = duplicateIdsBefore.nodes[0].id;
    const duplicateIdsAfter = topology(true);
    duplicateIdsAfter.nodes[1].id = duplicateIdsAfter.nodes[0].id;
    const duplicateNodeIds = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: duplicateIdsBefore,
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: duplicateIdsAfter,
      },
    });
    expect(edgeReplacement).toMatchObject({ status: "invalid" });
    expect(reversedEndpoints).toMatchObject({ status: "invalid" });
    expect(duplicateNodeIds).toMatchObject({ status: "invalid" });
  });

  it("rejects nonpositive passage widths", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 0,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });

    expect(result).toMatchObject({ status: "invalid" });
  });

  it("rejects a wall action whose topology direction does not match the mutation", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry([divider]),
      topology: topology(false),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: { ...divider, id: "another-wall" },
        affectedConnectionId: connectionId,
        modifiedTopology: topology(true),
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason:
        "Wall action must match the direction of its topology passage change.",
    });
  });

  it("rejects malformed wall IDs and physically invalid added walls", () => {
    const duplicateId = analyzePhysicalModificationImpact({
      geometry: geometry([divider]),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });
    const shortWall: StraightWall = {
      ...divider,
      id: "short-divider",
      start: { x: 10, y: 3 },
      end: { x: 10, y: 7 },
    };
    const invalidPhysical = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: shortWall,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });

    expect(duplicateId).toMatchObject({
      status: "invalid",
      reason: "The added wall must have a unique, non-empty ID.",
    });
    expect(invalidPhysical).toMatchObject({
      status: "complete",
      modified: {
        physicalValidation: { status: "invalid" },
        metrics: {
          status: "unavailable",
          reason: "physical-validation-invalid",
        },
      },
    });
    const emptyId = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: { ...divider, id: " " },
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });
    expect(emptyId).toMatchObject({
      status: "invalid",
      reason: "The added wall must have a unique, non-empty ID.",
    });
  });

  it("reports incomplete physical validation without treating it as invalid geometry", () => {
    const result = analyzePhysicalModificationImpact(
      {
        geometry: geometry(),
        topology: topology(true),
        progression: progression(),
        minimumPassageWidthMeters: 1,
        modification: {
          kind: "wall",
          action: "add",
          wall: divider,
          affectedConnectionId: connectionId,
          modifiedTopology: topology(false),
        },
      },
      { maximumDecompositionCells: 0 },
    );

    expect(result).toMatchObject({
      status: "complete",
      baseline: {
        physicalValidation: { status: "incomplete" },
        verification: null,
        verificationUnavailableReason: "physical-validation-incomplete",
        metrics: {
          status: "unavailable",
          reason: "physical-validation-incomplete",
        },
      },
    });
  });

  it("rejects wall removals with no matching physical wall", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry([divider]),
      topology: topology(false),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "remove",
        wallId: "missing-wall",
        affectedConnectionId: connectionId,
        modifiedTopology: topology(true),
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason: "Wall removal requires exactly one matching physical wall.",
    });
    const blankId = analyzePhysicalModificationImpact({
      geometry: geometry([divider]),
      topology: topology(false),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "remove",
        wallId: " ",
        affectedConnectionId: connectionId,
        modifiedTopology: topology(true),
      },
    });
    expect(blankId).toMatchObject({
      status: "invalid",
      reason: "Wall removal requires exactly one matching physical wall.",
    });
  });

  it("rejects a wall candidate without a validated affected baseline connection", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: "missing-passage",
        modifiedTopology: topology(false),
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason:
        "The affected connection is not an open validated baseline passage.",
    });
  });

  it("rejects a wall candidate without an affected connection ID", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: divider,
        affectedConnectionId: " ",
        modifiedTopology: topology(false),
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason:
        "A wall modification requires an affected physical connection ID.",
    });
  });

  it("rejects a door when baseline topology has no validated physical connection", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(false),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "unvalidated-door",
        connectionId,
        type: "subgoal-dependent",
        dependencies: ["goal"],
      },
    });

    expect(result).toMatchObject({ status: "invalid" });
  });

  it("keeps unsupplied progression provenance distinct from full metrics", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: {
        progressionMode: "unordered",
        objectives: [],
        exitDependencies: [],
      },
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "candidate-door",
        connectionId,
        type: "permanently-inaccessible",
        dependencies: [],
      },
    });

    expect(result).toMatchObject({
      status: "complete",
      baseline: {
        verification: { status: "solvable" },
        metrics: {
          status: "unavailable",
          reason: "missing-full-progression-provenance",
        },
      },
    });
  });

  it("reports malformed progression as invalid instead of a metric fallback", () => {
    const invalidProgression = progression();
    invalidProgression.objectives[0].regionId = "missing-region";
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(),
      topology: topology(true),
      progression: invalidProgression,
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "add",
        portalId: "candidate-door",
        connectionId,
        type: "subgoal-dependent",
        dependencies: ["goal"],
      },
    });

    expect(result).toMatchObject({
      status: "complete",
      baseline: {
        verification: { status: "invalid-geometry" },
        metrics: { status: "unavailable", reason: "verification-invalid" },
      },
    });
  });

  it("reports incomplete route analysis and evidence without partial metrics", () => {
    const routeLimit = analyzePhysicalModificationImpact(
      {
        geometry: geometry(),
        topology: topology(true),
        progression: progression(),
        minimumPassageWidthMeters: 1,
        modification: {
          kind: "door",
          action: "add",
          portalId: "candidate-door",
          connectionId,
          type: "subgoal-dependent",
          dependencies: ["goal"],
        },
      },
      { maximumRouteAnalysisStates: 1 },
    );
    const evidenceLimit = analyzePhysicalModificationImpact(
      {
        geometry: geometry(),
        topology: topology(true),
        progression: progression(),
        minimumPassageWidthMeters: 1,
        modification: {
          kind: "door",
          action: "add",
          portalId: "candidate-door",
          connectionId,
          type: "subgoal-dependent",
          dependencies: ["goal"],
        },
      },
      { maximumEvidenceStates: 1 },
    );

    expect(routeLimit).toMatchObject({
      status: "complete",
      baseline: { routeTiming: { status: "incomplete" } },
    });
    expect(evidenceLimit).toMatchObject({
      status: "complete",
      baseline: {
        verification: { status: "solvable" },
        metrics: {
          status: "unavailable",
          reason: "difficulty-evidence-incomplete",
        },
      },
    });
  });

  it("reports metric-search exhaustion without publishing a partial snapshot", () => {
    const result = analyzePhysicalModificationImpact(
      {
        geometry: geometry(),
        topology: topology(true),
        progression: progression(),
        minimumPassageWidthMeters: 1,
        modification: {
          kind: "door",
          action: "add",
          portalId: "candidate-door",
          connectionId,
          type: "subgoal-dependent",
          dependencies: ["goal"],
        },
      },
      { maximumMetricSearchStates: 1 },
    );

    expect(result).toMatchObject({
      status: "complete",
      baseline: {
        metrics: {
          status: "unavailable",
          reason: "difficulty-analysis-incomplete",
        },
      },
    });
  });

  it("covers circular walls and chamber cloning without mutating source geometry", () => {
    const geometryWithExtraEntities = geometry([curvedWall]);
    geometryWithExtraEntities.chambers.push({
      id: "cloned-chamber",
      kind: "irregular",
      areaMetersSquared: 1,
      points: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
      ],
    });
    const originalGeometry = structuredClone(geometryWithExtraEntities);
    const result = analyzePhysicalModificationImpact({
      geometry: geometryWithExtraEntities,
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "add",
        wall: { ...curvedWall, id: "another-curved-wall" },
        affectedConnectionId: connectionId,
        modifiedTopology: topology(false),
      },
    });

    expect(result).toMatchObject({
      status: "complete",
      baseline: { physicalValidation: { status: "invalid" } },
      modified: { physicalValidation: { status: "invalid" } },
    });
    expect(geometryWithExtraEntities).toEqual(originalGeometry);
    expect(geometryWithExtraEntities.chambers[0].points).toHaveLength(3);
    if (result.status === "complete") {
      expect(result.modifiedGeometry.walls).toEqual([
        ...originalGeometry.walls,
        { ...curvedWall, id: "another-curved-wall" },
      ]);
    }
  });

  it("rejects an existing portal variant that relaxes its dependency gate", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(
        [],
        [
          {
            id: "existing-door",
            kind: "portal",
            type: "subgoal-dependent",
            position: { x: 10, y: 5 },
            widthMeters: 1,
            connectedRegionIds: ["node-0-0", "node-0-1"],
            dependencies: ["goal"],
          },
        ],
      ),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "existing-door",
        type: "subgoal-dependent",
        dependencies: [],
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason: "Portal modification would make progression non-monotone.",
    });
  });

  it("modifies an existing portal without changing its physical passage", () => {
    const baselineGeometry = geometry(
      [],
      [
        {
          id: "existing-door",
          kind: "portal",
          type: "ordinary",
          position: { x: 10, y: 5 },
          widthMeters: 1,
          connectedRegionIds: ["node-0-0", "node-0-1"],
          dependencies: [],
        },
      ],
    );
    const originalGeometry = structuredClone(baselineGeometry);
    const result = analyzePhysicalModificationImpact({
      geometry: baselineGeometry,
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "existing-door",
        type: "subgoal-dependent",
        dependencies: ["goal"],
      },
    });

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.baseline.physicalValidation.status).toBe("valid");
    expect(result.modified.physicalValidation.status).toBe("valid");
    expect(result.baseline.verification?.status).toBe("solvable");
    expect(result.modified.verification?.status).toBe("solvable");
    expect(result.modifiedGeometry.portals[0]).toMatchObject({
      type: "subgoal-dependent",
      dependencies: ["goal"],
    });
    expect(baselineGeometry).toEqual(originalGeometry);
  });

  it("only strengthens an existing portal gate and permits inaccessible variants", () => {
    const progressionWithBonus = progression();
    progressionWithBonus.objectives.push({
      id: "bonus",
      required: false,
      dependencies: [],
      regionId: "node-0-0",
      anchorId: "bonus-anchor",
    });
    progressionWithBonus.provenance.anchorMappings.push({
      anchorId: "bonus-anchor",
      kind: "objective-location",
      regionId: "node-0-0",
      position: { x: 5, y: 5 },
    });
    const strengthened = analyzePhysicalModificationImpact({
      geometry: geometry(
        [],
        [
          {
            id: "existing-door",
            kind: "portal",
            type: "subgoal-dependent",
            position: { x: 10, y: 5 },
            widthMeters: 1,
            connectedRegionIds: ["node-0-0", "node-0-1"],
            dependencies: ["goal"],
          },
        ],
      ),
      topology: topology(true),
      progression: progressionWithBonus,
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "existing-door",
        type: "subgoal-dependent",
        dependencies: ["goal", "bonus"],
      },
    });
    const inaccessible = analyzePhysicalModificationImpact({
      geometry: geometry(
        [],
        [
          {
            id: "existing-door",
            kind: "portal",
            type: "ordinary",
            position: { x: 10, y: 5 },
            widthMeters: 1,
            connectedRegionIds: ["node-0-0", "node-0-1"],
            dependencies: [],
          },
        ],
      ),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "existing-door",
        type: "permanently-inaccessible",
        dependencies: [],
      },
    });

    expect(strengthened).toMatchObject({
      status: "complete",
      modified: {
        verification: { status: "solvable" },
        metrics: { status: "available" },
      },
    });
    expect(inaccessible).toMatchObject({
      status: "complete",
      modified: {
        verification: { status: "unsolvable" },
        metrics: { status: "unavailable", reason: "verification-not-solvable" },
      },
    });
  });

  it("rejects variants that reopen a permanently inaccessible portal", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry(
        [],
        [
          {
            id: "existing-door",
            kind: "portal",
            type: "permanently-inaccessible",
            position: { x: 10, y: 5 },
            widthMeters: 1,
            connectedRegionIds: ["node-0-0", "node-0-1"],
            dependencies: [],
          },
        ],
      ),
      topology: topology(true),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "door",
        action: "modify",
        portalId: "existing-door",
        type: "subgoal-dependent",
        dependencies: ["goal"],
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason: "Portal modification would make progression non-monotone.",
    });
  });

  it("reconstructs the open passage when removing a physical wall", () => {
    const baselineGeometry = geometry([divider]);
    const originalGeometry = structuredClone(baselineGeometry);
    const result = analyzePhysicalModificationImpact({
      geometry: baselineGeometry,
      topology: topology(false),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "remove",
        wallId: divider.id,
        affectedConnectionId: connectionId,
        modifiedTopology: topology(true),
      },
    });

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.baseline.physicalValidation.status).toBe("valid");
    expect(result.modified.physicalValidation.status).toBe("valid");
    expect(result.baseline.verification?.status).toBe("unsolvable");
    expect(result.modified.verification?.status).toBe("solvable");
    expect(result.modifiedGeometry.walls).toEqual(
      baselineGeometry.walls.filter((wall) => wall.id !== divider.id),
    );
    expect(baselineGeometry).toEqual(originalGeometry);
  });

  it("rejects a wall removal when the named physical connection did not change", () => {
    const result = analyzePhysicalModificationImpact({
      geometry: geometry([divider]),
      topology: topology(false),
      progression: progression(),
      minimumPassageWidthMeters: 1,
      modification: {
        kind: "wall",
        action: "remove",
        wallId: divider.id,
        affectedConnectionId: "wrong-connection-id",
        modifiedTopology: topology(true),
      },
    });

    expect(result).toMatchObject({
      status: "invalid",
      reason: "Wall modification did not change its affected physical passage.",
    });
  });

  it("preserves explicit incomplete outcomes when verification is cancelled", () => {
    const result = analyzePhysicalModificationImpact(
      {
        geometry: geometry(),
        topology: topology(true),
        progression: progression(),
        minimumPassageWidthMeters: 1,
        modification: {
          kind: "door",
          action: "add",
          portalId: "candidate-door",
          connectionId,
          type: "subgoal-dependent",
          dependencies: ["goal"],
        },
      },
      { isCancelled: () => true },
    );

    expect(result).toMatchObject({
      status: "complete",
    });

    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.baseline.verification).toMatchObject({
      status: "verification-incomplete",
      reason: "cancelled",
    });
    expect(result.modified.verification).toMatchObject({
      status: "verification-incomplete",
      reason: "cancelled",
    });
    expect(result.baseline.metrics).toMatchObject({
      status: "unavailable",
      reason: "verification-incomplete",
    });
    expect(result.metricDeltas).toMatchObject({
      status: "unavailable",
      reason: "baseline-metrics-unavailable",
    });
  });
});
