import { describe, expect, it } from "vitest";
import { DEFAULT_CHAMBERS, DEFAULT_MAZE_CONFIG } from "../config/defaults";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";
import { constructOrthogonalGeometry } from "./orthogonalConstruction";
import type { StraightWall } from "./models";

describe("orthogonal geometry construction", () => {
  const config = {
    ...DEFAULT_MAZE_CONFIG,
    widthMeters: 40,
    depthMeters: 40,
    wallThicknessMeters: 1,
    minimumPassageWidthMeters: 1,
  };

  it("constructs an enclosed two-cell straight corridor with two metres of physical clearance", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "independent-straight-corridor",
      nodes: [0, 1].map((column) => ({
        id: `node-0-${column}`,
        row: 0,
        column,
        kind: "corridor",
        region: "branching",
      })),
      edges: [
        {
          id: "straight-connection",
          from: "node-0-0",
          to: "node-0-1",
          kind: "corridor",
        },
      ],
    };
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 7,
      depthMeters: 4,
      uniformCorridorWidthMeters: 2,
      constructionIncrementMeters: null,
    });

    expect(result.issues).toEqual([]);
    const walls =
      result.geometry?.walls.filter(
        (wall): wall is StraightWall => wall.kind === "straight",
      ) ?? [];
    const geometry = result.geometry;
    expect(geometry?.endpointPlacement?.resolved.entrance.wall).toBe("south");
    expect(geometry?.endpointPlacement?.resolved.exit.wall).toBe("north");
    expect(geometry?.entrance.connectedRegionId).not.toBe(
      geometry?.exit.connectedRegionId,
    );
    for (const [endpoint, boundary] of [
      [geometry?.entrance, 3.5],
      [geometry?.exit, 0.5],
    ] as const) {
      expect(
        walls.some(
          (wall) =>
            wall.start.y === boundary &&
            wall.end.y === boundary &&
            endpoint &&
            endpoint.position.x >
              Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2 &&
            endpoint.position.x <
              Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2,
        ),
      ).toBe(false);
    }
    expect(
      walls.some(
        (wall) =>
          wall.start.x === 3.5 &&
          wall.end.x === 3.5 &&
          Math.min(wall.start.y, wall.end.y) < 3 &&
          Math.max(wall.start.y, wall.end.y) > 1,
      ),
    ).toBe(false);
    expect(result.geometry?.entrance.position.y).toBe(4);
    expect(result.geometry?.exit.position.y).toBe(0);
  });

  it("does not leave a wall stub across an intended full-width cell interface", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "independent-interface",
      nodes: [0, 1].flatMap((row) =>
        [0, 1].map((column) => ({
          id: `node-${row}-${column}`,
          row,
          column,
          kind: "corridor" as const,
          region: "branching" as const,
        })),
      ),
      edges: [
        {
          id: "upper-horizontal-passage",
          from: "node-0-0",
          to: "node-0-1",
          kind: "corridor",
        },
      ],
    };
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 7,
      depthMeters: 7,
      uniformCorridorWidthMeters: 2,
      constructionIncrementMeters: null,
    });

    expect(result.issues).toEqual([]);
    const walls =
      result.geometry?.walls.filter(
        (wall): wall is StraightWall => wall.kind === "straight",
      ) ?? [];
    const obstruction = walls.find(
      (wall) =>
        wall.start.x === 3.5 &&
        wall.end.x === 3.5 &&
        Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2 < 3 &&
        Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2 > 1,
    );
    expect(obstruction).toBeUndefined();
  });

  it("keeps both interfaces of a right-angle corridor open while retaining a blocked interface", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "independent-corridor-turn",
      nodes: [0, 1].flatMap((row) =>
        [0, 1].map((column) => ({
          id: `node-${row}-${column}`,
          row,
          column,
          kind: "corridor" as const,
          region: "branching" as const,
        })),
      ),
      edges: [
        {
          id: "horizontal",
          from: "node-0-0",
          to: "node-0-1",
          kind: "corridor",
        },
        { id: "vertical", from: "node-0-1", to: "node-1-1", kind: "corridor" },
      ],
    };
    const result = constructOrthogonalGeometry(
      topology,
      {
        ...config,
        widthMeters: 7,
        depthMeters: 7,
        minimumPassageWidthMeters: 2,
        uniformCorridorWidthMeters: 2,
        constructionIncrementMeters: null,
      },
      {
        portals: [
          {
            id: "horizontal-door",
            topologyEdgeId: "horizontal",
            type: "ordinary",
            dependencies: [],
          },
          {
            id: "vertical-door",
            topologyEdgeId: "vertical",
            type: "ordinary",
            dependencies: [],
          },
        ],
      },
    );
    expect(result.issues).toEqual([]);
    const walls =
      result.geometry?.walls.filter(
        (wall): wall is StraightWall => wall.kind === "straight",
      ) ?? [];
    const intersects = (wall: StraightWall, x: number, y: number) =>
      Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2 < x &&
      Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2 > x &&
      Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2 < y &&
      Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2 > y;

    for (const y of [1.1, 2, 2.9]) {
      expect(walls.some((wall) => intersects(wall, 3.5, y))).toBe(false);
    }
    for (const x of [4.1, 5, 5.9]) {
      expect(walls.some((wall) => intersects(wall, x, 3.5))).toBe(false);
    }
    expect(walls.some((wall) => intersects(wall, 3.5, 5))).toBe(true);
    expect(
      result.geometry?.portals.map(({ id, position }) => ({ id, position })),
    ).toEqual([
      { id: "horizontal-door", position: { x: 3.5, y: 2 } },
      { id: "vertical-door", position: { x: 5, y: 3.5 } },
    ]);
    expect(result.geometry?.entrance.wall).toBe("south");
    expect(result.geometry?.exit.wall).toBe("north");
    expect(result.geometry?.entrance.connectedRegionId).not.toBe(
      result.geometry?.exit.connectedRegionId,
    );
  });

  it("builds bounded wall footprints and respects minimum passage clear width", () => {
    const topology = generateIntendedTopology({
      rows: 4,
      columns: 4,
      mode: "maze",
      seed: "construction",
    });
    const result = constructOrthogonalGeometry(topology, config);

    expect(result.issues).toEqual([]);
    expect(result.geometry).not.toBeNull();
    expect(result.cellWidthMeters).toBe(10);
    expect(result.cellDepthMeters).toBe(10);
    expect(result.passageClearWidthMeters).toBe(1);

    const walls = result.geometry!.walls.filter(
      (wall): wall is StraightWall => wall.kind === "straight",
    );
    for (const wall of walls) {
      expect(wall.start.x - wall.thicknessMeters / 2).toBeGreaterThanOrEqual(
        -1e-7,
      );
      expect(wall.start.y - wall.thicknessMeters / 2).toBeGreaterThanOrEqual(
        -1e-7,
      );
      expect(wall.end.x + wall.thicknessMeters / 2).toBeLessThanOrEqual(
        40 + 1e-7,
      );
      expect(wall.end.y + wall.thicknessMeters / 2).toBeLessThanOrEqual(
        40 + 1e-7,
      );
    }
    const constructionMeasurements = [
      result.cellWidthMeters,
      result.cellDepthMeters,
      ...walls.flatMap((wall) => [
        wall.start.x,
        wall.start.y,
        wall.end.x,
        wall.end.y,
        wall.thicknessMeters,
      ]),
    ];
    expect(
      constructionMeasurements.every(
        (value) => Math.abs(value / 0.5 - Math.round(value / 0.5)) <= 1e-7,
      ),
    ).toBe(true);
  });

  it("sets clear opening width using wall thickness and uniform corridor configuration", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 2,
      mode: "maze",
      seed: "opening",
    });
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 20,
      depthMeters: 10,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 2,
    });
    const internalWall =
      result.geometry?.walls.filter(
        (wall): wall is StraightWall =>
          wall.kind === "straight" &&
          Math.abs(wall.start.x - 10) < 1e-7 &&
          Math.abs(wall.end.x - 10) < 1e-7,
      ) ?? [];

    expect(result.issues).toEqual([]);
    expect(result.passageClearWidthMeters).toBe(2);
    expect(internalWall).toHaveLength(2);
    const lowerSegmentEnd = Math.min(
      ...internalWall.map((wall) => Math.max(wall.start.y, wall.end.y)),
    );
    const upperSegmentStart = Math.max(
      ...internalWall.map((wall) => Math.min(wall.start.y, wall.end.y)),
    );
    expect(
      upperSegmentStart - lowerSegmentEnd - config.wallThicknessMeters,
    ).toBeCloseTo(2);
  });

  it("respects a configured construction increment for every generated wall placement", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 3,
      mode: "maze",
      seed: "increment-placement",
    });
    const incrementMeters = 0.5;
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 10,
      depthMeters: 20,
      constructionIncrementMeters: incrementMeters,
    });

    expect(result.geometry).toBeNull();
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "off-construction-increment",
        message: expect.stringContaining("0.5 m"),
      }),
    );
  });

  it("quantizes physical wall surfaces rather than half-thickness centerlines", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "physical-increment-reference",
      nodes: [0, 1].map((column) => ({
        id: `node-0-${column}`,
        row: 0,
        column,
        kind: "corridor",
        region: "branching",
      })),
      edges: [
        { id: "passage", from: "node-0-0", to: "node-0-1", kind: "corridor" },
      ],
    };
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 7,
      depthMeters: 4,
      minimumPassageWidthMeters: 2,
      uniformCorridorWidthMeters: 2,
      constructionIncrementMeters: 1,
    });

    expect(result.issues).toEqual([]);
    expect(result.geometry).not.toBeNull();
    const north = result.geometry?.walls.filter(
      (wall) =>
        wall.kind === "straight" && wall.start.y === 0.5 && wall.end.y === 0.5,
    );
    expect(north?.length).toBeGreaterThan(0);
    expect(north?.every((wall) => wall.thicknessMeters === 1)).toBe(true);

    const divided = constructOrthogonalGeometry(
      { ...topology, edges: [] },
      {
        ...config,
        widthMeters: 7,
        depthMeters: 4,
        minimumPassageWidthMeters: 2,
        uniformCorridorWidthMeters: 2,
        constructionIncrementMeters: 1,
      },
    );
    expect(divided.issues).toEqual([]);
    expect(
      divided.geometry?.walls.find((wall) => wall.id === "wall-v-0-0"),
    ).toMatchObject({
      kind: "straight",
      start: { x: 3.5, y: 0.5 },
      end: { x: 3.5, y: 3.5 },
      thicknessMeters: 1,
    });
  });

  it("rejects openings whose physical wall-end surfaces violate the increment", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 2,
      mode: "maze",
      seed: "physical-increment-invalid",
    });
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 7,
      depthMeters: 4,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 1,
    });

    expect(result.geometry).toBeNull();
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "off-construction-increment",
      }),
    );
  });

  it("preserves canonical geometry when no construction increment is configured", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "canonical-unset-increment",
      nodes: [0, 1, 2].map((column) => ({
        id: `node-0-${column}`,
        row: 0,
        column,
        kind: "corridor",
        region: "branching",
      })),
      edges: [],
    };
    const result = constructOrthogonalGeometry(topology, {
      ...config,
      widthMeters: 10,
      depthMeters: 10,
      constructionIncrementMeters: null,
    });

    expect(result.geometry).toMatchObject({
      schemaVersion: "2",
      levelId: "level-1",
      boundsWidthMeters: 10,
      boundsDepthMeters: 10,
      entrance: { wall: "south", position: { y: 10 } },
      exit: { wall: "north", position: { y: 0 } },
      endpointPlacement: {
        preferences: {
          entrance: { wall: "south", position: "middle" },
          exit: { wall: "north", position: "middle" },
        },
      },
    });
    expect(result.geometry?.entrance.connectedRegionId).not.toBe(
      result.geometry?.exit.connectedRegionId,
    );
    expect(result.geometry).toEqual(
      constructOrthogonalGeometry(topology, {
        ...config,
        widthMeters: 10,
        depthMeters: 10,
        constructionIncrementMeters: null,
      }).geometry,
    );
  });

  it("keeps generated placements on the configured increment across grid sizes and seeds", () => {
    for (const [rows, columns] of [
      [1, 2],
      [2, 4],
      [4, 4],
      [5, 5],
    ]) {
      const topology = generateIntendedTopology({
        rows,
        columns,
        mode: "maze",
        seed: `increment-property-${rows}-${columns}`,
      });
      const result = constructOrthogonalGeometry(topology, {
        ...config,
        constructionIncrementMeters: 0.5,
      });

      expect(result.issues).toEqual([]);
      expect(result.geometry).not.toBeNull();
      const measurements = [
        result.cellWidthMeters,
        result.cellDepthMeters,
        result.geometry!.entrance.position.x,
        result.geometry!.entrance.position.y,
        result.geometry!.exit.position.x,
        result.geometry!.exit.position.y,
        ...result.geometry!.walls.flatMap((wall) =>
          wall.kind === "straight"
            ? [
                wall.start.x,
                wall.start.y,
                wall.end.x,
                wall.end.y,
                wall.thicknessMeters,
              ]
            : [],
        ),
      ];
      expect(
        measurements.every(
          (value) => Math.abs(value / 0.5 - Math.round(value / 0.5)) <= 1e-7,
        ),
      ).toBe(true);
    }
  });

  it("constructs explicit perimeter walls by default", () => {
    const topology = generateIntendedTopology({
      rows: 3,
      columns: 3,
      mode: "maze",
      seed: "perimeter",
    });
    const perimeterConfig = { ...config, constructionIncrementMeters: null };
    const bounded = constructOrthogonalGeometry(topology, perimeterConfig);

    expect(
      bounded.geometry?.walls.some((wall) => wall.id.startsWith("perimeter-")),
    ).toBe(true);
    expect(bounded.issues).toEqual([]);
  });

  it("constructs configured chamber floor area or reports when it cannot fit", () => {
    const topology = generateIntendedTopology({
      rows: 4,
      columns: 4,
      mode: "maze",
      seed: "chamber",
    });
    const assignment = { nodeId: "node-1-1", config: DEFAULT_CHAMBERS[0] };
    const result = constructOrthogonalGeometry(topology, config, {
      chambers: [assignment],
    });
    const tooSmall = constructOrthogonalGeometry(
      topology,
      {
        ...config,
        widthMeters: 4,
        depthMeters: 4,
      },
      { chambers: [assignment] },
    );

    expect(result.geometry?.chambers[0].areaMetersSquared).toBe(16);
    expect(result.issues).toEqual([]);
    expect(tooSmall.geometry).toBeNull();
    expect(tooSmall.issues[0].code).toBe("insufficient-cell-size");
  });

  it("does not construct disabled chambers", () => {
    const topology = generateIntendedTopology({
      rows: 4,
      columns: 4,
      mode: "maze",
      seed: "disabled-chamber",
    });
    const result = constructOrthogonalGeometry(topology, config, {
      chambers: [
        {
          nodeId: "node-1-1",
          config: { ...DEFAULT_CHAMBERS[0], enabled: false },
        },
      ],
    });

    expect(result.issues).toEqual([]);
    expect(result.geometry?.chambers).toEqual([]);
  });
});
