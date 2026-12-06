import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import * as allocatedConstruction from "../geometry/allocatedConstruction";
import {
  enumeratePhysicalGridAllocations,
  type PhysicalAllocation,
} from "../geometry/physicalAllocation";
import { assignChambersToTopology } from "../generation/candidateWorker";
import {
  areaToSquareMeters,
  lengthToMeters,
  metersToLength,
  squareMetersToArea,
} from "../geometry/units";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import * as physicalNavigation from "../navigation/physicalNavigation";
import {
  generateIntendedTopology,
  type IntendedTopology,
  type TopologyNode,
} from "./generator";
import * as topologyGenerator from "./generator";
import {
  deriveFlexibleLabyrinthTopology,
  deriveTopologyDimensions,
} from "./topologySizing";

interface AllocationRankingMetrics {
  rows: number;
  columns: number;
  nodeCount: number;
  widthMeters: number;
  depthMeters: number;
  minimumAxisUtilization: number;
  areaUtilization: number;
  widthDisparity: number;
  aspectDifference: number;
  allocation: PhysicalAllocation;
}

function isBetterAllocation(
  left: AllocationRankingMetrics,
  right: AllocationRankingMetrics,
): boolean {
  const leftOrder = [
    left.minimumAxisUtilization,
    left.areaUtilization,
    left.nodeCount,
    -left.widthDisparity,
    -left.aspectDifference,
  ];
  const rightOrder = [
    right.minimumAxisUtilization,
    right.areaUtilization,
    right.nodeCount,
    -right.widthDisparity,
    -right.aspectDifference,
  ];
  for (let index = 0; index < leftOrder.length; index += 1) {
    if (leftOrder[index] === rightOrder[index]) continue;
    return (leftOrder[index] ?? 0) > (rightOrder[index] ?? 0);
  }
  return false;
}

function exhaustivelyRankSmallAllocations(
  snapshot: ConfigurationSnapshot,
): AllocationRankingMetrics[] {
  const { config } = snapshot;
  const clearWidth =
    config.uniformCorridorWidthMeters ?? config.minimumPassageWidthMeters;
  const maxRows = Math.floor(
    (config.depthMeters - config.wallThicknessMeters + 1e-7) /
      (clearWidth + config.wallThicknessMeters),
  );
  const maxColumns = Math.floor(
    (config.widthMeters - config.wallThicknessMeters + 1e-7) /
      (clearWidth + config.wallThicknessMeters),
  );
  const feasible: AllocationRankingMetrics[] = [];
  for (let rows = 2; rows <= maxRows; rows += 1) {
    for (let columns = 2; columns <= maxColumns; columns += 1) {
      if (rows * columns < config.targetTopologyNodes) continue;
      const nodes: TopologyNode[] = [];
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          nodes.push({
            id: `node-${row}-${column}`,
            row,
            column,
            kind: "corridor",
            region: config.topology === "labyrinth" ? "unicursal" : "branching",
          });
        }
      }
      const openTopology: IntendedTopology = {
        mode: config.topology,
        seed: "independent-allocation-oracle",
        nodes,
        edges: [],
      };
      const assignments = assignChambersToTopology(snapshot, openTopology);
      if (!assignments) continue;
      const allocations = enumeratePhysicalGridAllocations(
        openTopology,
        config,
        assignments,
        256,
      );
      let next = allocations.next();
      while (!next.done) {
        const allocation = next.value;
        if (allocation.activeNodeCount >= config.targetTopologyNodes) {
          const topology = generateIntendedTopology({
            rows,
            columns,
            mode: config.topology,
            seed: config.seed,
            gridNodeIds: allocation.gridNodeIds,
            chamberNodeIds: allocation.chambers.map((room) => room.nodeId),
            nodeCentersById: allocation.nodeCentersById,
            nodeBoundsById: allocation.nodeBoundsById,
            corridorWidthMeters: allocation.corridorWidthMeters,
            entranceNodeId:
              allocation.endpointPlacement.resolved.entrance.nodeId,
            exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
          });
          if (topology.generationIssue) {
            if (topology.generationStatus !== "proven-infeasible")
              throw new Error(
                "The small oracle encountered unresolved topology.",
              );
          } else {
            const construction = constructAllocatedGeometry(
              topology,
              config,
              allocation,
              [],
            );
            if (construction.geometry) {
              const validation = validatePhysicalCandidate(
                topology,
                construction.geometry,
                config.minimumPassageWidthMeters,
              );
              if (validation.status === "incomplete")
                throw new Error("The small oracle reached a validation limit.");
              if (validation.status === "valid") {
                const widthMeters = allocation.widthMeters;
                const depthMeters = allocation.depthMeters;
                feasible.push({
                  rows,
                  columns,
                  nodeCount: allocation.activeNodeCount,
                  widthMeters,
                  depthMeters,
                  minimumAxisUtilization: Math.min(
                    widthMeters / config.widthMeters,
                    depthMeters / config.depthMeters,
                  ),
                  areaUtilization:
                    (widthMeters / config.widthMeters) *
                    (depthMeters / config.depthMeters),
                  widthDisparity:
                    allocation.corridorWidthRangeMeters[1] -
                    allocation.corridorWidthRangeMeters[0],
                  aspectDifference: Math.abs(
                    Math.log(widthMeters) -
                      Math.log(depthMeters) -
                      Math.log(config.widthMeters) +
                      Math.log(config.depthMeters),
                  ),
                  allocation,
                });
              }
            }
          }
        }
        next = allocations.next();
      }
      if (!next.value.complete || next.value.budgetExceeded)
        throw new Error(
          `The small oracle allocation enumeration was incomplete for ${rows}x${columns}.`,
        );
    }
  }
  return feasible;
}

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
    entranceNodeId:
      result.allocation.endpointPlacement.resolved.entrance.nodeId,
    exitNodeId: result.allocation.endpointPlacement.resolved.exit.nodeId,
  });
}

describe("deterministic topology sizing", () => {
  it("does not treat an infeasible uncontracted host path as contracted infeasibility", () => {
    const result = deriveFlexibleLabyrinthTopology(
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 80,
        depthMeters: 80,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 1500,
        seed: "f135-two-chamber-80-high-util",
        entrancePlacement: { wall: "south", position: "middle" },
        exitPlacement: { wall: "north", position: "middle" },
      },
      [
        { id: "room-standard", category: "standard" },
        { id: "room-larger", category: "larger" },
      ],
    );
    expect(result.status).toBe("unresolved");
    expect(result.diagnostics.unresolvedReasons).toContainEqual(
      expect.stringContaining("contracted construction remains unresolved"),
    );
  });

  it("ranks bounded flexible Labyrinth allocations using validated candidates", () => {
    const generate = vi.spyOn(topologyGenerator, "generateIntendedTopology");
    const result = deriveFlexibleLabyrinthTopology(
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 20,
        depthMeters: 8,
        topology: "labyrinth",
        uniformCorridorWidthMeters: 1,
        wallThicknessMeters: 0.2,
        constructionIncrementMeters: 0.2,
        targetTopologyNodes: 20,
        seedMode: "fixed",
        seed: "flexible-chamber-construction",
        entrancePlacement: { wall: "west", position: "start" },
        exitPlacement: { wall: "east", position: "end" },
      },
      [{ id: "flexible-standard", category: "standard" }],
    );
    const firstGrid = generate.mock.calls[0]?.[0];
    generate.mockRestore();

    expect(firstGrid).toMatchObject({ rows: 6, columns: 16 });
    expect(result.status, JSON.stringify(result)).toBe("best-known");
    if (result.status !== "best-known") throw new Error(result.reason);
    expect(result.candidate.physicalValidation.status).toBe("valid");
    expect(result.candidate.chambers).toHaveLength(1);
    expect(result.diagnostics.physicalChecks).toBeGreaterThan(0);
    expect(result.diagnostics.allocationEnumerationComplete).toBe(true);
  });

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

  it("does not claim chamber-placement optimality when only one placement is enumerated", () => {
    const chambers = noChambers();
    chambers[0] = { ...chambers[0], enabled: true, areaMetersSquared: 16 };
    const result = deriveTopologyDimensions(
      configurationSnapshot(
        {
          widthMeters: 20,
          depthMeters: 20,
          wallThicknessMeters: 1,
          minimumPassageWidthMeters: 1,
          constructionIncrementMeters: 0.5,
          targetTopologyNodes: 16,
        },
        chambers,
      ),
    );

    expect(result).toMatchObject({
      status: "selected",
      allocationOptimality: "best-known",
    });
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
      { widthMeters: 20, depthMeters: 20, targetTopologyNodes: 16 },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);
    if (result.status !== "selected") throw new Error(result.message);
    expectUtilization(result, snapshot);
    expect(result.nodeCount).toBeGreaterThanOrEqual(16);
    expect(deriveTopologyDimensions(snapshot)).toEqual(result);
  });

  it("retains unresolved higher-ranked chamber orientations", () => {
    const chambers = noChambers();
    chambers[0] = { ...chambers[0], enabled: true, areaMetersSquared: 24 };
    const snapshot = configurationSnapshot(
      { widthMeters: 25, depthMeters: 20, targetTopologyNodes: 4 },
      chambers,
    );
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "selected",
      allocationOptimality: "best-known",
    });
  });

  it("does not claim an aspect-ratio optimum past unresolved chamber orientations", () => {
    const chambers = noChambers();
    chambers[0] = { ...chambers[0], enabled: true, areaMetersSquared: 24 };
    const snapshot = configurationSnapshot(
      { widthMeters: 25, depthMeters: 20, targetTopologyNodes: 4 },
      chambers,
    );
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "selected",
      allocationOptimality: "best-known",
    });
  });

  it("reports unresolved chamber placement rather than claiming infeasibility", () => {
    const snapshot = configurationSnapshot({
      widthMeters: 13,
      depthMeters: 10,
      targetTopologyNodes: 4,
    });
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "resource-limit",
    });
  });

  it("does not claim an optimal 40-by-40 layout while chamber paths remain unresolved", () => {
    const snapshot = configurationSnapshot({
      widthMeters: 40,
      depthMeters: 40,
      topology: "labyrinth",
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: 100,
      seed: "maze-default",
      entrancePlacement: { wall: "south", position: "middle" },
      exitPlacement: { wall: "north", position: "middle" },
    });

    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "selected",
      allocationOptimality: "best-known",
    });
  }, 20_000);

  it("maximizes active nodes after spatial utilization ties", () => {
    expect(
      deriveTopologyDimensions(
        configurationSnapshot({ targetTopologyNodes: 20 }, noChambers()),
      ),
    ).toMatchObject({
      status: "selected",
      rows: 13,
      columns: 13,
      nodeCount: 169,
    });
  });

  it("applies minimum-node and spatial-utilization constraints to supported topology modes", () => {
    for (const topology of ["maze", "hybrid"] as const) {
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

  it("resolves and physically validates the independent 9-by-7-meter witness", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 9,
        depthMeters: 7,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 12,
        seed: "physical-witness-1",
        entrancePlacement: { wall: "north", position: "middle" },
        exitPlacement: { wall: "west", position: "end" },
      },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);

    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect([result.rows, result.columns, result.nodeCount]).toEqual([3, 4, 12]);
    const topology = topologyForAllocation(result, snapshot);
    expect(topology.generationIssue).toBeUndefined();
    const construction = constructAllocatedGeometry(
      topology,
      snapshot.config,
      result.allocation,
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
    expect(result.allocation.endpointPlacement.resolved).toMatchObject({
      entrance: { nodeId: "node-0-1" },
      exit: { nodeId: "node-2-0" },
    });
  });

  it("selects and physically validates the high-target 39-by-39 odd-square construction", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 80,
        depthMeters: 80,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 1_400,
        seed: "witness-1",
        entrancePlacement: { wall: "north", position: "start" },
        exitPlacement: { wall: "north", position: "end" },
      },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);

    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect([result.rows, result.columns, result.nodeCount]).toEqual([
      39, 39, 1_521,
    ]);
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
      validatePhysicalCandidate(
        topology,
        construction.geometry,
        snapshot.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
  }, 60_000);

  it("physically validates the large seeded high-winding rectangular allocation", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 80,
        depthMeters: 120,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 100,
        seed: "maze-default",
        entrancePlacement: { wall: "west", position: "start" },
        exitPlacement: { wall: "east", position: "end" },
      },
      noChambers(),
    );
    const result = deriveTopologyDimensions(snapshot);

    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect([result.rows, result.columns, result.nodeCount]).toEqual([
      59, 39, 2_301,
    ]);
    expect([
      result.allocation.widthMeters,
      result.allocation.depthMeters,
    ]).toEqual([79, 119]);
    expect(result.nodeCount).toBeGreaterThanOrEqual(
      snapshot.config.targetTopologyNodes,
    );

    const topology = topologyForAllocation(result, snapshot);
    expect(topology.generationIssue).toBeUndefined();
    expect(topology.edges).toHaveLength(result.nodeCount - 1);
    expect(topology.edges.every((edge) => edge.interface !== undefined)).toBe(
      true,
    );
    expect(topology).toEqual(topologyForAllocation(result, snapshot));

    const adjacent = new Map(
      topology.nodes.map((node) => [node.id, new Set<string>()]),
    );
    for (const edge of topology.edges) {
      adjacent.get(edge.from)?.add(edge.to);
      adjacent.get(edge.to)?.add(edge.from);
    }
    const start = result.allocation.endpointPlacement.resolved.entrance.nodeId;
    const end = result.allocation.endpointPlacement.resolved.exit.nodeId;
    const path = [start];
    let previous: string | undefined;
    while (path.length < topology.nodes.length) {
      const current = path[path.length - 1];
      const next = [...(adjacent.get(current ?? "") ?? [])].find(
        (candidate) => candidate !== previous,
      );
      if (!current || !next)
        throw new Error("Expected a complete topology path");
      previous = current;
      path.push(next);
    }
    expect(path.at(-1)).toBe(end);
    expect(new Set(path).size).toBe(topology.nodes.length);

    const positions = new Map(
      topology.nodes.map((node) => [node.id, [node.row, node.column] as const]),
    );
    let turns = 0;
    for (let index = 1; index < path.length - 1; index += 1) {
      const before = positions.get(path[index - 1] ?? "");
      const current = positions.get(path[index] ?? "");
      const after = positions.get(path[index + 1] ?? "");
      if (!before || !current || !after)
        throw new Error("Missing topology node");
      if (
        current[0] - before[0] !== after[0] - current[0] ||
        current[1] - before[1] !== after[1] - current[1]
      ) {
        turns += 1;
      }
    }
    expect(turns).toBeGreaterThan(116);

    const construction = constructAllocatedGeometry(
      topology,
      snapshot.config,
      result.allocation,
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
  }, 20_000);

  it("selects the highest-utilization quantized grid meeting the node minimum", () => {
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

  it("allows equal directional widths in nonuniform sizing", () => {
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
      expect(result.allocation.corridorWidthRangeMeters).toEqual([2, 2]);
      expect(result.allocation.horizontalCorridorWidthMeters).toBe(
        result.allocation.verticalCorridorWidthMeters,
      );
    }
  });

  it("matches an independent exhaustive ranking on bounded allocation fixtures", () => {
    const fixtures = [
      configurationSnapshot(
        {
          widthMeters: 12,
          depthMeters: 12,
          targetTopologyNodes: 16,
          constructionIncrementMeters: 0.5,
        },
        noChambers(),
      ),
      configurationSnapshot(
        {
          widthMeters: 10.7,
          depthMeters: 10.7,
          targetTopologyNodes: 4,
          minimumPassageWidthMeters: 2,
          wallThicknessMeters: 0.1,
          uniformCorridorWidthMeters: 2,
          constructionIncrementMeters: 0.1,
        },
        DEFAULT_CHAMBERS.map((chamber) => ({
          ...chamber,
          enabled: chamber.id === "chamber-1",
          areaMetersSquared: 4,
        })),
      ),
      configurationSnapshot(
        {
          widthMeters: 5.000000158400002,
          depthMeters: 5.000000158400002,
          targetTopologyNodes: 4,
          constructionIncrementMeters: 9.000000090000001e-8,
        },
        noChambers(),
      ),
      configurationSnapshot(
        {
          widthMeters: 6.5,
          depthMeters: 6.5,
          wallThicknessMeters: 0.5,
          minimumPassageWidthMeters: 1,
          constructionIncrementMeters: 0.5,
          targetTopologyNodes: 4,
        },
        noChambers(),
      ),
      configurationSnapshot(
        {
          widthMeters: 3.25,
          depthMeters: 4.25,
          wallThicknessMeters: 0.25,
          minimumPassageWidthMeters: 0.5,
          maximumOrdinaryCorridorWidthMeters: 2.5,
          constructionIncrementMeters: 0.25,
          targetTopologyNodes: 4,
        },
        noChambers(),
      ),
    ];

    for (const [fixtureIndex, snapshot] of fixtures.entries()) {
      const candidates = exhaustivelyRankSmallAllocations(snapshot);
      if (candidates.length === 0)
        throw new Error(
          `Expected an independently validated allocation for fixture ${fixtureIndex}; actual result is ${JSON.stringify(deriveTopologyDimensions(snapshot))}.`,
        );
      const oracle = candidates.reduce((best, candidate) =>
        isBetterAllocation(candidate, best) ? candidate : best,
      );
      const actual = deriveTopologyDimensions(snapshot);
      if (actual.status !== "selected")
        throw new Error(`Expected a selected allocation: ${actual.message}`);
      if (fixtureIndex === 3) {
        expect(
          candidates.some(
            (candidate) =>
              candidate.rows === 3 &&
              candidate.columns === 3 &&
              candidate.widthMeters === 6.5 &&
              candidate.depthMeters === 6.5,
          ),
        ).toBe(true);
        expect(
          candidates.some(
            (candidate) =>
              candidate.rows === 4 &&
              candidate.columns === 4 &&
              candidate.widthMeters === 6.5 &&
              candidate.depthMeters === 6.5,
          ),
        ).toBe(true);
        expect(actual).toMatchObject({
          rows: 4,
          columns: 4,
          nodeCount: 16,
        });
      }
      if (fixtureIndex === 4) {
        const equalEnvelopeCandidates = candidates.filter(
          (candidate) =>
            candidate.widthMeters === 3.25 &&
            candidate.depthMeters === 4.25 &&
            candidate.nodeCount === 8,
        );
        expect(
          equalEnvelopeCandidates.map((candidate) => candidate.widthDisparity),
        ).toContain(1.25);
        expect(
          equalEnvelopeCandidates.map((candidate) => candidate.widthDisparity),
        ).toContain(0.5);
        const widerDisparity = equalEnvelopeCandidates.find(
          (candidate) => candidate.widthDisparity === 1.25,
        );
        const narrowerDisparity = equalEnvelopeCandidates.find(
          (candidate) => candidate.widthDisparity === 0.5,
        );
        if (!widerDisparity || !narrowerDisparity)
          throw new Error("Expected both width-disparity tie candidates.");
        expect(isBetterAllocation(narrowerDisparity, widerDisparity)).toBe(
          true,
        );
        expect(actual).toMatchObject({
          rows: 4,
          columns: 4,
          nodeCount: 16,
        });
      }
      expect({
        nodeCount: actual.nodeCount,
        widthMeters: actual.allocation.widthMeters,
        depthMeters: actual.allocation.depthMeters,
        widthDisparity:
          actual.allocation.corridorWidthRangeMeters[1] -
          actual.allocation.corridorWidthRangeMeters[0],
        minimumAxisUtilization: Math.min(
          actual.allocation.widthMeters / snapshot.config.widthMeters,
          actual.allocation.depthMeters / snapshot.config.depthMeters,
        ),
        areaUtilization:
          (actual.allocation.widthMeters / snapshot.config.widthMeters) *
          (actual.allocation.depthMeters / snapshot.config.depthMeters),
      }).toEqual({
        nodeCount: oracle.nodeCount,
        widthMeters: oracle.widthMeters,
        depthMeters: oracle.depthMeters,
        widthDisparity: oracle.widthDisparity,
        minimumAxisUtilization: oracle.minimumAxisUtilization,
        areaUtilization: oracle.areaUtilization,
      });
    }
  }, 20_000);

  it("retains the sub-epsilon counterexample without estimate-based pruning", () => {
    const increment = 9.000000090000001e-8;
    const bound = 5.000000158400002;
    const snapshot = configurationSnapshot(
      {
        widthMeters: bound,
        depthMeters: bound,
        targetTopologyNodes: 4,
        constructionIncrementMeters: increment,
      },
      noChambers(),
    );
    const maximum = (bound - 1) / 2 - 1;
    const quantize = (value: number) =>
      Math.floor((value + 1e-7) / increment) * increment;
    const strictEstimateWidth = quantize(maximum);
    const minimumWidth = Math.ceil((1 - 1e-7) / increment) * increment;
    const estimatedVariation =
      strictEstimateWidth - minimumWidth >= increment - 1e-7 ? increment : 0;
    const historicalEstimate = {
      width: 2 * (strictEstimateWidth + 1) + 1,
      depth:
        2 *
          (Math.max(minimumWidth, strictEstimateWidth - estimatedVariation) +
            1) +
        1,
    };
    const result = deriveTopologyDimensions(snapshot);
    expect(historicalEstimate).toEqual({
      width: 5.000000180000002,
      depth: 5,
    });
    expect(result.status).toBe("selected");
    if (result.status !== "selected") throw new Error(result.message);
    expect(result.allocation.widthMeters).toBe(5.000000180000002);
    expect(result.allocation.depthMeters).toBe(5.000000180000002);
    expect(result.allocationOptimality).toBe("proven-optimal");
  });

  it("does not reject finite chamber areas when rounded totals reverse the exact area bound", () => {
    const widthMeters = 6.971336077656455e150;
    const depthMeters = 7.359816555818705e150;
    const chamberAreas = [
      1.710258489350407e301, 1.7102584893504068e301, 1.710258489350407e301,
    ];
    const snapshot = configurationSnapshot(
      { widthMeters, depthMeters, targetTopologyNodes: 100 },
      DEFAULT_CHAMBERS.map((chamber, index) => ({
        ...chamber,
        enabled: true,
        areaMetersSquared: chamberAreas[index] ?? chamber.areaMetersSquared,
      })),
    );

    expect(chamberAreas.reduce((sum, area) => sum + area, 0)).toBeGreaterThan(
      widthMeters * depthMeters + 1e-7,
    );
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("safe physical-dimension"),
    });
  });

  it("compares chamber areas exactly at equality and adjacent representable values", () => {
    const makeSnapshot = (areaMetersSquared: number) =>
      configurationSnapshot(
        {
          widthMeters: 1,
          depthMeters: 1,
          wallThicknessMeters: 1e-6,
          minimumPassageWidthMeters: 1e-6,
          uniformCorridorWidthMeters: 1e-6,
          targetTopologyNodes: 4,
        },
        noChambers().map((chamber, index) => ({
          ...chamber,
          enabled: index === 0,
          areaMetersSquared,
        })),
      );
    const below = 1 - Number.EPSILON / 2;
    const above = 1 + Number.EPSILON;

    expect(deriveTopologyDimensions(makeSnapshot(below))).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("bounded grid-enumeration"),
    });
    expect(deriveTopologyDimensions(makeSnapshot(1))).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("bounded grid-enumeration"),
    });
    expect(deriveTopologyDimensions(makeSnapshot(above))).toMatchObject({
      status: "infeasible",
      message: expect.stringContaining(
        "requested nonoverlapping chamber areas",
      ),
    });
  });

  it("rejects a rounded-equal chamber-area sum with exact excess", () => {
    const chamberAreas = [1, Number.EPSILON / 2, Number.EPSILON / 2];
    const snapshot = configurationSnapshot(
      {
        widthMeters: 1,
        depthMeters: 1,
        wallThicknessMeters: 1e-6,
        minimumPassageWidthMeters: 1e-6,
        uniformCorridorWidthMeters: 1e-6,
        targetTopologyNodes: 4,
      },
      noChambers().map((chamber, index) => ({
        ...chamber,
        enabled: true,
        areaMetersSquared: chamberAreas[index] ?? chamber.areaMetersSquared,
      })),
    );

    expect(chamberAreas.reduce((sum, area) => sum + area, 0)).toBe(1);
    expect(deriveTopologyDimensions(snapshot)).toMatchObject({
      status: "infeasible",
      message: expect.stringContaining(
        "requested nonoverlapping chamber areas",
      ),
    });
  });

  it("compares exact chamber areas when ordinary floating-point sums and products overflow", () => {
    const designSide = 2 ** 512;
    const halfDesignArea = 2 ** 1023;
    const configurationForAreas = (areas: readonly number[]) =>
      configurationSnapshot(
        {
          widthMeters: designSide,
          depthMeters: designSide,
          targetTopologyNodes: 4,
        },
        noChambers().map((chamber, index) => ({
          ...chamber,
          enabled: index < areas.length,
          areaMetersSquared: areas[index] ?? chamber.areaMetersSquared,
        })),
      );

    expect(designSide * designSide).toBe(Number.POSITIVE_INFINITY);
    expect(halfDesignArea + halfDesignArea).toBe(Number.POSITIVE_INFINITY);
    expect(
      deriveTopologyDimensions(
        configurationForAreas([halfDesignArea, halfDesignArea]),
      ),
    ).toMatchObject({
      status: "resource-limit",
      message: expect.stringContaining("safe physical-dimension"),
    });
    expect(
      deriveTopologyDimensions(
        configurationForAreas([halfDesignArea, halfDesignArea + 2 ** 971]),
      ),
    ).toMatchObject({
      status: "infeasible",
      message: expect.stringContaining(
        "requested nonoverlapping chamber areas",
      ),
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
      status: "selected",
      allocationOptimality: "best-known",
    });
  });

  it("does not claim infeasibility when a generated topology fails physical validation", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 5,
        depthMeters: 5,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 4,
      },
      noChambers(),
    );
    const validate = physicalNavigation.validatePhysicalCandidate;
    const validationSpy = vi
      .spyOn(physicalNavigation, "validatePhysicalCandidate")
      .mockImplementation((...args) => {
        const result = validate(...args);
        return {
          ...result,
          status: "invalid",
          navigation: {
            ...result.navigation,
            issues: [
              {
                code: "invalid-geometry",
                message: "test candidate failure",
              },
            ],
          },
        };
      });

    try {
      const result = deriveTopologyDimensions(snapshot);

      expect(validationSpy).toHaveBeenCalled();
      expect(result.physicalChecks).toBe(validationSpy.mock.calls.length);
      expect(result).toMatchObject({
        status: "resource-limit",
        message: expect.stringContaining(
          "generated topology failed physical validation",
        ),
      });
    } finally {
      validationSpy.mockRestore();
    }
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

  it("counts only independent physical-validation calls when construction fails", () => {
    const snapshot = configurationSnapshot(
      {
        widthMeters: 5,
        depthMeters: 5,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 4,
      },
      noChambers(),
    );
    const construct = allocatedConstruction.constructAllocatedGeometry;
    const constructionSpy = vi
      .spyOn(allocatedConstruction, "constructAllocatedGeometry")
      .mockImplementation((...args) => ({
        ...construct(...args),
        geometry: null,
      }));
    const validationSpy = vi.spyOn(
      physicalNavigation,
      "validatePhysicalCandidate",
    );

    try {
      const result = deriveTopologyDimensions(snapshot);

      expect(constructionSpy).toHaveBeenCalled();
      expect(validationSpy).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        status: "resource-limit",
        physicalChecks: 0,
      });
    } finally {
      constructionSpy.mockRestore();
      validationSpy.mockRestore();
    }
  });

  it("keeps valid three-chamber allocations best-known when placement is incomplete", () => {
    const chambers = DEFAULT_CHAMBERS.map((chamber) => ({
      ...chamber,
      enabled: true,
      areaMetersSquared: 4,
    }));
    const result = deriveTopologyDimensions(
      configurationSnapshot(
        {
          widthMeters: 40,
          depthMeters: 40,
          targetTopologyNodes: 16,
          constructionIncrementMeters: 0.5,
        },
        chambers,
      ),
    );
    expect(result).toMatchObject({
      status: "selected",
      allocationOptimality: "best-known",
    });
    if (result.status !== "selected") throw new Error(result.message);
    expect(result.allocation.chambers).toHaveLength(3);
    expect(
      result.allocation.chambers.map((chamber) => chamber.areaMetersSquared),
    ).toEqual([4, 4, 4]);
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
