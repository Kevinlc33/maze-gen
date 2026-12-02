import type { ConfigurationSnapshot } from "../config/configurationStore";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import {
  assessIncrementAlignedChamberArea,
  enumeratePhysicalGridAllocations,
  type PhysicalAllocation,
  type PhysicalAllocationSearchResult,
} from "../geometry/physicalAllocation";
import { assignChambersToTopology } from "../generation/candidateWorker";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import {
  generateIntendedTopology,
  type IntendedTopology,
  type TopologyEdge,
  type TopologyNode,
} from "./generator";

const MAX_GRID_COMBINATIONS = 100_000;
const MAX_GRID_CELL_EVALUATIONS = 1_000_000;
const MAX_ALLOCATION_EVALUATIONS = 16_384;
const MAX_ALLOCATION_COMBINATIONS_PER_GRID = 256;
const MAX_PHYSICAL_CHECKS = 1_024;

export type TopologyDimensionsResult =
  | {
      status: "selected";
      rows: number;
      columns: number;
      nodeCount: number;
      allocation: PhysicalAllocation;
    }
  | { status: "infeasible"; message: string }
  | { status: "resource-limit"; message: string };

function compareDimensions(
  left: {
    nodeCount: number;
    minimumAxisUtilization: number;
    areaUtilization: number;
    aspectDifference: number;
  },
  right: {
    nodeCount: number;
    minimumAxisUtilization: number;
    areaUtilization: number;
    aspectDifference: number;
  },
): number {
  return (
    compareAllocationQuality(left, right) || left.nodeCount - right.nodeCount
  );
}

function compareAllocationQuality(
  left: {
    minimumAxisUtilization: number;
    areaUtilization: number;
    aspectDifference: number;
  },
  right: {
    minimumAxisUtilization: number;
    areaUtilization: number;
    aspectDifference: number;
  },
): number {
  return (
    right.minimumAxisUtilization - left.minimumAxisUtilization ||
    right.areaUtilization - left.areaUtilization ||
    (Math.abs(left.aspectDifference - right.aspectDifference) <=
    8 *
      Number.EPSILON *
      Math.max(1, left.aspectDifference, right.aspectDifference)
      ? 0
      : left.aspectDifference - right.aspectDifference)
  );
}
function gridTopology(
  mode: IntendedTopology["mode"],
  rows: number,
  columns: number,
  edges: TopologyEdge[],
): IntendedTopology {
  const nodes: TopologyNode[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      nodes.push({
        id: `node-${row}-${column}`,
        row,
        column,
        kind: "corridor",
        region:
          mode === "labyrinth" || (mode === "hybrid" && row === 0)
            ? "unicursal"
            : "branching",
      });
    }
  }
  return { mode, seed: "topology-sizing-feasibility", nodes, edges };
}

function allGridEdges(rows: number, columns: number): TopologyEdge[] {
  const edges: TopologyEdge[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const from = `node-${row}-${column}`;
      if (column + 1 < columns) {
        edges.push({
          id: `sizing-horizontal-${row}-${column}`,
          from,
          to: `node-${row}-${column + 1}`,
          kind: "corridor",
        });
      }
      if (row + 1 < rows) {
        edges.push({
          id: `sizing-vertical-${row}-${column}`,
          from,
          to: `node-${row + 1}-${column}`,
          kind: "corridor",
        });
      }
    }
  }
  return edges;
}

function* gridAllocations(
  configuration: ConfigurationSnapshot,
  rows: number,
  columns: number,
): Generator<PhysicalAllocation, PhysicalAllocationSearchResult> {
  const config = configuration.config;
  const nodeCount = rows * columns;
  const enabledChambers = configuration.chambers.filter(
    (chamber) => chamber.enabled,
  );
  if (enabledChambers.length > nodeCount) {
    return { complete: false, budgetExceeded: false };
  }

  const edges = allGridEdges(rows, columns);
  const allOpenTopology = gridTopology(config.topology, rows, columns, edges);
  const chamberAssignments = assignChambersToTopology(
    configuration,
    allOpenTopology,
  );
  if (!chamberAssignments) return { complete: true, budgetExceeded: false };
  const allocations = enumeratePhysicalGridAllocations(
    allOpenTopology,
    config,
    chamberAssignments,
    MAX_ALLOCATION_COMBINATIONS_PER_GRID,
  );
  let next = allocations.next();
  while (!next.done) {
    yield next.value;
    next = allocations.next();
  }
  return next.value;
}

export function deriveTopologyDimensions(
  configuration: ConfigurationSnapshot,
): TopologyDimensionsResult {
  const { config } = configuration;
  const infeasible = (message: string): TopologyDimensionsResult => ({
    status: "infeasible",
    message,
  });
  if (
    !Number.isSafeInteger(config.targetTopologyNodes) ||
    config.targetTopologyNodes < 4
  ) {
    return infeasible(
      "The minimum topology-node target must be an integer of at least 4.",
    );
  }

  const clearWidth =
    config.uniformCorridorWidthMeters ?? config.minimumPassageWidthMeters;
  const requiredCellSpan = clearWidth + config.wallThicknessMeters;
  if (
    !Number.isFinite(requiredCellSpan) ||
    requiredCellSpan <= GEOMETRY_EPSILON_METERS
  ) {
    return infeasible(
      "Physical passage and wall dimensions do not permit a feasible topology grid.",
    );
  }

  const maxRows = Math.floor(
    (config.depthMeters -
      config.wallThicknessMeters +
      GEOMETRY_EPSILON_METERS) /
      requiredCellSpan,
  );
  const maxColumns = Math.floor(
    (config.widthMeters -
      config.wallThicknessMeters +
      GEOMETRY_EPSILON_METERS) /
      requiredCellSpan,
  );
  if (maxRows < 2 || maxColumns < 2) {
    return infeasible(
      "No rectangular topology with at least two rows and columns fits the physical dimensions.",
    );
  }
  const requestedChamberArea = configuration.chambers.reduce(
    (total, chamber) =>
      total + (chamber.enabled ? chamber.areaMetersSquared : 0),
    0,
  );
  if (
    requestedChamberArea >
    config.widthMeters * config.depthMeters + GEOMETRY_EPSILON_METERS
  ) {
    return infeasible(
      "The requested nonoverlapping chamber areas exceed the available design area.",
    );
  }
  if (!Number.isSafeInteger(maxRows) || !Number.isSafeInteger(maxColumns)) {
    return {
      status: "resource-limit",
      message:
        "Topology sizing exceeded its safe physical-dimension enumeration limit.",
    };
  }

  const gridCombinationCount = (maxRows - 1) * (maxColumns - 1);
  if (
    !Number.isSafeInteger(gridCombinationCount) ||
    gridCombinationCount > MAX_GRID_COMBINATIONS
  ) {
    return {
      status: "resource-limit",
      message:
        "Topology sizing exceeded its bounded grid-enumeration resource limit.",
    };
  }
  if (config.targetTopologyNodes > maxRows * maxColumns) {
    return infeasible(
      "No physically bounded grid can meet the requested topology-node target.",
    );
  }
  if (config.constructionIncrementMeters !== null) {
    for (const chamber of configuration.chambers) {
      if (!chamber.enabled) continue;
      const feasibility = assessIncrementAlignedChamberArea(
        chamber.areaMetersSquared,
        clearWidth,
        config.constructionIncrementMeters,
      );
      if (feasibility === "infeasible") {
        return infeasible(
          `Chamber ${chamber.id} usable area cannot be represented with the requested construction increment and passage width.`,
        );
      }
      if (feasibility === "resource-limit") {
        return {
          status: "resource-limit",
          message:
            "Chamber dimension search exceeded its bounded increment-enumeration limit.",
        };
      }
    }
  }
  const maximumChamberWidth = configuration.chambers
    .filter((chamber) => chamber.enabled)
    .reduce(
      (maximum, chamber) =>
        Math.min(maximum, Math.sqrt(chamber.areaMetersSquared)),
      Number.POSITIVE_INFINITY,
    );
  let best: {
    rows: number;
    columns: number;
    nodeCount: number;
    minimumAxisUtilization: number;
    areaUtilization: number;
    aspectDifference: number;
    allocation: PhysicalAllocation;
  } | null = null;
  let evaluatedCells = 0;
  let evaluatedAllocations = 0;
  let physicalChecks = 0;
  const unproven: Array<{
    rows: number;
    columns: number;
    nodeCount: number;
    minimumAxisUtilization: number | null;
    areaUtilization: number | null;
    aspectDifference: number | null;
  }> = [];
  let searchIncomplete = false;
  const grids: Array<{ rows: number; columns: number; nodeCount: number }> = [];
  for (let rows = 2; rows <= maxRows; rows += 1) {
    for (let columns = 2; columns <= maxColumns; columns += 1) {
      const nodeCount = rows * columns;
      if (nodeCount >= config.targetTopologyNodes) {
        grids.push({ rows, columns, nodeCount });
      }
    }
  }
  const approximateAllocation = ({
    rows,
    columns,
  }: {
    rows: number;
    columns: number;
  }) => {
    if (config.uniformCorridorWidthMeters === null) {
      const quantize = (maximum: number) =>
        config.constructionIncrementMeters === null
          ? maximum
          : Math.floor(
              (maximum + GEOMETRY_EPSILON_METERS) /
                config.constructionIncrementMeters,
            ) * config.constructionIncrementMeters;
      const minimumCorridorWidth =
        config.constructionIncrementMeters === null
          ? config.minimumPassageWidthMeters
          : Math.ceil(
              (config.minimumPassageWidthMeters - GEOMETRY_EPSILON_METERS) /
                config.constructionIncrementMeters,
            ) * config.constructionIncrementMeters;
      const verticalCorridorWidth = quantize(
        Math.min(
          (config.widthMeters - config.wallThicknessMeters) / columns -
            config.wallThicknessMeters,
          maximumChamberWidth,
        ),
      );
      let horizontalCorridorWidth = quantize(
        Math.min(
          (config.depthMeters - config.wallThicknessMeters) / rows -
            config.wallThicknessMeters,
          maximumChamberWidth,
        ),
      );
      if (
        Math.abs(verticalCorridorWidth - horizontalCorridorWidth) <
        GEOMETRY_EPSILON_METERS
      ) {
        const available = verticalCorridorWidth - minimumCorridorWidth;
        const variation =
          config.constructionIncrementMeters === null
            ? Math.min(available, verticalCorridorWidth * 0.1)
            : available >=
                config.constructionIncrementMeters - GEOMETRY_EPSILON_METERS
              ? config.constructionIncrementMeters
              : 0;
        horizontalCorridorWidth = Math.max(
          minimumCorridorWidth,
          horizontalCorridorWidth - variation,
        );
      }
      const width =
        columns * (verticalCorridorWidth + config.wallThicknessMeters) +
        config.wallThicknessMeters;
      const depth =
        rows * (horizontalCorridorWidth + config.wallThicknessMeters) +
        config.wallThicknessMeters;
      return {
        width,
        depth,
        minimumAxisUtilization: Math.min(
          width / config.widthMeters,
          depth / config.depthMeters,
        ),
        areaUtilization:
          (width * depth) / (config.widthMeters * config.depthMeters),
        aspectDifference: Math.abs(
          Math.log(width / depth / (config.widthMeters / config.depthMeters)),
        ),
      };
    }
    const maximumCorridorWidth =
      config.uniformCorridorWidthMeters ??
      Math.min(
        (config.widthMeters - config.wallThicknessMeters) / columns -
          config.wallThicknessMeters,
        (config.depthMeters - config.wallThicknessMeters) / rows -
          config.wallThicknessMeters,
        maximumChamberWidth,
      );
    const corridorWidth =
      config.constructionIncrementMeters === null
        ? maximumCorridorWidth
        : Math.floor(
            (maximumCorridorWidth + GEOMETRY_EPSILON_METERS) /
              config.constructionIncrementMeters,
          ) * config.constructionIncrementMeters;
    const width =
      columns * (corridorWidth + config.wallThicknessMeters) +
      config.wallThicknessMeters;
    const depth =
      rows * (corridorWidth + config.wallThicknessMeters) +
      config.wallThicknessMeters;
    return {
      width,
      depth,
      minimumAxisUtilization: Math.min(
        width / config.widthMeters,
        depth / config.depthMeters,
      ),
      areaUtilization:
        (width * depth) / (config.widthMeters * config.depthMeters),
      aspectDifference: Math.abs(
        Math.log(width / depth / (config.widthMeters / config.depthMeters)),
      ),
    };
  };
  const compareLayouts = (
    left: Parameters<typeof compareDimensions>[0],
    right: Parameters<typeof compareDimensions>[1],
  ) => compareDimensions(left, right);
  grids.sort(
    (left, right) =>
      compareLayouts(
        { ...left, ...approximateAllocation(left) },
        { ...right, ...approximateAllocation(right) },
      ) ||
      left.rows - right.rows ||
      left.columns - right.columns,
  );
  for (const grid of grids) {
    const { rows, columns, nodeCount } = grid;
    if (
      best &&
      compareAllocationQuality(approximateAllocation(grid), best) > 0
    ) {
      break;
    }
    const maximumCorridorWidth =
      config.uniformCorridorWidthMeters ??
      Math.min(
        (config.widthMeters - config.wallThicknessMeters) / columns -
          config.wallThicknessMeters,
        (config.depthMeters - config.wallThicknessMeters) / rows -
          config.wallThicknessMeters,
        maximumChamberWidth,
      );
    const feasibleCorridorWidth =
      config.constructionIncrementMeters === null
        ? maximumCorridorWidth
        : Math.floor(
            (maximumCorridorWidth + GEOMETRY_EPSILON_METERS) /
              config.constructionIncrementMeters,
          ) * config.constructionIncrementMeters;
    if (feasibleCorridorWidth < clearWidth - GEOMETRY_EPSILON_METERS) continue;
    evaluatedCells += nodeCount;
    if (evaluatedCells > MAX_GRID_CELL_EVALUATIONS) {
      return {
        status: "resource-limit",
        message:
          "Topology sizing exceeded its bounded physical-feasibility evaluation limit.",
      };
    }
    const allocations = gridAllocations(configuration, rows, columns);
    let next = allocations.next();
    while (!next.done) {
      const allocation = next.value;
      evaluatedAllocations += 1;
      if (evaluatedAllocations > MAX_ALLOCATION_EVALUATIONS) {
        return {
          status: "resource-limit",
          message:
            "Topology sizing exceeded its bounded physical-allocation evaluation limit.",
        };
      }
      if (allocation.activeNodeCount < config.targetTopologyNodes) {
        next = allocations.next();
        continue;
      }
      const candidate = {
        rows,
        columns,
        nodeCount: allocation.activeNodeCount,
        minimumAxisUtilization: Math.min(
          allocation.widthMeters / config.widthMeters,
          allocation.depthMeters / config.depthMeters,
        ),
        areaUtilization:
          (allocation.widthMeters * allocation.depthMeters) /
          (config.widthMeters * config.depthMeters),
        aspectDifference: Math.abs(
          Math.log(
            allocation.widthMeters /
              allocation.depthMeters /
              (config.widthMeters / config.depthMeters),
          ),
        ),
        allocation,
      };
      if (best && compareLayouts(candidate, best) >= 0) {
        next = allocations.next();
        continue;
      }
      const topology = generateIntendedTopology({
        rows,
        columns,
        mode: config.topology,
        seed: config.seed,
        candidateIndex: 0,
        gridNodeIds: allocation.gridNodeIds,
        chamberNodeIds: allocation.chambers.map((chamber) => chamber.nodeId),
        nodeCentersById: allocation.nodeCentersById,
        nodeBoundsById: allocation.nodeBoundsById,
        corridorWidthMeters: allocation.corridorWidthMeters,
        entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
        exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
      });
      if (topology.generationIssue) {
        next = allocations.next();
        continue;
      }
      physicalChecks += 1;
      if (physicalChecks > MAX_PHYSICAL_CHECKS) {
        return {
          status: "resource-limit",
          message:
            "Topology sizing exceeded its bounded physical-allocation verification limit.",
        };
      }
      const construction = constructAllocatedGeometry(
        topology,
        config,
        allocation,
        [],
      );
      if (construction.geometry) {
        const physical = validatePhysicalCandidate(
          topology,
          construction.geometry,
          config.minimumPassageWidthMeters,
        );
        if (physical.status === "valid") {
          best = candidate;
        } else if (
          physical.status === "incomplete" &&
          !physical.navigation.issues.some(
            (issue) => issue.code === "invalid-endpoint",
          )
        ) {
          unproven.push(candidate);
        }
      } else if (
        construction.issues.some((issue) => issue.code === "invalid-grid")
      ) {
        unproven.push(candidate);
      }
      next = allocations.next();
    }
    if (next.value.budgetExceeded) {
      return {
        status: "resource-limit",
        message:
          "Topology sizing exceeded its bounded physical-allocation combination limit.",
      };
    }
    if (!next.value.complete) searchIncomplete = true;
    if (!next.value.complete)
      unproven.push({
        rows,
        columns,
        nodeCount,
        minimumAxisUtilization: null,
        areaUtilization: null,
        aspectDifference: null,
      });
  }

  if (!best) {
    return searchIncomplete
      ? {
          status: "resource-limit",
          message:
            "The current bounded physical-allocation search cannot establish whether a layout meets the requested target.",
        }
      : infeasible(
          "No locally reserved topology layout meets the minimum active-node target and physical constraints.",
        );
  }
  if (
    unproven.some(
      (candidate) =>
        candidate.minimumAxisUtilization === null ||
        candidate.areaUtilization === null ||
        candidate.aspectDifference === null ||
        compareLayouts(
          {
            ...candidate,
            minimumAxisUtilization: candidate.minimumAxisUtilization,
            areaUtilization: candidate.areaUtilization,
            aspectDifference: candidate.aspectDifference,
          },
          best,
        ) <= 0,
    )
  ) {
    return {
      status: "resource-limit",
      message:
        "The current bounded physical-allocation search cannot establish an optimal layout.",
    };
  }
  return {
    status: "selected",
    rows: best.rows,
    columns: best.columns,
    nodeCount: best.nodeCount,
    allocation: best.allocation,
  };
}
