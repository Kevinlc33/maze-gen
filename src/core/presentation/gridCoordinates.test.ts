import { describe, expect, it } from "vitest";
import { buildGridCoordinateLayout } from "./gridCoordinates";

describe("grid coordinate annotations", () => {
  it("uses bottom-left physical coordinates and converts labels to display units", () => {
    const layout = buildGridCoordinateLayout(7.5, 3.6, 0.5, "ft", 2500);

    expect(layout.xTicks[0]).toEqual({ positionMeters: 0, label: "0 ft" });
    expect(layout.xTicks.at(-1)).toEqual({
      positionMeters: 7.5,
      label: "24.6062992126 ft",
    });
    expect(layout.yTicks[0]).toEqual({ positionMeters: 0, label: "0 ft" });
    expect(layout.yTicks.at(-1)?.positionMeters).toBe(3.6);
    expect(layout.yTicks.at(-1)?.label).toBe("11.811023622 ft");
  });

  it("keeps labels on construction increments while adapting readable intervals", () => {
    const dense = buildGridCoordinateLayout(20, 10, 0.5, "m", 100);
    const medium = buildGridCoordinateLayout(20, 10, 0.5, "m", 50);
    const verySparse = buildGridCoordinateLayout(20, 10, 0.5, "m", 10);

    expect(dense.xIntervalMeters / 0.5).toBeCloseTo(
      Math.round(dense.xIntervalMeters / 0.5),
    );
    expect(medium.xIntervalMeters).toBeGreaterThan(dense.xIntervalMeters);
    expect(verySparse.xIntervalMeters).toBeGreaterThan(dense.xIntervalMeters);
    expect(verySparse.xTicks.length).toBeLessThan(dense.xTicks.length);
  });

  it("caps long-axis labels and reserves space for long labels", () => {
    const layout = buildGridCoordinateLayout(
      100_000,
      80_000,
      0.001,
      "km",
      1000,
    );

    expect(layout.xTicks.length).toBeLessThanOrEqual(80);
    expect(layout.yTicks.length).toBeLessThanOrEqual(80);
    expect(layout.paddingXMeters).toBeGreaterThan(layout.fontSizeMeters);
    expect(layout.paddingYMeters).toBeGreaterThan(layout.fontSizeMeters);
  });

  it("replaces crowded last ticks with an exact geometry-bound coordinate", () => {
    const layout = buildGridCoordinateLayout(7.4, 3.6, 0.5, "m", 10);

    expect(layout.xTicks.map(({ positionMeters }) => positionMeters)).toEqual([
      0, 7.4,
    ]);
    expect(layout.yTicks.map(({ positionMeters }) => positionMeters)).toEqual([
      0, 3.6,
    ]);
    expect(layout.fontSizeMeters * 10).toBeLessThan(12);
  });

  it("measures intermediate converted labels when selecting a readable interval", () => {
    const layout = buildGridCoordinateLayout(
      0.3048,
      0.3048,
      0.001,
      "ft",
      800 / 0.3048,
    );

    expect(layout.xIntervalMeters).toBeGreaterThan(0.001);
    for (let index = 1; index < layout.xTicks.length; index += 1) {
      const previous = layout.xTicks[index - 1]!;
      const current = layout.xTicks[index]!;
      const gapPixels =
        (current.positionMeters - previous.positionMeters) * (800 / 0.3048);
      const longestLabel = Math.max(
        previous.label.length,
        current.label.length,
      );
      expect(gapPixels).toBeGreaterThanOrEqual(
        Math.max(42, longestLabel * 12 * 0.62 + 12),
      );
    }
    expect(layout.xTicks.at(-1)?.positionMeters).toBe(0.3048);
  });

  it("rejects invalid physical bounds, grid spacing, or rendering scale", () => {
    const invalidInputs = [
      [0, 10, 1, 50],
      [10, -1, 1, 50],
      [Number.NaN, 10, 1, 50],
      [10, Number.NaN, 1, 50],
      [10, 10, 0, 50],
      [10, 10, Number.POSITIVE_INFINITY, 50],
      [10, 10, 1, Number.NaN],
      [10, 10, 1, 0],
    ] as const;
    for (const [width, depth, spacing, scale] of invalidInputs) {
      expect(() =>
        buildGridCoordinateLayout(width, depth, spacing, "m", scale),
      ).toThrow("positive finite dimensions");
    }
  });
});
