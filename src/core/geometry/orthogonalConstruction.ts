import type {
  ChamberConfig,
  DoorType,
  MazeConfig,
  PerimeterWall,
} from "../domain/types";
import type {
  ChamberRegion,
  DoorPortal,
  MazeGeometry,
  StraightWall,
} from "./models";
import type { IntendedTopology, TopologyEdge } from "../topology/generator";
import { resolvePerimeterEndpoints, validateEndpoints } from "./endpoints";
import { validatePortalAssignments } from "./portalAssignments";

export { ORTHOGONAL_CONSTRUCTION_ALGORITHM_VERSION } from "../algorithmVersions";

export interface ChamberAssignment {
  nodeId: string;
  config: ChamberConfig;
}

export interface OrthogonalPortalAssignment {
  id: string;
  topologyEdgeId?: string;
  fromRegionId?: string;
  toRegionId?: string;
  type: DoorType;
  dependencies: string[];
}

export interface OrthogonalConstructionOptions {
  chambers?: ChamberAssignment[];
  portals?: OrthogonalPortalAssignment[];
}

export interface ConstructionIssue {
  code:
    | "invalid-grid"
    | "insufficient-cell-size"
    | "invalid-chamber"
    | "invalid-topology"
    | "invalid-portal"
    | "off-construction-increment";
  message: string;
  entityId?: string;
}

export interface OrthogonalConstructionResult {
  geometry: MazeGeometry | null;
  issues: ConstructionIssue[];
  cellWidthMeters: number;
  cellDepthMeters: number;
  passageClearWidthMeters: number;
}

function canonicalEdge(from: string, to: string): string {
  return [from, to].sort().join("|");
}

function edgeSet(edges: TopologyEdge[]): Set<string> {
  return new Set(edges.map((edge) => canonicalEdge(edge.from, edge.to)));
}

function createWall(
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  thicknessMeters: number,
): StraightWall {
  return { id, kind: "straight", start, end, thicknessMeters };
}

function openingCenterWithinSegment(
  center: number,
  start: number,
  end: number,
  clearWidthMeters: number,
  thicknessMeters: number,
): number {
  const halfOpening = (clearWidthMeters + thicknessMeters) / 2;
  if (end - start < 2 * halfOpening) return center;
  return Math.max(start + halfOpening, Math.min(end - halfOpening, center));
}

function addWallWithOpening(
  walls: StraightWall[],
  id: string,
  axis: "horizontal" | "vertical",
  fixed: number,
  start: number,
  end: number,
  openingCenter: number | null,
  clearWidthMeters: number,
  thicknessMeters: number,
): void {
  if (openingCenter === null) {
    walls.push(
      createWall(
        id,
        axis === "horizontal" ? { x: start, y: fixed } : { x: fixed, y: start },
        axis === "horizontal" ? { x: end, y: fixed } : { x: fixed, y: end },
        thicknessMeters,
      ),
    );
    return;
  }

  const grossOpeningWidth = clearWidthMeters + thicknessMeters;
  const adjustedCenter = openingCenterWithinSegment(
    openingCenter,
    start,
    end,
    clearWidthMeters,
    thicknessMeters,
  );
  const openingStart = adjustedCenter - grossOpeningWidth / 2;
  const openingEnd = adjustedCenter + grossOpeningWidth / 2;
  const epsilon = 1e-7;

  if (openingStart > start + epsilon) {
    walls.push(
      createWall(
        `${id}-a`,
        axis === "horizontal" ? { x: start, y: fixed } : { x: fixed, y: start },
        axis === "horizontal"
          ? { x: openingStart, y: fixed }
          : { x: fixed, y: openingStart },
        thicknessMeters,
      ),
    );
  }
  if (openingEnd < end - epsilon) {
    walls.push(
      createWall(
        `${id}-b`,
        axis === "horizontal"
          ? { x: openingEnd, y: fixed }
          : { x: fixed, y: openingEnd },
        axis === "horizontal" ? { x: end, y: fixed } : { x: fixed, y: end },
        thicknessMeters,
      ),
    );
  }
}

function addWallWithOpenings(
  walls: StraightWall[],
  id: string,
  axis: "horizontal" | "vertical",
  fixed: number,
  start: number,
  end: number,
  openingCenters: readonly number[],
  clearWidthMeters: number,
  thicknessMeters: number,
): void {
  const grossOpeningWidth = clearWidthMeters + thicknessMeters;
  let cursor = start;
  const sortedCenters = [...openingCenters].sort((left, right) => left - right);
  for (const [index, center] of sortedCenters.entries()) {
    const adjustedCenter = openingCenterWithinSegment(
      center,
      start,
      end,
      clearWidthMeters,
      thicknessMeters,
    );
    const openingStart = adjustedCenter - grossOpeningWidth / 2;
    const openingEnd = adjustedCenter + grossOpeningWidth / 2;
    if (openingStart > cursor + 1e-7) {
      walls.push(
        createWall(
          `${id}-${index}-a`,
          axis === "horizontal"
            ? { x: cursor, y: fixed }
            : { x: fixed, y: cursor },
          axis === "horizontal"
            ? { x: openingStart, y: fixed }
            : { x: fixed, y: openingStart },
          thicknessMeters,
        ),
      );
    }
    cursor = Math.max(cursor, openingEnd);
  }
  if (end > cursor + 1e-7) {
    walls.push(
      createWall(
        `${id}-end`,
        axis === "horizontal"
          ? { x: cursor, y: fixed }
          : { x: fixed, y: cursor },
        axis === "horizontal" ? { x: end, y: fixed } : { x: fixed, y: end },
        thicknessMeters,
      ),
    );
  }
}

function chamberForAssignment(
  assignment: ChamberAssignment,
  node: IntendedTopology["nodes"][number],
  cellWidth: number,
  cellDepth: number,
  wallThickness: number,
): ChamberRegion | null {
  if (!assignment.config.enabled) return null;
  const sideMeters = Math.sqrt(assignment.config.areaMetersSquared);
  const usableWidth = cellWidth - wallThickness;
  const usableDepth = cellDepth - wallThickness;
  if (
    (assignment.config.minimumAreaMetersSquared !== undefined &&
      assignment.config.areaMetersSquared <
        assignment.config.minimumAreaMetersSquared) ||
    (assignment.config.maximumAreaMetersSquared !== undefined &&
      assignment.config.areaMetersSquared >
        assignment.config.maximumAreaMetersSquared) ||
    sideMeters > usableWidth ||
    sideMeters > usableDepth
  ) {
    return null;
  }

  const centerX = (node.column + 0.5) * cellWidth;
  const centerY = (node.row + 0.5) * cellDepth;
  const half = sideMeters / 2;
  return {
    id: assignment.config.id,
    kind: "rectangle",
    areaMetersSquared: sideMeters * sideMeters,
    points: [
      { x: centerX - half, y: centerY - half },
      { x: centerX + half, y: centerY - half },
      { x: centerX + half, y: centerY + half },
      { x: centerX - half, y: centerY + half },
    ],
  };
}

function isOnConstructionIncrement(
  value: number,
  incrementMeters: number,
): boolean {
  const increments = value / incrementMeters;
  return (
    Number.isFinite(increments) &&
    Math.abs(increments - Math.round(increments)) <=
      1e-7 * Math.max(1, Math.abs(increments))
  );
}

export function constructOrthogonalGeometry(
  topology: IntendedTopology,
  config: MazeConfig,
  options: OrthogonalConstructionOptions = {},
): OrthogonalConstructionResult {
  const issues: ConstructionIssue[] = [];
  const rows =
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
    1;
  const columns =
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  const cellWidthMeters = config.widthMeters / columns;
  const cellDepthMeters = config.depthMeters / rows;
  const passageClearWidthMeters =
    config.uniformCorridorWidthMeters ?? config.minimumPassageWidthMeters;
  const halfThickness = config.wallThicknessMeters / 2;

  if (rows < 1 || columns < 1 || topology.nodes.length !== rows * columns) {
    issues.push({
      code: "invalid-grid",
      message: "Topology must contain a complete rectangular grid of cells.",
    });
  }

  const requiredOpeningSpan =
    passageClearWidthMeters + config.wallThicknessMeters;
  if (
    cellWidthMeters + 1e-7 < requiredOpeningSpan ||
    cellDepthMeters + 1e-7 < requiredOpeningSpan
  ) {
    issues.push({
      code: "insufficient-cell-size",
      message:
        "Cell dimensions cannot provide the requested clear passage width and wall thickness.",
    });
  }

  const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
  if (nodeById.size !== topology.nodes.length) {
    issues.push({
      code: "invalid-topology",
      message: "Topology node identifiers must be unique.",
    });
  }
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (!nodeById.has(`node-${row}-${column}`)) {
        issues.push({
          code: "invalid-topology",
          message: "Topology must contain each cell in its rectangular grid.",
          entityId: `node-${row}-${column}`,
        });
      }
    }
  }
  const edges = edgeSet(topology.edges);
  for (const assignment of options.portals ?? []) {
    if (assignment.fromRegionId && assignment.toRegionId) {
      edges.add(canonicalEdge(assignment.fromRegionId, assignment.toRegionId));
    }
  }
  for (const edge of topology.edges) {
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (
      !from ||
      !to ||
      Math.abs(from.row - to.row) + Math.abs(from.column - to.column) !== 1
    ) {
      issues.push({
        code: "invalid-topology",
        message:
          "Every passage must connect adjacent cells in the orthogonal grid.",
        entityId: edge.id,
      });
    }
  }
  issues.push(...validatePortalAssignments(topology, options.portals ?? []));

  if (issues.length > 0) {
    return {
      geometry: null,
      issues,
      cellWidthMeters,
      cellDepthMeters,
      passageClearWidthMeters,
    };
  }

  const endpointGridNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => `node-${row}-${column}`),
  );
  const endpointPlacement = resolvePerimeterEndpoints(
    {
      gridNodeIds: endpointGridNodeIds,
      nodeCentersById: Object.fromEntries(
        topology.nodes.map((node) => [
          node.id,
          {
            x: (node.column + 0.5) * cellWidthMeters,
            y: (node.row + 0.5) * cellDepthMeters,
          },
        ]),
      ),
      widthMeters: config.widthMeters,
      depthMeters: config.depthMeters,
      corridorWidthMeters: passageClearWidthMeters,
      wallThicknessMeters: config.wallThicknessMeters,
    },
    config,
  );
  if (!endpointPlacement) {
    return {
      geometry: null,
      issues: [
        ...issues,
        {
          code: "invalid-topology",
          message:
            "Distinct feasible perimeter endpoints cannot be resolved for this topology.",
        },
      ],
      cellWidthMeters,
      cellDepthMeters,
      passageClearWidthMeters,
    };
  }

  const portalAssignments = options.portals ?? [];
  const portalIds = new Set<string>();
  const assignedPortalEdges = new Set<string>();
  const portals: DoorPortal[] = [];
  for (const assignment of portalAssignments) {
    const edge = topology.edges.find(
      ({ id }) => id === assignment.topologyEdgeId,
    );
    const fromId = edge?.from ?? assignment.fromRegionId;
    const toId = edge?.to ?? assignment.toRegionId;
    const from = fromId ? nodeById.get(fromId) : undefined;
    const to = toId ? nodeById.get(toId) : undefined;
    if (
      !assignment.id.trim() ||
      portalIds.has(assignment.id) ||
      !from ||
      !to ||
      (edge
        ? !edges.has(canonicalEdge(edge.from, edge.to)) ||
          assignedPortalEdges.has(edge.id)
        : Math.abs(from.row - to.row) + Math.abs(from.column - to.column) !== 1)
    ) {
      issues.push({
        code: "invalid-portal",
        message:
          "A generated portal must have a unique ID and occupy a unique traversable topology passage.",
        entityId: assignment.id,
      });
      continue;
    }
    if (!from || !to) {
      issues.push({
        code: "invalid-portal",
        message:
          "A generated portal passage must connect valid topology nodes.",
        entityId: assignment.id,
      });
      continue;
    }
    const position =
      from.row === to.row
        ? {
            x: Math.max(from.column, to.column) * cellWidthMeters,
            y: openingCenterWithinSegment(
              (from.row + 0.5) * cellDepthMeters,
              from.row === 0 ? halfThickness : from.row * cellDepthMeters,
              from.row + 1 === rows
                ? config.depthMeters - halfThickness
                : (from.row + 1) * cellDepthMeters,
              passageClearWidthMeters,
              config.wallThicknessMeters,
            ),
          }
        : {
            x: openingCenterWithinSegment(
              (from.column + 0.5) * cellWidthMeters,
              from.column === 0 ? halfThickness : from.column * cellWidthMeters,
              from.column + 1 === columns
                ? config.widthMeters - halfThickness
                : (from.column + 1) * cellWidthMeters,
              passageClearWidthMeters,
              config.wallThicknessMeters,
            ),
            y: Math.max(from.row, to.row) * cellDepthMeters,
          };
    portals.push({
      id: assignment.id,
      kind: "portal",
      type: assignment.type,
      position,
      widthMeters: passageClearWidthMeters,
      connectedRegionIds: [fromId!, toId!],
      dependencies: [...assignment.dependencies],
    });
    portalIds.add(assignment.id);
    if (edge) assignedPortalEdges.add(edge.id);
  }

  const walls: StraightWall[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const currentId = `node-${row}-${column}`;
      const centerX = (column + 1) * cellWidthMeters;
      const centerY = (row + 1) * cellDepthMeters;
      if (column + 1 < columns) {
        const rightId = `node-${row}-${column + 1}`;
        const open = edges.has(canonicalEdge(currentId, rightId));
        addWallWithOpening(
          walls,
          `wall-v-${row}-${column}`,
          "vertical",
          centerX,
          row === 0 ? halfThickness : row * cellDepthMeters,
          row + 1 === rows ? config.depthMeters - halfThickness : centerY,
          open ? centerY - cellDepthMeters / 2 : null,
          passageClearWidthMeters,
          config.wallThicknessMeters,
        );
      }
      if (row + 1 < rows) {
        const belowId = `node-${row + 1}-${column}`;
        const open = edges.has(canonicalEdge(currentId, belowId));
        addWallWithOpening(
          walls,
          `wall-h-${row}-${column}`,
          "horizontal",
          centerY,
          column === 0 ? halfThickness : column * cellWidthMeters,
          column + 1 === columns ? config.widthMeters - halfThickness : centerX,
          open ? centerX - cellWidthMeters / 2 : null,
          passageClearWidthMeters,
          config.wallThicknessMeters,
        );
      }
    }
  }

  const perimeterSides: Array<{
    wall: PerimeterWall;
    axis: "horizontal" | "vertical";
    fixed: number;
    start: number;
    end: number;
    coordinate: (point: { x: number; y: number }) => number;
  }> = [
    {
      wall: "west",
      axis: "vertical",
      fixed: halfThickness,
      start: halfThickness,
      end: config.depthMeters - halfThickness,
      coordinate: (point) => point.y,
    },
    {
      wall: "east",
      axis: "vertical",
      fixed: config.widthMeters - halfThickness,
      start: halfThickness,
      end: config.depthMeters - halfThickness,
      coordinate: (point) => point.y,
    },
    {
      wall: "north",
      axis: "horizontal",
      fixed: halfThickness,
      start: halfThickness,
      end: config.widthMeters - halfThickness,
      coordinate: (point) => point.x,
    },
    {
      wall: "south",
      axis: "horizontal",
      fixed: config.depthMeters - halfThickness,
      start: halfThickness,
      end: config.widthMeters - halfThickness,
      coordinate: (point) => point.x,
    },
  ];
  for (const side of perimeterSides) {
    addWallWithOpenings(
      walls,
      `perimeter-${side.wall}`,
      side.axis,
      side.fixed,
      side.start,
      side.end,
      [endpointPlacement.resolved.entrance, endpointPlacement.resolved.exit]
        .filter((endpoint) => endpoint.wall === side.wall)
        .map((endpoint) => side.coordinate(endpoint.position)),
      passageClearWidthMeters,
      config.wallThicknessMeters,
    );
  }

  const chambers: ChamberRegion[] = [];
  for (const assignment of options.chambers ?? []) {
    if (!assignment.config.enabled) continue;
    const node = nodeById.get(assignment.nodeId);
    const chamber = node
      ? chamberForAssignment(
          assignment,
          node,
          cellWidthMeters,
          cellDepthMeters,
          config.wallThicknessMeters,
        )
      : null;
    if (!chamber) {
      issues.push({
        code: "invalid-chamber",
        message:
          "Chamber is disabled, outside its allowed area, or does not fit within its cell.",
        entityId: assignment.config.id,
      });
    } else {
      chambers.push(chamber);
    }
  }

  if (issues.length > 0) {
    return {
      geometry: null,
      issues,
      cellWidthMeters,
      cellDepthMeters,
      passageClearWidthMeters,
    };
  }

  const geometry: MazeGeometry = {
    schemaVersion: "2",
    levelId: "level-1",
    boundsWidthMeters: config.widthMeters,
    boundsDepthMeters: config.depthMeters,
    walls,
    solidRegions: [],
    chambers,
    portals,
    entrance: {
      id: "entrance",
      kind: "entrance",
      position: { ...endpointPlacement.resolved.entrance.position },
      connectedRegionId: endpointPlacement.resolved.entrance.nodeId,
      wall: endpointPlacement.resolved.entrance.wall,
    },
    exit: {
      id: "exit",
      kind: "exit",
      position: { ...endpointPlacement.resolved.exit.position },
      connectedRegionId: endpointPlacement.resolved.exit.nodeId,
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
  };

  const endpointIssues = validateEndpoints(geometry);
  if (endpointIssues.length > 0) {
    return {
      geometry: null,
      issues: endpointIssues.map((issue) => ({
        code: "invalid-topology",
        message: issue.message,
        entityId: issue.field,
      })),
      cellWidthMeters,
      cellDepthMeters,
      passageClearWidthMeters,
    };
  }

  const incrementMeters = config.constructionIncrementMeters;
  if (incrementMeters !== null) {
    const dimensions = [
      config.widthMeters,
      config.depthMeters,
      config.wallThicknessMeters,
      passageClearWidthMeters,
    ];
    const wallMeasurements = geometry.walls.flatMap((wall) => [
      Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2,
      Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2,
      Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2,
      Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2,
      wall.thicknessMeters,
    ]);
    const chamberCoordinates = geometry.chambers.flatMap((chamber) =>
      chamber.points.flatMap((point) => [point.x, point.y]),
    );
    if (
      !Number.isFinite(incrementMeters) ||
      incrementMeters <= 0 ||
      [...dimensions, ...wallMeasurements, ...chamberCoordinates].some(
        (value) => !isOnConstructionIncrement(value, incrementMeters),
      )
    ) {
      return {
        geometry: null,
        issues: [
          {
            code: "off-construction-increment",
            message: `Generated dimensions or placements cannot honor the configured ${incrementMeters} m construction increment without changing clearances or bounds.`,
          },
        ],
        cellWidthMeters,
        cellDepthMeters,
        passageClearWidthMeters,
      };
    }
  }

  return {
    geometry,
    issues: [],
    cellWidthMeters,
    cellDepthMeters,
    passageClearWidthMeters,
  };
}
