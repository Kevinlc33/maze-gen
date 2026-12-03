import type { MazeConfig, Point2D } from "../domain/types";
import type { IntendedTopology } from "../topology/generator";
import type {
  ConstructionIssue,
  OrthogonalConstructionResult,
  OrthogonalPortalAssignment,
} from "./orthogonalConstruction";
import type { MazeGeometry, StraightWall } from "./models";
import type { PhysicalAllocation } from "./physicalAllocation";
import { GEOMETRY_EPSILON_METERS as EPSILON } from "./precision";
import { validatePortalAssignments } from "./portalAssignments";

interface Rectangle {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface Boundary {
  axis: "horizontal" | "vertical";
  coordinate: number;
  outside: -1 | 1;
  intervals: Array<[number, number]>;
}

function occupiedWithin(
  bounds: Rectangle,
  occupied: readonly Rectangle[],
): Array<Rectangle> {
  const coordinates = (axis: "x" | "y") => {
    const minimum = axis === "x" ? bounds.minX : bounds.minY;
    const maximum = axis === "x" ? bounds.maxX : bounds.maxY;
    const values = [minimum, maximum];
    for (const rectangle of occupied) {
      const start = axis === "x" ? rectangle.minX : rectangle.minY;
      const end = axis === "x" ? rectangle.maxX : rectangle.maxY;
      if (start > minimum + EPSILON && start < maximum - EPSILON)
        values.push(start);
      if (end > minimum + EPSILON && end < maximum - EPSILON) values.push(end);
    }
    return [...new Set(values)].sort((left, right) => left - right);
  };
  const xs = coordinates("x");
  const ys = coordinates("y");
  const regions: Rectangle[] = [];
  for (let row = 0; row < ys.length - 1; row += 1) {
    for (let column = 0; column < xs.length - 1; column += 1) {
      const minX = xs[column];
      const maxX = xs[column + 1];
      const minY = ys[row];
      const maxY = ys[row + 1];
      if (
        maxX - minX <= EPSILON ||
        maxY - minY <= EPSILON ||
        occupied.some(
          (rectangle) =>
            rectangle.minX < (minX + maxX) / 2 &&
            rectangle.maxX > (minX + maxX) / 2 &&
            rectangle.minY < (minY + maxY) / 2 &&
            rectangle.maxY > (minY + maxY) / 2,
        )
      )
        continue;
      regions.push({ minX, maxX, minY, maxY });
    }
  }
  return regions;
}

type GridCell = { row: number; column: number };

function allocatedInterfacePosition(
  allocation: PhysicalAllocation,
  first: GridCell,
  second: GridCell,
): Point2D {
  const rooms = new Map(allocation.chambers.map((room) => [room.nodeId, room]));
  const firstId = allocation.gridNodeIds[first.row]?.[first.column];
  const secondId = allocation.gridNodeIds[second.row]?.[second.column];
  const roomId =
    firstId && rooms.has(firstId)
      ? firstId
      : secondId && rooms.has(secondId)
        ? secondId
        : null;
  const room = roomId ? rooms.get(roomId) : undefined;
  if (first.row === second.row) {
    const roomIsFirst = roomId === firstId;
    const roomColumn = roomIsFirst ? first.column : second.column;
    const otherColumn = roomIsFirst ? second.column : first.column;
    return {
      x: room
        ? roomColumn < otherColumn
          ? room.maxX
          : room.minX
        : allocation.columnBoundaries[Math.max(first.column, second.column)],
      y: allocation.rowCenters[first.row],
    };
  }
  const roomIsFirst = roomId === firstId;
  const roomRow = roomIsFirst ? first.row : second.row;
  const otherRow = roomIsFirst ? second.row : first.row;
  return {
    x: allocation.columnCenters[first.column],
    y: room
      ? roomRow < otherRow
        ? room.maxY
        : room.minY
      : allocation.rowBoundaries[Math.max(first.row, second.row)],
  };
}

/**
 * Finds the first row-major pair of physically adjacent allocated cells that
 * joins two ordinary corridor regions. Allocated cell ownership is
 * authoritative; node row/column anchors are not. Chamber boundaries are only
 * opened by contracted topology passages, so a chamber never hosts a typed
 * shortcut opening.
 */
export function findAllocatedPortalInterface(
  allocation: PhysicalAllocation,
  fromRegionId: string,
  toRegionId: string,
): { first: GridCell; second: GridCell } | null {
  if (
    allocation.chambers.some(
      ({ nodeId }) => nodeId === fromRegionId || nodeId === toRegionId,
    )
  )
    return null;
  for (let row = 0; row < allocation.gridNodeIds.length; row += 1) {
    const cells = allocation.gridNodeIds[row] ?? [];
    for (let column = 0; column < cells.length; column += 1) {
      if (cells[column] !== fromRegionId) continue;
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const second = { row: row + dr, column: column + dc };
        if (allocation.gridNodeIds[second.row]?.[second.column] === toRegionId)
          return { first: { row, column }, second };
      }
    }
  }
  return null;
}
export function constructAllocatedGeometry(
  topology: IntendedTopology,
  config: MazeConfig,
  allocation: PhysicalAllocation,
  portalAssignments: readonly OrthogonalPortalAssignment[],
): OrthogonalConstructionResult {
  const widthX = allocation.verticalCorridorWidthMeters;
  const widthY = allocation.horizontalCorridorWidthMeters;
  const width = allocation.corridorWidthMeters;
  const thickness = allocation.wallThicknessMeters;
  const result = (
    geometry: MazeGeometry | null,
    issues: ConstructionIssue[],
  ): OrthogonalConstructionResult => ({
    geometry,
    issues,
    cellWidthMeters: widthX + thickness,
    cellDepthMeters: widthY + thickness,
    passageClearWidthMeters: width,
  });
  const invalid = (message: string): OrthogonalConstructionResult =>
    result(null, [{ code: "invalid-topology", message }]);
  const portalAssignmentIssues = validatePortalAssignments(
    topology,
    portalAssignments,
  );
  if (portalAssignmentIssues.length > 0) {
    return result(
      null,
      portalAssignmentIssues.map(({ code, message, entityId }) => ({
        code,
        message,
        entityId,
      })),
    );
  }
  const rows = allocation.rowCenters.length;
  const columns = allocation.columnCenters.length;
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));
  if (
    allocation.widthMeters > config.widthMeters + EPSILON ||
    allocation.depthMeters > config.depthMeters + EPSILON
  )
    return invalid(
      "Allocated geometry extends outside the configured design area.",
    );
  if (
    nodes.size !== allocation.activeNodeCount ||
    topology.nodes.length !== allocation.activeNodeCount ||
    allocation.gridNodeIds.length !== rows ||
    allocation.gridNodeIds.some((row) => row.length !== columns) ||
    allocation.gridNodeIds.flat().some((id) => id !== null && !nodes.has(id))
  )
    return invalid(
      "Allocated topology does not match the locally reserved physical grid.",
    );
  const rooms = new Map(allocation.chambers.map((room) => [room.nodeId, room]));
  const floor: Rectangle[] = [];
  const firstCellById = new Map<string, { row: number; column: number }>();
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const id = allocation.gridNodeIds[row]?.[column];
      if (id && !firstCellById.has(id)) firstCellById.set(id, { row, column });
    }
  }
  for (const node of topology.nodes) {
    const bounds = allocation.nodeBoundsById[node.id];
    const firstCell = firstCellById.get(node.id);
    if (
      !bounds ||
      !firstCell ||
      node.row !== firstCell.row ||
      node.column !== firstCell.column
    )
      return invalid(
        "An allocated topology node is missing its physical footprint or first-cell coordinate.",
      );
    floor.push(bounds);
    if ((node.kind === "chamber") !== rooms.has(node.id)) {
      return invalid(
        "Allocated chamber identities do not match the contracted topology nodes.",
      );
    }
  }
  const corridor = (
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): Rectangle[] => {
    if (Math.abs(from.x - to.x) <= EPSILON) {
      return [
        {
          minX: from.x - widthX / 2,
          maxX: from.x + widthX / 2,
          minY: Math.min(from.y, to.y),
          maxY: Math.max(from.y, to.y),
        },
      ];
    }
    if (Math.abs(from.y - to.y) <= EPSILON) {
      return [
        {
          minX: Math.min(from.x, to.x),
          maxX: Math.max(from.x, to.x),
          minY: from.y - widthY / 2,
          maxY: from.y + widthY / 2,
        },
      ];
    }
    const corner = { x: from.x, y: to.y };
    return [...corridor(from, corner), ...corridor(corner, to)];
  };
  const interfacePosition = (
    first: { row: number; column: number },
    second: { row: number; column: number },
  ) => allocatedInterfacePosition(allocation, first, second);
  const endpointPlacement = allocation.endpointPlacement;
  const entranceId = endpointPlacement.resolved.entrance.nodeId;
  const exitId = endpointPlacement.resolved.exit.nodeId;
  const entranceNode = nodes.get(entranceId);
  const exitNode = nodes.get(exitId);
  if (
    !entranceNode ||
    !exitNode ||
    entranceNode.kind !== "corridor" ||
    exitNode.kind !== "corridor" ||
    entranceId === exitId
  )
    return invalid(
      "Entrance and exit must connect to distinct ordinary corridor nodes.",
    );
  const innerPoint = (
    endpoint: typeof endpointPlacement.resolved.entrance,
  ): Point2D =>
    endpoint.wall === "north"
      ? { x: endpoint.position.x, y: thickness }
      : endpoint.wall === "south"
        ? { x: endpoint.position.x, y: allocation.depthMeters - thickness }
        : endpoint.wall === "west"
          ? { x: thickness, y: endpoint.position.y }
          : { x: allocation.widthMeters - thickness, y: endpoint.position.y };
  for (const endpoint of [
    endpointPlacement.resolved.entrance,
    endpointPlacement.resolved.exit,
  ]) {
    const center = allocation.nodeCentersById[endpoint.nodeId];
    if (!center)
      return invalid(
        "A configured perimeter endpoint has no physical corridor center.",
      );
    floor.push(...corridor(center, innerPoint(endpoint)));
  }
  const edgeIds = new Set<string>();
  const edgePairs = new Set<string>();
  for (const edge of topology.edges) {
    const from = nodes.get(edge.from);
    const to = nodes.get(edge.to);
    const pair = [edge.from, edge.to].sort().join("|");
    if (!from || !to || edgeIds.has(edge.id) || edgePairs.has(pair)) {
      return invalid(
        "Allocated passages must uniquely connect distinct topology nodes.",
      );
    }
    edgeIds.add(edge.id);
    edgePairs.add(pair);
    if (!edge.interface) {
      if (
        Math.abs(from.row - to.row) + Math.abs(from.column - to.column) !==
        1
      ) {
        return invalid(
          "A contracted passage must identify its physical cell interface.",
        );
      }
      const start = allocation.nodeCentersById[edge.from];
      const end = allocation.nodeCentersById[edge.to];
      if (!start || !end)
        return invalid("An allocated passage endpoint has no physical center.");
      floor.push(...corridor(start, end));
      continue;
    }
    const { first, second } = edge.interface;
    if (
      Math.abs(first.row - second.row) +
        Math.abs(first.column - second.column) !==
        1 ||
      first.row < 0 ||
      first.row >= rows ||
      first.column < 0 ||
      first.column >= columns ||
      second.row < 0 ||
      second.row >= rows ||
      second.column < 0 ||
      second.column >= columns
    )
      return invalid(
        "An allocated passage interface must join adjacent physical cells.",
      );
    const firstId = allocation.gridNodeIds[first.row][first.column];
    const secondId = allocation.gridNodeIds[second.row][second.column];
    if (
      !firstId ||
      !secondId ||
      firstId === secondId ||
      !(
        [firstId, secondId].includes(edge.from) &&
        [firstId, secondId].includes(edge.to)
      )
    )
      return invalid(
        "An allocated passage interface does not join its declared topology nodes.",
      );
    const opening = interfacePosition(first, second);
    const firstCenter = allocation.nodeCentersById[firstId];
    const secondCenter = allocation.nodeCentersById[secondId];
    if (!firstCenter || !secondCenter)
      return invalid("An allocated passage endpoint has no physical center.");
    floor.push(
      ...corridor(
        rooms.has(firstId) ? opening : firstCenter,
        rooms.has(secondId) ? opening : secondCenter,
      ),
    );
  }

  const portalOpenings: Array<{
    axis: "horizontal" | "vertical";
    coordinate: number;
    start: number;
    end: number;
  }> = [];
  const usedTypedPairs = new Set<string>();
  for (const assignment of portalAssignments) {
    if (!assignment.fromRegionId || !assignment.toRegionId) continue;
    const from = nodes.get(assignment.fromRegionId);
    const to = nodes.get(assignment.toRegionId);
    if (!from || !to) {
      return invalid(
        "A typed portal must join an adjacent allocated topology pair.",
      );
    }
    const pairKey = [assignment.fromRegionId, assignment.toRegionId]
      .sort()
      .join("|");
    if (usedTypedPairs.has(pairKey)) {
      return invalid(
        "A physical opening may be assigned to only one typed portal.",
      );
    }
    usedTypedPairs.add(pairKey);
    const interfaceCells = findAllocatedPortalInterface(
      allocation,
      assignment.fromRegionId,
      assignment.toRegionId,
    );
    if (!interfaceCells) {
      return invalid("A typed portal pair has no allocated cell interface.");
    }
    const position = interfacePosition(
      interfaceCells.first,
      interfaceCells.second,
    );
    const sharesRow = interfaceCells.first.row === interfaceCells.second.row;
    const portalWidth = sharesRow ? widthY : widthX;
    const firstCenter = allocation.nodeCentersById[assignment.fromRegionId];
    const secondCenter = allocation.nodeCentersById[assignment.toRegionId];
    if (!firstCenter || !secondCenter) {
      return invalid("A typed portal endpoint has no physical center.");
    }
    floor.push(
      ...corridor(firstCenter, position),
      ...corridor(position, secondCenter),
    );
    portalOpenings.push(
      sharesRow
        ? {
            axis: "vertical",
            coordinate: position.x,
            start: position.y - portalWidth / 2,
            end: position.y + portalWidth / 2,
          }
        : {
            axis: "horizontal",
            coordinate: position.y,
            start: position.x - portalWidth / 2,
            end: position.x + portalWidth / 2,
          },
    );
  }

  const xs = [
    ...new Set(floor.flatMap((rectangle) => [rectangle.minX, rectangle.maxX])),
  ].sort((a, b) => a - b);
  const ys = [
    ...new Set(floor.flatMap((rectangle) => [rectangle.minY, rectangle.maxY])),
  ].sort((a, b) => a - b);
  if ((xs.length - 1) * (ys.length - 1) > 250_000) {
    return result(null, [
      {
        code: "invalid-grid",
        message: "Allocated construction exceeds its decomposition limit.",
      },
    ]);
  }
  const cells = Array.from({ length: ys.length - 1 }, (_, row) =>
    Array.from({ length: xs.length - 1 }, (_, column) => {
      const x = (xs[column] + xs[column + 1]) / 2;
      const y = (ys[row] + ys[row + 1]) / 2;
      return floor.some(
        (rectangle) =>
          x > rectangle.minX &&
          x < rectangle.maxX &&
          y > rectangle.minY &&
          y < rectangle.maxY,
      );
    }),
  );
  const boundaries = new Map<string, Boundary>();
  const addBoundary = (
    axis: Boundary["axis"],
    coordinate: number,
    outside: Boundary["outside"],
    start: number,
    end: number,
  ) => {
    const key = `${axis}|${coordinate}|${outside}`;
    const boundary = boundaries.get(key) ?? {
      axis,
      coordinate,
      outside,
      intervals: [],
    };
    boundary.intervals.push([start, end]);
    boundaries.set(key, boundary);
  };
  for (let row = 0; row < cells.length; row += 1) {
    for (let column = 0; column < cells[row].length; column += 1) {
      if (!cells[row][column]) continue;
      if (!cells[row][column - 1])
        addBoundary("vertical", xs[column], -1, ys[row], ys[row + 1]);
      if (!cells[row][column + 1])
        addBoundary("vertical", xs[column + 1], 1, ys[row], ys[row + 1]);
      if (!cells[row - 1]?.[column])
        addBoundary("horizontal", ys[row], -1, xs[column], xs[column + 1]);
      if (!cells[row + 1]?.[column])
        addBoundary("horizontal", ys[row + 1], 1, xs[column], xs[column + 1]);
    }
  }
  const wallSegments: Array<{
    axis: Boundary["axis"];
    fixed: number;
    start: number;
    end: number;
  }> = [];
  const addWall = (
    axis: Boundary["axis"],
    fixed: number,
    start: number,
    end: number,
  ) => {
    if (end - start > EPSILON) wallSegments.push({ axis, fixed, start, end });
  };
  const narrowPerimeter =
    allocation.widthMeters - 2 * thickness < thickness - EPSILON;
  const horizontalStart = narrowPerimeter ? 0 : thickness;
  const horizontalEnd = narrowPerimeter
    ? allocation.widthMeters
    : allocation.widthMeters - thickness;
  const perimeterSides: Array<{
    wall: "north" | "south" | "east" | "west";
    axis: Boundary["axis"];
    fixed: number;
    start: number;
    end: number;
    coordinate: (point: Point2D) => number;
  }> = [
    {
      wall: "north",
      axis: "horizontal",
      fixed: thickness / 2,
      start: horizontalStart,
      end: horizontalEnd,
      coordinate: (point) => point.x,
    },
    {
      wall: "south",
      axis: "horizontal",
      fixed: allocation.depthMeters - thickness / 2,
      start: horizontalStart,
      end: horizontalEnd,
      coordinate: (point) => point.x,
    },
    {
      wall: "west",
      axis: "vertical",
      fixed: thickness / 2,
      start: 0,
      end: allocation.depthMeters,
      coordinate: (point) => point.y,
    },
    {
      wall: "east",
      axis: "vertical",
      fixed: allocation.widthMeters - thickness / 2,
      start: 0,
      end: allocation.depthMeters,
      coordinate: (point) => point.y,
    },
  ];
  for (const side of perimeterSides) {
    const openingCenters = [
      endpointPlacement.resolved.entrance,
      endpointPlacement.resolved.exit,
    ]
      .filter((endpoint) => endpoint.wall === side.wall)
      .map((endpoint) => side.coordinate(endpoint.position))
      .sort((left, right) => left - right);
    let cursor = side.start;
    for (const center of openingCenters) {
      const openingWidth =
        side.wall === "north" || side.wall === "south" ? widthX : widthY;
      const openingStart = center - openingWidth / 2;
      const openingEnd = center + openingWidth / 2;
      addWall(side.axis, side.fixed, cursor, openingStart);
      cursor = Math.max(cursor, openingEnd);
    }
    addWall(side.axis, side.fixed, cursor, side.end);
  }
  for (const boundary of boundaries.values()) {
    boundary.intervals.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const interval of boundary.intervals) {
      const previous = merged[merged.length - 1];
      if (previous && interval[0] <= previous[1] + EPSILON)
        previous[1] = Math.max(previous[1], interval[1]);
      else merged.push([...interval]);
    }
    const perimeterCoordinate =
      boundary.outside === -1
        ? thickness
        : (boundary.axis === "vertical"
            ? allocation.widthMeters
            : allocation.depthMeters) - thickness;
    if (Math.abs(boundary.coordinate - perimeterCoordinate) <= EPSILON)
      continue;
    for (const [start, end] of merged) {
      let segmentStart = start;
      let segmentEnd = end;
      if (boundary.axis === "horizontal") {
        const hasCorner = (x: number, outside: -1 | 1) => {
          const perpendicular = boundaries.get(`vertical|${x}|${outside}`);
          return (
            perpendicular?.intervals.some(([low, high]) =>
              boundary.outside === -1
                ? Math.abs(low - boundary.coordinate) <= EPSILON
                : Math.abs(high - boundary.coordinate) <= EPSILON,
            ) ?? false
          );
        };
        if (hasCorner(start, -1)) segmentStart -= thickness;
        if (hasCorner(end, 1)) segmentEnd += thickness;
      }
      const limit =
        boundary.axis === "horizontal"
          ? allocation.widthMeters
          : allocation.depthMeters;
      segmentStart = Math.max(thickness, segmentStart);
      segmentEnd = Math.min(limit - thickness, segmentEnd);
      if (segmentEnd - segmentStart <= EPSILON) continue;
      addWall(
        boundary.axis,
        boundary.coordinate + (boundary.outside * thickness) / 2,
        segmentStart,
        segmentEnd,
      );
    }
  }
  // Coincident floor boundaries describe one physical wall, not independently removable duplicates.
  const grouped = new Map<string, typeof wallSegments>();
  for (const segment of wallSegments) {
    const key = `${segment.axis}|${segment.fixed.toFixed(7)}`;
    const group = grouped.get(key) ?? [];
    group.push(segment);
    grouped.set(key, group);
  }
  const walls: StraightWall[] = [];
  const wallFootprintKeys = new Set<string>();
  for (const segments of grouped.values()) {
    segments.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: typeof wallSegments = [];
    for (const segment of segments) {
      const previous = merged[merged.length - 1];
      if (previous && segment.start < previous.end - EPSILON)
        previous.end = Math.max(previous.end, segment.end);
      else merged.push({ ...segment });
    }
    for (const segment of merged) {
      const begin = segment.start + thickness / 2;
      const finish = segment.end - thickness / 2;
      const wall: StraightWall =
        segment.axis === "vertical"
          ? {
              id: `allocated-wall-${walls.length}`,
              kind: "straight",
              start: { x: segment.fixed, y: begin },
              end: { x: segment.fixed, y: finish },
              thicknessMeters: thickness,
            }
          : {
              id: `allocated-wall-${walls.length}`,
              kind: "straight",
              start: { x: begin, y: segment.fixed },
              end: { x: finish, y: segment.fixed },
              thicknessMeters: thickness,
            };
      const halfThickness = wall.thicknessMeters / 2;
      const footprintKey = [
        Math.min(wall.start.x, wall.end.x) - halfThickness,
        Math.min(wall.start.y, wall.end.y) - halfThickness,
        Math.max(wall.start.x, wall.end.x) + halfThickness,
        Math.max(wall.start.y, wall.end.y) + halfThickness,
      ]
        .map((value) => value.toFixed(7))
        .join("|");
      if (wallFootprintKeys.has(footprintKey)) continue;
      wallFootprintKeys.add(footprintKey);
      walls.push(wall);
    }
  }
  const solidRegions: MazeGeometry["solidRegions"] = [];
  const wallFootprints = walls.map((wall) => ({
    minX: Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2,
    maxX: Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2,
    minY: Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2,
    maxY: Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2,
  }));
  for (const room of allocation.chambers) {
    const cells = room.reservedCells;
    if (cells.length === 0) continue;
    const envelope = {
      minX: Math.min(
        ...cells.map((cell) => allocation.columnBoundaries[cell.column] ?? 0),
      ),
      maxX: Math.max(
        ...cells.map(
          (cell) =>
            allocation.columnBoundaries[cell.column + 1] ??
            allocation.widthMeters,
        ),
      ),
      minY: Math.min(
        ...cells.map((cell) => allocation.rowBoundaries[cell.row] ?? 0),
      ),
      maxY: Math.max(
        ...cells.map(
          (cell) =>
            allocation.rowBoundaries[cell.row + 1] ?? allocation.depthMeters,
        ),
      ),
    };
    for (const bounds of occupiedWithin(envelope, [
      ...floor,
      ...wallFootprints,
    ])) {
      solidRegions.push({
        id: `allocated-solid-${solidRegions.length}`,
        kind: "rectangle",
        bounds,
      });
    }
  }
  const portalIds = new Set<string>();
  const usedEdges = new Set<string>();
  const portals: MazeGeometry["portals"] = [];
  for (const assignment of portalAssignments) {
    const edge = assignment.topologyEdgeId
      ? topology.edges.find(
          (candidate) => candidate.id === assignment.topologyEdgeId,
        )
      : undefined;
    const fromId = edge?.from ?? assignment.fromRegionId;
    const toId = edge?.to ?? assignment.toRegionId;
    const from = fromId ? nodes.get(fromId) : undefined;
    const to = toId ? nodes.get(toId) : undefined;
    if (
      !assignment.id.trim() ||
      portalIds.has(assignment.id) ||
      !from ||
      !to ||
      (!edge && (!assignment.fromRegionId || !assignment.toRegionId)) ||
      (edge && usedEdges.has(edge.id))
    ) {
      return result(null, [
        {
          code: "invalid-portal",
          message: "A portal must occupy a unique allocated passage.",
          entityId: assignment.id,
        },
      ]);
    }
    let position: Point2D;
    let portalWidth: number;
    if (edge) {
      position = edge.interface
        ? interfacePosition(edge.interface.first, edge.interface.second)
        : from.row === to.row
          ? {
              x: allocation.columnBoundaries[Math.max(from.column, to.column)],
              y: allocation.rowCenters[from.row],
            }
          : {
              x: allocation.columnCenters[from.column],
              y: allocation.rowBoundaries[Math.max(from.row, to.row)],
            };
      portalWidth = (
        edge.interface
          ? edge.interface.first.row === edge.interface.second.row
          : from.row === to.row
      )
        ? widthY
        : widthX;
      usedEdges.add(edge.id);
    } else {
      const interfaceCells = findAllocatedPortalInterface(
        allocation,
        fromId!,
        toId!,
      );
      if (!interfaceCells) {
        return result(null, [
          {
            code: "invalid-portal",
            message: "A typed portal pair has no allocated cell interface.",
            entityId: assignment.id,
          },
        ]);
      }
      position = interfacePosition(interfaceCells.first, interfaceCells.second);
      portalWidth =
        interfaceCells.first.row === interfaceCells.second.row
          ? widthY
          : widthX;
    }
    portals.push({
      id: assignment.id,
      kind: "portal",
      type: assignment.type,
      position,
      widthMeters: portalWidth,
      connectedRegionIds: [fromId!, toId!],
      dependencies: [...assignment.dependencies],
    });
    portalIds.add(assignment.id);
    if (edge) usedEdges.add(edge.id);
  }
  return result(
    {
      schemaVersion: "3",
      levelId: "level-1",
      boundsWidthMeters: allocation.widthMeters,
      boundsDepthMeters: allocation.depthMeters,
      walls,
      solidRegions,
      chambers: allocation.chambers.map((room) => ({
        id: room.id,
        kind: "rectangle",
        areaMetersSquared: room.areaMetersSquared,
        points: [
          { x: room.minX, y: room.minY },
          { x: room.maxX, y: room.minY },
          { x: room.maxX, y: room.maxY },
          { x: room.minX, y: room.maxY },
        ],
      })),
      portals,
      entrance: {
        id: "entrance",
        kind: "entrance",
        position: { ...endpointPlacement.resolved.entrance.position },
        connectedRegionId: entranceId,
        wall: endpointPlacement.resolved.entrance.wall,
      },
      exit: {
        id: "exit",
        kind: "exit",
        position: { ...endpointPlacement.resolved.exit.position },
        connectedRegionId: exitId,
        wall: endpointPlacement.resolved.exit.wall,
      },
      endpointPlacement: {
        preferences: {
          entrance: { ...endpointPlacement.preferences.entrance },
          exit: { ...endpointPlacement.preferences.exit },
        },
        resolved: {
          entrance: {
            ...endpointPlacement.resolved.entrance,
            position: { ...endpointPlacement.resolved.entrance.position },
          },
          exit: {
            ...endpointPlacement.resolved.exit,
            position: { ...endpointPlacement.resolved.exit.position },
          },
        },
      },
      gridAllocation: {
        ...(Math.abs(widthX - widthY) <= EPSILON
          ? { corridorWidthMeters: width }
          : {}),
        corridorWidthRangeMeters: [
          allocation.corridorWidthRangeMeters[0],
          allocation.corridorWidthRangeMeters[1],
        ],
        horizontalCorridorWidthMeters: widthY,
        verticalCorridorWidthMeters: widthX,
        columnCenters: [...allocation.columnCenters],
        rowCenters: [...allocation.rowCenters],
        columnBoundaries: [...allocation.columnBoundaries],
        rowBoundaries: [...allocation.rowBoundaries],
        gridNodeIds: allocation.gridNodeIds.map((row) => [...row]),
        nodeCentersById: { ...allocation.nodeCentersById },
        nodeBoundsById: { ...allocation.nodeBoundsById },
      },
    },
    [],
  );
}
