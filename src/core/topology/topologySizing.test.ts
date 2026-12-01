import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { generateIntendedTopology } from "./generator";
import { deriveTopologyDimensions } from "./topologySizing";

function configurationSnapshot(
  config: Partial<typeof DEFAULT_MAZE_CONFIG> = {},
  chambers = DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
): ConfigurationSnapshot {
  return {
    config: { ...DEFAULT_MAZE_CONFIG, ...config },
    chambers,
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "absent" },
    editRevision: 0,
  };
}

function noChambers() {
  return DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber, enabled: false }));
}

function expectUtilization(
  result: Extract<
    ReturnType<typeof deriveTopologyDimensions>,
    { status: "selected" }
  >,
  snapshot: ConfigurationSnapshot,
) {
  expect(result.nodeCount).toBeGreaterThanOrEqual(
    snapshot.config.targetTopologyNodes,
  );
  expect(result.allocation.widthMeters).toBeGreaterThanOrEqual(
    snapshot.config.widthMeters * 0.75,
  );
  expect(result.allocation.depthMeters).toBeGreaterThanOrEqual(
    snapshot.config.depthMeters * 0.75,
  );
}

function topologyForAllocation(
  result: Extract<
    ReturnType<typeof deriveTopologyDimensions>,
    { status: "selected" }
  >,
  snapshot: ConfigurationSnapshot,
) {
  return generateIntendedTopology({
    rows: result.rows,
    columns: result.columns,
    mode: snapshot.config.topology,
    seed: snapshot.config.seed,
    gridNodeIds: result.allocation.gridNodeIds,
    chamberNodeIds: result.allocation.chambers.map((room) => room.nodeId),
    nodeCentersById: result.allocation.nodeCentersById,
    nodeBoundsById: result.allocation.nodeBoundsById,
    corridorWidthMeters: result.allocation.corridorWidthMeters,
  });
}

describe("deterministic topology sizing", () => {
  it("provides at least 100 active topology nodes with both default chambers enabled", () => {
    expect(DEFAULT_MAZE_CONFIG.targetTopologyNodes).toBe(100);
    const result = deriveTopologyDimensions(configurationSnapshot());

    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect(result.nodeCount).toBeGreaterThanOrEqual(100);
  });

  it("finds a 100-node allocation with the unchanged default physical and chamber settings", () => {
    const result = deriveTopologyDimensions(
      configurationSnapshot({ targetTopologyNodes: 100 }),
    );

    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect(result.nodeCount).toBeGreaterThanOrEqual(100);
  });

  it("meets the minimum node target while preserving per-axis spatial utilization", () => {
    const snapshot = configurationSnapshot({ targetTopologyNodes: 16 });
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(
      result.allocation.chambers.map(
        (room) => (room.maxX - room.minX) * (room.maxY - room.minY),
      ),
    ).toEqual([16, 36]);
    const topology = topologyForAllocation(result, snapshot);
    const construction = constructAllocatedGeometry(
      topology,
      snapshot.config,
      result.allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    expect(
      validatePhysicalCandidate(topology, construction.geometry, 1).status,
    ).toBe("valid");
  });

  it("selects a deterministic feasible allocation at or above the target", () => {
    const snapshot = configurationSnapshot({ targetTopologyNodes: 17 });
    const first = deriveTopologyDimensions(snapshot);

    if (first.status !== "selected")
      throw new Error("Expected physical allocation");
    expectUtilization(first, snapshot);
    const topology = topologyForAllocation(first, snapshot);
    const construction = constructAllocatedGeometry(
      topology,
      snapshot.config,
      first.allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    expect(
      validatePhysicalCandidate(
        topology,
        construction.geometry,
        snapshot.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
    expect(deriveTopologyDimensions(snapshot)).toEqual(first);
  });

  it("uses physical aspect ratio to resolve otherwise feasible no-chamber layouts", () => {
    const snapshot = configurationSnapshot(
      { widthMeters: 80, depthMeters: 40, targetTopologyNodes: 16 },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(
      Math.abs(
        result.allocation.widthMeters / result.allocation.depthMeters -
          snapshot.config.widthMeters / snapshot.config.depthMeters,
      ),
    ).toBeLessThan(0.2);
  });

  it("chooses the better occupied aspect ratio among feasible chamber orientations", () => {
    const chambers = noChambers();
    chambers[0] = { ...chambers[0], enabled: true, areaMetersSquared: 24 };
    const snapshot = configurationSnapshot(
      { widthMeters: 25, depthMeters: 20, targetTopologyNodes: 4 },
      chambers,
    );
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    const room = result.allocation.chambers[0];
    expect((room.maxX - room.minX) * (room.maxY - room.minY)).toBe(24);
    expect(
      Math.max(room.maxX - room.minX, room.maxY - room.minY) /
        Math.min(room.maxX - room.minX, room.maxY - room.minY),
    ).toBeLessThanOrEqual(2);
    expect(deriveTopologyDimensions(snapshot)).toEqual(result);
  });

  it("compares aspect ratios rather than unnormalized cross-products", () => {
    const chambers = noChambers();
    chambers[0] = { ...chambers[0], enabled: true, areaMetersSquared: 24 };
    const snapshot = configurationSnapshot(
      { widthMeters: 25, depthMeters: 20, targetTopologyNodes: 4 },
      chambers,
    );
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(
      Math.abs(
        result.allocation.widthMeters / result.allocation.depthMeters -
          snapshot.config.widthMeters / snapshot.config.depthMeters,
      ),
    ).toBeLessThan(0.3);
  });

  it("reports infeasibility when enabled chambers cannot fit the utilized footprint", () => {
    const snapshot = configurationSnapshot({
      widthMeters: 13,
      depthMeters: 10,
      targetTopologyNodes: 4,
    });
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "infeasible",
    });
  });

  it("resolves equal-node and equal-aspect candidates by ascending rows", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot({ targetTopologyNodes: 20 }, noChambers()),
      ),
    ).toMatchObject({
      status: "selected",
      rows: 4,
      columns: 5,
      nodeCount: 20,
    });
  });

  it("applies minimum-node and spatial-utilization constraints to every topology mode", () => {
    for (const topology of ["maze", "labyrinth", "hybrid"] as const) {
      const snapshot = configurationSnapshot({
        topology,
        targetTopologyNodes: 16,
      });
      const result = deriveTopologyDimensions(snapshot);
      expect(result, `${topology}: ${JSON.stringify(result)}`).toMatchObject({
        status: "selected",
      });
      if (result.status === "selected") expectUtilization(result, snapshot);
    }
  });

  it("uses an increment-compliant occupied footprint without stretching it to fill the bounds", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            widthMeters: 10,
            depthMeters: 10,
            targetTopologyNodes: 9,
          },
          noChambers(),
        ),
      ),
    ).toMatchObject({
      status: "selected",
      rows: 3,
      columns: 3,
      nodeCount: 9,
    });
  });

  it("reports infeasibility instead of relaxing bounds, chamber fit, or target", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          { widthMeters: 3, depthMeters: 3, targetTopologyNodes: 4 },
          noChambers(),
        ),
      ).status,
    ).toBe("infeasible");
    expect(
      deriveTopologyDimensions(
        configurationSnapshot({ targetTopologyNodes: 1_000 }, noChambers()),
      ).status,
    ).toBe("infeasible");

    const repeatedFinalGoals = Array.from({ length: 5 }, (_, index) => ({
      id: `final-goal-${index}`,
      type: "final-goal" as const,
      enabled: true,
      areaMetersSquared: 16,
      minimumAreaMetersSquared: 16,
      maximumAreaMetersSquared: 64,
    }));
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            widthMeters: 8,
            depthMeters: 8,
            targetTopologyNodes: 4,
          },
          repeatedFinalGoals,
        ),
      ).status,
    ).toBe("infeasible");
  });

  it("does not report global infeasibility when bounded chamber allocation cannot find a layout", () => {
    const chambers = DEFAULT_CHAMBERS.map((chamber) =>
      chamber.id === "general"
        ? { ...chamber, areaMetersSquared: 24.1 }
        : { ...chamber },
    );
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          { widthMeters: 20, depthMeters: 20, targetTopologyNodes: 16 },
          chambers,
        ),
      ),
    ).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("bounded physical-allocation search"),
    });
  });

  it("preserves continuous chamber area and spatial utilization without an increment", () => {
    const chambers = noChambers();
    chambers[0] = { ...chambers[0], enabled: true, areaMetersSquared: 24 };
    const snapshot = configurationSnapshot(
      {
        widthMeters: 25,
        depthMeters: 20,
        constructionIncrementMeters: null,
        targetTopologyNodes: 4,
      },
      chambers,
    );
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(
      result.allocation.widthMeters / result.allocation.depthMeters,
    ).toBeGreaterThan(0.75);
    const room = result.allocation.chambers[0];
    expect((room.maxX - room.minX) * (room.maxY - room.minY)).toBeCloseTo(
      24,
      12,
    );
    const topology = topologyForAllocation(result, snapshot);
    const construction = constructAllocatedGeometry(
      topology,
      snapshot.config,
      result.allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    expect(
      validatePhysicalCandidate(topology, construction.geometry, 1).status,
    ).toBe("valid");
  });

  it("reports bounded-search incompleteness for multiple continuously sized chambers", () => {
    const result = deriveTopologyDimensions(
      configurationSnapshot({
        widthMeters: 25,
        depthMeters: 20,
        constructionIncrementMeters: null,
        targetTopologyNodes: 4,
      }),
    );
    expect(result).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("bounded physical-allocation search"),
    });
  });

  it("reports the allocation budget rather than claiming an optimum after a combinatorial search", () => {
    const chambers = Array.from({ length: 13 }, (_, index) => ({
      ...DEFAULT_CHAMBERS[0],
      id: `room-${index}`,
      areaMetersSquared: 24,
    }));
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          { widthMeters: 60, depthMeters: 60, targetTopologyNodes: 16 },
          chambers,
        ),
      ),
    ).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("bounded physical-allocation"),
    });
  });

  it("constructs the selected local reservation with contracted topology nodes", () => {
    const snapshot = configurationSnapshot({
      widthMeters: 40,
      depthMeters: 40,
      targetTopologyNodes: 17,
    });
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    const topology = topologyForAllocation(result, snapshot);
    expect(topology.nodes).toHaveLength(result.allocation.activeNodeCount);
    const construction = constructAllocatedGeometry(
      topology,
      snapshot.config,
      result.allocation,
      [],
    );
    if (!construction.geometry) throw new Error("Expected allocated geometry");
    expect(
      validatePhysicalCandidate(topology, construction.geometry, 1).status,
    ).toBe("valid");
    expect(deriveTopologyDimensions(snapshot)).toEqual(result);
  });

  it("rejects invalid targets and physical spans at the sizing boundary", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot({ targetTopologyNodes: 3 }, noChambers()),
      ).status,
    ).toBe("infeasible");
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            wallThicknessMeters: 0,
            minimumPassageWidthMeters: 0,
          },
          noChambers(),
        ),
      ).status,
    ).toBe("infeasible");
  });

  it("accounts for both perimeter walls when calculating grid capacity", () => {
    const config = {
      widthMeters: 4,
      depthMeters: 4,
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: null,
      targetTopologyNodes: 4,
    };

    expect(
      deriveTopologyDimensions(configurationSnapshot(config, noChambers()))
        .status,
    ).toBe("infeasible");
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            ...config,
            widthMeters: 5,
            depthMeters: 5,
          },
          noChambers(),
        ),
      ),
    ).toMatchObject({
      status: "selected",
      rows: 2,
      columns: 2,
      nodeCount: 4,
    });
  });

  it("returns a resource-limit outcome for excessive physically feasible grid enumeration", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            widthMeters: Number.MAX_VALUE,
            constructionIncrementMeters: null,
            targetTopologyNodes: 4,
          },
          noChambers(),
        ),
      ).status,
    ).toBe("resource-limit");

    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            widthMeters: 160,
            depthMeters: 80,
            wallThicknessMeters: 0.0001,
            minimumPassageWidthMeters: 0.0001,
            constructionIncrementMeters: null,
            targetTopologyNodes: 4,
          },
          noChambers(),
        ),
      ).status,
    ).toBe("resource-limit");

    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            wallThicknessMeters: 0.00000085,
            minimumPassageWidthMeters: 0.00000085,
            constructionIncrementMeters: null,
            targetTopologyNodes: 4,
          },
          noChambers(),
        ),
      ).status,
    ).toBe("resource-limit");

    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            wallThicknessMeters: 0.00000005,
            minimumPassageWidthMeters: 0.0000000500000002,
            constructionIncrementMeters: null,
            targetTopologyNodes: 4,
          },
          noChambers(),
        ),
      ).status,
    ).toBe("resource-limit");
  });

  it("bounds physical feasibility evaluation when quantization rejects many grids", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot(
          {
            widthMeters: 160,
            depthMeters: 80,
            constructionIncrementMeters: 0.7,
            targetTopologyNodes: 4,
          },
          noChambers(),
        ),
      ).status,
    ).toBe("resource-limit");
  });
});
