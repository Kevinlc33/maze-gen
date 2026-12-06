import { describe, expect, it } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import type { MazeConfig } from "../domain/types";
import {
  allocatePhysicalGrid,
  type PhysicalAllocation,
} from "./physicalAllocation";
import { exactRationalToNumber, exactRationalToString } from "./exactRational";
import {
  compareFlexibleCandidateRankings,
  constructFlexibleLabyrinthCandidate,
  deriveExactChamberPreference,
  verifyContractedPath,
  type FlexibleCandidateRanking,
} from "./flexibleChambers";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";

function openGrid(rows: number, columns: number): IntendedTopology {
  return {
    mode: "labyrinth",
    seed: "flexible-chamber-test",
    nodes: Array.from({ length: rows * columns }, (_, index) => {
      const row = Math.floor(index / columns);
      const column = index % columns;
      return {
        id: `node-${row}-${column}`,
        row,
        column,
        kind: "corridor",
        region: "unicursal",
      };
    }),
    edges: [],
  };
}

function candidateFixture(
  config: typeof DEFAULT_MAZE_CONFIG,
  rows = 7,
  columns = 7,
): { allocation: PhysicalAllocation; topology: IntendedTopology } {
  const allocation = allocatePhysicalGrid(openGrid(rows, columns), config, []);
  if (!allocation)
    throw new Error("Fixture grid could not be physically allocated.");
  const topology = generateIntendedTopology({
    rows,
    columns,
    mode: "labyrinth",
    seed: config.seed,
    gridNodeIds: allocation.gridNodeIds,
    chamberNodeIds: [],
    nodeCentersById: allocation.nodeCentersById,
    nodeBoundsById: allocation.nodeBoundsById,
    corridorWidthMeters: allocation.corridorWidthMeters,
    entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
    exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
  });
  return { allocation, topology };
}

describe("flexible Labyrinth chambers", () => {
  it("uses actual candidate-relative interfaces even when geometry is unchanged", () => {
    const narrowReference = deriveExactChamberPreference({
      clearWidthMeters: 8,
      clearDepthMeters: 8,
      adjacentInterfaceWidthsMeters: [2, 2],
      factor: 2,
    });
    const wideReference = deriveExactChamberPreference({
      clearWidthMeters: 8,
      clearDepthMeters: 8,
      adjacentInterfaceWidthsMeters: [4, 4],
      factor: 2,
    });

    expect(exactRationalToNumber(narrowReference.targetArea)).toBe(16);
    expect(exactRationalToString(narrowReference.ratio)).toBe("4/1");
    expect(exactRationalToNumber(wideReference.targetArea)).toBe(64);
    expect(exactRationalToString(wideReference.ratio)).toBe("1/1");
  });

  it("constructs and independently validates a ranked chamber on a seeded base path", () => {
    const config: MazeConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 20,
      topology: "labyrinth" as const,
      wallThicknessMeters: 0.2,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.2,
      targetTopologyNodes: 4,
      seed: "flexible-chamber-construction",
      entrancePlacement: { wall: "west", position: "start" },
      exitPlacement: { wall: "east", position: "end" },
    };
    const fixture = candidateFixture(config, 5, 4);
    expect(
      fixture.topology.generationIssue,
      fixture.topology.generationIssue,
    ).toBeUndefined();
    const result = constructFlexibleLabyrinthCandidate({
      allocation: fixture.allocation,
      hostTopology: fixture.topology,
      config,
      preferences: [{ id: "room-standard", category: "standard" }],
    });

    expect(result.candidateFound, result.reason).toBe(true);
    if (!result.candidateFound) return;
    expect(result.status).toBe("best-known");
    expect(result.physicalValidation.status).toBe("valid");
    expect(result.diagnostics.basePathInvariant).toBe("valid");
    expect(result.diagnostics.physicalChecks).toBe(1);
    expect(result.diagnostics.placementRankingComplete).toBe(false);
    expect(result.chambers).toHaveLength(1);
    expect(result.chambers[0].contractedLogicalNodeId).toBe("room-standard");
    expect(result.chambers[0].adjacentInterfaces).toHaveLength(2);
    for (const physicalInterface of result.chambers[0].adjacentInterfaces) {
      expect(
        result.topology.edges.some(
          (edge) => edge.id === physicalInterface.edgeId,
        ),
      ).toBe(true);
      expect(
        result.topology.nodes.find(
          (node) => node.id === physicalInterface.ordinaryCorridorNodeId,
        )?.kind,
      ).toBe("corridor");
    }
    expect(result.chambers[0].clearFloorCells).toEqual(
      result.chambers[0].constructionReservationCells,
    );
    expect(
      result.chambers[0].wallFootprint.maxX -
        result.chambers[0].wallFootprint.minX,
    ).toBeGreaterThan(result.chambers[0].actualClearDimensionsMeters[0]);
    expect(
      verifyContractedPath(result.topology, result.allocation, result.path),
    ).toBeNull();
    const reorderedPath = [...result.path];
    [reorderedPath[1], reorderedPath[2]] = [reorderedPath[2], reorderedPath[1]];
    expect(
      verifyContractedPath(result.topology, result.allocation, reorderedPath),
    ).toMatch(/unsupported/);
    const unknownPath = [...result.path];
    unknownPath[1] = "unknown-node";
    expect(
      verifyContractedPath(result.topology, result.allocation, unknownPath),
    ).toMatch(/coverage/);
    expect(
      constructFlexibleLabyrinthCandidate({
        allocation: fixture.allocation,
        hostTopology: fixture.topology,
        config,
        preferences: [{ id: "room-standard", category: "standard" }],
      }),
    ).toEqual(result);
  });

  it("produces distinct validated small candidates for independent seeds", () => {
    const config: MazeConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 30,
      depthMeters: 30,
      topology: "labyrinth",
      wallThicknessMeters: 0.2,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.2,
      targetTopologyNodes: 4,
      entrancePlacement: { wall: "south", position: "middle" },
      exitPlacement: { wall: "north", position: "middle" },
    };
    const edgeSets = new Set<string>();
    for (const seed of ["flex-seed-a", "flex-seed-b", "flex-seed-c"]) {
      const seededConfig = { ...config, seed };
      const fixture = candidateFixture(seededConfig, 18, 19);
      const result = constructFlexibleLabyrinthCandidate({
        allocation: fixture.allocation,
        hostTopology: fixture.topology,
        config: seededConfig,
        preferences: [{ id: "room-standard", category: "standard" }],
      });

      expect(result.candidateFound, result.reason).toBe(true);
      if (!result.candidateFound) continue;
      edgeSets.add(
        result.topology.edges
          .map(({ from, to }) => [from, to].sort().join("|"))
          .sort()
          .join(";"),
      );
    }
    expect(edgeSets.size).toBe(3);
  });

  it("ranks utilization before exact preference ratios, then compares ratios exactly", () => {
    const sameGeometryNarrowInterfaces = deriveExactChamberPreference({
      clearWidthMeters: 8,
      clearDepthMeters: 8,
      adjacentInterfaceWidthsMeters: [2, 2],
      factor: 2,
    });
    const sameGeometryWideInterfaces = deriveExactChamberPreference({
      clearWidthMeters: 8,
      clearDepthMeters: 8,
      adjacentInterfaceWidthsMeters: [4, 4],
      factor: 2,
    });
    const candidate = (
      utilization: string,
      ratio: string,
      stableKey: string,
    ): FlexibleCandidateRanking => ({
      minimumAxisUtilizationExact: utilization,
      occupiedAreaUtilizationExact: utilization,
      worstFirstPreferenceRatiosExact: [ratio],
      activeNodeCount: 20,
      ordinaryWidthDisparityMeters: 0,
      footprintAspectRatioDeviation: 0,
      stableKey,
    });
    const higherUtilization = candidate(
      "9/10",
      exactRationalToString(sameGeometryNarrowInterfaces.ratio),
      "high-util",
    );
    const betterPreference = candidate(
      "8/10",
      exactRationalToString(sameGeometryWideInterfaces.ratio),
      "good-fit",
    );
    const equalUtilizationBetterPreference = candidate(
      "9/10",
      exactRationalToString(sameGeometryWideInterfaces.ratio),
      "fit",
    );

    expect(
      compareFlexibleCandidateRankings(higherUtilization, betterPreference),
    ).toBeLessThan(0);
    expect(
      compareFlexibleCandidateRankings(
        equalUtilizationBetterPreference,
        higherUtilization,
      ),
    ).toBeLessThan(0);
  });

  it("composes and validates two- and three-chamber path contractions", () => {
    const config: MazeConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 20,
      topology: "labyrinth",
      wallThicknessMeters: 0.2,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.2,
      targetTopologyNodes: 4,
      seed: "flexible-multiple-chambers",
      entrancePlacement: { wall: "west", position: "start" },
      exitPlacement: { wall: "east", position: "end" },
    };
    const fixture = candidateFixture(config);
    expect(fixture.topology.generationIssue).toBeUndefined();
    const preferenceSets = [
      [
        { id: "room-standard", category: "standard" as const },
        { id: "room-larger", category: "larger" as const },
      ],
      [
        { id: "room-standard", category: "standard" as const },
        { id: "room-larger", category: "larger" as const },
        { id: "room-grand", category: "grand" as const },
      ],
    ];

    for (const preferences of preferenceSets) {
      const result = constructFlexibleLabyrinthCandidate({
        allocation: fixture.allocation,
        hostTopology: fixture.topology,
        config,
        preferences,
      });

      expect(result.candidateFound, result.reason).toBe(true);
      if (!result.candidateFound) continue;
      expect(result.chambers.map(({ id }) => id)).toEqual(
        preferences.map(({ id }) => id),
      );
      expect(result.physicalValidation.status).toBe("valid");
      expect(result.diagnostics.basePathInvariant).toBe("valid");
    }
  });

  it("rejects a branching base topology before chamber composition", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      topology: "labyrinth" as const,
      widthMeters: 20,
      depthMeters: 20,
      targetTopologyNodes: 4,
    };
    const fixture = candidateFixture(config, 5, 5);
    const invalidTopology = {
      ...fixture.topology,
      edges: fixture.topology.edges.slice(1),
    };
    const result = constructFlexibleLabyrinthCandidate({
      allocation: fixture.allocation,
      hostTopology: invalidTopology,
      config,
      preferences: [{ id: "room-standard", category: "standard" }],
    });

    expect(result.candidateFound).toBe(false);
    expect(result.status).toBe("unresolved");
    if (result.candidateFound) return;
    expect(result.diagnostics.basePathInvariant).toBe("invalid");
    expect(result.reason).toMatch(/spanning path|degree/i);
    expect(result.diagnostics.physicalChecks).toBe(0);
  });

  it("rejects chamber IDs that collide with base topology nodes", () => {
    const config: MazeConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 20,
      topology: "labyrinth",
      wallThicknessMeters: 0.2,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.2,
      targetTopologyNodes: 4,
      seed: "flexible-id-collision",
      entrancePlacement: { wall: "west", position: "start" },
      exitPlacement: { wall: "east", position: "end" },
    };
    const fixture = candidateFixture(config, 5, 4);
    const result = constructFlexibleLabyrinthCandidate({
      allocation: fixture.allocation,
      hostTopology: fixture.topology,
      config,
      preferences: [{ id: "node-0-0", category: "standard" }],
    });

    expect(result).toMatchObject({
      status: "invalid",
      candidateFound: false,
    });
    expect(result.diagnostics.physicalChecks).toBe(0);
  });

  it("reports interval-enumeration exhaustion without physical validation", () => {
    const rows = 4;
    const columns = 600;
    const config: MazeConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 2_000,
      depthMeters: 5,
      topology: "labyrinth",
      wallThicknessMeters: 0.2,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.2,
      targetTopologyNodes: 4,
      entrancePlacement: { wall: "west", position: "start" },
      exitPlacement: { wall: "west", position: "end" },
      seed: "bounded-interval-fixture",
    };
    const allocation = allocatePhysicalGrid(
      openGrid(rows, columns),
      config,
      [],
    );
    if (!allocation)
      throw new Error("Large bounded fixture could not be allocated.");
    const route = Array.from({ length: rows }, (_, row) =>
      Array.from({ length: columns }, (_, column) => ({
        row,
        column: row % 2 === 0 ? column : columns - column - 1,
      })),
    ).flat();
    if (
      allocation.endpointPlacement.resolved.entrance.nodeId !==
      allocation.gridNodeIds[route[0].row][route[0].column]
    ) {
      route.reverse();
    }
    const nodes = allocation.gridNodeIds.flatMap((row, rowIndex) =>
      row.map((id, column) => ({
        id: id ?? `inactive-${rowIndex}-${column}`,
        row: rowIndex,
        column,
        kind: "corridor" as const,
        region: "unicursal" as const,
      })),
    );
    const edges = route.slice(1).map((cell, index) => {
      const previous = route[index];
      const from = allocation.gridNodeIds[previous.row][previous.column];
      const to = allocation.gridNodeIds[cell.row][cell.column];
      if (!from || !to)
        throw new Error("Bounded route contains an inactive cell.");
      const [first, second] = [from, to].sort();
      return {
        id: `edge-${first}-${second}`,
        from: first,
        to: second,
        kind: "unicursal" as const,
        interface: { first: previous, second: cell },
      };
    });
    const hostTopology: IntendedTopology = {
      mode: "labyrinth",
      seed: config.seed,
      nodes,
      edges,
    };

    const result = constructFlexibleLabyrinthCandidate({
      allocation,
      hostTopology,
      config,
      preferences: [{ id: "room-standard", category: "standard" }],
    });

    expect(result.status).toBe("resource-limit");
    expect(result.candidateFound).toBe(false);
    expect(result.diagnostics.physicalChecks).toBe(0);
    expect(result.diagnostics.placementRankingComplete).toBe(false);
  });

  it("counts attempted rejected tuples and reuses interval enumeration across preferences", () => {
    const config: MazeConfig = {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 20,
      topology: "labyrinth",
      wallThicknessMeters: 0.2,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.2,
      targetTopologyNodes: 4,
      seed: "flexible-multiple-chambers",
      entrancePlacement: { wall: "west", position: "start" },
      exitPlacement: { wall: "east", position: "end" },
    };
    const fixture = candidateFixture(config);
    const preferences = [
      { id: "room-standard", category: "standard" as const },
      { id: "room-larger", category: "larger" as const },
    ];
    const one = constructFlexibleLabyrinthCandidate({
      allocation: fixture.allocation,
      hostTopology: fixture.topology,
      config,
      preferences: preferences.slice(0, 1),
      maximumRankedSelections: 1,
    });
    const two = constructFlexibleLabyrinthCandidate({
      allocation: fixture.allocation,
      hostTopology: fixture.topology,
      config,
      preferences,
      maximumRankedSelections: 1,
    });
    const conflicting = constructFlexibleLabyrinthCandidate({
      allocation: fixture.allocation,
      hostTopology: fixture.topology,
      config,
      preferences: [preferences[0], { ...preferences[0], id: "room-two" }],
      maximumRankedSelections: 2,
    });
    expect(two.diagnostics.examinedIntervals).toBe(
      one.diagnostics.examinedIntervals,
    );
    expect(two.diagnostics.rankedSelectionsExamined).toBe(1);
    expect(two.status).toBe("resource-limit");
    expect(two.diagnostics.physicalChecks).toBe(0);
    expect(conflicting.diagnostics.rankedSelectionsExamined).toBe(2);
    expect(conflicting.status).toBe("resource-limit");
    expect(conflicting.diagnostics.physicalChecks).toBe(0);
  });
});
