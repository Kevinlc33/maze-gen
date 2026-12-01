import { describe, expect, it } from "vitest";
import type { MazeGeometry } from "./models";
import { validateEndpoints } from "./endpoints";
import { cloneGeometry } from "./clone";

describe("maze geometry serialization", () => {
  it("round trips stable wall, chamber, portal, entrance, and exit data", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "level-1",
      boundsWidthMeters: 40,
      boundsDepthMeters: 40,
      walls: [
        {
          id: "wall-1",
          kind: "straight",
          start: { x: 0, y: 0 },
          end: { x: 10, y: 0 },
          thicknessMeters: 1,
        },
      ],
      solidRegions: [
        {
          id: "solid-1",
          kind: "rectangle",
          bounds: { minX: 6, maxX: 8, minY: 6, maxY: 8 },
        },
      ],
      chambers: [
        {
          id: "chamber-1",
          kind: "rectangle",
          areaMetersSquared: 16,
          points: [
            { x: 1, y: 1 },
            { x: 5, y: 1 },
            { x: 5, y: 5 },
            { x: 1, y: 5 },
          ],
        },
      ],
      portals: [
        {
          id: "door-1",
          kind: "portal",
          type: "ordinary",
          position: { x: 5, y: 2 },
          widthMeters: 1,
          connectedRegionIds: ["region-1", "region-2"],
          dependencies: [],
        },
      ],
      entrance: {
        id: "entrance",
        kind: "entrance",
        position: { x: 0, y: 20 },
        connectedRegionId: "region-1",
      },
      exit: {
        id: "exit",
        kind: "exit",
        position: { x: 40, y: 20 },
        connectedRegionId: "region-2",
      },
    };

    const restored = JSON.parse(JSON.stringify(geometry)) as MazeGeometry;

    expect(restored).toEqual(geometry);
    expect(restored.walls[0].id).toBe("wall-1");
    expect(restored.entrance.kind).toBe("entrance");
    expect(restored.exit.kind).toBe("exit");
  });

  it("rejects inaccessible or out-of-bounds endpoints", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "level-1",
      boundsWidthMeters: 40,
      boundsDepthMeters: 40,
      walls: [],
      solidRegions: [],
      chambers: [],
      portals: [],
      entrance: {
        id: "entrance",
        kind: "entrance",
        position: { x: -1, y: 20 },
        connectedRegionId: "",
      },
      exit: {
        id: "exit",
        kind: "exit",
        position: { x: 41, y: 20 },
        connectedRegionId: "",
      },
    };

    expect(validateEndpoints(geometry).map((issue) => issue.field)).toEqual([
      "entrance",
      "exit",
    ]);
  });

  it("deep-clones solid geometry so wall changes cannot alter the source solids", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "solid-clone",
      boundsWidthMeters: 10,
      boundsDepthMeters: 10,
      walls: [
        {
          id: "wall",
          kind: "straight",
          start: { x: 2, y: 1 },
          end: { x: 2, y: 9 },
          thicknessMeters: 1,
        },
      ],
      solidRegions: [
        {
          id: "solid",
          kind: "rectangle",
          bounds: { minX: 4, maxX: 6, minY: 4, maxY: 6 },
        },
      ],
      polarGrid: {
        center: { x: 5, y: 5 },
        radialBoundariesMeters: [0, 5, 10],
        angularBoundariesRadians: [0, Math.PI, 2 * Math.PI],
        gridNodeIds: [
          ["hub", "hub"],
          ["node-1", "node-2"],
        ],
        nodeCentersById: {
          hub: { x: 5, y: 5 },
          "node-1": { x: 7, y: 2 },
          "node-2": { x: 3, y: 8 },
        },
      },
      chambers: [],
      portals: [],
      entrance: {
        id: "in",
        kind: "entrance",
        position: { x: 1, y: 1 },
        connectedRegionId: "a",
      },
      exit: {
        id: "out",
        kind: "exit",
        position: { x: 9, y: 9 },
        connectedRegionId: "b",
      },
    };
    const cloned = cloneGeometry(geometry);
    cloned.walls = [];

    expect(cloned.solidRegions).toEqual(geometry.solidRegions);
    expect(cloned.solidRegions).not.toBe(geometry.solidRegions);
    expect(cloned.solidRegions[0].bounds).not.toBe(
      geometry.solidRegions[0].bounds,
    );
    cloned.solidRegions[0].bounds.minX = 5;
    expect(geometry.solidRegions[0].bounds.minX).toBe(4);
    expect(cloned.polarGrid).toEqual(geometry.polarGrid);
    expect(cloned.polarGrid).not.toBe(geometry.polarGrid);
    expect(cloned.polarGrid?.radialBoundariesMeters).not.toBe(
      geometry.polarGrid?.radialBoundariesMeters,
    );
    expect(cloned.polarGrid?.gridNodeIds[0]).not.toBe(
      geometry.polarGrid?.gridNodeIds[0],
    );
    expect(cloned.polarGrid?.nodeCentersById.hub).not.toBe(
      geometry.polarGrid?.nodeCentersById.hub,
    );
  });
});
