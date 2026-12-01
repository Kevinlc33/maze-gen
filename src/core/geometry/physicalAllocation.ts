import type { MazeConfig, Point2D } from "../domain/types";
import type { IntendedTopology } from "../topology/generator";
import type { ChamberAssignment } from "./orthogonalConstruction";
import type { ResolvedEndpointPair } from "./endpoints";
import { resolvePerimeterEndpoints } from "./endpoints";
import { GEOMETRY_EPSILON_METERS } from "./precision";

interface CellCoordinate {
  row: number;
  column: number;
}

interface Rectangle {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PhysicalAllocation {
  corridorWidthMeters: number;
  corridorWidthRangeMeters: [number, number];
  horizontalCorridorWidthMeters: number;
  verticalCorridorWidthMeters: number;
  wallThicknessMeters: number;
  widthMeters: number;
  depthMeters: number;
  rows: number;
  columns: number;
  columnCenters: number[];
  rowCenters: number[];
  columnBoundaries: number[];
  rowBoundaries: number[];
  gridNodeIds: Array<Array<string | null>>;
  nodeCentersById: Record<string, Point2D>;
  nodeBoundsById: Record<string, Rectangle>;
  activeNodeCount: number;
  endpointPlacement: ResolvedEndpointPair;
  chambers: Array<
    Rectangle & {
      id: string;
      nodeId: string;
      row: number;
      column: number;
      widthMeters: number;
      depthMeters: number;
      areaMetersSquared: number;
      gridCells: CellCoordinate[];
      reservedCells: CellCoordinate[];
    }
  >;
}

interface RoomDimensions {
  width: number;
  depth: number;
}

export interface PhysicalAllocationSearchResult {
  complete: boolean;
  budgetExceeded: boolean;
}

function onIncrement(value: number, increment: number | null): boolean {
  if (increment === null) return true;
  const scaled = value / increment;
  const nearest = Math.round(scaled);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 8;
  return (
    Number.isSafeInteger(nearest) && Math.abs(scaled - nearest) <= tolerance
  );
}

function chamberDimensions(
  area: number,
  minimumWidth: number,
  increment: number | null,
): { values: RoomDimensions[]; complete: boolean } {
  if (!Number.isFinite(area) || area <= 0)
    return { values: [], complete: true };
  if (increment === null) {
    const side = Math.sqrt(area);
    return side >= minimumWidth
      ? { values: [{ width: side, depth: side }], complete: false }
      : { values: [], complete: false };
  }
  const firstStep = Math.floor(
    (Math.sqrt(area) + GEOMETRY_EPSILON_METERS) / increment,
  );
  const lastStep = Math.max(
    1,
    Math.ceil((minimumWidth - GEOMETRY_EPSILON_METERS) / increment),
  );
  if (!Number.isSafeInteger(firstStep) || !Number.isSafeInteger(lastStep)) {
    return { values: [], complete: false };
  }
  const dimensions: RoomDimensions[] = [];
  for (
    let step = firstStep;
    step >= lastStep && firstStep - step < 10_000;
    step -= 1
  ) {
    const width = step * increment;
    const depth = area / width;
    const ratio = Math.max(width, depth) / Math.min(width, depth);
    if (
      depth >= minimumWidth - GEOMETRY_EPSILON_METERS &&
      ratio <= 2 + GEOMETRY_EPSILON_METERS &&
      onIncrement(depth, increment)
    ) {
      dimensions.push({ width, depth });
      if (Math.abs(width - depth) > GEOMETRY_EPSILON_METERS) {
        dimensions.push({ width: depth, depth: width });
      }
    }
  }
  dimensions.sort(
    (left, right) =>
      Math.abs(Math.log(left.width / left.depth)) -
        Math.abs(Math.log(right.width / right.depth)) ||
      left.width - right.width ||
      left.depth - right.depth,
  );
  return { values: dimensions, complete: firstStep - lastStep < 10_000 };
}

export function assessIncrementAlignedChamberArea(
  areaMetersSquared: number,
  minimumWidthMeters: number,
  incrementMeters: number,
): "feasible" | "infeasible" | "resource-limit" {
  const search = chamberDimensions(
    areaMetersSquared,
    minimumWidthMeters,
    incrementMeters,
  );
  if (search.values.length > 0) return "feasible";
  return search.complete ? "infeasible" : "resource-limit";
}

function regularAxis(
  count: number,
  corridorWidth: number,
  wallThickness: number,
) {
  const pitch = corridorWidth + wallThickness;
  const centers = Array.from(
    { length: count },
    (_, index) => wallThickness + corridorWidth / 2 + index * pitch,
  );
  const boundaries = [
    0,
    ...Array.from(
      { length: Math.max(0, count - 1) },
      (_, index) => centers[index] + corridorWidth / 2 + wallThickness / 2,
    ),
    count * pitch + wallThickness,
  ];
  return { centers, boundaries, size: count * pitch + wallThickness };
}

function touchedCells(
  rectangle: Rectangle,
  rowCenters: number[],
  columnCenters: number[],
  verticalCorridorWidth: number,
  horizontalCorridorWidth: number,
  wallThickness: number,
): CellCoordinate[] {
  const halfPitchX = (verticalCorridorWidth + wallThickness) / 2;
  const halfPitchY = (horizontalCorridorWidth + wallThickness) / 2;
  const touched: CellCoordinate[] = [];
  for (let row = 0; row < rowCenters.length; row += 1) {
    const top = rowCenters[row] - halfPitchY;
    const bottom = rowCenters[row] + halfPitchY;
    if (
      bottom <= rectangle.minY + GEOMETRY_EPSILON_METERS ||
      top >= rectangle.maxY - GEOMETRY_EPSILON_METERS
    )
      continue;
    for (let column = 0; column < columnCenters.length; column += 1) {
      const left = columnCenters[column] - halfPitchX;
      const right = columnCenters[column] + halfPitchX;
      if (
        right > rectangle.minX + GEOMETRY_EPSILON_METERS &&
        left < rectangle.maxX - GEOMETRY_EPSILON_METERS
      )
        touched.push({ row, column });
    }
  }
  return touched;
}

function overlaps(left: Rectangle, right: Rectangle): boolean {
  return (
    left.minX < right.maxX - GEOMETRY_EPSILON_METERS &&
    left.maxX > right.minX + GEOMETRY_EPSILON_METERS &&
    left.minY < right.maxY - GEOMETRY_EPSILON_METERS &&
    left.maxY > right.minY + GEOMETRY_EPSILON_METERS
  );
}

export function allocatePhysicalGrid(
  topology: IntendedTopology,
  config: MazeConfig,
  assignments: readonly ChamberAssignment[],
): PhysicalAllocation | null {
  const first = enumeratePhysicalGridAllocations(
    topology,
    config,
    assignments,
  ).next();
  return first.done ? null : first.value;
}

export function* enumeratePhysicalGridAllocations(
  topology: IntendedTopology,
  config: MazeConfig,
  assignments: readonly ChamberAssignment[],
  maximumCombinations = 4_096,
): Generator<PhysicalAllocation, PhysicalAllocationSearchResult> {
  if (!Number.isSafeInteger(maximumCombinations) || maximumCombinations < 1) {
    return { complete: false, budgetExceeded: false };
  }
  const rows =
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
    1;
  const columns =
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  if (rows < 1 || columns < 1 || topology.nodes.length !== rows * columns) {
    return { complete: false, budgetExceeded: false };
  }
  const increment = config.constructionIncrementMeters;
  if (increment !== null && (!Number.isFinite(increment) || increment <= 0)) {
    return { complete: false, budgetExceeded: false };
  }
  const wallThickness = config.wallThicknessMeters;
  const minimumWidth = config.minimumPassageWidthMeters;
  const minimumCorridorWidth =
    increment === null
      ? minimumWidth
      : Math.ceil((minimumWidth - GEOMETRY_EPSILON_METERS) / increment) *
        increment;
  const chamberWidthLimit = assignments.reduce(
    (maximum, assignment) =>
      assignment.config.enabled
        ? Math.min(maximum, Math.sqrt(assignment.config.areaMetersSquared))
        : maximum,
    Number.POSITIVE_INFINITY,
  );
  const maximumVerticalWidth = Math.min(
    (config.widthMeters - wallThickness) / columns - wallThickness,
    chamberWidthLimit,
  );
  const maximumHorizontalWidth = Math.min(
    (config.depthMeters - wallThickness) / rows - wallThickness,
    chamberWidthLimit,
  );
  const feasibleWidth = (maximum: number) =>
    increment === null
      ? maximum
      : Math.floor((maximum + GEOMETRY_EPSILON_METERS) / increment) * increment;
  const verticalCorridorWidth =
    config.uniformCorridorWidthMeters ?? feasibleWidth(maximumVerticalWidth);
  let horizontalCorridorWidth =
    config.uniformCorridorWidthMeters ?? feasibleWidth(maximumHorizontalWidth);
  if (
    config.uniformCorridorWidthMeters === null &&
    Math.abs(verticalCorridorWidth - horizontalCorridorWidth) <=
      GEOMETRY_EPSILON_METERS
  ) {
    const availableVariation = verticalCorridorWidth - minimumCorridorWidth;
    const variation =
      increment === null
        ? Math.min(availableVariation, verticalCorridorWidth * 0.1)
        : availableVariation >= increment - GEOMETRY_EPSILON_METERS
          ? increment
          : 0;
    if (variation > GEOMETRY_EPSILON_METERS) {
      horizontalCorridorWidth -= variation;
    }
  }
  const corridorWidthRangeMeters: [number, number] = [
    Math.min(verticalCorridorWidth, horizontalCorridorWidth),
    Math.max(verticalCorridorWidth, horizontalCorridorWidth),
  ];
  const corridorWidth = corridorWidthRangeMeters[0];
  if (
    !Number.isFinite(wallThickness) ||
    !Number.isFinite(minimumWidth) ||
    minimumWidth <= 0 ||
    !Number.isFinite(config.widthMeters) ||
    config.widthMeters <= 0 ||
    !Number.isFinite(config.depthMeters) ||
    config.depthMeters <= 0 ||
    !Number.isFinite(verticalCorridorWidth) ||
    !Number.isFinite(horizontalCorridorWidth) ||
    wallThickness <= 0 ||
    corridorWidth < minimumCorridorWidth - GEOMETRY_EPSILON_METERS ||
    !onIncrement(verticalCorridorWidth, increment) ||
    !onIncrement(horizontalCorridorWidth, increment) ||
    !onIncrement(wallThickness, increment) ||
    !onIncrement(corridorWidth, increment)
  )
    return { complete: false, budgetExceeded: false };

  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));
  const roomOptions: Array<{
    assignment: ChamberAssignment;
    node: IntendedTopology["nodes"][number];
    dimensions: RoomDimensions[];
  }> = [];
  const assignedNodes = new Set<string>();
  let exhaustive = true;
  for (const assignment of assignments) {
    const node = nodes.get(assignment.nodeId);
    const chamber = assignment.config;
    const dimensions = chamberDimensions(
      chamber.areaMetersSquared,
      corridorWidth,
      increment,
    );
    if (
      !node ||
      assignedNodes.has(node.id) ||
      !chamber.enabled ||
      dimensions.values.length === 0 ||
      (chamber.minimumAreaMetersSquared !== undefined &&
        chamber.areaMetersSquared < chamber.minimumAreaMetersSquared) ||
      (chamber.maximumAreaMetersSquared !== undefined &&
        chamber.areaMetersSquared > chamber.maximumAreaMetersSquared)
    )
      return { complete: false, budgetExceeded: false };
    assignedNodes.add(node.id);
    exhaustive &&= dimensions.complete;
    roomOptions.push({ assignment, node, dimensions: dimensions.values });
  }

  const x = regularAxis(columns, verticalCorridorWidth, wallThickness);
  const y = regularAxis(rows, horizontalCorridorWidth, wallThickness);
  if (
    x.size > config.widthMeters + GEOMETRY_EPSILON_METERS ||
    y.size > config.depthMeters + GEOMETRY_EPSILON_METERS
  )
    return { complete: false, budgetExceeded: false };

  let combinations = 1;
  let budgetExceeded = false;
  for (const room of roomOptions) {
    if (combinations > maximumCombinations / room.dimensions.length) {
      exhaustive = false;
      budgetExceeded = true;
      combinations = maximumCombinations;
      break;
    }
    combinations *= room.dimensions.length;
  }

  for (let combination = 0; combination < combinations; combination += 1) {
    let remaining = combination;
    const rooms: PhysicalAllocation["chambers"] = [];
    const reservations: CellCoordinate[][] = [];
    let valid = true;
    for (const option of roomOptions) {
      const dimensions =
        option.dimensions[remaining % option.dimensions.length];
      remaining = Math.floor(remaining / option.dimensions.length);
      const centerX = x.centers[option.node.column];
      const centerY = y.centers[option.node.row];
      const minX =
        increment === null
          ? centerX - dimensions.width / 2
          : Math.round((centerX - dimensions.width / 2) / increment) *
            increment;
      const minY =
        increment === null
          ? centerY - dimensions.depth / 2
          : Math.round((centerY - dimensions.depth / 2) / increment) *
            increment;
      const room: PhysicalAllocation["chambers"][number] = {
        id: option.assignment.config.id,
        nodeId: option.node.id,
        row: option.node.row,
        column: option.node.column,
        minX,
        maxX: minX + dimensions.width,
        minY,
        maxY: minY + dimensions.depth,
        widthMeters: dimensions.width,
        depthMeters: dimensions.depth,
        areaMetersSquared: option.assignment.config.areaMetersSquared,
        gridCells: [],
        reservedCells: [],
      };
      const wallFootprint = {
        minX: room.minX - wallThickness / 2,
        maxX: room.maxX + wallThickness / 2,
        minY: room.minY - wallThickness / 2,
        maxY: room.maxY + wallThickness / 2,
      };
      if (
        wallFootprint.minX < wallThickness - GEOMETRY_EPSILON_METERS ||
        wallFootprint.maxX > x.size - wallThickness + GEOMETRY_EPSILON_METERS ||
        wallFootprint.minY < wallThickness - GEOMETRY_EPSILON_METERS ||
        wallFootprint.maxY > y.size - wallThickness + GEOMETRY_EPSILON_METERS ||
        !onIncrement(room.minX, increment) ||
        !onIncrement(room.maxX, increment) ||
        !onIncrement(room.minY, increment) ||
        !onIncrement(room.maxY, increment)
      ) {
        valid = false;
        break;
      }
      const reservedCells = touchedCells(
        wallFootprint,
        y.centers,
        x.centers,
        verticalCorridorWidth,
        horizontalCorridorWidth,
        wallThickness,
      );
      room.reservedCells = reservedCells;
      room.gridCells = touchedCells(
        room,
        y.centers,
        x.centers,
        verticalCorridorWidth,
        horizontalCorridorWidth,
        wallThickness,
      );
      if (
        reservedCells.length === 0 ||
        room.gridCells.length === 0 ||
        reservedCells.some(
          (cell) =>
            cell.row === 0 ||
            cell.row === rows - 1 ||
            cell.column === 0 ||
            cell.column === columns - 1,
        ) ||
        !room.gridCells.some(
          (cell) => cell.row === room.row && cell.column === room.column,
        )
      ) {
        valid = false;
        break;
      }
      if (
        rooms.some((other) =>
          overlaps(wallFootprint, {
            minX: other.minX - wallThickness / 2,
            maxX: other.maxX + wallThickness / 2,
            minY: other.minY - wallThickness / 2,
            maxY: other.maxY + wallThickness / 2,
          }),
        )
      ) {
        valid = false;
        break;
      }
      if (
        reservations.some((otherCells) =>
          reservedCells.some((cell) =>
            otherCells.some(
              (otherCell) =>
                Math.abs(cell.row - otherCell.row) +
                  Math.abs(cell.column - otherCell.column) <=
                1,
            ),
          ),
        )
      ) {
        valid = false;
        break;
      }
      rooms.push(room);
      reservations.push(reservedCells);
    }
    if (!valid) continue;

    const gridNodeIds: Array<Array<string | null>> = Array.from(
      { length: rows },
      (_, row) =>
        Array.from({ length: columns }, (_, column) => `node-${row}-${column}`),
    );
    const nodeCentersById: Record<string, Point2D> = {};
    const nodeBoundsById: Record<string, Rectangle> = {};
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const id = gridNodeIds[row][column];
        if (!id) continue;
        nodeCentersById[id] = { x: x.centers[column], y: y.centers[row] };
        nodeBoundsById[id] = {
          minX: x.centers[column] - verticalCorridorWidth / 2,
          maxX: x.centers[column] + verticalCorridorWidth / 2,
          minY: y.centers[row] - horizontalCorridorWidth / 2,
          maxY: y.centers[row] + horizontalCorridorWidth / 2,
        };
      }
    }
    for (let index = 0; index < rooms.length; index += 1) {
      const room = rooms[index];
      if (!room) continue;
      for (const cell of reservations[index] ?? [])
        gridNodeIds[cell.row][cell.column] = null;
      for (const cell of room.gridCells)
        gridNodeIds[cell.row][cell.column] = room.nodeId;
      nodeCentersById[room.nodeId] = {
        x: (room.minX + room.maxX) / 2,
        y: (room.minY + room.maxY) / 2,
      };
      nodeBoundsById[room.nodeId] = {
        minX: room.minX,
        maxX: room.maxX,
        minY: room.minY,
        maxY: room.maxY,
      };
    }
    const activeIds = new Set(
      gridNodeIds.flat().filter((id): id is string => id !== null),
    );
    for (const id of Object.keys(nodeCentersById)) {
      if (!activeIds.has(id)) {
        delete nodeCentersById[id];
        delete nodeBoundsById[id];
      }
    }
    const activeNodeCount = activeIds.size;
    const endpointPlacement = resolvePerimeterEndpoints(
      {
        gridNodeIds,
        nodeCentersById,
        widthMeters: x.size,
        depthMeters: y.size,
        corridorWidthMeters: corridorWidth,
        northSouthOpeningWidthMeters: verticalCorridorWidth,
        eastWestOpeningWidthMeters: horizontalCorridorWidth,
        wallThicknessMeters: wallThickness,
      },
      config,
    );
    if (!endpointPlacement) continue;
    yield {
      corridorWidthMeters: corridorWidth,
      corridorWidthRangeMeters,
      horizontalCorridorWidthMeters: horizontalCorridorWidth,
      verticalCorridorWidthMeters: verticalCorridorWidth,
      wallThicknessMeters: wallThickness,
      widthMeters: x.size,
      depthMeters: y.size,
      rows,
      columns,
      columnCenters: x.centers,
      rowCenters: y.centers,
      columnBoundaries: x.boundaries,
      rowBoundaries: y.boundaries,
      gridNodeIds,
      nodeCentersById,
      nodeBoundsById,
      activeNodeCount,
      endpointPlacement,
      chambers: rooms,
    };
  }
  return { complete: exhaustive, budgetExceeded };
}
