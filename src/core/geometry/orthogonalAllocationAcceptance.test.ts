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

describe("orthogonal allocation acceptance regressions", () => {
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
