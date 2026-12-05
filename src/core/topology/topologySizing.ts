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
import { effectiveMaximumOrdinaryCorridorWidthMeters } from "../config/validation";
import {
  generateIntendedTopology,
  type TopologyEdge,
  type IntendedTopology,
  type TopologyNode,
} from "./generator";

const MAX_GRID_COMBINATIONS = 100_000;
const MAX_GRID_CELL_EVALUATIONS = 1_000_000;
const MAX_ALLOCATION_EVALUATIONS = 16_384;
const MAX_ALLOCATION_COMBINATIONS_PER_GRID = 256;
const MAX_PHYSICAL_CHECKS = 1_024;

function areaUtilization(
  width: number,
  depth: number,
  requestedWidth: number,
  requestedDepth: number,
): number {
  return (width / requestedWidth) * (depth / requestedDepth);
}

interface ExactBinaryFraction {
  numerator: bigint;
  exponent: number;
}

function exactBinaryFraction(value: number): ExactBinaryFraction {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const sign = bits >> 63n ? -1n : 1n;
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  return exponentBits === 0
    ? { numerator: sign * fraction, exponent: -1074 }
    : {
        numerator: sign * ((1n << 52n) | fraction),
        exponent: exponentBits - 1023 - 52,
      };
}

function addExactBinaryFractions(
  left: ExactBinaryFraction,
  right: ExactBinaryFraction,
): ExactBinaryFraction {
  const exponent = Math.min(left.exponent, right.exponent);
  return {
    numerator:
      (left.numerator << BigInt(left.exponent - exponent)) +
      (right.numerator << BigInt(right.exponent - exponent)),
    exponent,
  };
}

function compareExactBinaryFractions(
  left: ExactBinaryFraction,
  right: ExactBinaryFraction,
): number {
  const exponent = Math.min(left.exponent, right.exponent);
  const leftNumerator = left.numerator << BigInt(left.exponent - exponent);
  const rightNumerator = right.numerator << BigInt(right.exponent - exponent);
  return leftNumerator < rightNumerator
    ? -1
    : leftNumerator > rightNumerator
      ? 1
      : 0;
}

function chamberAreasExceedDesignArea(
  areas: readonly number[],
  width: number,
  depth: number,
): boolean {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(depth) ||
    width <= 0 ||
    depth <= 0 ||
    areas.some((area) => !Number.isFinite(area) || area < 0)
  ) {
    return false;
  }
  const exactSum = areas
    .map(exactBinaryFraction)
    .reduce(addExactBinaryFractions, { numerator: 0n, exponent: 0 });
  const exactProduct = (() => {
    const left = exactBinaryFraction(width);
    const right = exactBinaryFraction(depth);
    return {
      numerator: left.numerator * right.numerator,
      exponent: left.exponent + right.exponent,
    };
  })();
  return compareExactBinaryFractions(exactSum, exactProduct) > 0;
}

function aspectRatioDeviation(
  width: number,
  depth: number,
  requestedWidth: number,
  requestedDepth: number,
): number {
  return Math.abs(
    Math.log(width) -
      Math.log(depth) -
      Math.log(requestedWidth) +
      Math.log(requestedDepth),
  );
}

export type TopologyDimensionsResult =
  | {
      status: "selected";
      rows: number;
      columns: number;
      nodeCount: number;
      allocation: PhysicalAllocation;
      allocationOptimality: "proven-optimal" | "best-known";
    }
  | { status: "infeasible"; message: string }
  | { status: "resource-limit"; message: string };

function compareDimensions(
  left: {
    nodeCount: number;
    minimumAxisUtilization: number;
    areaUtilization: number;
    widthDisparity: number;
    aspectDifference: number;
  },
  right: {
    nodeCount: number;
    minimumAxisUtilization: number;
    areaUtilization: number;
    widthDisparity: number;
    aspectDifference: number;
  },
): number {
  return compareAllocationQuality(left, right);
}

function compareAllocationQuality(
  left: {
    minimumAxisUtilization: number;
    areaUtilization: number;
    nodeCount: number;
    widthDisparity: number;
    aspectDifference: number;
  },
  right: {
    minimumAxisUtilization: number;
    areaUtilization: number;
    nodeCount: number;
    widthDisparity: number;
    aspectDifference: number;
  },
): number {
  return (
    right.minimumAxisUtilization - left.minimumAxisUtilization ||
    right.areaUtilization - left.areaUtilization ||
    right.nodeCount - left.nodeCount ||
    left.widthDisparity - right.widthDisparity ||
    left.aspectDifference - right.aspectDifference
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

  const allocationTopology = gridTopology(config.topology, rows, columns, []);
  const chamberAssignments =
    enabledChambers.length === 0
      ? []
      : assignChambersToTopology(configuration, allocationTopology);
  if (!chamberAssignments) return { complete: false, budgetExceeded: false };
  const allocations = enumeratePhysicalGridAllocations(
    allocationTopology,
    config,
    chamberAssignments,
    MAX_ALLOCATION_COMBINATIONS_PER_GRID,
  );
  let next = allocations.next();
  while (!next.done) {
    yield next.value;
    next = allocations.next();
  }
  return {
    complete: next.value.complete && enabledChambers.length === 0,
    budgetExceeded: next.value.budgetExceeded,
  };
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
  const maximumOrdinaryCorridorWidth =
    config.uniformCorridorWidthMeters === null
      ? effectiveMaximumOrdinaryCorridorWidthMeters(config)
      : Number.POSITIVE_INFINITY;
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
  if (
    chamberAreasExceedDesignArea(
      configuration.chambers
        .filter((chamber) => chamber.enabled)
        .map((chamber) => chamber.areaMetersSquared),
      config.widthMeters,
      config.depthMeters,
    )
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
    widthDisparity: number;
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
    widthDisparity: number | null;
    aspectDifference: number | null;
  }> = [];
  const unresolvedReasons: string[] = [];
  let searchIncomplete = false;
  const selectedResult = (
    allocationOptimality: "proven-optimal" | "best-known",
  ): TopologyDimensionsResult => {
    if (!best) {
      throw new Error("Cannot publish an allocation before one is validated.");
    }
    return {
      status: "selected",
      rows: best.rows,
      columns: best.columns,
      nodeCount: best.nodeCount,
      allocation: best.allocation,
      allocationOptimality,
    };
  };
  const boundedResult = (message: string): TopologyDimensionsResult =>
    best
      ? selectedResult("best-known")
      : {
          status: "resource-limit",
          message,
        };
  const grids: Array<{ rows: number; columns: number; nodeCount: number }> = [];
  for (let rows = 2; rows <= maxRows; rows += 1) {
    for (let columns = 2; columns <= maxColumns; columns += 1) {
      const nodeCount = rows * columns;
      if (nodeCount >= config.targetTopologyNodes) {
        grids.push({ rows, columns, nodeCount });
      }
    }
  }
  // This estimate orders search only; it is never used to prune a candidate.
  const estimateAllocationForSearchOrder = ({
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
      const verticalCorridorWidth = quantize(
        Math.min(
          (config.widthMeters - config.wallThicknessMeters) / columns -
            config.wallThicknessMeters,
          maximumChamberWidth,
          maximumOrdinaryCorridorWidth,
        ),
      );
      const horizontalCorridorWidth = quantize(
        Math.min(
          (config.depthMeters - config.wallThicknessMeters) / rows -
            config.wallThicknessMeters,
          maximumChamberWidth,
          maximumOrdinaryCorridorWidth,
        ),
      );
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
        areaUtilization: areaUtilization(
          width,
          depth,
          config.widthMeters,
          config.depthMeters,
        ),
        widthDisparity: Math.abs(
          verticalCorridorWidth - horizontalCorridorWidth,
        ),
        aspectDifference: aspectRatioDeviation(
          width,
          depth,
          config.widthMeters,
          config.depthMeters,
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
        maximumOrdinaryCorridorWidth,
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
      areaUtilization: areaUtilization(
        width,
        depth,
        config.widthMeters,
        config.depthMeters,
      ),
      widthDisparity: 0,
      aspectDifference: aspectRatioDeviation(
        width,
        depth,
        config.widthMeters,
        config.depthMeters,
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
        { ...left, ...estimateAllocationForSearchOrder(left) },
        { ...right, ...estimateAllocationForSearchOrder(right) },
      ) ||
      left.rows - right.rows ||
      left.columns - right.columns,
  );
  for (const grid of grids) {
    const { rows, columns, nodeCount } = grid;
    const maximumCorridorWidth =
      config.uniformCorridorWidthMeters ??
      Math.min(
        (config.widthMeters - config.wallThicknessMeters) / columns -
          config.wallThicknessMeters,
        (config.depthMeters - config.wallThicknessMeters) / rows -
          config.wallThicknessMeters,
        maximumChamberWidth,
        maximumOrdinaryCorridorWidth,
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
      return boundedResult(
        "Topology sizing exceeded its bounded physical-feasibility evaluation limit.",
      );
    }
    const allocations = gridAllocations(configuration, rows, columns);
    let next = allocations.next();
    while (!next.done) {
      const allocation = next.value;
      evaluatedAllocations += 1;
      if (evaluatedAllocations > MAX_ALLOCATION_EVALUATIONS) {
        return boundedResult(
          "Topology sizing exceeded its bounded physical-allocation evaluation limit.",
        );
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
        areaUtilization: areaUtilization(
          allocation.widthMeters,
          allocation.depthMeters,
          config.widthMeters,
          config.depthMeters,
        ),
        widthDisparity:
          allocation.corridorWidthRangeMeters[1] -
          allocation.corridorWidthRangeMeters[0],
        aspectDifference: aspectRatioDeviation(
          allocation.widthMeters,
          allocation.depthMeters,
          config.widthMeters,
          config.depthMeters,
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
        if (topology.generationStatus !== "proven-infeasible") {
          unproven.push(candidate);
          unresolvedReasons.push(
            `${rows}x${columns}: ${topology.generationIssue}`,
          );
        }
        next = allocations.next();
        continue;
      }
      physicalChecks += 1;
      if (physicalChecks > MAX_PHYSICAL_CHECKS) {
        return boundedResult(
          "Topology sizing exceeded its bounded physical-allocation verification limit.",
        );
      }
      const construction = constructAllocatedGeometry(
        topology,
        config,
        allocation,
        [],
      );
      if (!construction.geometry) {
        unproven.push(candidate);
        unresolvedReasons.push(
          `${rows}x${columns}: allocated geometry construction rejected the generated topology`,
        );
      } else {
        const physical = validatePhysicalCandidate(
          topology,
          construction.geometry,
          config.minimumPassageWidthMeters,
        );
        if (physical.status === "valid") {
          best = candidate;
        } else {
          unproven.push(candidate);
          unresolvedReasons.push(
            `${rows}x${columns}: generated topology failed physical validation: ${
              physical.navigation.issues
                .map((issue) => issue.message)
                .join("; ") || physical.status
            }`,
          );
        }
      }
      next = allocations.next();
    }
    if (next.value.budgetExceeded) {
      return boundedResult(
        "Topology sizing exceeded its bounded physical-allocation combination limit.",
      );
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
        widthDisparity: null,
      });
    if (!next.value.complete) {
      unresolvedReasons.push(
        `${rows}x${columns}: physical allocation enumeration was incomplete`,
      );
    }
  }

  if (!best) {
    return searchIncomplete || unproven.length > 0
      ? {
          status: "resource-limit",
          message: `The current bounded physical-allocation search cannot establish whether a layout meets the requested target. ${unresolvedReasons.slice(0, 3).join(" | ")}`,
        }
      : infeasible(
          "No locally reserved topology layout meets the minimum active-node target and physical constraints.",
        );
  }
  const hasUnresolvedHigherRankedAllocation = unproven.some(
    (candidate) =>
      candidate.minimumAxisUtilization === null ||
      candidate.areaUtilization === null ||
      candidate.widthDisparity === null ||
      candidate.aspectDifference === null ||
      compareLayouts(
        {
          ...candidate,
          minimumAxisUtilization: candidate.minimumAxisUtilization,
          areaUtilization: candidate.areaUtilization,
          widthDisparity: candidate.widthDisparity,
          aspectDifference: candidate.aspectDifference,
        },
        best,
      ) <= 0,
  );
  return selectedResult(
    hasUnresolvedHigherRankedAllocation ? "best-known" : "proven-optimal",
  );
}
