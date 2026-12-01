import { describe, expect, it } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "./defaults";
import { validateChambers, validateMazeConfig } from "./validation";

describe("configuration validation", () => {
  it("rejects non-finite numeric configuration values", () => {
    const cases = [
      {
        config: { ...DEFAULT_MAZE_CONFIG, widthMeters: Number.NaN },
        field: "design-area",
      },
      {
        config: {
          ...DEFAULT_MAZE_CONFIG,
          depthMeters: Number.POSITIVE_INFINITY,
        },
        field: "design-area",
      },
      {
        config: { ...DEFAULT_MAZE_CONFIG, wallThicknessMeters: Number.NaN },
        field: "wall-thickness",
      },
      {
        config: {
          ...DEFAULT_MAZE_CONFIG,
          minimumPassageWidthMeters: Number.NEGATIVE_INFINITY,
        },
        field: "minimum-passage",
      },
      {
        config: {
          ...DEFAULT_MAZE_CONFIG,
          constructionIncrementMeters: Number.NaN,
        },
        field: "construction-increment",
      },
      {
        config: {
          ...DEFAULT_MAZE_CONFIG,
          uniformCorridorWidthMeters: Number.NaN,
        },
        field: "uniform-corridor",
      },
      {
        config: {
          ...DEFAULT_MAZE_CONFIG,
          targetTopologyNodes: Number.POSITIVE_INFINITY,
        },
        field: "target-topology-nodes",
      },
      {
        config: { ...DEFAULT_MAZE_CONFIG, targetTopologyNodes: 3 },
        field: "target-topology-nodes",
      },
      {
        config: { ...DEFAULT_MAZE_CONFIG, targetTopologyNodes: 4.5 },
        field: "target-topology-nodes",
      },
    ];

    for (const { config, field } of cases) {
      expect(
        validateMazeConfig(config).some((issue) => issue.field === field),
      ).toBe(true);
    }
  });

  it("accepts the minimum structural target", () => {
    expect(
      validateMazeConfig({
        ...DEFAULT_MAZE_CONFIG,
        targetTopologyNodes: 4,
      }),
    ).toEqual([]);
  });

  it("accepts large positive finite dimensions without a product-level cap", () => {
    for (const [widthMeters, depthMeters] of [
      [160, 160],
      [1000, 1000],
    ]) {
      expect(
        validateMazeConfig({
          ...DEFAULT_MAZE_CONFIG,
          widthMeters,
          depthMeters,
        }),
      ).toEqual([]);
    }
  });

  it("rejects non-finite chamber area constraints", () => {
    const issues = validateChambers([
      {
        id: "nan-area",
        enabled: true,
        areaMetersSquared: Number.NaN,
      },
    ]);

    expect(issues).toHaveLength(1);
    expect(issues[0].field).toBe("chamber-nan-area");
  });

  it("allows zero through three distinct positive-area chambers and rejects excess or duplicate IDs", () => {
    const chamber = (id: string) => ({
      id,
      enabled: true,
      areaMetersSquared: 0.25,
    });
    expect(validateChambers([])).toEqual([]);
    expect(
      validateChambers([chamber("one"), chamber("two"), chamber("three")]),
    ).toEqual([]);
    expect(validateChambers([chamber("same"), chamber("same")])).toContainEqual(
      expect.objectContaining({
        message: "Chamber IDs must be non-empty and unique.",
      }),
    );
    expect(
      validateChambers(Array.from({ length: 4 }, (_, i) => chamber(`c${i}`))),
    ).toContainEqual(
      expect.objectContaining({
        field: "chambers",
        message: "A design may contain no more than three internal chambers.",
      }),
    );
  });
});
