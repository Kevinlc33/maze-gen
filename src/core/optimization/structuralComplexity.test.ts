import { describe, expect, it } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { encloseFixture } from "../geometry/enclosedFixture.test-utils";
import type { MazeGeometry } from "../geometry/models";
import { constructOrthogonalGeometry } from "../geometry/orthogonalConstruction";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";
import {
  analyzeStructuralComplexity,
  calculateStructuralComplexity,
  createStructuralComplexityCacheKey,
  StructuralComplexityCache,
} from "./structuralComplexity";

const topology: IntendedTopology = {
  mode: "maze",
  seed: "structural-reference",
  nodes: [0, 1].map((column) => ({
    id: `node-0-${column}`,
    row: 0,
    column,
    kind: "corridor",
    region: "branching",
  })),
  edges: [
    {
      id: "edge-node-0-0-node-0-1",
      from: "node-0-0",
      to: "node-0-1",
      kind: "corridor",
    },
  ],
};

const geometry: MazeGeometry = encloseFixture({
  schemaVersion: "2",
  levelId: "structural-reference",
  boundsWidthMeters: 20,
  boundsDepthMeters: 10,
  walls: [],
  solidRegions: [],
  chambers: [],
  portals: [],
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

describe("structural complexity", () => {
  it("calculates independent reference-graph metrics, including parallel edges and self-loops", () => {
    const branch = calculateStructuralComplexity({
      vertexIds: ["entrance", "junction", "exit", "leaf"],
      entranceVertexId: "entrance",
      exitVertexId: "exit",
      edges: [
        {
          id: "in",
          fromVertexId: "entrance",
          toVertexId: "junction",
          lengthMeters: 2,
        },
        {
          id: "out",
          fromVertexId: "junction",
          toVertexId: "exit",
          lengthMeters: 3,
        },
        {
          id: "leaf",
          fromVertexId: "junction",
          toVertexId: "leaf",
          lengthMeters: 1,
        },
      ],
    });
    expect(branch).toEqual({
      status: "complete",
      metrics: {
        junctionDensity: 0.25,
        branchingDegree: 3,
        deadEndDensity: 0.5,
        totalCorridorLengthMeters: 6,
        loopStructure: 0,
        alternativeRouteAvailability: 0,
        semanticVertexCount: 4,
        corridorGroupCount: 3,
      },
    });

    const loopsAndAlternatives = calculateStructuralComplexity({
      vertexIds: ["entrance", "junction", "exit", "leaf"],
      entranceVertexId: "entrance",
      exitVertexId: "exit",
      edges: [
        {
          id: "in-a",
          fromVertexId: "entrance",
          toVertexId: "junction",
          lengthMeters: 2,
        },
        {
          id: "in-b",
          fromVertexId: "entrance",
          toVertexId: "junction",
          lengthMeters: 1,
        },
        {
          id: "out",
          fromVertexId: "junction",
          toVertexId: "exit",
          lengthMeters: 3,
        },
        {
          id: "direct",
          fromVertexId: "entrance",
          toVertexId: "exit",
          lengthMeters: 6,
        },
        {
          id: "leaf",
          fromVertexId: "junction",
          toVertexId: "leaf",
          lengthMeters: 4,
        },
        {
          id: "self-loop",
          fromVertexId: "leaf",
          toVertexId: "leaf",
          lengthMeters: 5,
        },
      ],
    });
    expect(loopsAndAlternatives).toMatchObject({
      status: "complete",
      metrics: {
        junctionDensity: 0.75,
        branchingDegree: 10 / 3,
        deadEndDensity: 0,
        totalCorridorLengthMeters: 21,
        loopStructure: 3,
        alternativeRouteAvailability: 1,
        semanticVertexCount: 4,
        corridorGroupCount: 6,
      },
    });

    expect(
      calculateStructuralComplexity({
        vertexIds: ["entrance"],
        entranceVertexId: "entrance",
        exitVertexId: "entrance",
        edges: [
          {
            id: "loop",
            fromVertexId: "entrance",
            toVertexId: "entrance",
            lengthMeters: 1,
          },
        ],
      }),
    ).toMatchObject({
      status: "complete",
      metrics: {
        deadEndDensity: 0,
        loopStructure: 1,
        alternativeRouteAvailability: 0,
      },
    });
  });

  it("rejects malformed reference graphs and numeric overflow", () => {
    const valid = {
      vertexIds: ["entrance", "exit"],
      entranceVertexId: "entrance",
      exitVertexId: "exit",
      edges: [
        {
          id: "passage",
          fromVertexId: "entrance",
          toVertexId: "exit",
          lengthMeters: 1,
        },
      ],
    };
    const invalidGraphs = [
      { ...valid, vertexIds: [] },
      { ...valid, vertexIds: ["entrance", "entrance"] },
      { ...valid, entranceVertexId: "missing" },
      { ...valid, exitVertexId: "missing" },
      { ...valid, edges: [{ ...valid.edges[0], id: "" }] },
      { ...valid, edges: [{ ...valid.edges[0], fromVertexId: "missing" }] },
      { ...valid, edges: [{ ...valid.edges[0], toVertexId: "missing" }] },
      { ...valid, edges: [{ ...valid.edges[0], lengthMeters: Number.NaN }] },
      { ...valid, edges: [{ ...valid.edges[0], lengthMeters: -1 }] },
      { ...valid, edges: [valid.edges[0], valid.edges[0]] },
    ];
    for (const graph of invalidGraphs) {
      expect(calculateStructuralComplexity(graph)).toMatchObject({
        status: "invalid",
        reason: "invalid-structural-graph",
      });
    }
    expect(
      calculateStructuralComplexity({
        vertexIds: ["entrance", "junction", "exit"],
        entranceVertexId: "entrance",
        exitVertexId: "exit",
        edges: [
          {
            id: "a",
            fromVertexId: "entrance",
            toVertexId: "junction",
            lengthMeters: Number.MAX_VALUE,
          },
          {
            id: "b",
            fromVertexId: "junction",
            toVertexId: "exit",
            lengthMeters: Number.MAX_VALUE,
          },
        ],
      }),
    ).toMatchObject({ status: "invalid", reason: "numeric-overflow" });
  });

  it("derives measurements only from validated physical navigation and separates target inputs", () => {
    const validation = validatePhysicalCandidate(topology, geometry, 1);
    expect(validation.status).toBe("valid");
    if (validation.status !== "valid" || !validation.validatedNavigation)
      return;

    const result = analyzeStructuralComplexity(validation.validatedNavigation);
    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.metrics).toMatchObject({
      semanticVertexCount: 2,
      corridorGroupCount: 1,
      junctionDensity: 0,
      branchingDegree: 0,
      deadEndDensity: 0,
      loopStructure: 0,
      alternativeRouteAvailability: 0,
    });
    expect(result.metrics).not.toHaveProperty("targetTopologyNodes");
    expect(result.metrics).not.toHaveProperty("weightedDifficulty");
  });

  it("excludes permanently inaccessible physical passages from the structural graph", () => {
    const inaccessibleTopology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "labyrinth",
      seed: "inaccessible-structural-connector",
      entranceNodeId: "node-0-0",
      exitNodeId: "node-1-0",
    });
    const connectorPair = [
      ["node-0-0", "node-0-1"],
      ["node-0-0", "node-1-0"],
      ["node-0-1", "node-1-1"],
      ["node-1-0", "node-1-1"],
    ].find(
      (pair) =>
        !inaccessibleTopology.edges.some(
          (edge) =>
            [edge.from, edge.to].sort().join("|") ===
            [...pair].sort().join("|"),
        ),
    );
    if (!connectorPair) {
      throw new Error("Expected an unused adjacent topology interface.");
    }
    const construction = constructOrthogonalGeometry(
      inaccessibleTopology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 40,
        depthMeters: 40,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        targetTopologyNodes: 4,
      },
      {
        portals: [
          {
            id: "closed-passage",
            type: "permanently-inaccessible",
            dependencies: [],
            fromRegionId: connectorPair[0],
            toRegionId: connectorPair[1],
          },
        ],
      },
    );
    if (!construction.geometry) {
      throw new Error("Expected a constructed counterfactual connector.");
    }
    const validation = validatePhysicalCandidate(
      inaccessibleTopology,
      construction.geometry,
      1,
    );
    expect(validation.status).toBe("valid");
    if (validation.status !== "valid" || !validation.validatedNavigation)
      return;

    const result = analyzeStructuralComplexity(validation.validatedNavigation);

    expect(result).toMatchObject({
      status: "complete",
      metrics: {
        semanticVertexCount: 3,
        loopStructure: 0,
        alternativeRouteAvailability: 0,
      },
    });
  });

  it("rejects unvalidated inputs and invalid semantic boundaries", () => {
    expect(analyzeStructuralComplexity({ physicallyValid: true })).toEqual({
      status: "invalid",
      reason: "unvalidated-navigation",
    });
    const validation = validatePhysicalCandidate(topology, geometry, 1);
    if (validation.status !== "valid" || !validation.validatedNavigation)
      return;
    expect(
      analyzeStructuralComplexity(validation.validatedNavigation, [
        "missing-region",
      ]),
    ).toEqual({
      status: "invalid",
      reason: "invalid-semantic-boundaries",
    });
    expect(createStructuralComplexityCacheKey({})).toBeNull();
    expect(
      createStructuralComplexityCacheKey(validation.validatedNavigation, [
        validation.validatedNavigation.regions[0],
        validation.validatedNavigation.regions[0],
      ]),
    ).toBeNull();
  });

  it("keys cached metrics by validated navigation and semantic boundaries", () => {
    const validation = validatePhysicalCandidate(topology, geometry, 1);
    expect(validation.status).toBe("valid");
    if (validation.status !== "valid" || !validation.validatedNavigation)
      return;
    const navigation = validation.validatedNavigation;
    const firstBoundary = navigation.regions[0];
    const secondBoundary = navigation.regions[1];
    expect(firstBoundary).toBeDefined();
    expect(secondBoundary).toBeDefined();
    const firstKey = createStructuralComplexityCacheKey(
      navigation,
      firstBoundary ? [firstBoundary] : [],
    );
    const changedBoundaryKey = createStructuralComplexityCacheKey(
      navigation,
      secondBoundary ? [secondBoundary] : [],
    );
    expect(firstKey).not.toBeNull();
    expect(changedBoundaryKey).not.toBeNull();
    if (!firstKey || !changedBoundaryKey) return;

    const result = analyzeStructuralComplexity(
      navigation,
      firstBoundary ? [firstBoundary] : [],
    );
    const cache = new StructuralComplexityCache(1);
    cache.set(firstKey, result);
    expect(cache.get(firstKey)).toEqual(
      result.status === "complete" ? result.metrics : undefined,
    );
    expect(changedBoundaryKey.fingerprint).not.toBe(firstKey.fingerprint);
    expect(cache.get(changedBoundaryKey)).toBeUndefined();
  });

  it("bounds cache growth and never caches incomplete analysis", () => {
    const cache = new StructuralComplexityCache(1);
    const first = { fingerprint: "first", algorithmVersion: "v1" };
    const second = { fingerprint: "second", algorithmVersion: "v1" };
    const complete = calculateStructuralComplexity({
      vertexIds: ["entrance", "exit"],
      entranceVertexId: "entrance",
      exitVertexId: "exit",
      edges: [
        {
          id: "passage",
          fromVertexId: "entrance",
          toVertexId: "exit",
          lengthMeters: 1,
        },
      ],
    });
    cache.set(first, {
      status: "incomplete",
      reason: "route-metrics-incomplete",
    });
    expect(cache.get(first)).toBeUndefined();
    cache.set(first, complete);
    cache.set(second, complete);
    expect(cache.get(first)).toBeUndefined();
    expect(cache.get(second)).toEqual(
      complete.status === "complete" ? complete.metrics : undefined,
    );
    const oldVersionKey = {
      ...second,
      algorithmVersion: "structural-complexity-v0",
    };
    const oldVersionCache = new StructuralComplexityCache();
    oldVersionCache.set(oldVersionKey, complete);
    expect(oldVersionCache.get(second)).toBeUndefined();
    expect(oldVersionCache.get(oldVersionKey)).toEqual(
      complete.status === "complete" ? complete.metrics : undefined,
    );
    expect(() => new StructuralComplexityCache(0)).toThrow(RangeError);
  });
});
