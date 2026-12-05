import { describe, expect, it } from "vitest";
import { DEFAULT_CHAMBERS, DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { buildLegalCompletionRouteWitness } from "../verification/verifiedCompletionRoute";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";
import { verifySolvability } from "../verification/finiteStateVerifier";
import { constructAllocatedGeometry } from "./allocatedConstruction";
import {
  assessIncrementAlignedChamberArea,
  allocatePhysicalGrid,
  enumeratePhysicalGridAllocations,
  type PhysicalAllocation,
} from "./physicalAllocation";
import type { MazeGeometry } from "./models";
import { GEOMETRY_EPSILON_METERS } from "./precision";

function segmentCrossesOpenRectangle(
  start: { x: number; y: number },
  end: { x: number; y: number },
  rectangle: { minX: number; maxX: number; minY: number; maxY: number },
): boolean {
  const interval = (
    origin: number,
    delta: number,
    minimum: number,
    maximum: number,
  ): [number, number] | null => {
    if (delta === 0)
      return origin > minimum && origin < maximum ? [0, 1] : null;
    const first = (minimum - origin) / delta;
    const second = (maximum - origin) / delta;
    return [Math.min(first, second), Math.max(first, second)];
  };
  const x = interval(start.x, end.x - start.x, rectangle.minX, rectangle.maxX);
  const y = interval(start.y, end.y - start.y, rectangle.minY, rectangle.maxY);
  if (!x || !y) return false;
  return Math.min(1, x[1], y[1]) - Math.max(0, x[0], y[0]) > Number.EPSILON;
}

function segmentCrossesOpening(
  start: { x: number; y: number },
  end: { x: number; y: number },
  witness: {
    axis: "horizontal" | "vertical";
    coordinate: number;
    start: number;
    end: number;
  },
): boolean {
  const vertical = witness.axis === "vertical";
  const startPerpendicular = vertical ? start.x : start.y;
  const endPerpendicular = vertical ? end.x : end.y;
  const startAlong = vertical ? start.y : start.x;
  const endAlong = vertical ? end.y : end.x;
  const denominator = endPerpendicular - startPerpendicular;
  if (Math.abs(denominator) <= GEOMETRY_EPSILON_METERS) {
    return (
      Math.abs(startPerpendicular - witness.coordinate) <=
        GEOMETRY_EPSILON_METERS &&
      Math.max(Math.min(startAlong, endAlong), witness.start) <
        Math.min(Math.max(startAlong, endAlong), witness.end) -
          GEOMETRY_EPSILON_METERS
    );
  }
  const parameter = (witness.coordinate - startPerpendicular) / denominator;
  if (
    parameter < -GEOMETRY_EPSILON_METERS ||
    parameter > 1 + GEOMETRY_EPSILON_METERS
  )
    return false;
  const along = startAlong + parameter * (endAlong - startAlong);
  return (
    along >= witness.start - GEOMETRY_EPSILON_METERS &&
    along <= witness.end + GEOMETRY_EPSILON_METERS
  );
}

function wallContains(
  geometry: MazeGeometry,
  point: { x: number; y: number },
): boolean {
  return geometry.walls.some(
    (wall) =>
      wall.kind === "straight" &&
      point.x > Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2 &&
      point.x < Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2 &&
      point.y > Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2 &&
      point.y < Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2,
  );
}

function topologyForAllocation(
  topology: IntendedTopology,
  allocation: PhysicalAllocation,
  loopChance?: number,
): IntendedTopology {
  return generateIntendedTopology({
    rows: allocation.rows,
    columns: allocation.columns,
    mode: topology.mode,
    seed: topology.seed,
    ...(loopChance === undefined ? {} : { loopChance }),
    gridNodeIds: allocation.gridNodeIds,
    chamberNodeIds: allocation.chambers.map(({ nodeId }) => nodeId),
    nodeCentersById: allocation.nodeCentersById,
    nodeBoundsById: allocation.nodeBoundsById,
    corridorWidthMeters: allocation.corridorWidthMeters,
    entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
    exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
  });
}

function expectWallCoverage(
  geometry: MazeGeometry,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
) {
  const xs = [minX, maxX];
  const ys = [minY, maxY];
  for (const wall of geometry.walls) {
    if (wall.kind !== "straight") throw new Error("Expected straight walls");
    const half = wall.thicknessMeters / 2;
    for (const x of [
      Math.min(wall.start.x, wall.end.x) - half,
      Math.max(wall.start.x, wall.end.x) + half,
    ]) {
      if (x > minX && x < maxX) xs.push(x);
    }
    for (const y of [
      Math.min(wall.start.y, wall.end.y) - half,
      Math.max(wall.start.y, wall.end.y) + half,
    ]) {
      if (y > minY && y < maxY) ys.push(y);
    }
  }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i += 1) {
    for (let j = 1; j < ys.length; j += 1) {
      if (xs[i] - xs[i - 1] > 1e-7 && ys[j] - ys[j - 1] > 1e-7) {
        expect(
          wallContains(geometry, {
            x: (xs[i] + xs[i - 1]) / 2,
            y: (ys[j] + ys[j - 1]) / 2,
          }),
        ).toBe(true);
      }
    }
  }
}

describe("physical grid allocation", () => {
  it("distinguishes feasible, infeasible, and bounded chamber dimension searches", () => {
    expect(assessIncrementAlignedChamberArea(16, 1, 0.5)).toBe("feasible");
    expect(assessIncrementAlignedChamberArea(24.1, 1, 0.5)).toBe("infeasible");
    expect(
      assessIncrementAlignedChamberArea(1_000_000_000_000.125, 1, 0.5),
    ).toBe("resource-limit");
  });

  it("fills all four physical corner squares around an isolated interior corridor", () => {
    const topology = {
      ...generateIntendedTopology({
        rows: 3,
        columns: 3,
        mode: "maze",
        seed: "physical-corners",
      }),
      edges: [],
    };
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const geometry = constructAllocatedGeometry(
      topology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    ).geometry;
    if (!geometry) throw new Error("Expected physical construction");
    const x = allocation.columnCenters[1];
    const y = allocation.rowCenters[1];
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const cornerX =
          x +
          (dx *
            (allocation.verticalCorridorWidthMeters +
              allocation.wallThicknessMeters)) /
            2;
        const cornerY =
          y +
          (dy *
            (allocation.horizontalCorridorWidthMeters +
              allocation.wallThicknessMeters)) /
            2;
        const half = allocation.wallThicknessMeters / 2;
        expectWallCoverage(
          geometry,
          cornerX - half,
          cornerX + half,
          cornerY - half,
          cornerY + half,
        );
      }
    }
    expect(wallContains(geometry, { x, y })).toBe(false);
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe(
      "valid",
    );
  });

  it("removes a single allocated divider without leaving a coincident wall behind", () => {
    const topology = {
      ...generateIntendedTopology({
        rows: 1,
        columns: 2,
        mode: "maze",
        seed: "independent-divider",
      }),
      edges: [],
    };
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const geometry = constructAllocatedGeometry(
      topology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    ).geometry;
    if (!geometry) throw new Error("Expected physical construction");
    const x = allocation.columnBoundaries[1];
    const y = allocation.rowCenters[0];
    const dividers = geometry.walls.filter(
      (wall) =>
        wall.kind === "straight" &&
        Math.abs(wall.start.x - x) < 1e-7 &&
        Math.abs(wall.end.x - x) < 1e-7,
    );
    expect(dividers).toHaveLength(1);
    const divider = dividers[0];
    if (!divider || divider.kind !== "straight")
      throw new Error("Expected one straight divider");
    expect(divider.start.y).toBeLessThan(y);
    expect(divider.end.y).toBeGreaterThan(y);
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe(
      "valid",
    );
    const modified = {
      ...geometry,
      walls: geometry.walls.filter((wall) => wall.id !== dividers[0].id),
    };
    const connected = {
      ...topology,
      edges: [
        {
          id: "opened-divider",
          from: "node-0-0",
          to: "node-0-1",
          kind: "corridor" as const,
        },
      ],
    };
    const physical = validatePhysicalCandidate(connected, modified, 1);
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
    expect(physical.navigation.connections).toHaveLength(1);
  });

  it("joins a perimeter opening near a corner without an undersized wall segment", () => {
    const config = { ...DEFAULT_MAZE_CONFIG, uniformCorridorWidthMeters: 3 };
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 1,
      mode: "maze",
      seed: "near-corner-opening",
    });
    const nearCornerConfig = { ...config, widthMeters: 5, depthMeters: 9 };
    const allocation = allocatePhysicalGrid(topology, nearCornerConfig, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const construction = constructAllocatedGeometry(
      topology,
      nearCornerConfig,
      allocation,
      [],
    );
    const geometry = construction.geometry;
    if (!geometry) throw new Error(JSON.stringify(construction.issues));
    expectWallCoverage(geometry, 0, 1, 0, 1);
    expect(wallContains(geometry, geometry.entrance.position)).toBe(false);
    expect(wallContains(geometry, geometry.exit.position)).toBe(false);
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe(
      "valid",
    );
  });

  it("covers the rectangular perimeter with physical wall footprints except at the two openings", () => {
    const topology = generateIntendedTopology({
      rows: 9,
      columns: 9,
      mode: "maze",
      seed: "rectangular-perimeter",
    });
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: "node-2-2", config: DEFAULT_CHAMBERS[0] },
      { nodeId: "node-6-6", config: DEFAULT_CHAMBERS[2] },
    ]);
    if (!allocation) throw new Error("Expected physical allocation");
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const geometry = constructAllocatedGeometry(
      allocatedTopology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    ).geometry;
    if (!geometry) throw new Error("Expected physical construction");
    const intervalsAt = (axis: "x" | "y", coordinate: number) => {
      const intervals: Array<[number, number]> = [];
      for (const wall of geometry.walls) {
        if (wall.kind !== "straight")
          throw new Error("Expected straight walls");
        const half = wall.thicknessMeters / 2;
        const minX = Math.min(wall.start.x, wall.end.x) - half;
        const maxX = Math.max(wall.start.x, wall.end.x) + half;
        const minY = Math.min(wall.start.y, wall.end.y) - half;
        const maxY = Math.max(wall.start.y, wall.end.y) + half;
        if (
          axis === "x"
            ? minX < coordinate && coordinate < maxX
            : minY < coordinate && coordinate < maxY
        ) {
          intervals.push(axis === "x" ? [minY, maxY] : [minX, maxX]);
        }
      }
      intervals.sort((a, b) => a[0] - b[0]);
      const union: Array<[number, number]> = [];
      for (const [start, end] of intervals) {
        const previous = union[union.length - 1];
        if (previous && start <= previous[1] + 1e-7)
          previous[1] = Math.max(previous[1], end);
        else union.push([start, end]);
      }
      return union;
    };
    const half = allocation.wallThicknessMeters / 2;
    const openingHalf = allocation.verticalCorridorWidthMeters / 2;
    for (const endpoint of [geometry.entrance, geometry.exit]) {
      const expected = [
        [0, endpoint.position.x - openingHalf],
        [endpoint.position.x + openingHalf, allocation.widthMeters],
      ];
      const coordinate =
        endpoint.wall === "north" ? half : allocation.depthMeters - half;
      expect(intervalsAt("y", coordinate)).toEqual(expected);
    }
    expect(intervalsAt("x", half)).toEqual([[0, allocation.depthMeters]]);
    expect(intervalsAt("x", allocation.widthMeters - half)).toEqual([
      [0, allocation.depthMeters],
    ]);
    expect(
      validatePhysicalCandidate(allocatedTopology, geometry, 1).status,
    ).toBe("valid");
  });

  it.each([
    { minimumPassageWidthMeters: Number.NaN, uniformCorridorWidthMeters: 1 },
    { minimumPassageWidthMeters: 0, uniformCorridorWidthMeters: 1 },
    { widthMeters: Number.NaN },
    { depthMeters: Number.POSITIVE_INFINITY },
    { widthMeters: 0 },
    { depthMeters: 0 },
  ])("rejects invalid physical dimensions: %o", (changes) => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "invalid-dimensions",
    });
    expect(
      allocatePhysicalGrid(
        topology,
        { ...DEFAULT_MAZE_CONFIG, ...changes },
        [],
      ),
    ).toBeNull();
  });

  it("reports an incomplete chamber search when increment enumeration exceeds safe integers", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "unsafe-increment",
    });
    const search = enumeratePhysicalGridAllocations(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        constructionIncrementMeters: 1e-20,
      },
      [{ nodeId: "node-0-0", config: DEFAULT_CHAMBERS[0] }],
    );
    expect(search.next()).toEqual({
      done: true,
      value: { complete: false, budgetExceeded: false },
    });
  });

  it("rejects invalid topology, construction increments, and chamber areas", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "invalid-allocation",
    });
    expect(
      allocatePhysicalGrid({ ...topology, nodes: [] }, DEFAULT_MAZE_CONFIG, []),
    ).toBeNull();
    for (const constructionIncrementMeters of [0, Number.NaN]) {
      expect(
        allocatePhysicalGrid(
          topology,
          { ...DEFAULT_MAZE_CONFIG, constructionIncrementMeters },
          [],
        ),
      ).toBeNull();
    }
    for (const areaMetersSquared of [0, Number.NaN]) {
      const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared };
      expect(
        allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
          { nodeId: "node-0-0", config: chamber },
        ]),
      ).toBeNull();
    }
    const tooSmall = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 1 };
    expect(
      allocatePhysicalGrid(
        topology,
        {
          ...DEFAULT_MAZE_CONFIG,
          minimumPassageWidthMeters: 2,
          constructionIncrementMeters: null,
        },
        [{ nodeId: "node-0-0", config: tooSmall }],
      ),
    ).toBeNull();
  });

  it("rejects inconsistent topology and portal assignments before constructing geometry", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "invalid-construction",
    });
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const outside = {
      ...allocation,
      widthMeters: DEFAULT_MAZE_CONFIG.widthMeters + 1,
    };
    expect(
      constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, outside, [])
        .issues[0]?.code,
    ).toBe("invalid-topology");
    expect(
      constructAllocatedGeometry(
        { ...topology, nodes: topology.nodes.slice(1) },
        DEFAULT_MAZE_CONFIG,
        allocation,
        [],
      ).issues[0]?.code,
    ).toBe("invalid-topology");
    const nodes = topology.nodes.map((node, index) =>
      index === 0 ? { ...node, row: 1 } : node,
    );
    expect(
      constructAllocatedGeometry(
        { ...topology, nodes },
        DEFAULT_MAZE_CONFIG,
        allocation,
        [],
      ).issues[0]?.code,
    ).toBe("invalid-topology");
    const edge = topology.edges[0];
    expect(
      constructAllocatedGeometry(
        { ...topology, edges: [...topology.edges, edge] },
        DEFAULT_MAZE_CONFIG,
        allocation,
        [],
      ).issues[0]?.code,
    ).toBe("invalid-topology");
    expect(
      constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [
        {
          id: "invalid",
          topologyEdgeId: "missing",
          type: "ordinary",
          dependencies: [],
        },
      ]).issues[0]?.code,
    ).toBe("invalid-portal");
  });

  it("reports the construction decomposition limit without attempting the oversized grid", () => {
    const side = 251;
    const topology = {
      mode: "maze" as const,
      seed: "decomposition-limit",
      nodes: Array.from({ length: side * side }, (_, index) => {
        const row = Math.floor(index / side);
        const column = index % side;
        return {
          id: `node-${row}-${column}`,
          row,
          column,
          kind: "corridor" as const,
          region: "branching" as const,
        };
      }),
      edges: [],
    };
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 1000,
      depthMeters: 1000,
    };
    const allocation = allocatePhysicalGrid(topology, config, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const result = constructAllocatedGeometry(topology, config, allocation, []);
    expect(result.geometry).toBeNull();
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: "invalid-grid",
        message: expect.stringContaining("decomposition limit"),
      }),
    ]);
  });

  it("does not propose an exact-aspect chamber narrower than the corridor", () => {
    const topology = generateIntendedTopology({
      rows: 5,
      columns: 5,
      mode: "maze",
      seed: "narrow-aspect",
    });
    const search = enumeratePhysicalGridAllocations(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 11,
        depthMeters: 1000,
        constructionIncrementMeters: null,
      },
      [{ nodeId: "node-2-2", config: DEFAULT_CHAMBERS[0] }],
    );
    const first = search.next();
    expect(first.done).toBe(false);
    if (first.done) throw new Error("Expected square chamber allocation");
    const room = first.value.chambers[0];
    expect(room.maxX - room.minX).toBe(4);
    expect(room.maxY - room.minY).toBe(4);
    expect(search.next()).toEqual({
      done: true,
      value: { complete: false, budgetExceeded: false },
    });
  });

  it("places a portal on a vertical allocated passage", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "vertical-portal",
    });
    const edge = topology.edges.find(({ from, to }) => {
      const first = topology.nodes.find((node) => node.id === from);
      const second = topology.nodes.find((node) => node.id === to);
      return first && second && first.row !== second.row;
    });
    if (!edge) throw new Error("Expected vertical topology passage");
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const result = constructAllocatedGeometry(
      topology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [
        {
          id: "vertical-door",
          topologyEdgeId: edge.id,
          type: "ordinary",
          dependencies: [],
        },
      ],
    );
    if (!result.geometry) throw new Error("Expected constructed geometry");
    const from = topology.nodes.find((node) => node.id === edge.from);
    const to = topology.nodes.find((node) => node.id === edge.to);
    if (!from || !to) throw new Error("Expected portal endpoint nodes");
    expect(result.geometry.portals[0].position).toEqual({
      x: allocation.columnCenters[from.column],
      y: allocation.rowBoundaries[Math.max(from.row, to.row)],
    });
    expect(validatePhysicalCandidate(topology, result.geometry, 1).status).toBe(
      "valid",
    );
  });

  it.each(["maze", "labyrinth", "hybrid"] as const)(
    "constructs and independently validates deterministic %s corridor geometry",
    (mode) => {
      for (const seed of ["corridor-a", "corridor-b", "corridor-c"]) {
        const topology = generateIntendedTopology({
          rows: 4,
          columns: 4,
          mode,
          seed,
        });
        const allocation = allocatePhysicalGrid(
          topology,
          DEFAULT_MAZE_CONFIG,
          [],
        );
        if (!allocation) throw new Error("Expected physical allocation");
        const first = constructAllocatedGeometry(
          topology,
          DEFAULT_MAZE_CONFIG,
          allocation,
          [],
        );
        const second = constructAllocatedGeometry(
          topology,
          DEFAULT_MAZE_CONFIG,
          allocation,
          [],
        );
        expect(first).toEqual(second);
        if (!first.geometry) throw new Error("Expected physical construction");
        const physical = validatePhysicalCandidate(topology, first.geometry, 1);
        expect(
          physical.status,
          JSON.stringify({
            mode,
            seed,
            issues: physical.navigation.issues,
            mismatches: physical.connectivityMismatches,
          }),
        ).toBe("valid");
      }
    },
  );

  it("constructs a nine-node corridor grid inside unused design space", () => {
    const topology = generateIntendedTopology({
      rows: 3,
      columns: 3,
      mode: "maze",
      seed: "compact",
    });
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 10, depthMeters: 10 };
    const allocation = allocatePhysicalGrid(topology, config, []);
    expect(allocation).not.toBeNull();
    if (!allocation) throw new Error("Expected compact allocation.");
    expect([allocation.widthMeters, allocation.depthMeters]).toEqual([10, 8.5]);
    const construction = constructAllocatedGeometry(
      topology,
      config,
      allocation,
      [],
    );
    expect(construction.issues).toEqual([]);
    if (!construction.geometry)
      throw new Error("Expected physical construction.");
    const physical = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    expect(
      physical.status,
      JSON.stringify({
        issues: physical.navigation.issues,
        mismatches: physical.connectivityMismatches,
      }),
    ).toBe("valid");
  });

  it("reserves the complete default chamber areas without adding subdivision nodes", () => {
    const topology = generateIntendedTopology({
      rows: 10,
      columns: 10,
      mode: "maze",
      seed: "default-allocation",
    });
    const assignments = [
      { nodeId: "node-2-2", config: DEFAULT_CHAMBERS[0] },
      { nodeId: "node-7-7", config: DEFAULT_CHAMBERS[2] },
    ];
    const allocation = allocatePhysicalGrid(
      topology,
      DEFAULT_MAZE_CONFIG,
      assignments,
    );
    expect(allocation).not.toBeNull();
    if (!allocation) throw new Error("Expected default allocation.");
    expect(topology.nodes).toHaveLength(100);
    expect(
      allocation.chambers.map((room) => [
        (room.maxX - room.minX) * (room.maxY - room.minY),
        room.nodeId,
      ]),
    ).toEqual([
      [16, "node-2-2"],
      [36, "node-7-7"],
    ]);
    expect(allocation.widthMeters).toBeLessThanOrEqual(40);
    expect(allocation.depthMeters).toBeLessThanOrEqual(40);
    const allocatedTopology = topologyForAllocation(topology, allocation);
    expect(allocatedTopology.nodes).toHaveLength(allocation.activeNodeCount);
    expect(
      allocatedTopology.nodes.filter(({ kind }) => kind === "chamber"),
    ).toHaveLength(2);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    expect(construction.issues).toEqual([]);
    if (!construction.geometry)
      throw new Error("Expected physical construction.");
    for (const wall of construction.geometry.walls) {
      if (wall.kind !== "straight")
        throw new Error("Expected orthogonal walls");
      const half = wall.thicknessMeters / 2;
      const surfaces = [
        Math.min(wall.start.x, wall.end.x) - half,
        Math.max(wall.start.x, wall.end.x) + half,
        Math.min(wall.start.y, wall.end.y) - half,
        Math.max(wall.start.y, wall.end.y) + half,
      ];
      for (const surface of surfaces) {
        expect(surface / 0.5).toBeCloseTo(Math.round(surface / 0.5));
      }
      expect(surfaces[0]).toBeGreaterThanOrEqual(0);
      expect(surfaces[1]).toBeLessThanOrEqual(DEFAULT_MAZE_CONFIG.widthMeters);
      expect(surfaces[2]).toBeGreaterThanOrEqual(0);
      expect(surfaces[3]).toBeLessThanOrEqual(DEFAULT_MAZE_CONFIG.depthMeters);
    }
    const physical = validatePhysicalCandidate(
      allocatedTopology,
      construction.geometry,
      1,
    );
    expect(
      physical.status,
      JSON.stringify({
        issues: physical.navigation.issues,
        mismatches: physical.connectivityMismatches,
      }),
    ).toBe("valid");
  });

  it("keeps the perimeter entrance connected when an internal chamber is reserved", () => {
    const topology = generateIntendedTopology({
      rows: 7,
      columns: 7,
      mode: "maze",
      seed: "entrance-stub",
    });
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: "node-3-3", config: DEFAULT_CHAMBERS[2] },
    ]);
    if (!allocation) throw new Error("Expected physical allocation");
    const withoutChamber = allocatePhysicalGrid(
      topology,
      DEFAULT_MAZE_CONFIG,
      [],
    );
    if (!withoutChamber)
      throw new Error("Expected corridor-only physical allocation");
    expect(allocation.corridorWidthMeters).toBe(
      withoutChamber.corridorWidthMeters,
    );
    expect(allocation.rowCenters).toEqual(withoutChamber.rowCenters);
    expect(allocation.columnCenters).toEqual(withoutChamber.columnCenters);
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    expect(
      allocatedTopology.nodes.find(
        ({ id }) => id === construction.geometry?.entrance.connectedRegionId,
      )?.kind,
    ).toBe("corridor");
    const physical = validatePhysicalCandidate(
      allocatedTopology,
      construction.geometry,
      1,
    );
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
    if (!physical.validatedNavigation)
      throw new Error("Expected verified physical navigation");
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe(
      "solvable",
    );
  });

  it("keeps the perimeter exit connected when an internal chamber is reserved", () => {
    const topology = generateIntendedTopology({
      rows: 7,
      columns: 7,
      mode: "maze",
      seed: "exit-stub",
    });
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: "node-3-3", config: DEFAULT_CHAMBERS[2] },
    ]);
    if (!allocation) throw new Error("Expected physical allocation");
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    expect(
      allocatedTopology.nodes.find(
        ({ id }) => id === construction.geometry?.exit.connectedRegionId,
      )?.kind,
    ).toBe("corridor");
    const physical = validatePhysicalCandidate(
      allocatedTopology,
      construction.geometry,
      1,
    );
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
    if (!physical.validatedNavigation)
      throw new Error("Expected verified physical navigation");
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe(
      "solvable",
    );
  });

  it("constructs a chamber with four distinct, physically open corridor entrances", () => {
    const chamberConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 15,
      depthMeters: 15,
      uniformCorridorWidthMeters: 1.5,
    };
    const topology = {
      ...generateIntendedTopology({
        rows: 5,
        columns: 5,
        mode: "maze",
        seed: "four-room-entrances",
      }),
    };
    const allocation = allocatePhysicalGrid(topology, chamberConfig, [
      { nodeId: "node-2-2", config: DEFAULT_CHAMBERS[0] },
    ]);
    if (!allocation) throw new Error("Expected chamber allocation");
    const mappedTopology = topologyForAllocation(topology, allocation, 1);
    const room = allocation.chambers[0];
    const chamberTopology = {
      ...mappedTopology,
      edges: mappedTopology.edges.filter(
        (edge) => edge.from === room.nodeId || edge.to === room.nodeId,
      ),
    };
    const construction = constructAllocatedGeometry(
      chamberTopology,
      chamberConfig,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    const geometry = construction.geometry;
    const x = (room.minX + room.maxX) / 2;
    const y = (room.minY + room.maxY) / 2;
    for (const point of [
      { x: room.minX - 0.25, y },
      { x: room.maxX + 0.25, y },
      { x, y: room.minY - 0.25 },
      { x, y: room.maxY + 0.25 },
    ])
      expect(wallContains(geometry, point)).toBe(false);
    for (const point of [
      { x: room.minX - 0.25, y: y + 1 },
      { x: room.maxX + 0.25, y: y + 1 },
      { x: x + 1, y: room.minY - 0.25 },
      { x: x + 1, y: room.maxY + 0.25 },
    ])
      expect(wallContains(geometry, point)).toBe(true);
    const physical = validatePhysicalCandidate(
      chamberTopology,
      geometry,
      chamberConfig.minimumPassageWidthMeters,
    );
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
    expect(physical.navigation.connections).toHaveLength(4);
  });

  it("proves blocked hybrid adjacencies across space reserved by distant chambers", () => {
    const topology = generateIntendedTopology({
      rows: 9,
      columns: 9,
      mode: "hybrid",
      seed: DEFAULT_MAZE_CONFIG.seed,
    });
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: "node-2-2", config: DEFAULT_CHAMBERS[0] },
      { nodeId: "node-6-6", config: DEFAULT_CHAMBERS[2] },
    ]);
    if (!allocation) throw new Error("Expected physical allocation");
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    const physical = validatePhysicalCandidate(
      allocatedTopology,
      construction.geometry,
      1,
    );
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
    expect(physical.connectivityMismatches).toEqual([]);
    expect(
      physical.boundaryEvidence.some(
        (evidence) =>
          evidence.expectedTraversable === false &&
          evidence.physicallyTraversable === false,
      ),
    ).toBe(true);
  });

  it("uses the configured width throughout ordinary corridor interiors", () => {
    const config = { ...DEFAULT_MAZE_CONFIG, uniformCorridorWidthMeters: 2 };
    const topology = {
      ...generateIntendedTopology({
        rows: 2,
        columns: 2,
        mode: "maze",
        seed: "wide-corridor",
      }),
      edges: [
        {
          id: "horizontal",
          from: "node-0-0",
          to: "node-0-1",
          kind: "corridor" as const,
        },
      ],
    };
    const allocation = allocatePhysicalGrid(topology, config, []);
    if (!allocation) throw new Error("Expected wide-corridor allocation");
    expect(allocation.horizontalCorridorWidthMeters).toBe(2);
    expect(allocation.verticalCorridorWidthMeters).toBe(2);
    expect(allocation.corridorWidthRangeMeters).toEqual([2, 2]);
    const construction = constructAllocatedGeometry(
      topology,
      config,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected wide-corridor construction");
    const geometry = construction.geometry;
    const x = allocation.columnBoundaries[1];
    const y = allocation.rowCenters[0];
    expect(wallContains(geometry, { x, y: y - 0.99 })).toBe(false);
    expect(wallContains(geometry, { x, y: y + 0.99 })).toBe(false);
    expect(wallContains(geometry, { x, y: y - 1.01 })).toBe(true);
    expect(wallContains(geometry, { x, y: y + 1.01 })).toBe(true);
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe(
      "valid",
    );
  });

  it("caps nonuniform clear widths at wall surfaces but leaves uniform width exact", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "maximum-ordinary-width",
    });
    const cappedConfig = {
      ...DEFAULT_MAZE_CONFIG,
      uniformCorridorWidthMeters: null,
      maximumOrdinaryCorridorWidthMeters: 1.5,
    };
    const allocation = allocatePhysicalGrid(topology, cappedConfig, []);
    if (!allocation) throw new Error("Expected capped nonuniform allocation");
    expect(allocation.corridorWidthRangeMeters).toEqual([1.5, 1.5]);
    expect(allocation.horizontalCorridorWidthMeters).toBeLessThanOrEqual(1.5);
    expect(allocation.verticalCorridorWidthMeters).toBeLessThanOrEqual(1.5);

    const construction = constructAllocatedGeometry(
      topology,
      cappedConfig,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected capped physical geometry");
    const x = allocation.columnBoundaries[1];
    const y = allocation.rowCenters[0];
    expect(wallContains(construction.geometry, { x, y: y - 0.74 })).toBe(false);
    expect(wallContains(construction.geometry, { x, y: y + 0.74 })).toBe(false);
    expect(wallContains(construction.geometry, { x, y: y - 0.76 })).toBe(true);
    expect(wallContains(construction.geometry, { x, y: y + 0.76 })).toBe(true);

    const uniformConfig = {
      ...cappedConfig,
      uniformCorridorWidthMeters: 2,
    };
    const uniformAllocation = allocatePhysicalGrid(topology, uniformConfig, []);
    expect(uniformAllocation?.corridorWidthRangeMeters).toEqual([2, 2]);
  });

  it("keeps equal widths eligible when uniform-width mode is disabled", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 40,
      depthMeters: 40,
      uniformCorridorWidthMeters: null,
      constructionIncrementMeters: 0.5,
    };
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "nonuniform-axis-widths",
    });
    const horizontalEdge = topology.edges.find((edge) => {
      const from = topology.nodes.find((node) => node.id === edge.from);
      const to = topology.nodes.find((node) => node.id === edge.to);
      return from && to && from.row === to.row;
    });
    const verticalEdge = topology.edges.find((edge) => {
      const from = topology.nodes.find((node) => node.id === edge.from);
      const to = topology.nodes.find((node) => node.id === edge.to);
      return from && to && from.column === to.column;
    });
    if (!horizontalEdge || !verticalEdge)
      throw new Error("Expected passages on both axes");
    const allocation = allocatePhysicalGrid(topology, config, []);
    if (!allocation) throw new Error("Expected nonuniform allocation");
    expect(allocation.horizontalCorridorWidthMeters).toBe(
      allocation.verticalCorridorWidthMeters,
    );
    expect(allocation.corridorWidthRangeMeters).toEqual([2, 2]);
    for (const width of [
      allocation.horizontalCorridorWidthMeters,
      allocation.verticalCorridorWidthMeters,
    ]) {
      expect(width).toBeGreaterThanOrEqual(config.minimumPassageWidthMeters);
      expect(width / config.constructionIncrementMeters).toBeCloseTo(
        Math.round(width / config.constructionIncrementMeters),
      );
    }

    const assignments = [
      {
        id: "horizontal-width",
        topologyEdgeId: horizontalEdge.id,
        type: "ordinary" as const,
        dependencies: [],
      },
      {
        id: "vertical-width",
        topologyEdgeId: verticalEdge.id,
        type: "ordinary" as const,
        dependencies: [],
      },
    ];
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      config,
      allocation,
      assignments,
    );
    if (!construction.geometry)
      throw new Error("Expected nonuniform physical geometry");
    expect(
      construction.geometry.gridAllocation?.corridorWidthRangeMeters,
    ).toEqual(allocation.corridorWidthRangeMeters);
    expect(
      construction.geometry.portals.find(({ id }) => id === "horizontal-width")
        ?.widthMeters,
    ).toBe(allocation.horizontalCorridorWidthMeters);
    expect(
      construction.geometry.portals.find(({ id }) => id === "vertical-width")
        ?.widthMeters,
    ).toBe(allocation.verticalCorridorWidthMeters);
    const physical = validatePhysicalCandidate(
      allocatedTopology,
      construction.geometry,
      config.minimumPassageWidthMeters,
    );
    expect(
      physical.status,
      JSON.stringify({
        issues: physical.navigation.issues,
        mismatches: physical.connectivityMismatches,
      }),
    ).toBe("valid");
    const navigation = physical.validatedNavigation;
    if (!navigation) throw new Error("Expected validated navigation");
    const route = buildLegalCompletionRouteWitness(navigation, null);
    expect(route.status).toBe("complete");
    if (route.status !== "complete")
      throw new Error("Expected a legal completion route");

    const routeLocations = new Map(
      navigation.routeLocations.map((location) => [location.id, location]),
    );
    const connections = new Map(
      navigation.connections.map((connection) => [connection.id, connection]),
    );
    const samePoint = (
      left: { x: number; y: number },
      right: { x: number; y: number },
    ) =>
      Math.hypot(left.x - right.x, left.y - right.y) <= GEOMETRY_EPSILON_METERS;
    const hasLocationInRegion = (
      point: { x: number; y: number },
      regionId: string,
    ) =>
      navigation.routeLocations.some(
        (location) =>
          location.regionId === regionId && samePoint(location.position, point),
      );
    let currentRegionId = navigation.entranceRegionId;
    let passageCount = 0;
    const clearanceRadius = Math.max(
      0,
      config.minimumPassageWidthMeters / 2 - GEOMETRY_EPSILON_METERS,
    );
    const obstacles = [
      ...construction.geometry.walls.map((wall) => ({
        minX:
          Math.min(wall.start.x, wall.end.x) -
          wall.thicknessMeters / 2 -
          clearanceRadius,
        maxX:
          Math.max(wall.start.x, wall.end.x) +
          wall.thicknessMeters / 2 +
          clearanceRadius,
        minY:
          Math.min(wall.start.y, wall.end.y) -
          wall.thicknessMeters / 2 -
          clearanceRadius,
        maxY:
          Math.max(wall.start.y, wall.end.y) +
          wall.thicknessMeters / 2 +
          clearanceRadius,
      })),
      ...construction.geometry.solidRegions.map(({ bounds }) => ({
        minX: bounds.minX - clearanceRadius,
        maxX: bounds.maxX + clearanceRadius,
        minY: bounds.minY - clearanceRadius,
        maxY: bounds.maxY + clearanceRadius,
      })),
    ];
    for (const step of route.steps) {
      if (step.kind === "objective-action")
        throw new Error("Unexpected objective in navigation-only route");
      for (let index = 1; index < step.waypoints.length; index += 1) {
        for (const obstacle of obstacles) {
          expect(
            segmentCrossesOpenRectangle(
              step.waypoints[index - 1]!,
              step.waypoints[index]!,
              obstacle,
            ),
          ).toBe(false);
        }
      }
      if (step.kind === "travel") {
        expect(hasLocationInRegion(step.waypoints[0]!, currentRegionId)).toBe(
          true,
        );
        expect(
          hasLocationInRegion(
            step.waypoints[step.waypoints.length - 1]!,
            currentRegionId,
          ),
        ).toBe(true);
        for (let index = 1; index < step.waypoints.length; index += 1) {
          for (const connection of connections.values()) {
            expect(
              segmentCrossesOpening(
                step.waypoints[index - 1]!,
                step.waypoints[index]!,
                connection.witness,
              ),
            ).toBe(false);
          }
        }
        continue;
      }

      passageCount += 1;
      const connection = connections.get(step.connectionId);
      const passage = navigation.routePassages.find(
        (candidate) => candidate.connectionId === step.connectionId,
      );
      if (!connection || !passage)
        throw new Error("Expected exact validated passage identity");
      const from = routeLocations.get(passage.fromLocationId);
      const to = routeLocations.get(passage.toLocationId);
      if (!from || !to) throw new Error("Expected passage-side locations");
      const startsAtFrom = samePoint(step.waypoints[0]!, from.position);
      const startsAtTo = samePoint(step.waypoints[0]!, to.position);
      expect(startsAtFrom !== startsAtTo).toBe(true);
      const source = startsAtFrom ? from : to;
      const destination = startsAtFrom ? to : from;
      expect(source.regionId).toBe(currentRegionId);
      expect([connection.fromRegionId, connection.toRegionId].sort()).toEqual(
        [source.regionId, destination.regionId].sort(),
      );
      expect(
        samePoint(
          step.waypoints[step.waypoints.length - 1]!,
          destination.position,
        ),
      ).toBe(true);
      expect(
        segmentCrossesOpening(
          step.waypoints[0]!,
          step.waypoints[step.waypoints.length - 1]!,
          connection.witness,
        ),
      ).toBe(true);
      currentRegionId = destination.regionId;
    }
    expect(passageCount).toBeGreaterThan(0);
    expect(currentRegionId).toBe(navigation.exitRegionId);
  });

  it("recognizes exact-clearance endpoints with half-metre wall thickness", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      wallThicknessMeters: 0.5,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.5,
    };
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "wall-surfaces",
    });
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
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
    if (!physical.validatedNavigation)
      throw new Error("Expected verified physical navigation");
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe(
      "solvable",
    );
    expect(physical.validatedNavigation.routeMetricStatus).toBe("complete");
  });

  it("reserves a non-square chamber using increment-aligned dimensions", () => {
    const topology = generateIntendedTopology({
      rows: 9,
      columns: 9,
      mode: "maze",
      seed: "rectangular-chamber",
    });
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24 };
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: "node-4-4", config: chamber },
    ]);
    expect(allocation).not.toBeNull();
    if (!allocation)
      throw new Error("Expected rectangular chamber allocation.");
    const room = allocation.chambers[0];
    expect([room.widthMeters, room.depthMeters].sort((a, b) => a - b)).toEqual([
      4, 6,
    ]);
    expect((room.maxX - room.minX) * (room.maxY - room.minY)).toBe(24);
    expect(topology.nodes).toHaveLength(81);
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    expect(construction.issues).toEqual([]);
    if (!construction.geometry)
      throw new Error("Expected physical construction.");
    const physical = validatePhysicalCandidate(
      allocatedTopology,
      construction.geometry,
      1,
    );
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
      "valid",
    );
  });

  it("does not invent increment-aligned dimensions for an incompatible chamber area", () => {
    const topology = generateIntendedTopology({
      rows: 9,
      columns: 9,
      mode: "maze",
      seed: "incompatible-area",
    });
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24.1 };
    expect(
      allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
        { nodeId: "node-4-4", config: chamber },
      ]),
    ).toBeNull();
  });

  it("rotates a rectangular chamber when only the rotated footprint fits", () => {
    const topology = generateIntendedTopology({
      rows: 5,
      columns: 7,
      mode: "maze",
      seed: "rotated-room",
    });
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 15, depthMeters: 11 };
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24 };
    const allocation = allocatePhysicalGrid(topology, config, [
      { nodeId: "node-2-3", config: chamber },
    ]);
    if (!allocation) throw new Error("Expected rotated chamber to fit");
    const room = allocation.chambers[0];
    expect([room.maxX - room.minX, room.maxY - room.minY]).toEqual([6, 4]);
    expect([allocation.widthMeters, allocation.depthMeters]).toEqual([15, 11]);
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      config,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected rotated chamber construction");
    expect(
      validatePhysicalCandidate(allocatedTopology, construction.geometry, 1)
        .status,
    ).toBe("valid");
    expect(
      allocatePhysicalGrid(topology, config, [
        { nodeId: "node-2-3", config: chamber },
      ]),
    ).toEqual(allocation);
  });

  it("finds the least elongated increment-aligned chamber within the 2:1 limit", () => {
    const topology = generateIntendedTopology({
      rows: 7,
      columns: 9,
      mode: "maze",
      seed: "elongated-room",
    });
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 19, depthMeters: 15 };
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 28 };
    const allocation = allocatePhysicalGrid(topology, config, [
      { nodeId: "node-3-4", config: chamber },
    ]);
    if (!allocation) throw new Error("Expected elongated chamber to fit");
    const room = allocation.chambers[0];
    expect((room.maxX - room.minX) * (room.maxY - room.minY)).toBe(28);
    expect(
      Math.max(room.widthMeters, room.depthMeters) /
        Math.min(room.widthMeters, room.depthMeters),
    ).toBeLessThanOrEqual(2);
    expect([allocation.widthMeters, allocation.depthMeters]).toEqual([19, 15]);
    const allocatedTopology = topologyForAllocation(topology, allocation);
    const construction = constructAllocatedGeometry(
      allocatedTopology,
      config,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected elongated chamber construction");
    expect(
      validatePhysicalCandidate(allocatedTopology, construction.geometry, 1)
        .status,
    ).toBe("valid");
  });

  it("does not route between disconnected endpoints through exterior residual space", () => {
    const topology = {
      ...generateIntendedTopology({
        rows: 2,
        columns: 2,
        mode: "maze",
        seed: "exterior-bypass",
      }),
      edges: [],
    };
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const construction = constructAllocatedGeometry(
      topology,
      DEFAULT_MAZE_CONFIG,
      allocation,
      [],
    );
    if (!construction.geometry) throw new Error("Expected enclosed geometry");
    const physical = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );
    expect(
      physical.status,
      JSON.stringify({
        issues: physical.navigation.issues,
        mismatches: physical.connectivityMismatches,
      }),
    ).toBe("valid");
    if (!physical.validatedNavigation)
      throw new Error("Expected verified physical navigation");
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe(
      "unsolvable",
    );
  });
});
