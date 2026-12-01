import { describe, expect, it } from "vitest";
import type { PolarGridLayout } from "./models";
import { polarGridCellAtPoint } from "./polarGrid";

const grid: PolarGridLayout = {
  center: { x: 10, y: 10 },
  radialBoundariesMeters: [0, 5, 10],
  angularBoundariesRadians: [
    0,
    Math.PI / 2,
    Math.PI,
    (3 * Math.PI) / 2,
    2 * Math.PI,
  ],
  gridNodeIds: [
    ["hub-east", "hub-south", "hub-west", "hub-north"],
    ["outer-east", "outer-south", "outer-west", "outer-north"],
  ],
  nodeCentersById: {},
};

describe("polar grid point mapping", () => {
  it("maps radial/angular positions and wraps the terminal angle to sector zero", () => {
    expect(polarGridCellAtPoint({ x: 12, y: 10 }, grid)).toEqual({
      row: 0,
      column: 0,
    });
    expect(polarGridCellAtPoint({ x: 10, y: 16 }, grid)).toEqual({
      row: 1,
      column: 1,
    });
    expect(polarGridCellAtPoint({ x: 12, y: 10 - 1e-12 }, grid)).toEqual({
      row: 0,
      column: 3,
    });
  });

  it("rejects points outside the radial domain and malformed angular partitions", () => {
    expect(polarGridCellAtPoint({ x: 21, y: 10 }, grid)).toBeNull();
    expect(
      polarGridCellAtPoint(
        { x: 12, y: 10 },
        {
          ...grid,
          angularBoundariesRadians: [0, Math.PI, (3 * Math.PI) / 2],
        },
      ),
    ).toBeNull();
  });
});
