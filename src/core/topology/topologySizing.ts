import type { ConfigurationSnapshot } from "../config/configurationStore";
import type { MazeConfig } from "../domain/types";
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
  FLEXIBLE_CHAMBER_SEARCH_LIMITS,
  compareFlexibleCandidateRankings,
  constructFlexibleLabyrinthCandidate,
  type FlexibleChamberConstructionResult,
  type FlexibleChamberPreference,
} from "../geometry/flexibleChambers";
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
const MAX_PHYSICAL_CHECKS =
  FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumPhysicalChecks;

type FlexibleCandidate = Extract<
  FlexibleChamberConstructionResult,
  { candidateFound: true }
>;

export type FlexibleLabyrinthSizingResult =
  | {
      status: "best-known";
      reason: string;
      candidate: FlexibleCandidate;
      diagnostics: {
        gridCandidatesExamined: number;
        physicalAllocationsExamined: number;
        physicalChecks: number;
        regionIntervalsExamined: number;
        rankedSelectionsExamined: number;
        unresolvedCandidates: number;
        allocationEnumerationComplete: boolean;
        unresolvedReasons: string[];
      };
    }
  | {
      status:
        | "invalid"
        | "infeasible"
        | "unsupported-constructive-domain"
        | "unresolved"
        | "resource-limit";
      reason: string;
      candidate: null;
      diagnostics: {
        gridCandidatesExamined: number;
        physicalAllocationsExamined: number;
        physicalChecks: number;
        regionIntervalsExamined: number;
        rankedSelectionsExamined: number;
        unresolvedCandidates: number;
        allocationEnumerationComplete: boolean;
        unresolvedReasons: string[];
      };
    };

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
      physicalChecks: number;
    }
  | { status: "infeasible"; message: string; physicalChecks: 0 }
  | { status: "resource-limit"; message: string; physicalChecks: number };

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
    physicalChecks: 0,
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
      physicalChecks: 0,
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
      physicalChecks: 0,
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
          physicalChecks: 0,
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
      physicalChecks,
    };
  };
  const boundedResult = (message: string): TopologyDimensionsResult =>
    best
      ? selectedResult("best-known")
      : {
          status: "resource-limit",
          message,
          physicalChecks,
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
        if (physicalChecks >= MAX_PHYSICAL_CHECKS) {
          return boundedResult(
            "Topology sizing exceeded its bounded physical-allocation verification limit.",
          );
        }
        physicalChecks += 1;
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
          physicalChecks,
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

export function deriveFlexibleLabyrinthTopology(
  config: MazeConfig,
  preferences: readonly FlexibleChamberPreference[],
): FlexibleLabyrinthSizingResult {
  let gridCandidatesExamined = 0;
  let physicalAllocationsExamined = 0;
  let physicalChecks = 0;
  let regionIntervalsExamined = 0;
  let rankedSelectionsExamined = 0;
  let unresolvedCandidates = 0;
  const unresolvedReasons: string[] = [];
  const recordUnresolved = (reason: string): void => {
    unresolvedCandidates += 1;
    if (unresolvedReasons.length < 8) unresolvedReasons.push(reason);
  };
  let allocationEnumerationComplete = true;
  type FailureStatus = Exclude<
    FlexibleLabyrinthSizingResult["status"],
    "best-known"
  >;
  const result = (
    status: FailureStatus,
    reason: string,
  ): Extract<FlexibleLabyrinthSizingResult, { candidate: null }> => ({
    status,
    reason,
    candidate: null,
    diagnostics: {
      gridCandidatesExamined,
      physicalAllocationsExamined,
      physicalChecks,
      regionIntervalsExamined,
      rankedSelectionsExamined,
      unresolvedCandidates,
      allocationEnumerationComplete,
      unresolvedReasons,
    },
  });

  if (config.topology !== "labyrinth") {
    return result(
      "unsupported-constructive-domain",
      "Flexible chambers are supported only for Labyrinth topology.",
    );
  }
  const preferenceIds = new Set<string>();
  if (
    preferences.length < 1 ||
    preferences.length > 3 ||
    preferences.some((preference) => {
      if (
        !preference.id.trim() ||
        preferenceIds.has(preference.id) ||
        !["standard", "larger", "grand"].includes(preference.category)
      ) {
        return true;
      }
      preferenceIds.add(preference.id);
      return false;
    })
  ) {
    return result(
      "invalid",
      "One to three uniquely identified chamber preferences are required.",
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
    !Number.isFinite(config.widthMeters) ||
    !Number.isFinite(config.depthMeters) ||
    !Number.isFinite(requiredCellSpan) ||
    config.widthMeters <= 0 ||
    config.depthMeters <= 0 ||
    config.wallThicknessMeters <= 0 ||
    clearWidth <= 0 ||
    (!Number.isFinite(maximumOrdinaryCorridorWidth) &&
      maximumOrdinaryCorridorWidth !== Number.POSITIVE_INFINITY) ||
    maximumOrdinaryCorridorWidth <= 0 ||
    clearWidth > maximumOrdinaryCorridorWidth ||
    requiredCellSpan <= GEOMETRY_EPSILON_METERS ||
    !Number.isSafeInteger(config.targetTopologyNodes) ||
    config.targetTopologyNodes < 4 ||
    (config.constructionIncrementMeters !== null &&
      (!Number.isFinite(config.constructionIncrementMeters) ||
        config.constructionIncrementMeters <= 0))
  ) {
    return result(
      "invalid",
      "Flexible Labyrinth physical dimensions, increment, or topology target are invalid.",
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
    return result(
      "infeasible",
      "No physically bounded topology with at least two rows and columns fits the design.",
    );
  }
  const gridCombinationCount = (maxRows - 1) * (maxColumns - 1);
  if (
    !Number.isSafeInteger(maxRows) ||
    !Number.isSafeInteger(maxColumns) ||
    !Number.isSafeInteger(gridCombinationCount) ||
    gridCombinationCount > MAX_GRID_COMBINATIONS
  ) {
    allocationEnumerationComplete = false;
    return result(
      "resource-limit",
      "Flexible Labyrinth sizing exceeded its bounded grid-enumeration limit.",
    );
  }
  if (config.targetTopologyNodes > maxRows * maxColumns) {
    return result(
      "infeasible",
      "No physically bounded topology can meet the requested active-node target.",
    );
  }

  let best: FlexibleCandidate | null = null;
  let resourceLimit = false;
  let unsupported = false;
  let evaluatedCells = 0;
  const grids: Array<{
    rows: number;
    columns: number;
    minimumAxisUtilization: number;
    areaUtilization: number;
  }> = [];
  const estimateWidth = (available: number, count: number): number => {
    const width =
      config.uniformCorridorWidthMeters ??
      Math.min(
        (available - config.wallThicknessMeters) / count -
          config.wallThicknessMeters,
        maximumOrdinaryCorridorWidth,
      );
    const increment = config.constructionIncrementMeters;
    const quantized =
      increment === null
        ? width
        : Math.floor((width + GEOMETRY_EPSILON_METERS) / increment) * increment;
    return (
      count * (quantized + config.wallThicknessMeters) +
      config.wallThicknessMeters
    );
  };
  for (let rows = 2; rows <= maxRows; rows += 1) {
    for (let columns = 2; columns <= maxColumns; columns += 1) {
      if (rows * columns < config.targetTopologyNodes) continue;
      const width = estimateWidth(config.widthMeters, columns);
      const depth = estimateWidth(config.depthMeters, rows);
      grids.push({
        rows,
        columns,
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
      });
    }
  }
  // Estimates only prioritize work; they do not establish feasibility.
  grids.sort(
    (left, right) =>
      right.minimumAxisUtilization - left.minimumAxisUtilization ||
      right.areaUtilization - left.areaUtilization ||
      right.rows * right.columns - left.rows * left.columns ||
      left.rows - right.rows ||
      left.columns - right.columns,
  );
  for (const { rows, columns } of grids) {
    const nodeCount = rows * columns;
    const maximumCorridorWidth =
      config.uniformCorridorWidthMeters ??
      Math.min(
        (config.widthMeters - config.wallThicknessMeters) / columns -
          config.wallThicknessMeters,
        (config.depthMeters - config.wallThicknessMeters) / rows -
          config.wallThicknessMeters,
        maximumOrdinaryCorridorWidth,
      );
    if (
      !Number.isFinite(maximumCorridorWidth) ||
      maximumCorridorWidth < clearWidth - GEOMETRY_EPSILON_METERS
    ) {
      continue;
    }
    gridCandidatesExamined += 1;
    evaluatedCells += nodeCount;
    if (evaluatedCells > MAX_GRID_CELL_EVALUATIONS) {
      resourceLimit = true;
      allocationEnumerationComplete = false;
      break;
    }
    const allocationTopology = gridTopology("labyrinth", rows, columns, []);
    const allocations = enumeratePhysicalGridAllocations(
      allocationTopology,
      config,
      [],
      MAX_ALLOCATION_COMBINATIONS_PER_GRID,
    );
    let next = allocations.next();
    while (!next.done) {
      if (physicalAllocationsExamined >= MAX_ALLOCATION_EVALUATIONS) {
        resourceLimit = true;
        allocationEnumerationComplete = false;
        break;
      }
      const allocation = next.value;
      physicalAllocationsExamined += 1;
      const candidateIndex = rows * (maxColumns + 1) + columns;
      const hostTopology = generateIntendedTopology({
        rows,
        columns,
        mode: "labyrinth",
        seed: config.seed,
        candidateIndex,
        gridNodeIds: allocation.gridNodeIds,
        nodeCentersById: allocation.nodeCentersById,
        nodeBoundsById: allocation.nodeBoundsById,
        corridorWidthMeters: allocation.corridorWidthMeters,
        entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
        exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
      });
      if (hostTopology.generationIssue) {
        recordUnresolved(
          `${rows}x${columns}: uncontracted host path unavailable; contracted construction remains unresolved: ${hostTopology.generationIssue}`,
        );
      } else {
        const construction = constructFlexibleLabyrinthCandidate({
          allocation,
          hostTopology,
          config,
          preferences,
          maximumPhysicalChecks:
            FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumPhysicalChecks -
            physicalChecks,
          maximumRegionIntervals:
            FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumRegionIntervals -
            regionIntervalsExamined,
          maximumRankedSelections:
            FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumRankedSelections -
            rankedSelectionsExamined,
        });
        physicalChecks += construction.diagnostics.physicalChecks;
        regionIntervalsExamined += construction.diagnostics.examinedIntervals;
        rankedSelectionsExamined +=
          construction.diagnostics.rankedSelectionsExamined;
        if (construction.candidateFound) {
          if (
            !best ||
            compareFlexibleCandidateRankings(
              construction.ranking,
              best.ranking,
            ) < 0
          ) {
            best = construction;
          }
          if (!construction.diagnostics.placementRankingComplete) {
            recordUnresolved(
              `${rows}x${columns}: higher-ranked chamber placements remain unresolved.`,
            );
          }
        } else {
          if (construction.status === "resource-limit") {
            recordUnresolved(`${rows}x${columns}: ${construction.reason}`);
            resourceLimit = true;
            allocationEnumerationComplete = false;
          } else if (
            construction.status === "unsupported-constructive-domain"
          ) {
            unsupported = true;
            if (unresolvedReasons.length < 8)
              unresolvedReasons.push(
                `${rows}x${columns}: ${construction.reason}`,
              );
          } else {
            recordUnresolved(`${rows}x${columns}: ${construction.reason}`);
          }
        }
      }
      if (physicalChecks >= MAX_PHYSICAL_CHECKS) {
        resourceLimit = true;
        allocationEnumerationComplete = false;
        break;
      }
      next = allocations.next();
    }
    if (resourceLimit) break;
    if (next.done) {
      if (next.value.budgetExceeded) {
        resourceLimit = true;
        allocationEnumerationComplete = false;
      } else if (!next.value.complete) {
        allocationEnumerationComplete = false;
        recordUnresolved(
          `${rows}x${columns}: physical allocation enumeration was incomplete.`,
        );
      }
    }
  }

  if (best) {
    return {
      status: "best-known",
      reason:
        "Best physically validated candidate among the bounded seeded path-first layouts; global optimality is not established.",
      candidate: best,
      diagnostics: {
        gridCandidatesExamined,
        physicalAllocationsExamined,
        physicalChecks,
        regionIntervalsExamined,
        rankedSelectionsExamined,
        unresolvedCandidates,
        allocationEnumerationComplete,
        unresolvedReasons,
      },
    };
  }
  if (resourceLimit) {
    return result(
      "resource-limit",
      "Flexible Labyrinth sizing reached a bounded search or physical-validation limit before finding a validated candidate.",
    );
  }
  if (unsupported && unresolvedCandidates === 0) {
    return result(
      "unsupported-constructive-domain",
      "The feasible physical layouts are outside the supported constructive domain.",
    );
  }
  return result(
    "unresolved",
    "No validated chamber placement was found; the bounded path-first search does not prove infeasibility.",
  );
}
