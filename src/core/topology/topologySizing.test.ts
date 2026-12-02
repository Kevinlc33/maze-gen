import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import {
  areaToSquareMeters,
  lengthToMeters,
  metersToLength,
  squareMetersToArea,
} from "../geometry/units";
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
  expect(result.allocation.widthMeters).toBeLessThanOrEqual(
    snapshot.config.widthMeters,
  );
  expect(result.allocation.depthMeters).toBeLessThanOrEqual(
    snapshot.config.depthMeters,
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

  it("uses the feasible 79-by-79-meter footprint for an 80-meter uniform design despite a lower node target", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 80,
        depthMeters: 80,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: null,
        targetTopologyNodes: 400,
      },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);

    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect(result.rows).toBe(39);
    expect(result.columns).toBe(39);
    expect(result.nodeCount).toBe(1521);
    expect(result.allocation.widthMeters).toBe(79);
    expect(result.allocation.depthMeters).toBe(79);
    expect(result.allocation.corridorWidthMeters).toBe(1);
  }, 60_000);

  it("supports a 160-by-160-meter uniform design within physical workload limits", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 160,
        depthMeters: 160,
        uniformCorridorWidthMeters: 4,
        targetTopologyNodes: 400,
      },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);
    expect(result.status, JSON.stringify(result)).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(result.nodeCount).toBeGreaterThanOrEqual(400);
  });

  it("allocates the same canonical geometry for equivalent metric and imperial inputs", () => {
    const metric = configurationSnapshot(
      {
        widthMeters: 20,
        depthMeters: 20,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 2,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 16,
      },
      noChambers(),
    );
    const toFeet = (value: number) =>
      lengthToMeters(metersToLength(value, "ft"), "ft");
    const imperial: ConfigurationSnapshot = {
      ...metric,
      config: {
        ...metric.config,
        units: "ft",
        widthMeters: toFeet(metric.config.widthMeters),
        depthMeters: toFeet(metric.config.depthMeters),
        wallThicknessMeters: toFeet(metric.config.wallThicknessMeters),
        minimumPassageWidthMeters: toFeet(
          metric.config.minimumPassageWidthMeters,
        ),
        uniformCorridorWidthMeters:
          metric.config.uniformCorridorWidthMeters === null
            ? null
            : toFeet(metric.config.uniformCorridorWidthMeters),
        constructionIncrementMeters:
          metric.config.constructionIncrementMeters === null
            ? null
            : toFeet(metric.config.constructionIncrementMeters),
      },
      chambers: metric.chambers.map((chamber) => ({
        ...chamber,
        areaMetersSquared: areaToSquareMeters(
          squareMetersToArea(chamber.areaMetersSquared, "ft"),
          "ft",
        ),
      })),
    };
    expect(deriveTopologyDimensions(imperial)).toEqual(
      deriveTopologyDimensions(metric),
    );
  });

  it("reports a workload limit instead of treating a kilometer-scale design as infeasible", () => {
    const result = deriveTopologyDimensions(
      configurationSnapshot(
        {
          widthMeters: 1000,
          depthMeters: 1000,
          uniformCorridorWidthMeters: 1,
          targetTopologyNodes: 400,
        },
        noChambers(),
      ),
    );
    expect(result.status).toBe("resource-limit");
    if (result.status !== "resource-limit")
      throw new Error(JSON.stringify(result));
    expect(result.message).toMatch(/resource limit/i);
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

  it("selects a deterministic physically bounded no-chamber layout at the requested minimum", () => {
    const snapshot = configurationSnapshot(
      { widthMeters: 80, depthMeters: 40, targetTopologyNodes: 16 },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(result.nodeCount).toBeGreaterThanOrEqual(16);
    expect(deriveTopologyDimensions(snapshot)).toEqual(result);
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

  it("prefers greater spatial utilization over a smaller node count", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot({ targetTopologyNodes: 20 }, noChambers()),
      ),
    ).toMatchObject({
      status: "selected",
      rows: 2,
      columns: 13,
      nodeCount: 26,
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

  it("selects the highest-utilization quantized grid above the node minimum", () => {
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
      columns: 4,
      nodeCount: 12,
    });
  });

  it("preserves directional width ranges in nonuniform sizing", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 40,
        depthMeters: 40,
        targetTopologyNodes: 16,
        uniformCorridorWidthMeters: null,
        minimumPassageWidthMeters: 1,
        constructionIncrementMeters: 0.5,
      },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);
    expect(result.status).toBe("selected");
    if (result.status === "selected") {
      expect(
        result.allocation.corridorWidthRangeMeters[0],
      ).toBeGreaterThanOrEqual(1);
      expect(result.allocation.corridorWidthRangeMeters[1]).toBeGreaterThan(
        result.allocation.corridorWidthRangeMeters[0],
      );
      expect(result.allocation.horizontalCorridorWidthMeters).not.toBe(
        result.allocation.verticalCorridorWidthMeters,
      );
    }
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
      id: `chamber-${index + 1}`,
      enabled: true,
      areaMetersSquared: 16,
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

  it("reports infeasibility when the exact chamber area cannot honor its construction increment", () => {
    const chambers = DEFAULT_CHAMBERS.map((chamber) =>
      chamber.id === "chamber-1"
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
    ).toMatchObject({ status: "infeasible" });
  });

  it("reports bounded-search limits for continuously sized chamber layouts", () => {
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
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("bounded"),
    });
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
