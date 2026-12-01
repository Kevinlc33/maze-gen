import { describe, expect, it } from "vitest";
import { allocatePolarGrid } from "./polarAllocation";

describe("allocatePolarGrid", () => {
  it("meets the minimum node target with quantized radial clearances", () => {
    const result = allocatePolarGrid({
      widthMeters: 40,
      depthMeters: 40,
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: 100,
    });

    expect(result.status).toBe("allocated");
    if (result.status !== "allocated") return;
    expect(result.activeNodeCount).toBeGreaterThanOrEqual(100);
    expect(result.radialClearanceMeters).toBeGreaterThanOrEqual(1);
    expect(result.narrowestAngularClearanceMeters).toBeGreaterThanOrEqual(1);
    expect(result.occupiedDiameterMeters).toBeLessThanOrEqual(40);
    expect(result.layout.radialBoundariesMeters[0]).toBe(0);
    const radialWalls = result.layout.radialBoundariesMeters.slice(1);
    expect(
      radialWalls
        .slice(1)
        .every(
          (radius, index) =>
            radius - (radialWalls[index] ?? radius) - 1 >= 1,
        ),
    ).toBe(true);
    expect(
      result.layout.radialBoundariesMeters[
        result.layout.radialBoundariesMeters.length - 1
      ],
    ).toBeCloseTo(
      (result.layout.radialBoundariesMeters[1] ?? 0) +
        (radialWalls.length - 1) * 2,
    );
    expect(result.layout.angularBoundariesRadians).toHaveLength(
      result.layout.gridNodeIds[0]!.length + 1,
    );
    expect(
      result.layout.gridNodeIds[0]!.every((nodeId) => nodeId === "polar-hub"),
    ).toBe(true);
  });

  it("rejects dimensions that cannot satisfy increment-aligned wall inputs", () => {
    const result = allocatePolarGrid({
      widthMeters: 40,
      depthMeters: 40,
      wallThicknessMeters: 0.75,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: 100,
    });

    expect(result.status).toBe("infeasible");
  });

  it("rejects a target that cannot fit inside the smaller design dimension", () => {
    const result = allocatePolarGrid({
      widthMeters: 40,
      depthMeters: 20,
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: 100_000,
    });

    expect(result.status).toBe("infeasible");
  });
});
