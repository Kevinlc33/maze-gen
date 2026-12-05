import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { constructAllocatedGeometry } from "./allocatedConstruction";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { generateIntendedTopology } from "../topology/generator";
import { deriveTopologyDimensions } from "../topology/topologySizing";

function snapshot(
  widthMeters: number,
  depthMeters: number,
  uniformCorridorWidthMeters = DEFAULT_MAZE_CONFIG.uniformCorridorWidthMeters,
): ConfigurationSnapshot {
  return {
    config: {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters,
      depthMeters,
      uniformCorridorWidthMeters,
      targetTopologyNodes: 100,
    },
    chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "absent" },
    editRevision: 0,
  };
}

function chamberFreeLabyrinthSnapshot(
  widthMeters: number,
  depthMeters: number,
  targetTopologyNodes: number,
): ConfigurationSnapshot {
  const base = snapshot(widthMeters, depthMeters);
  return {
    ...base,
    config: {
      ...base.config,
      topology: "labyrinth",
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes,
      seed: "south-north-middle",
      entrancePlacement: { wall: "south", position: "middle" },
      exitPlacement: { wall: "north", position: "middle" },
    },
    chambers: base.chambers.map((chamber) => ({
      ...chamber,
      enabled: false,
    })),
  };
}

function chamberedLabyrinthSnapshot(
  widthMeters: number,
  depthMeters: number,
  targetTopologyNodes: number,
): ConfigurationSnapshot {
  const base = snapshot(widthMeters, depthMeters);
  return {
    ...base,
    config: {
      ...base.config,
      topology: "labyrinth",
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: null,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes,
      seed: "maze-default",
      entrancePlacement: { wall: "south", position: "middle" },
      exitPlacement: { wall: "north", position: "middle" },
    },
  };
}

describe("orthogonal allocation acceptance regressions", () => {
  it.each([300, 1400])(
    "constructs and independently validates the chamber-free 80-by-80 regression at a %i-node minimum",
    (targetTopologyNodes) => {
      const configuration = chamberFreeLabyrinthSnapshot(
        80,
        80,
        targetTopologyNodes,
      );
      const sizing = deriveTopologyDimensions(configuration);
      expect(sizing.status).toBe("selected");
      if (sizing.status !== "selected") throw new Error(sizing.message);
      expect(sizing).toMatchObject({
        rows: 38,
        columns: 39,
        nodeCount: 1482,
        allocationOptimality: "proven-optimal",
      });
      expect(sizing.allocation.widthMeters).toBe(79);
      expect(sizing.allocation.depthMeters).toBe(77);
      expect(
        (sizing.allocation.widthMeters * sizing.allocation.depthMeters) /
          (configuration.config.widthMeters * configuration.config.depthMeters),
      ).toBeCloseTo(0.95046875, 8);

      const topology = generateIntendedTopology({
        rows: sizing.rows,
        columns: sizing.columns,
        mode: configuration.config.topology,
        seed: configuration.config.seed,
        gridNodeIds: sizing.allocation.gridNodeIds,
        chamberNodeIds: [],
        nodeCentersById: sizing.allocation.nodeCentersById,
        nodeBoundsById: sizing.allocation.nodeBoundsById,
        corridorWidthMeters: sizing.allocation.corridorWidthMeters,
        entranceNodeId:
          sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
        exitNodeId: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
      });
      expect(topology.generationIssue).toBeUndefined();
      expect(topology.nodes).toHaveLength(1482);
      const construction = constructAllocatedGeometry(
        topology,
        configuration.config,
        sizing.allocation,
        [],
      );
      if (!construction.geometry)
        throw new Error(JSON.stringify(construction.issues));
      expect(
        validatePhysicalCandidate(
          topology,
          construction.geometry,
          configuration.config.minimumPassageWidthMeters,
        ).status,
      ).toBe("valid");
    },
    60_000,
  );

  it("physically validates the chamber-free 40-by-40 path-cycle construction", () => {
    const configuration = chamberFreeLabyrinthSnapshot(40, 40, 100);
    const sizing = deriveTopologyDimensions(configuration);
    expect(sizing.status).toBe("selected");
    if (sizing.status !== "selected") throw new Error(sizing.message);
    expect([sizing.rows, sizing.columns, sizing.nodeCount]).toEqual([
      18, 19, 342,
    ]);

    const topology = generateIntendedTopology({
      rows: sizing.rows,
      columns: sizing.columns,
      mode: configuration.config.topology,
      seed: configuration.config.seed,
      gridNodeIds: sizing.allocation.gridNodeIds,
      chamberNodeIds: [],
      nodeCentersById: sizing.allocation.nodeCentersById,
      nodeBoundsById: sizing.allocation.nodeBoundsById,
      corridorWidthMeters: sizing.allocation.corridorWidthMeters,
      entranceNodeId:
        sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      exitNodeId: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    });
    expect(topology.generationIssue).toBeUndefined();
    expect(topology.edges).toHaveLength(sizing.nodeCount - 1);
    const construction = constructAllocatedGeometry(
      topology,
      configuration.config,
      sizing.allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error(JSON.stringify(construction.issues));
    expect(
      validatePhysicalCandidate(
        topology,
        construction.geometry,
        configuration.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
  });

  it.each([
    [40, 40, 16, 15, 11, 149],
    [80, 80, 100, 22, 15, 323],
  ] as const)(
    "constructs and independently validates all chambered seeds for %ix%i",
    (
      widthMeters,
      depthMeters,
      targetTopologyNodes,
      rows,
      columns,
      nodeCount,
    ) => {
      const configuration = chamberedLabyrinthSnapshot(
        widthMeters,
        depthMeters,
        targetTopologyNodes,
      );
      const sizing = deriveTopologyDimensions(configuration);
      expect(sizing.status).toBe("selected");
      if (sizing.status !== "selected") throw new Error(sizing.message);
      expect(sizing).toMatchObject({
        rows,
        columns,
        nodeCount,
        allocationOptimality: "best-known",
      });
      expect(
        sizing.allocation.chambers.map((chamber) => chamber.areaMetersSquared),
      ).toEqual([16, 36]);

      for (const seed of [
        "maze-default",
        "path-cycle-chamber-02",
        "path-cycle-chamber-03",
      ]) {
        const start =
          sizing.allocation.endpointPlacement.resolved.entrance.nodeId;
        const end = sizing.allocation.endpointPlacement.resolved.exit.nodeId;
        const topology = generateIntendedTopology({
          rows: sizing.rows,
          columns: sizing.columns,
          mode: configuration.config.topology,
          seed,
          gridNodeIds: sizing.allocation.gridNodeIds,
          chamberNodeIds: sizing.allocation.chambers.map(
            (chamber) => chamber.nodeId,
          ),
          nodeCentersById: sizing.allocation.nodeCentersById,
          nodeBoundsById: sizing.allocation.nodeBoundsById,
          corridorWidthMeters: sizing.allocation.corridorWidthMeters,
          entranceNodeId: start,
          exitNodeId: end,
        });
        expect(topology.generationIssue).toBeUndefined();
        expect(topology.nodes).toHaveLength(nodeCount);
        expect(topology.edges).toHaveLength(nodeCount - 1);
        expect(
          topology.nodes.filter((node) => node.kind === "chamber"),
        ).toHaveLength(2);
        const degrees = new Map(topology.nodes.map((node) => [node.id, 0]));
        for (const edge of topology.edges) {
          degrees.set(edge.from, (degrees.get(edge.from) ?? 0) + 1);
          degrees.set(edge.to, (degrees.get(edge.to) ?? 0) + 1);
          expect(edge.interface).toBeDefined();
        }
        expect(degrees.get(start)).toBe(1);
        expect(degrees.get(end)).toBe(1);
        expect(
          [...degrees.entries()].every(([id, degree]) =>
            id === start || id === end ? degree === 1 : degree === 2,
          ),
        ).toBe(true);
        const neighbors = new Map(
          topology.nodes.map((node) => [node.id, new Set<string>()]),
        );
        for (const edge of topology.edges) {
          neighbors.get(edge.from)?.add(edge.to);
          neighbors.get(edge.to)?.add(edge.from);
        }
        const path = [start];
        let previous: string | undefined;
        while (path.length < nodeCount) {
          const current = path.at(-1);
          const next = [...(neighbors.get(current ?? "") ?? [])].find(
            (neighbor) => neighbor !== previous,
          );
          if (!current || !next) break;
          previous = current;
          path.push(next);
        }
        expect(path).toHaveLength(nodeCount);
        expect(path.at(-1)).toBe(end);
        expect(new Set(path).size).toBe(nodeCount);

        const construction = constructAllocatedGeometry(
          topology,
          configuration.config,
          sizing.allocation,
          [],
        );
        if (!construction.geometry)
          throw new Error(JSON.stringify(construction.issues));
        expect(
          validatePhysicalCandidate(
            topology,
            construction.geometry,
            configuration.config.minimumPassageWidthMeters,
          ).status,
        ).toBe("valid");
      }
    },
    60_000,
  );

  it("constructs and independently validates a 160-by-80 chamber-free labyrinth", () => {
    const configuration = chamberFreeLabyrinthSnapshot(160, 80, 1400);
    const sizing = deriveTopologyDimensions(configuration);
    expect(sizing.status).toBe("selected");
    if (sizing.status !== "selected") throw new Error(sizing.message);
    expect(sizing).toMatchObject({
      rows: 38,
      columns: 79,
      nodeCount: 3002,
      allocationOptimality: "best-known",
    });
    expect([
      sizing.allocation.widthMeters,
      sizing.allocation.depthMeters,
    ]).toEqual([159, 77]);
    const topology = generateIntendedTopology({
      rows: sizing.rows,
      columns: sizing.columns,
      mode: configuration.config.topology,
      seed: configuration.config.seed,
      gridNodeIds: sizing.allocation.gridNodeIds,
      chamberNodeIds: [],
      nodeCentersById: sizing.allocation.nodeCentersById,
      nodeBoundsById: sizing.allocation.nodeBoundsById,
      corridorWidthMeters: sizing.allocation.corridorWidthMeters,
      entranceNodeId:
        sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      exitNodeId: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    });
    expect(topology.generationIssue).toBeUndefined();
    const construction = constructAllocatedGeometry(
      topology,
      configuration.config,
      sizing.allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error(JSON.stringify(construction.issues));
    expect(
      validatePhysicalCandidate(
        topology,
        construction.geometry,
        configuration.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
  }, 60_000);

  it("publishes the best-known feasible allocation after an unresolved higher-ranked labyrinth", () => {
    const base = snapshot(40, 40);
    const configuration = {
      ...base,
      config: {
        ...base.config,
        topology: "labyrinth" as const,
        targetTopologyNodes: 16,
      },
    };
    const sizing = deriveTopologyDimensions(configuration);
    expect(sizing.status).toBe("selected");
    if (sizing.status !== "selected") throw new Error(sizing.message);
    expect(sizing.nodeCount).toBeGreaterThanOrEqual(16);
    expect(sizing.allocationOptimality).toBe("best-known");
  }, 20_000);

  it.each([
    [40, 40],
    [120, 80],
    [160, 80],
  ])(
    "allocates local chambers across a %sx%s design",
    (widthMeters, depthMeters) => {
      const configuration = snapshot(widthMeters, depthMeters);
      const sizing = deriveTopologyDimensions(configuration);
      expect(
        sizing.status,
        sizing.status === "selected" ? "" : sizing.message,
      ).toBe("selected");
      if (sizing.status !== "selected") return;

      const { allocation } = sizing;
      expect(sizing.nodeCount).toBeGreaterThanOrEqual(
        configuration.config.targetTopologyNodes,
      );
      expect(allocation.widthMeters).toBeGreaterThan(0);
      expect(allocation.depthMeters).toBeGreaterThan(0);
      expect(allocation.widthMeters).toBeLessThanOrEqual(widthMeters);
      expect(allocation.depthMeters).toBeLessThanOrEqual(depthMeters);
      expect(allocation.corridorWidthMeters).toBeGreaterThanOrEqual(
        configuration.config.minimumPassageWidthMeters,
      );
      expect(allocation.corridorWidthRangeMeters[1]).toBeGreaterThan(
        allocation.corridorWidthRangeMeters[0],
      );
      expect(allocation.horizontalCorridorWidthMeters).not.toBe(
        allocation.verticalCorridorWidthMeters,
      );
      expect(allocation.chambers.map((room) => room.areaMetersSquared)).toEqual(
        [16, 36],
      );
      for (const room of allocation.chambers) {
        const roomWidth = room.maxX - room.minX;
        const roomDepth = room.maxY - room.minY;
        expect(roomWidth * roomDepth).toBe(room.areaMetersSquared);
        expect(
          Math.max(roomWidth, roomDepth) / Math.min(roomWidth, roomDepth),
        ).toBeLessThanOrEqual(2);
      }

      const topology = generateIntendedTopology({
        rows: sizing.rows,
        columns: sizing.columns,
        mode: configuration.config.topology,
        seed: configuration.config.seed,
        gridNodeIds: allocation.gridNodeIds,
        chamberNodeIds: allocation.chambers.map((room) => room.nodeId),
        nodeCentersById: allocation.nodeCentersById,
        nodeBoundsById: allocation.nodeBoundsById,
        corridorWidthMeters: allocation.corridorWidthMeters,
        entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
        exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
      });
      expect(topology.generationIssue).toBeUndefined();
      expect(topology.nodes).toHaveLength(allocation.activeNodeCount);
      expect(
        topology.nodes.filter((node) => node.kind === "chamber"),
      ).toHaveLength(2);
      expect(
        topology.nodes.find(
          (node) =>
            node.id === allocation.endpointPlacement.resolved.entrance.nodeId,
        )?.kind,
      ).toBe("corridor");
      expect(
        topology.nodes.find(
          (node) =>
            node.id === allocation.endpointPlacement.resolved.exit.nodeId,
        )?.kind,
      ).toBe("corridor");

      const construction = constructAllocatedGeometry(
        topology,
        configuration.config,
        allocation,
        [],
      );
      expect(construction.issues).toEqual([]);
      if (!construction.geometry) return;
      expect(construction.geometry.chambers).toHaveLength(2);
      const solids = construction.geometry.solidRegions;
      expect(new Set(solids.map((solid) => solid.id)).size).toBe(solids.length);
      for (const solid of solids) {
        expect(
          allocation.chambers.some((room) => {
            const reservedCells = room.reservedCells;
            const minX = Math.min(
              ...reservedCells.map(
                (cell) => allocation.columnBoundaries[cell.column] ?? Infinity,
              ),
            );
            const maxX = Math.max(
              ...reservedCells.map(
                (cell) =>
                  allocation.columnBoundaries[cell.column + 1] ?? -Infinity,
              ),
            );
            const minY = Math.min(
              ...reservedCells.map(
                (cell) => allocation.rowBoundaries[cell.row] ?? Infinity,
              ),
            );
            const maxY = Math.max(
              ...reservedCells.map(
                (cell) => allocation.rowBoundaries[cell.row + 1] ?? -Infinity,
              ),
            );
            return (
              solid.bounds.minX >= minX &&
              solid.bounds.maxX <= maxX &&
              solid.bounds.minY >= minY &&
              solid.bounds.maxY <= maxY
            );
          }),
        ).toBe(true);
        expect(
          construction.geometry.chambers.every((room) => {
            const minX = Math.min(...room.points.map((point) => point.x));
            const maxX = Math.max(...room.points.map((point) => point.x));
            const minY = Math.min(...room.points.map((point) => point.y));
            const maxY = Math.max(...room.points.map((point) => point.y));
            return (
              solid.bounds.maxX <= minX ||
              solid.bounds.minX >= maxX ||
              solid.bounds.maxY <= minY ||
              solid.bounds.minY >= maxY
            );
          }),
        ).toBe(true);
      }
      expect(construction.geometry.entrance.connectedRegionId).not.toBe(
        allocation.chambers[0]?.nodeId,
      );
      expect(construction.geometry.entrance.wall).toBe(
        allocation.endpointPlacement.resolved.entrance.wall,
      );
      expect(construction.geometry.exit.wall).toBe(
        allocation.endpointPlacement.resolved.exit.wall,
      );
      const physical = validatePhysicalCandidate(
        topology,
        construction.geometry,
        configuration.config.minimumPassageWidthMeters,
      );
      expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe(
        "valid",
      );
    },
    60_000,
  );

  it("preserves an explicitly configured uniform corridor width", () => {
    const configuration = snapshot(40, 40, 2);
    const sizing = deriveTopologyDimensions(configuration);
    expect(sizing.status).toBe("selected");
    if (sizing.status !== "selected") return;
    expect(sizing.allocation.corridorWidthMeters).toBe(2);
  });
});
