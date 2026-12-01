import { describe, expect, it } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import { resolvePerimeterEndpoints } from "./endpoints";

function grid(rows = 3, columns = 3) {
  const gridNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => `node-${row}-${column}`),
  );
  const nodeCentersById = Object.fromEntries(
    gridNodeIds.flatMap((row, rowIndex) =>
      row.map((nodeId, columnIndex) => [
        nodeId,
        { x: 2.5 + columnIndex * 5, y: 2.5 + rowIndex * 5 },
      ]),
    ),
  );
  return {
    gridNodeIds,
    nodeCentersById,
    widthMeters: columns * 5,
    depthMeters: rows * 5,
    corridorWidthMeters: 2,
    wallThicknessMeters: 0.5,
  };
}

describe("perimeter endpoint resolution", () => {
  it("resolves default middle endpoints to distinct north and south corridor nodes", () => {
    const result = resolvePerimeterEndpoints(grid(), {
      ...DEFAULT_MAZE_CONFIG,
      seed: "default-endpoints",
    });

    expect(result?.resolved.entrance).toMatchObject({
      wall: "south",
      position: { x: 7.5, y: 15 },
      nodeId: "node-2-1",
    });
    expect(result?.resolved.exit).toMatchObject({
      wall: "north",
      position: { x: 7.5, y: 0 },
      nodeId: "node-0-1",
    });
  });

  it("allows distinct nonoverlapping openings on the same wall", () => {
    const result = resolvePerimeterEndpoints(grid(), {
      ...DEFAULT_MAZE_CONFIG,
      seed: "same-wall",
      entrancePlacement: { wall: "north", position: "start" },
      exitPlacement: { wall: "north", position: "end" },
    });

    expect(result?.resolved.entrance).toMatchObject({
      wall: "north",
      position: { x: 2.5, y: 0 },
      nodeId: "node-0-0",
    });
    expect(result?.resolved.exit).toMatchObject({
      wall: "north",
      position: { x: 12.5, y: 0 },
      nodeId: "node-0-2",
    });
  });

  it("resolves randomized walls and positions deterministically from the submitted seed", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      seed: "random-placement",
      entrancePlacement: {
        wall: "random" as const,
        position: "random" as const,
      },
      exitPlacement: { wall: "random" as const, position: "random" as const },
    };

    expect(resolvePerimeterEndpoints(grid(), config)).toEqual(
      resolvePerimeterEndpoints(grid(), config),
    );
    expect(
      resolvePerimeterEndpoints(grid(), config)?.resolved.entrance.nodeId,
    ).not.toBe(resolvePerimeterEndpoints(grid(), config)?.resolved.exit.nodeId);
  });

  it("rejects explicit colliding preferences and grids without distinct terminals", () => {
    const conflicting = {
      ...DEFAULT_MAZE_CONFIG,
      entrancePlacement: {
        wall: "north" as const,
        position: "middle" as const,
      },
      exitPlacement: { wall: "north" as const, position: "middle" as const },
    };
    expect(resolvePerimeterEndpoints(grid(), conflicting)).toBeNull();

    const singleNodeGrid = grid(1, 1);
    expect(
      resolvePerimeterEndpoints(singleNodeGrid, DEFAULT_MAZE_CONFIG),
    ).toBeNull();
  });
});
