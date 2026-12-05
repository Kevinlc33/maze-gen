import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "./defaults";
import { deriveCandidateSeed } from "./seed";
import {
  effectiveMaximumOrdinaryCorridorWidthMeters,
  validateChambers,
  validateMazeConfig,
} from "./validation";
import { useConfigurationStore } from "./configurationStore";

describe("V1 configuration defaults", () => {
  it("uses the resolved PRD defaults", () => {
    expect(DEFAULT_MAZE_CONFIG.wallThicknessMeters).toBe(1);
    expect(DEFAULT_MAZE_CONFIG.minimumPassageWidthMeters).toBe(1);
    expect(DEFAULT_MAZE_CONFIG.maximumOrdinaryCorridorWidthMeters).toBeNull();
    expect(DEFAULT_MAZE_CONFIG.uniformCorridorWidthMeters).toBeNull();
    expect(DEFAULT_MAZE_CONFIG.targetTopologyNodes).toBe(100);
    expect(DEFAULT_MAZE_CONFIG.strategy).toBe("generate-once");
    expect(DEFAULT_MAZE_CONFIG.effort).toBe("balanced");
  });

  it("validates area, passage, and uniform corridor constraints", () => {
    expect(validateMazeConfig(DEFAULT_MAZE_CONFIG)).toEqual([]);
    expect(
      validateMazeConfig({
        ...DEFAULT_MAZE_CONFIG,
        uniformCorridorWidthMeters: 0.5,
      }).map((issue) => issue.field),
    ).toContain("uniform-corridor");
  });

  it("derives the ordinary-width cap until a valid override is supplied", () => {
    expect(
      effectiveMaximumOrdinaryCorridorWidthMeters(DEFAULT_MAZE_CONFIG),
    ).toBe(2);
    expect(
      effectiveMaximumOrdinaryCorridorWidthMeters({
        ...DEFAULT_MAZE_CONFIG,
        minimumPassageWidthMeters: 1.5,
      }),
    ).toBe(3);
    expect(
      effectiveMaximumOrdinaryCorridorWidthMeters({
        ...DEFAULT_MAZE_CONFIG,
        minimumPassageWidthMeters: 1.5,
        maximumOrdinaryCorridorWidthMeters: 4,
      }),
    ).toBe(4);
    expect(validateMazeConfig(DEFAULT_MAZE_CONFIG)).toEqual([]);
    expect(
      validateMazeConfig({
        ...DEFAULT_MAZE_CONFIG,
        minimumPassageWidthMeters: 1.5,
      }),
    ).toEqual([]);
    for (const maximumOrdinaryCorridorWidthMeters of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      0.5,
    ]) {
      expect(
        validateMazeConfig({
          ...DEFAULT_MAZE_CONFIG,
          maximumOrdinaryCorridorWidthMeters,
        }).map((issue) => issue.field),
      ).toContain("maximum-ordinary-corridor-width");
    }
    expect(
      validateMazeConfig({
        ...DEFAULT_MAZE_CONFIG,
        maximumOrdinaryCorridorWidthMeters: 2,
      }),
    ).toEqual([]);
  });

  it("retains two independently identified chamber defaults", () => {
    expect(
      DEFAULT_CHAMBERS.map((chamber) => chamber.areaMetersSquared),
    ).toEqual([16, 24, 36]);
    expect(DEFAULT_CHAMBERS.map((chamber) => chamber.id)).toEqual([
      "chamber-1",
      "chamber-2",
      "chamber-3",
    ]);
    expect(validateChambers(DEFAULT_CHAMBERS)).toEqual([]);
  });

  it("normalizes default difficulty weights to 100 percent", () => {
    const total = Object.values(DEFAULT_DIFFICULTY_WEIGHTS).reduce(
      (sum, value) => sum + value,
      0,
    );
    expect(total).toBe(100);
  });

  it("derives deterministic candidate seeds", () => {
    expect(deriveCandidateSeed("seed", 10)).toBe("seed:candidate:a");
    expect(deriveCandidateSeed("seed", 10)).toBe(
      deriveCandidateSeed("seed", 10),
    );
  });

  it("does not copy pending edits into rendered state", () => {
    useConfigurationStore.setState({
      pending: { ...DEFAULT_MAZE_CONFIG },
      rendered: null,
      renderedSnapshot: null,
    });
    useConfigurationStore.getState().setPending({ widthMeters: 80 });
    expect(useConfigurationStore.getState().rendered).toBeNull();
    expect(useConfigurationStore.getState().renderedSnapshot).toBeNull();
  });
});
