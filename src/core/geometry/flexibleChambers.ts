import type { MazeConfig } from "../domain/types";
import {
  compareExactRationals,
  exactRationalAdd,
  exactRationalDivide,
  exactRationalFromNumber,
  exactRationalFromString,
  exactRationalMultiply,
  exactRationalToNumber,
  exactRationalToString,
  type ExactRational,
} from "./exactRational";
import { GEOMETRY_EPSILON_METERS } from "./precision";
import { constructAllocatedGeometry } from "./allocatedConstruction";
import type { PhysicalAllocation } from "./physicalAllocation";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import type {
  IntendedTopology,
  TopologyCell,
  TopologyEdge,
  TopologyNode,
} from "../topology/generator";

export const FLEXIBLE_CHAMBER_SEARCH_LIMITS = {
  maximumRegionIntervals: 2_000_000,
  maximumRankedSelections: 16_384,
  maximumPhysicalChecks: 1_024,
} as const;

const MAX_REGION_INTERVALS =
  FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumRegionIntervals;
const MAX_SELECTIONS = FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumRankedSelections;
const MAX_PHYSICAL_CHECKS =
  FLEXIBLE_CHAMBER_SEARCH_LIMITS.maximumPhysicalChecks;

const CATEGORY_FACTORS = {
  standard: 2,
  larger: 3,
  grand: 4,
} as const;

export type FlexibleChamberCategory = keyof typeof CATEGORY_FACTORS;

export interface FlexibleChamberPreference {
  id: string;
  category: FlexibleChamberCategory;
}

type Cell = TopologyCell;

interface Rectangle {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface ChamberRegion {
  start: number;
  end: number;
  cells: Cell[];
  minRow: number;
  maxRow: number;
  minColumn: number;
  maxColumn: number;
  rectangle: Rectangle;
  widthMeters: number;
  depthMeters: number;
  areaMetersSquared: number;
  adjacentWidthsMeters: [number, number];
  adjacentInterfaceCells: [[Cell, Cell], [Cell, Cell]];
  referenceWidth: ExactRational;
  targetArea: ExactRational;
  preferenceRatio: ExactRational;
  preference: FlexibleChamberPreference;
  categoryIndex: number;
}

interface RankedSelection {
  regions: ChamberRegion[];
  activeNodeCount: number;
}

interface PathResult {
  path: string[] | null;
  cellById: Map<string, Cell>;
  reason: string | null;
}

export interface FlexibleChamberEvidence {
  id: string;
  category: FlexibleChamberCategory;
  targetFactor: number;
  adjacentInterfaceWidthsMeters: [number, number];
  adjacentInterfaces: [
    {
      edgeId: string;
      cells: [Cell, Cell];
      ordinaryCorridorNodeId: string;
      clearWidthMeters: number;
    },
    {
      edgeId: string;
      cells: [Cell, Cell];
      ordinaryCorridorNodeId: string;
      clearWidthMeters: number;
    },
  ];
  referenceWidthMeters: number;
  targetAreaSquareMeters: number;
  targetAreaSquareMetersExact: string;
  actualClearDimensionsMeters: [number, number];
  actualClearAreaSquareMeters: number;
  preferenceRatioExact: string;
  pathInterval: [number, number];
  constructionReservationCells: Cell[];
  clearFloorCells: Cell[];
  wallFootprint: Rectangle;
  contractedLogicalNodeId: string;
}

export interface FlexibleCandidateRanking {
  minimumAxisUtilizationExact: string;
  occupiedAreaUtilizationExact: string;
  worstFirstPreferenceRatiosExact: string[];
  activeNodeCount: number;
  ordinaryWidthDisparityMeters: number;
  footprintAspectRatioDeviation: number;
  stableKey: string;
}

export type FlexibleChamberConstructionResult =
  | {
      status: "best-known";
      reason: string;
      candidateFound: true;
      allocation: PhysicalAllocation;
      topology: IntendedTopology;
      path: string[];
      geometry: NonNullable<
        ReturnType<typeof constructAllocatedGeometry>["geometry"]
      >;
      physicalValidation: ReturnType<typeof validatePhysicalCandidate>;
      chambers: FlexibleChamberEvidence[];
      ranking: FlexibleCandidateRanking;
      searchStatus: "complete" | "resource-limit";
      diagnostics: {
        basePathInvariant: "valid";
        examinedIntervals: number;
        rankedSelectionsExamined: number;
        placementRankingComplete: boolean;
        physicalChecks: number;
        physicalFailures: Array<{ reason: string; details: string[] }>;
      };
    }
  | {
      status:
        | "invalid"
        | "unsupported-constructive-domain"
        | "unresolved"
        | "resource-limit";
      reason: string;
      candidateFound: false;
      diagnostics: {
        basePathInvariant: "valid" | "invalid" | "not-checked";
        examinedIntervals: number;
        rankedSelectionsExamined: number;
        placementRankingComplete: boolean;
        physicalChecks: number;
        physicalFailures: Array<{ reason: string; details: string[] }>;
      };
    };

function cellKey(cell: Cell): string {
  return `${cell.row}:${cell.column}`;
}

function interfaceWidth(
  allocation: PhysicalAllocation,
  first: Cell,
  second: Cell,
): number {
  return first.row === second.row
    ? allocation.horizontalCorridorWidthMeters
    : allocation.verticalCorridorWidthMeters;
}

function gridCellsById(allocation: PhysicalAllocation): Map<string, Cell[]> {
  const cellsById = new Map<string, Cell[]>();
  for (let row = 0; row < allocation.gridNodeIds.length; row += 1) {
    for (
      let column = 0;
      column < allocation.gridNodeIds[row].length;
      column += 1
    ) {
      const id = allocation.gridNodeIds[row][column];
      if (!id) continue;
      const cells = cellsById.get(id) ?? [];
      cells.push({ row, column });
      cellsById.set(id, cells);
    }
  }
  return cellsById;
}

function validateBasePath(
  topology: IntendedTopology,
  allocation: PhysicalAllocation,
): PathResult {
  const empty = { path: null, cellById: new Map<string, Cell>(), reason: null };
  if (topology.mode !== "labyrinth" || topology.nodes.length < 2) {
    return {
      ...empty,
      reason: "The base topology is not a nontrivial Labyrinth.",
    };
  }

  const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
  if (nodeById.size !== topology.nodes.length) {
    return {
      ...empty,
      reason: "The base topology contains duplicate node identities.",
    };
  }

  const entranceId = allocation.endpointPlacement.resolved.entrance.nodeId;
  const exitId = allocation.endpointPlacement.resolved.exit.nodeId;
  if (
    !entranceId ||
    !exitId ||
    entranceId === exitId ||
    !nodeById.has(entranceId) ||
    !nodeById.has(exitId)
  ) {
    return {
      ...empty,
      reason: "The resolved base path endpoints are invalid.",
    };
  }

  const neighbors = new Map<string, Set<string>>(
    topology.nodes.map((node) => [node.id, new Set<string>()]),
  );
  const edgePairs = new Set<string>();
  for (const edge of topology.edges) {
    if (
      edge.from === edge.to ||
      !nodeById.has(edge.from) ||
      !nodeById.has(edge.to)
    ) {
      return {
        ...empty,
        reason: "The base topology contains an invalid edge.",
      };
    }
    const pair = [edge.from, edge.to].sort().join("|");
    if (edgePairs.has(pair)) {
      return { ...empty, reason: "The base topology contains parallel edges." };
    }
    edgePairs.add(pair);
    neighbors.get(edge.from)?.add(edge.to);
    neighbors.get(edge.to)?.add(edge.from);
  }

  if (topology.edges.length !== topology.nodes.length - 1) {
    return { ...empty, reason: "The base topology is not a spanning path." };
  }
  for (const node of topology.nodes) {
    const degree = neighbors.get(node.id)?.size ?? 0;
    const expected = node.id === entranceId || node.id === exitId ? 1 : 2;
    if (degree !== expected) {
      return {
        ...empty,
        reason: `Base path node ${node.id} has degree ${degree}; expected ${expected}.`,
      };
    }
  }

  const path = [entranceId];
  const visited = new Set(path);
  let previous: string | null = null;
  while (
    path[path.length - 1] !== exitId &&
    path.length <= topology.nodes.length
  ) {
    const current = path[path.length - 1];
    const next = [...(neighbors.get(current) ?? [])].filter(
      (id) => id !== previous,
    );
    if (next.length !== 1 || visited.has(next[0])) {
      return {
        ...empty,
        reason: "The base topology is not one connected simple path.",
      };
    }
    previous = current;
    path.push(next[0]);
    visited.add(next[0]);
  }
  if (
    path[path.length - 1] !== exitId ||
    path.length !== topology.nodes.length
  ) {
    return {
      ...empty,
      reason: "The base path does not span all topology nodes.",
    };
  }

  const cells = gridCellsById(allocation);
  const cellById = new Map<string, Cell>();
  for (const node of topology.nodes) {
    const nodeCells = cells.get(node.id);
    if (!nodeCells || nodeCells.length !== 1) {
      return {
        ...empty,
        reason: `Base path node ${node.id} maps to ${nodeCells?.length ?? 0} physical grid cells; expected one.`,
      };
    }
    if (node.kind !== "corridor") {
      return {
        ...empty,
        reason: `Base path node ${node.id} must be an ordinary corridor node.`,
      };
    }
    cellById.set(node.id, nodeCells[0]);
  }
  for (let index = 1; index < path.length; index += 1) {
    const previousCell = cellById.get(path[index - 1]);
    const currentCell = cellById.get(path[index]);
    if (
      !previousCell ||
      !currentCell ||
      Math.abs(previousCell.row - currentCell.row) +
        Math.abs(previousCell.column - currentCell.column) !==
        1
    ) {
      return {
        ...empty,
        reason: "The base path contains a non-adjacent physical grid step.",
      };
    }
  }
  return { path, cellById, reason: null };
}

function cellsTouchingRectangle(
  allocation: PhysicalAllocation,
  rectangle: Rectangle,
  expansionMeters = 0,
): Cell[] {
  const halfPitchX =
    (allocation.verticalCorridorWidthMeters + allocation.wallThicknessMeters) /
    2;
  const halfPitchY =
    (allocation.horizontalCorridorWidthMeters +
      allocation.wallThicknessMeters) /
    2;
  const minX = rectangle.minX - expansionMeters;
  const maxX = rectangle.maxX + expansionMeters;
  const minY = rectangle.minY - expansionMeters;
  const maxY = rectangle.maxY + expansionMeters;
  const result: Cell[] = [];
  for (let row = 0; row < allocation.rowCenters.length; row += 1) {
    const top = allocation.rowCenters[row] - halfPitchY;
    const bottom = allocation.rowCenters[row] + halfPitchY;
    if (
      bottom <= minY + GEOMETRY_EPSILON_METERS ||
      top >= maxY - GEOMETRY_EPSILON_METERS
    ) {
      continue;
    }
    for (
      let column = 0;
      column < allocation.columnCenters.length;
      column += 1
    ) {
      const left = allocation.columnCenters[column] - halfPitchX;
      const right = allocation.columnCenters[column] + halfPitchX;
      if (
        right > minX + GEOMETRY_EPSILON_METERS &&
        left < maxX - GEOMETRY_EPSILON_METERS
      ) {
        result.push({ row, column });
      }
    }
  }
  return result;
}

function sameCellSet(left: Cell[], right: Cell[]): boolean {
  if (left.length !== right.length) return false;
  const keys = new Set(left.map(cellKey));
  return (
    keys.size === left.length && right.every((cell) => keys.has(cellKey(cell)))
  );
}

function onConstructionIncrement(
  value: number,
  increment: number | null,
): boolean {
  if (increment === null) return true;
  const scaled = value / increment;
  const nearest = Math.round(scaled);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 8;
  return (
    Number.isSafeInteger(nearest) && Math.abs(scaled - nearest) <= tolerance
  );
}

function exactPreferenceRatio(
  area: ExactRational,
  targetArea: ExactRational,
): ExactRational {
  const achievedOverTarget = exactRationalDivide(area, targetArea);
  const targetOverAchieved = exactRationalDivide(targetArea, area);
  return compareExactRationals(achievedOverTarget, targetOverAchieved) >= 0
    ? achievedOverTarget
    : targetOverAchieved;
}

export function deriveExactChamberPreference(input: {
  clearWidthMeters: number;
  clearDepthMeters: number;
  adjacentInterfaceWidthsMeters: readonly [number, number];
  factor: number;
}): {
  referenceWidth: ExactRational;
  targetArea: ExactRational;
  ratio: ExactRational;
} {
  const values = [
    input.clearWidthMeters,
    input.clearDepthMeters,
    ...input.adjacentInterfaceWidthsMeters,
    input.factor,
  ];
  if (values.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new RangeError(
      "Chamber preference inputs must be finite and positive.",
    );
  }
  const referenceWidth = exactRationalDivide(
    exactRationalAdd(
      exactRationalFromNumber(input.adjacentInterfaceWidthsMeters[0]),
      exactRationalFromNumber(input.adjacentInterfaceWidthsMeters[1]),
    ),
    exactRationalFromNumber(2),
  );
  const targetSide = exactRationalMultiply(
    exactRationalFromNumber(input.factor),
    referenceWidth,
  );
  const targetArea = exactRationalMultiply(targetSide, targetSide);
  const achievedArea = exactRationalMultiply(
    exactRationalFromNumber(input.clearWidthMeters),
    exactRationalFromNumber(input.clearDepthMeters),
  );
  return {
    referenceWidth,
    targetArea,
    ratio: exactPreferenceRatio(achievedArea, targetArea),
  };
}

function makeRegion(
  allocation: PhysicalAllocation,
  config: MazeConfig,
  path: string[],
  cellById: Map<string, Cell>,
  start: number,
  end: number,
  preference: FlexibleChamberPreference,
  categoryIndex: number,
): ChamberRegion | null {
  const ids = path.slice(start, end + 1);
  const cells = ids.map((id) => cellById.get(id));
  if (cells.some((cell) => !cell)) return null;
  const selectedCells = cells as Cell[];
  const minRow = Math.min(...selectedCells.map((cell) => cell.row));
  const maxRow = Math.max(...selectedCells.map((cell) => cell.row));
  const minColumn = Math.min(...selectedCells.map((cell) => cell.column));
  const maxColumn = Math.max(...selectedCells.map((cell) => cell.column));
  if (
    (maxRow - minRow + 1) * (maxColumn - minColumn + 1) !==
    selectedCells.length
  ) {
    return null;
  }

  const bounds = selectedCells.map((cell) => {
    const id = allocation.gridNodeIds[cell.row][cell.column];
    return id ? (allocation.nodeBoundsById[id] ?? null) : null;
  });
  if (bounds.some((bound) => bound === null)) return null;
  const physicalBounds = bounds.filter(
    (bound): bound is Rectangle => bound !== null,
  );
  const rectangle = {
    minX: Math.min(...physicalBounds.map((bound) => bound.minX)),
    maxX: Math.max(...physicalBounds.map((bound) => bound.maxX)),
    minY: Math.min(...physicalBounds.map((bound) => bound.minY)),
    maxY: Math.max(...physicalBounds.map((bound) => bound.maxY)),
  };
  const widthMeters = rectangle.maxX - rectangle.minX;
  const depthMeters = rectangle.maxY - rectangle.minY;
  const areaMetersSquared = widthMeters * depthMeters;
  if (
    !Number.isFinite(widthMeters) ||
    !Number.isFinite(depthMeters) ||
    !Number.isFinite(areaMetersSquared) ||
    widthMeters <= 0 ||
    depthMeters <= 0 ||
    Math.min(widthMeters, depthMeters) <= 0 ||
    compareExactRationals(
      exactRationalFromNumber(Math.max(widthMeters, depthMeters)),
      exactRationalMultiply(
        exactRationalFromNumber(2),
        exactRationalFromNumber(Math.min(widthMeters, depthMeters)),
      ),
    ) > 0 ||
    !onConstructionIncrement(widthMeters, config.constructionIncrementMeters) ||
    !onConstructionIncrement(depthMeters, config.constructionIncrementMeters)
  ) {
    return null;
  }

  const firstOutside = cellById.get(path[start - 1]);
  const firstInside = cellById.get(path[start]);
  const lastInside = cellById.get(path[end]);
  const lastOutside = cellById.get(path[end + 1]);
  if (!firstOutside || !firstInside || !lastInside || !lastOutside) return null;
  const adjacentWidths: [number, number] = [
    interfaceWidth(allocation, firstOutside, firstInside),
    interfaceWidth(allocation, lastInside, lastOutside),
  ];
  const maximumInterfaceWidth = Math.max(...adjacentWidths);
  if (
    adjacentWidths.some((width) => !Number.isFinite(width) || width <= 0) ||
    compareExactRationals(
      exactRationalFromNumber(Math.min(widthMeters, depthMeters)),
      exactRationalMultiply(
        exactRationalFromNumber(2),
        exactRationalFromNumber(maximumInterfaceWidth),
      ),
    ) < 0
  ) {
    return null;
  }

  const floorCells = cellsTouchingRectangle(allocation, rectangle);
  const constructionReservationCells = cellsTouchingRectangle(
    allocation,
    rectangle,
    allocation.wallThicknessMeters / 2,
  );
  if (
    !sameCellSet(floorCells, selectedCells) ||
    !sameCellSet(constructionReservationCells, selectedCells)
  ) {
    return null;
  }

  const exactPreference = deriveExactChamberPreference({
    clearWidthMeters: widthMeters,
    clearDepthMeters: depthMeters,
    adjacentInterfaceWidthsMeters: adjacentWidths,
    factor: CATEGORY_FACTORS[preference.category],
  });

  return {
    start,
    end,
    cells: selectedCells,
    minRow,
    maxRow,
    minColumn,
    maxColumn,
    rectangle,
    widthMeters,
    depthMeters,
    areaMetersSquared,
    adjacentWidthsMeters: adjacentWidths,
    adjacentInterfaceCells: [
      [firstOutside, firstInside],
      [lastInside, lastOutside],
    ],
    referenceWidth: exactPreference.referenceWidth,
    targetArea: exactPreference.targetArea,
    preferenceRatio: exactPreference.ratio,
    preference,
    categoryIndex,
  };
}

function regionsConflict(left: ChamberRegion, right: ChamberRegion): boolean {
  if (!(left.end < right.start || right.end < left.start)) return true;
  const rightKeys = new Set(right.cells.map(cellKey));
  return left.cells.some((cell) =>
    [
      { row: cell.row - 1, column: cell.column },
      { row: cell.row + 1, column: cell.column },
      { row: cell.row, column: cell.column - 1 },
      { row: cell.row, column: cell.column + 1 },
      cell,
    ].some((neighbor) => rightKeys.has(cellKey(neighbor))),
  );
}

function comparePreferenceVectors(
  left: ChamberRegion[],
  right: ChamberRegion[],
): number {
  const leftRatios = left
    .map((region) => region.preferenceRatio)
    .sort((a, b) => compareExactRationals(b, a));
  const rightRatios = right
    .map((region) => region.preferenceRatio)
    .sort((a, b) => compareExactRationals(b, a));
  for (let index = 0; index < leftRatios.length; index += 1) {
    const order = compareExactRationals(leftRatios[index], rightRatios[index]);
    if (order !== 0) return order;
  }
  return 0;
}

function stableSelectionKey(regions: ChamberRegion[]): string {
  return [...regions]
    .sort((a, b) => a.categoryIndex - b.categoryIndex)
    .map((region) => `${region.preference.id}:${region.start}:${region.end}`)
    .join("|");
}

function compareSelections(
  left: RankedSelection,
  right: RankedSelection,
): number {
  return (
    comparePreferenceVectors(left.regions, right.regions) ||
    right.activeNodeCount - left.activeNodeCount ||
    (stableSelectionKey(left.regions) < stableSelectionKey(right.regions)
      ? -1
      : stableSelectionKey(left.regions) > stableSelectionKey(right.regions)
        ? 1
        : 0)
  );
}

function enumerateRankedSelections(
  allocation: PhysicalAllocation,
  config: MazeConfig,
  path: string[],
  cellById: Map<string, Cell>,
  preferences: readonly FlexibleChamberPreference[],
  maximumRegionIntervals: number = MAX_REGION_INTERVALS,
  maximumSelections: number = MAX_SELECTIONS,
): {
  selections: RankedSelection[];
  complete: boolean;
  examinedIntervals: number;
  attemptedSelections: number;
} {
  const intervalCount = ((path.length - 1) * (path.length - 2)) / 2;
  if (intervalCount > maximumRegionIntervals) {
    return {
      selections: [],
      complete: false,
      examinedIntervals: 0,
      attemptedSelections: 0,
    };
  }
  const baseRegions: ChamberRegion[] = [];
  for (let start = 1; start < path.length - 1; start += 1) {
    let minRow = Number.POSITIVE_INFINITY;
    let maxRow = Number.NEGATIVE_INFINITY;
    let minColumn = Number.POSITIVE_INFINITY;
    let maxColumn = Number.NEGATIVE_INFINITY;
    for (let end = start; end < path.length - 1; end += 1) {
      const cell = cellById.get(path[end]);
      if (!cell) break;
      minRow = Math.min(minRow, cell.row);
      maxRow = Math.max(maxRow, cell.row);
      minColumn = Math.min(minColumn, cell.column);
      maxColumn = Math.max(maxColumn, cell.column);
      const intervalLength = end - start + 1;
      if (
        intervalLength < 4 ||
        (maxRow - minRow + 1) * (maxColumn - minColumn + 1) !== intervalLength
      ) {
        continue;
      }
      const region = makeRegion(
        allocation,
        config,
        path,
        cellById,
        start,
        end,
        preferences[0],
        0,
      );
      if (region) baseRegions.push(region);
    }
  }
  const regionsByPreference = preferences.map((preference, categoryIndex) => {
    const regions = baseRegions.map((region) => {
      const exactPreference = deriveExactChamberPreference({
        clearWidthMeters: region.widthMeters,
        clearDepthMeters: region.depthMeters,
        adjacentInterfaceWidthsMeters: region.adjacentWidthsMeters,
        factor: CATEGORY_FACTORS[preference.category],
      });
      return {
        ...region,
        preference,
        categoryIndex,
        referenceWidth: exactPreference.referenceWidth,
        targetArea: exactPreference.targetArea,
        preferenceRatio: exactPreference.ratio,
      };
    });
    regions.sort(
      (left, right) =>
        compareExactRationals(left.preferenceRatio, right.preferenceRatio) ||
        left.cells.length - right.cells.length ||
        left.start - right.start ||
        left.end - right.end,
    );
    return regions;
  });

  if (regionsByPreference.some((regions) => regions.length === 0)) {
    return {
      selections: [],
      complete: true,
      examinedIntervals: intervalCount,
      attemptedSelections: 0,
    };
  }

  const selections: RankedSelection[] = [];
  let complete = true;
  let examined = 0;
  const selected: ChamberRegion[] = [];
  const search = (categoryIndex: number, contraction: number): void => {
    if (!complete) return;
    if (categoryIndex === regionsByPreference.length) {
      selections.push({
        regions: [...selected],
        activeNodeCount: allocation.activeNodeCount - contraction,
      });
      return;
    }
    for (const region of regionsByPreference[categoryIndex]) {
      if (examined >= maximumSelections) {
        complete = false;
        return;
      }
      examined += 1;
      if (
        selected.some((existing) => regionsConflict(existing, region)) ||
        allocation.activeNodeCount - contraction - (region.cells.length - 1) <
          config.targetTopologyNodes
      ) {
        continue;
      }
      selected.push(region);
      search(categoryIndex + 1, contraction + region.cells.length - 1);
      selected.pop();
      if (!complete) return;
    }
  };
  search(0, 0);
  selections.sort(compareSelections);
  return {
    selections,
    complete,
    examinedIntervals: intervalCount,
    attemptedSelections: examined,
  };
}

function materializeSelection(
  allocation: PhysicalAllocation,
  hostPath: string[],
  selection: RankedSelection,
  seed: string,
):
  | {
      status: "materialized";
      allocation: PhysicalAllocation;
      topology: IntendedTopology;
      path: string[];
    }
  | { status: "invalid"; reason: string } {
  const gridNodeIds = allocation.gridNodeIds.map((row) => [...row]);
  const nodeCentersById = { ...allocation.nodeCentersById };
  const nodeBoundsById = { ...allocation.nodeBoundsById };
  const chambers = selection.regions.map((region) => {
    const id = region.preference.id;
    for (const cell of region.cells) gridNodeIds[cell.row][cell.column] = id;
    const chamber = {
      id,
      nodeId: id,
      row: region.minRow,
      column: region.minColumn,
      minX: region.rectangle.minX,
      maxX: region.rectangle.maxX,
      minY: region.rectangle.minY,
      maxY: region.rectangle.maxY,
      widthMeters: region.widthMeters,
      depthMeters: region.depthMeters,
      areaMetersSquared: region.areaMetersSquared,
      gridCells: region.cells.map((cell) => ({ ...cell })),
      reservedCells: region.cells.map((cell) => ({ ...cell })),
    };
    nodeCentersById[id] = {
      x: (chamber.minX + chamber.maxX) / 2,
      y: (chamber.minY + chamber.maxY) / 2,
    };
    nodeBoundsById[id] = {
      minX: chamber.minX,
      maxX: chamber.maxX,
      minY: chamber.minY,
      maxY: chamber.maxY,
    };
    return chamber;
  });

  const activeIds = new Set(
    gridNodeIds.flat().filter((id): id is string => !!id),
  );
  for (const id of Object.keys(nodeCentersById)) {
    if (!activeIds.has(id)) {
      delete nodeCentersById[id];
      delete nodeBoundsById[id];
    }
  }
  const contractedAllocation: PhysicalAllocation = {
    ...allocation,
    gridNodeIds,
    nodeCentersById,
    nodeBoundsById,
    activeNodeCount: activeIds.size,
    chambers,
  };

  const cellsByNode = gridCellsById(contractedAllocation);
  const chamberIds = new Set(chambers.map((room) => room.nodeId));
  const nodes: TopologyNode[] = [...cellsByNode].map(([id, cells]) => ({
    id,
    row: cells[0].row,
    column: cells[0].column,
    kind: chamberIds.has(id) ? "chamber" : "corridor",
    region: "unicursal",
    footprintCells: cells,
  }));
  nodes.sort(
    (left, right) =>
      left.row - right.row ||
      left.column - right.column ||
      left.id.localeCompare(right.id),
  );

  const collapsed: Array<{ id: string; start: number; end: number }> = [];
  const originalCellById = gridCellsById(allocation);
  for (let index = 0; index < hostPath.length; index += 1) {
    const baseCell = originalCellById.get(hostPath[index])?.[0];
    if (!baseCell) {
      return {
        status: "invalid",
        reason: "Contracted path references a missing base grid cell.",
      };
    }
    const cell = gridNodeIds[baseCell.row][baseCell.column];
    if (!cell) {
      return {
        status: "invalid",
        reason: "Contracted path contains a cell without a logical node.",
      };
    }
    const last = collapsed[collapsed.length - 1];
    if (last?.id === cell) last.end = index;
    else collapsed.push({ id: cell, start: index, end: index });
  }

  const path = collapsed.map((entry) => entry.id);
  const edges: TopologyEdge[] = [];
  for (let index = 1; index < collapsed.length; index += 1) {
    const previous = collapsed[index - 1];
    const current = collapsed[index];
    const first = originalCellById.get(hostPath[previous.end])?.[0];
    const second = originalCellById.get(hostPath[current.start])?.[0];
    if (
      !first ||
      !second ||
      Math.abs(first.row - second.row) +
        Math.abs(first.column - second.column) !==
        1
    ) {
      return {
        status: "invalid",
        reason: "A contracted path step lacks an actual grid interface.",
      };
    }
    const [from, to] = [previous.id, current.id].sort();
    edges.push({
      id: `edge-${from}-${to}`,
      from,
      to,
      kind: "unicursal",
      interface: { first: { ...first }, second: { ...second } },
    });
  }
  return {
    status: "materialized",
    allocation: contractedAllocation,
    topology: {
      mode: "labyrinth",
      seed,
      nodes,
      edges,
      gridNodeIds,
    },
    path,
  };
}

export function verifyContractedPath(
  topology: IntendedTopology,
  allocation: PhysicalAllocation,
  path: string[],
): string | null {
  const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
  const entranceId = allocation.endpointPlacement.resolved.entrance.nodeId;
  const exitId = allocation.endpointPlacement.resolved.exit.nodeId;
  if (
    nodeById.size !== topology.nodes.length ||
    topology.nodes.length !== allocation.activeNodeCount ||
    !entranceId ||
    !exitId ||
    entranceId === exitId ||
    path.length !== topology.nodes.length ||
    new Set(path).size !== path.length ||
    path.some((id) => !nodeById.has(id)) ||
    path[0] !== entranceId ||
    path[path.length - 1] !== exitId ||
    topology.edges.length !== topology.nodes.length - 1
  ) {
    return "Contracted topology coverage, identity, endpoint or edge-count invariant failed.";
  }
  const neighbors = new Map<string, Set<string>>(
    topology.nodes.map((node) => [node.id, new Set<string>()]),
  );
  for (const edge of topology.edges) {
    if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) {
      return "Contracted topology references an unknown node.";
    }
    neighbors.get(edge.from)?.add(edge.to);
    neighbors.get(edge.to)?.add(edge.from);
  }
  for (let index = 0; index < path.length; index += 1) {
    const expected = index === 0 || index === path.length - 1 ? 1 : 2;
    if ((neighbors.get(path[index])?.size ?? 0) !== expected) {
      return `Contracted path node ${path[index]} does not have degree ${expected}.`;
    }
    if (index > 0 && !neighbors.get(path[index - 1])?.has(path[index])) {
      return "Contracted path contains a step unsupported by a topology edge.";
    }
  }
  const cellById = gridCellsById(allocation);
  for (const edge of topology.edges) {
    const firstId = edge.interface
      ? allocation.gridNodeIds[edge.interface.first.row]?.[
          edge.interface.first.column
        ]
      : null;
    const secondId = edge.interface
      ? allocation.gridNodeIds[edge.interface.second.row]?.[
          edge.interface.second.column
        ]
      : null;
    if (
      !edge.interface ||
      !firstId ||
      !secondId ||
      firstId === secondId ||
      ![edge.from, edge.to].includes(firstId) ||
      ![edge.from, edge.to].includes(secondId) ||
      Math.abs(edge.interface.first.row - edge.interface.second.row) +
        Math.abs(edge.interface.first.column - edge.interface.second.column) !==
        1 ||
      !cellById.has(firstId) ||
      !cellById.has(secondId)
    ) {
      return "A contracted topology edge lacks an actual chamber-aware grid interface.";
    }
  }
  return null;
}

function verifyChamberInterfaces(
  topology: IntendedTopology,
  allocation: PhysicalAllocation,
  path: string[],
  regions: ChamberRegion[],
): string | null {
  const chamberIds = new Set(regions.map((region) => region.preference.id));
  for (const region of regions) {
    const chamberId = region.preference.id;
    const outsideIds = [path[region.start - 1], path[region.end + 1]];
    if (outsideIds.some((id) => !id || chamberIds.has(id))) {
      return `Chamber ${chamberId} does not have two ordinary-corridor interfaces.`;
    }
    const incident = topology.edges.filter(
      (edge) => edge.from === chamberId || edge.to === chamberId,
    );
    if (incident.length !== 2) {
      return `Chamber ${chamberId} has ${incident.length} contracted interfaces; expected exactly two.`;
    }
    for (let index = 0; index < outsideIds.length; index += 1) {
      const outsideId = outsideIds[index];
      const edge = incident.find(
        (candidate) =>
          candidate.from === outsideId || candidate.to === outsideId,
      );
      const expectedCells = region.adjacentInterfaceCells[index];
      if (
        !edge?.interface ||
        ![edge.from, edge.to].includes(outsideId) ||
        ![edge.from, edge.to].includes(chamberId) ||
        new Set([cellKey(edge.interface.first), cellKey(edge.interface.second)])
          .size !== 2 ||
        !expectedCells.some(
          (cell) => cellKey(cell) === cellKey(edge.interface!.first),
        ) ||
        !expectedCells.some(
          (cell) => cellKey(cell) === cellKey(edge.interface!.second),
        )
      ) {
        return `Chamber ${chamberId} is missing its expected physical interface to ${outsideId}.`;
      }
      const firstId =
        allocation.gridNodeIds[edge.interface.first.row]?.[
          edge.interface.first.column
        ];
      const secondId =
        allocation.gridNodeIds[edge.interface.second.row]?.[
          edge.interface.second.column
        ];
      if (
        !firstId ||
        !secondId ||
        ![firstId, secondId].includes(chamberId) ||
        ![firstId, secondId].includes(outsideId) ||
        interfaceWidth(
          allocation,
          edge.interface.first,
          edge.interface.second,
        ) !== region.adjacentWidthsMeters[index]
      ) {
        return `Chamber ${chamberId} interface evidence does not match the allocated ordinary corridor width.`;
      }
    }
  }
  return null;
}

function evidenceForRegion(
  region: ChamberRegion,
  wallThicknessMeters: number,
  path: string[],
): FlexibleChamberEvidence | null {
  const wallHalfThickness = wallThicknessMeters / 2;
  const firstOutside = path[region.start - 1];
  const lastOutside = path[region.end + 1];
  if (!firstOutside || !lastOutside) return null;
  const [firstFrom, firstTo] = [region.preference.id, firstOutside].sort();
  const [lastFrom, lastTo] = [region.preference.id, lastOutside].sort();
  return {
    id: region.preference.id,
    category: region.preference.category,
    targetFactor: CATEGORY_FACTORS[region.preference.category],
    adjacentInterfaceWidthsMeters: region.adjacentWidthsMeters,
    adjacentInterfaces: [
      {
        edgeId: `edge-${firstFrom}-${firstTo}`,
        cells: [
          { ...region.adjacentInterfaceCells[0][0] },
          { ...region.adjacentInterfaceCells[0][1] },
        ],
        ordinaryCorridorNodeId: firstOutside,
        clearWidthMeters: region.adjacentWidthsMeters[0],
      },
      {
        edgeId: `edge-${lastFrom}-${lastTo}`,
        cells: [
          { ...region.adjacentInterfaceCells[1][0] },
          { ...region.adjacentInterfaceCells[1][1] },
        ],
        ordinaryCorridorNodeId: lastOutside,
        clearWidthMeters: region.adjacentWidthsMeters[1],
      },
    ],
    referenceWidthMeters: exactRationalToNumber(region.referenceWidth),
    targetAreaSquareMeters: exactRationalToNumber(region.targetArea),
    targetAreaSquareMetersExact: exactRationalToString(region.targetArea),
    actualClearDimensionsMeters: [region.widthMeters, region.depthMeters],
    actualClearAreaSquareMeters: region.areaMetersSquared,
    preferenceRatioExact: exactRationalToString(region.preferenceRatio),
    pathInterval: [region.start, region.end],
    constructionReservationCells: region.cells.map((cell) => ({ ...cell })),
    clearFloorCells: region.cells.map((cell) => ({ ...cell })),
    wallFootprint: {
      minX: region.rectangle.minX - wallHalfThickness,
      maxX: region.rectangle.maxX + wallHalfThickness,
      minY: region.rectangle.minY - wallHalfThickness,
      maxY: region.rectangle.maxY + wallHalfThickness,
    },
    contractedLogicalNodeId: region.preference.id,
  };
}

export function compareFlexibleCandidateRankings(
  left: FlexibleCandidateRanking,
  right: FlexibleCandidateRanking,
): number {
  const minimumAxisOrder = compareExactRationals(
    exactRationalFromString(right.minimumAxisUtilizationExact),
    exactRationalFromString(left.minimumAxisUtilizationExact),
  );
  if (minimumAxisOrder !== 0) return minimumAxisOrder;
  const areaOrder = compareExactRationals(
    exactRationalFromString(right.occupiedAreaUtilizationExact),
    exactRationalFromString(left.occupiedAreaUtilizationExact),
  );
  if (areaOrder !== 0) return areaOrder;

  const leftRatios = left.worstFirstPreferenceRatiosExact
    .map(exactRationalFromString)
    .sort((a, b) => compareExactRationals(b, a));
  const rightRatios = right.worstFirstPreferenceRatiosExact
    .map(exactRationalFromString)
    .sort((a, b) => compareExactRationals(b, a));
  for (let index = 0; index < leftRatios.length; index += 1) {
    const preferenceOrder = compareExactRationals(
      leftRatios[index],
      rightRatios[index],
    );
    if (preferenceOrder !== 0) return preferenceOrder;
  }
  if (leftRatios.length !== rightRatios.length) {
    return rightRatios.length - leftRatios.length;
  }
  return (
    right.activeNodeCount - left.activeNodeCount ||
    left.ordinaryWidthDisparityMeters - right.ordinaryWidthDisparityMeters ||
    left.footprintAspectRatioDeviation - right.footprintAspectRatioDeviation ||
    (left.stableKey < right.stableKey
      ? -1
      : left.stableKey > right.stableKey
        ? 1
        : 0)
  );
}

function rankingForCandidate(
  allocation: PhysicalAllocation,
  topology: IntendedTopology,
  chambers: FlexibleChamberEvidence[],
  config: MazeConfig,
): FlexibleCandidateRanking {
  const allocatedWidth = exactRationalFromNumber(allocation.widthMeters);
  const allocatedDepth = exactRationalFromNumber(allocation.depthMeters);
  const requestedWidth = exactRationalFromNumber(config.widthMeters);
  const requestedDepth = exactRationalFromNumber(config.depthMeters);
  const widthUtilization = exactRationalDivide(allocatedWidth, requestedWidth);
  const depthUtilization = exactRationalDivide(allocatedDepth, requestedDepth);
  const minimumAxisUtilization =
    compareExactRationals(widthUtilization, depthUtilization) <= 0
      ? widthUtilization
      : depthUtilization;
  const occupiedAreaUtilization = exactRationalDivide(
    exactRationalMultiply(allocatedWidth, allocatedDepth),
    exactRationalMultiply(requestedWidth, requestedDepth),
  );
  return {
    minimumAxisUtilizationExact: exactRationalToString(minimumAxisUtilization),
    occupiedAreaUtilizationExact: exactRationalToString(
      occupiedAreaUtilization,
    ),
    worstFirstPreferenceRatiosExact: chambers
      .map(({ preferenceRatioExact }) => preferenceRatioExact)
      .sort((left, right) =>
        compareExactRationals(
          exactRationalFromString(right),
          exactRationalFromString(left),
        ),
      ),
    activeNodeCount: allocation.activeNodeCount,
    ordinaryWidthDisparityMeters:
      allocation.corridorWidthRangeMeters[1] -
      allocation.corridorWidthRangeMeters[0],
    footprintAspectRatioDeviation: Math.abs(
      Math.log(allocation.widthMeters) -
        Math.log(allocation.depthMeters) -
        Math.log(config.widthMeters) +
        Math.log(config.depthMeters),
    ),
    stableKey: [
      allocation.rows,
      allocation.columns,
      topology.seed,
      topology.edges
        .map(({ id }) => id)
        .sort()
        .join("|"),
    ].join(":"),
  };
}

export function constructFlexibleLabyrinthCandidate(input: {
  allocation: PhysicalAllocation;
  hostTopology: IntendedTopology;
  config: MazeConfig;
  preferences: readonly FlexibleChamberPreference[];
  maximumPhysicalChecks?: number;
  maximumRegionIntervals?: number;
  maximumRankedSelections?: number;
}): FlexibleChamberConstructionResult {
  const emptyDiagnostics = {
    basePathInvariant: "not-checked" as const,
    examinedIntervals: 0,
    rankedSelectionsExamined: 0,
    placementRankingComplete: false,
    physicalChecks: 0,
    physicalFailures: [] as Array<{ reason: string; details: string[] }>,
  };
  if (input.config.topology !== "labyrinth") {
    return {
      status: "unsupported-constructive-domain",
      reason: "Flexible chambers are supported only in Labyrinth mode.",
      candidateFound: false,
      diagnostics: emptyDiagnostics,
    };
  }
  const hostNodeIds = new Set(input.hostTopology.nodes.map(({ id }) => id));
  if (
    (input.maximumPhysicalChecks !== undefined &&
      (!Number.isSafeInteger(input.maximumPhysicalChecks) ||
        input.maximumPhysicalChecks < 0)) ||
    (input.maximumRegionIntervals !== undefined &&
      (!Number.isSafeInteger(input.maximumRegionIntervals) ||
        input.maximumRegionIntervals < 0)) ||
    (input.maximumRankedSelections !== undefined &&
      (!Number.isSafeInteger(input.maximumRankedSelections) ||
        input.maximumRankedSelections < 0)) ||
    input.preferences.length < 1 ||
    input.preferences.length > 3 ||
    new Set(input.preferences.map(({ id }) => id)).size !==
      input.preferences.length ||
    input.preferences.some(
      ({ id, category }) =>
        typeof id !== "string" ||
        id.trim().length === 0 ||
        hostNodeIds.has(id) ||
        !Object.hasOwn(CATEGORY_FACTORS, category),
    )
  ) {
    return {
      status: "invalid",
      reason:
        "A nonnegative physical-check limit and one to three uniquely identified enabled chamber preferences are required.",
      candidateFound: false,
      diagnostics: emptyDiagnostics,
    };
  }

  const base = validateBasePath(input.hostTopology, input.allocation);
  if (!base.path) {
    return {
      status: "unresolved",
      reason: base.reason ?? "Base topology is not a valid spanning path.",
      candidateFound: false,
      diagnostics: { ...emptyDiagnostics, basePathInvariant: "invalid" },
    };
  }

  const enumeration = enumerateRankedSelections(
    input.allocation,
    input.config,
    base.path,
    base.cellById,
    input.preferences,
    input.maximumRegionIntervals,
    input.maximumRankedSelections,
  );
  if (!enumeration.complete && enumeration.examinedIntervals === 0) {
    return {
      status: "resource-limit",
      reason: "Base path interval enumeration exceeded its bounded work limit.",
      candidateFound: false,
      diagnostics: {
        ...emptyDiagnostics,
        basePathInvariant: "valid",
        placementRankingComplete: false,
      },
    };
  }
  if (enumeration.selections.length === 0) {
    return {
      status: enumeration.complete ? "unresolved" : "resource-limit",
      reason: enumeration.complete
        ? "No compatible increment-aligned, physically recognizable chamber placement exists on this seeded base path."
        : "Compatible placement enumeration reached its bound before a chamber tuple was established.",
      candidateFound: false,
      diagnostics: {
        ...emptyDiagnostics,
        basePathInvariant: "valid",
        examinedIntervals: enumeration.examinedIntervals,
        rankedSelectionsExamined: enumeration.attemptedSelections,
        placementRankingComplete: enumeration.complete,
      },
    };
  }

  let physicalChecks = 0;
  const rankedSelectionsExamined = enumeration.attemptedSelections;
  let physicalResolutionComplete = true;
  const physicalFailures: Array<{ reason: string; details: string[] }> = [];
  const maximumPhysicalChecks =
    input.maximumPhysicalChecks ?? MAX_PHYSICAL_CHECKS;
  for (const selection of enumeration.selections) {
    if (physicalChecks >= maximumPhysicalChecks) {
      return {
        status: "resource-limit",
        reason:
          "Independent physical validation reached its per-candidate bound before the ranked placements were resolved.",
        candidateFound: false,
        diagnostics: {
          basePathInvariant: "valid",
          examinedIntervals: enumeration.examinedIntervals,
          rankedSelectionsExamined,
          placementRankingComplete: false,
          physicalChecks,
          physicalFailures,
        },
      };
    }
    const materialized = materializeSelection(
      input.allocation,
      base.path,
      selection,
      input.hostTopology.seed,
    );
    if (materialized.status === "invalid") {
      return {
        status: "unresolved",
        reason: materialized.reason,
        candidateFound: false,
        diagnostics: {
          basePathInvariant: "valid",
          examinedIntervals: enumeration.examinedIntervals,
          rankedSelectionsExamined,
          placementRankingComplete: false,
          physicalChecks,
          physicalFailures,
        },
      };
    }
    const invariant = verifyContractedPath(
      materialized.topology,
      materialized.allocation,
      materialized.path,
    );
    if (invariant) {
      return {
        status: "unresolved",
        reason: invariant,
        candidateFound: false,
        diagnostics: {
          basePathInvariant: "valid",
          examinedIntervals: enumeration.examinedIntervals,
          rankedSelectionsExamined,
          placementRankingComplete: false,
          physicalChecks,
          physicalFailures,
        },
      };
    }
    const interfaceInvariant = verifyChamberInterfaces(
      materialized.topology,
      materialized.allocation,
      base.path,
      selection.regions,
    );
    if (interfaceInvariant) {
      return {
        status: "unresolved",
        reason: interfaceInvariant,
        candidateFound: false,
        diagnostics: {
          basePathInvariant: "valid",
          examinedIntervals: enumeration.examinedIntervals,
          rankedSelectionsExamined,
          placementRankingComplete: false,
          physicalChecks,
          physicalFailures,
        },
      };
    }
    const chamberEvidence: FlexibleChamberEvidence[] = [];
    for (const region of selection.regions) {
      const evidence = evidenceForRegion(
        region,
        materialized.allocation.wallThicknessMeters,
        base.path,
      );
      if (!evidence) {
        return {
          status: "unresolved",
          reason: `Chamber ${region.preference.id} lacks complete interface evidence.`,
          candidateFound: false,
          diagnostics: {
            basePathInvariant: "valid",
            examinedIntervals: enumeration.examinedIntervals,
            rankedSelectionsExamined,
            placementRankingComplete: false,
            physicalChecks,
            physicalFailures,
          },
        };
      }
      chamberEvidence.push(evidence);
    }

    const construction = constructAllocatedGeometry(
      materialized.topology,
      input.config,
      materialized.allocation,
      [],
    );
    if (!construction.geometry) {
      physicalFailures.push({
        reason: "geometry-construction-invalid",
        details: construction.issues.map(({ message }) => message),
      });
      continue;
    }

    physicalChecks += 1;
    const physicalValidation = validatePhysicalCandidate(
      materialized.topology,
      construction.geometry,
      input.config.minimumPassageWidthMeters,
    );
    if (physicalValidation.status !== "valid") {
      if (physicalValidation.status === "incomplete") {
        physicalResolutionComplete = false;
      }
      physicalFailures.push({
        reason: physicalValidation.status,
        details: physicalValidation.navigation.issues.map(
          ({ message }) => message,
        ),
      });
      continue;
    }

    // Preliminary selection ties do not use the final topology edge key.
    const complete = false;
    return {
      status: "best-known",
      reason:
        "A physically validated best-known placement was found; unresolved validation or alternate base topologies may contain a higher-ranked candidate.",
      candidateFound: true,
      allocation: materialized.allocation,
      topology: materialized.topology,
      path: materialized.path,
      geometry: construction.geometry,
      physicalValidation,
      chambers: chamberEvidence,
      ranking: rankingForCandidate(
        materialized.allocation,
        materialized.topology,
        chamberEvidence,
        input.config,
      ),
      searchStatus:
        enumeration.complete && physicalResolutionComplete
          ? "complete"
          : "resource-limit",
      diagnostics: {
        basePathInvariant: "valid",
        examinedIntervals: enumeration.examinedIntervals,
        rankedSelectionsExamined,
        placementRankingComplete: complete,
        physicalChecks,
        physicalFailures,
      },
    };
  }

  return {
    status:
      enumeration.complete && physicalResolutionComplete
        ? "unresolved"
        : "resource-limit",
    reason:
      enumeration.complete && physicalResolutionComplete
        ? "Every ranked compatible placement on the seeded base path failed geometry construction or independent physical validation; infeasibility is not established."
        : "Placement enumeration or independent physical validation reached a bound without a physically validated candidate.",
    candidateFound: false,
    diagnostics: {
      basePathInvariant: "valid",
      examinedIntervals: enumeration.examinedIntervals,
      rankedSelectionsExamined,
      placementRankingComplete:
        enumeration.complete && physicalResolutionComplete,
      physicalChecks,
      physicalFailures,
    },
  };
}
