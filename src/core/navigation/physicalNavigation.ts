import type { DoorType, Point2D } from "../domain/types";
import type {
  DoorPortal,
  MazeGeometry,
  StraightWall,
  Wall,
} from "../geometry/models";
import {
  arcPathHasPhysicalClearance,
  findUnresolvedWallIntersections,
  pointAtArc,
  pointOnWallCenterline,
  segmentHasPhysicalClearance,
  validateCircularWall,
  wallClearanceAtPoint,
} from "../geometry/curvedGeometry";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import { validateEndpoints } from "../geometry/endpoints";
import { polarGridCellAtPoint } from "../geometry/polarGrid";
import type { IntendedTopology } from "../topology/generator";

const EPSILON = GEOMETRY_EPSILON_METERS;
const MAX_CHAMBER_INTERSECTION_CHECKS = 100_000;
const MAX_BARRIER_WITNESS_CHECKS = 10_000_000;
export { PHYSICAL_NAVIGATION_ALGORITHM_VERSION } from "../algorithmVersions";
const validatedNavigationBrand: unique symbol = Symbol("validated-navigation");
const validatedNavigationArtifacts = new WeakSet<object>();
const navigationExterior = new WeakMap<PhysicalNavigation, Rectangle[]>();

export interface NavigationRegion {
  id: string;
  cellCount: number;
}

export interface PortalValidation {
  portalId: string;
  valid: boolean;
  regionId: string | null;
  message: string | null;
}

export interface NavigationIssue {
  code:
    | "invalid-geometry"
    | "invalid-wall"
    | "invalid-portal"
    | "invalid-endpoint"
    | "resource-limit";
  message: string;
  entityId?: string;
}

export interface PhysicalNavigation {
  regions: NavigationRegion[];
  connections: PhysicalNavigationConnection[];
  nodeMappings: TopologyNodeMapping[];
  boundaryEvidence: TopologyBoundaryEvidence[];
  entranceRegionId: string | null;
  exitRegionId: string | null;
  entranceTopologyRegionId: string | null;
  exitTopologyRegionId: string | null;
  portalValidations: PortalValidation[];
  issues: NavigationIssue[];
  decompositionCellCount: number;
}

export interface OrthogonalPhysicalPassageWitness {
  geometry?: "orthogonal";
  axis: "horizontal" | "vertical";
  coordinate: number;
  start: number;
  end: number;
  position: Point2D;
}

export interface StraightInterfaceSpan {
  kind: "segment";
  start: Point2D;
  end: Point2D;
}

export interface CircularInterfaceSpan {
  kind: "arc";
  center: Point2D;
  radiusMeters: number;
  startAngleRadians: number;
  endAngleRadians: number;
}

export interface CurvedPhysicalPassageWitness {
  geometry: "curved";
  interfaceKind: "radial" | "circular" | "transition";
  span: StraightInterfaceSpan | CircularInterfaceSpan;
  position: Point2D;
  normal: Point2D;
  tangent: Point2D;
  clearWidthMeters: number;
  sourceWallIds: string[];
}

export type PhysicalPassageWitness =
  OrthogonalPhysicalPassageWitness | CurvedPhysicalPassageWitness;

export type ValidatedOrthogonalPassageWitness = Readonly<
  Omit<OrthogonalPhysicalPassageWitness, "position">
> & { readonly position: Readonly<Point2D> };

export type ValidatedPassageWitness =
  | ValidatedOrthogonalPassageWitness
  | (Readonly<
      Omit<
        CurvedPhysicalPassageWitness,
        "position" | "normal" | "tangent" | "span" | "sourceWallIds"
      >
    > & {
      readonly position: Readonly<Point2D>;
      readonly normal: Readonly<Point2D>;
      readonly tangent: Readonly<Point2D>;
      readonly span:
        | (Readonly<Omit<StraightInterfaceSpan, "start" | "end">> & {
            readonly start: Readonly<Point2D>;
            readonly end: Readonly<Point2D>;
          })
        | (Readonly<Omit<CircularInterfaceSpan, "center">> & {
            readonly center: Readonly<Point2D>;
          });
      readonly sourceWallIds: readonly string[];
    });

export function isOrthogonalPassageWitness(
  witness: PhysicalPassageWitness | ValidatedPassageWitness,
): witness is
  OrthogonalPhysicalPassageWitness | ValidatedOrthogonalPassageWitness {
  return !("geometry" in witness) || witness.geometry !== "curved";
}

export function passageWitnessKey(
  witness: PhysicalPassageWitness | ValidatedPassageWitness,
): string {
  if ("geometry" in witness && witness.geometry === "curved") {
    const span =
      witness.span.kind === "segment"
        ? [
            "segment",
            witness.span.start.x,
            witness.span.start.y,
            witness.span.end.x,
            witness.span.end.y,
          ]
        : [
            "arc",
            witness.span.center.x,
            witness.span.center.y,
            witness.span.radiusMeters,
            witness.span.startAngleRadians,
            witness.span.endAngleRadians,
          ];
    return JSON.stringify([
      "curved",
      witness.interfaceKind,
      span,
      witness.position.x,
      witness.position.y,
      witness.normal.x,
      witness.normal.y,
      witness.tangent.x,
      witness.tangent.y,
      witness.clearWidthMeters,
      [...witness.sourceWallIds].sort(),
    ]);
  }
  return JSON.stringify([
    "orthogonal",
    witness.axis,
    witness.coordinate,
    witness.start,
    witness.end,
    witness.position.x,
    witness.position.y,
  ]);
}

export type ValidatedTopologyNodeMapping = Readonly<
  Omit<TopologyNodeMapping, "anchor">
> & { readonly anchor: Readonly<Point2D> };

export interface PhysicalNavigationConnection {
  id: string;
  fromRegionId: string;
  toRegionId: string;
  witness: PhysicalPassageWitness;
  portalId?: string;
}

export interface TopologyNodeMapping {
  nodeId: string;
  anchor: Point2D;
  physicalComponentId: string | null;
}

export interface TopologyBoundaryEvidence {
  edgeId: string;
  from: string;
  to: string;
  expectedTraversable: boolean;
  physicallyTraversable: boolean;
  passageWitnesses: PhysicalPassageWitness[];
  barrierWitness: PhysicalPassageWitness | null;
}

export interface ValidatedTopologyBoundaryEvidence extends Readonly<
  Omit<TopologyBoundaryEvidence, "passageWitnesses" | "barrierWitness">
> {
  readonly passageWitnesses: readonly ValidatedPassageWitness[];
  readonly barrierWitness: ValidatedPassageWitness | null;
}

export interface ConnectivityMismatch {
  edgeId: string;
  from: string;
  to: string;
  expectedTraversable: boolean;
  physicallyTraversable: boolean;
  message: string;
}

export interface PhysicalCandidateValidation {
  status: "valid" | "invalid" | "incomplete";
  eligibleForVerification: boolean;
  navigation: PhysicalNavigation;
  validatedNavigation: ValidatedNavigationArtifact | null;
  nodeMappings: TopologyNodeMapping[];
  boundaryEvidence: TopologyBoundaryEvidence[];
  connectivityMismatches: ConnectivityMismatch[];
}

export interface ValidatedNavigationArtifact {
  readonly [validatedNavigationBrand]: true;
  readonly candidateId: string;
  readonly minimumPassageWidthMeters: number;
  readonly regions: readonly string[];
  readonly connections: readonly {
    id: string;
    fromRegionId: string;
    toRegionId: string;
    witness: ValidatedPassageWitness;
    portalId?: string;
  }[];
  readonly portals: readonly {
    readonly id: string;
    readonly kind: "portal";
    readonly type: DoorType;
    readonly position: Readonly<Point2D>;
    readonly widthMeters: number;
    readonly connectedRegionIds: readonly [string, string];
    readonly dependencies: readonly string[];
  }[];
  readonly entranceRegionId: string;
  readonly exitRegionId: string;
  readonly nodeMappings: readonly ValidatedTopologyNodeMapping[];
  readonly boundaryEvidence: readonly ValidatedTopologyBoundaryEvidence[];
  readonly routeMetricStatus: "complete" | "incomplete";
  readonly routeLocations: readonly {
    readonly id: string;
    readonly regionId: string;
    readonly position: Readonly<Point2D>;
    readonly kind: "entrance" | "exit" | "passage-side" | "topology-node";
    readonly connectionId?: string;
  }[];
  readonly routeTravel: readonly {
    readonly fromLocationId: string;
    readonly toLocationId: string;
    readonly distanceMeters: number;
    readonly waypoints: readonly Readonly<Point2D>[];
  }[];
  readonly routePassages: readonly {
    readonly connectionId: string;
    readonly fromLocationId: string;
    readonly toLocationId: string;
    readonly distanceMeters: number;
    readonly encounterOffsetMeters: number;
    readonly portalId?: string;
  }[];
}

interface Rectangle {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface GridCell {
  xIndex: number;
  yIndex: number;
  center: Point2D;
  regionId: string | null;
  visited: boolean;
}

function wallFootprint(wall: StraightWall): Rectangle {
  const half = wall.thicknessMeters / 2;
  return {
    minX: Math.min(wall.start.x, wall.end.x) - half,
    minY: Math.min(wall.start.y, wall.end.y) - half,
    maxX: Math.max(wall.start.x, wall.end.x) + half,
    maxY: Math.max(wall.start.y, wall.end.y) + half,
  };
}

function inflated(rectangle: Rectangle, amount: number): Rectangle {
  return {
    minX: rectangle.minX - amount,
    minY: rectangle.minY - amount,
    maxX: rectangle.maxX + amount,
    maxY: rectangle.maxY + amount,
  };
}

function uniqueSorted(values: number[]): number[] {
  const sorted = values.sort((a, b) => a - b);
  return sorted.filter(
    (value, index) => index === 0 || value - sorted[index - 1] > EPSILON,
  );
}

function contains(rectangle: Rectangle, point: Point2D): boolean {
  return (
    point.x > rectangle.minX &&
    point.x < rectangle.maxX &&
    point.y > rectangle.minY &&
    point.y < rectangle.maxY
  );
}

function validateExteriorEnclosure(
  geometry: MazeGeometry,
  mappings: readonly TopologyNodeMapping[],
  wallFootprints: readonly Rectangle[],
  minimumPassageWidthMeters: number,
  maximumCells: number,
): {
  issues: NavigationIssue[];
  exterior: Rectangle[];
  endpointProbes: Point2D[];
} {
  const radius = Math.max(0, minimumPassageWidthMeters / 2 - EPSILON);
  const obstacles = [...wallFootprints];
  const seals: Rectangle[] = [];
  const endpointTunnels: Rectangle[] = [];
  const endpointProbes: Point2D[] = [];
  const exteriorProbes: Point2D[] = [];
  let unsupportedEndpoint = false;
  if (wallFootprints.length === 0) {
    return {
      issues: [
        {
          code: "invalid-geometry",
          message: "A maze has no physical perimeter walls.",
          entityId: "perimeter",
        },
      ],
      exterior: [],
      endpointProbes: [],
    };
  }
  for (const endpoint of [geometry.entrance, geometry.exit]) {
    const mapping = mappings.find(
      (item) => item.nodeId === endpoint.connectedRegionId,
    );
    if (!mapping) {
      unsupportedEndpoint = true;
      continue;
    }
    const { x, y } = endpoint.position;
    const boundarySides = [
      { match: Math.abs(x) <= EPSILON, axis: "x" as const, sign: 1 },
      {
        match: Math.abs(x - geometry.boundsWidthMeters) <= EPSILON,
        axis: "x" as const,
        sign: -1,
      },
      { match: Math.abs(y) <= EPSILON, axis: "y" as const, sign: 1 },
      {
        match: Math.abs(y - geometry.boundsDepthMeters) <= EPSILON,
        axis: "y" as const,
        sign: -1,
      },
    ].filter((side) => side.match);
    if (boundarySides.length > 1) {
      unsupportedEndpoint = true;
      continue;
    }
    const sides = boundarySides.length
      ? boundarySides
      : [
          { axis: "x" as const, sign: Math.sign(mapping.anchor.x - x) },
          { axis: "y" as const, sign: Math.sign(mapping.anchor.y - y) },
        ].filter((side) => side.sign !== 0);
    const thickness = geometry.walls.reduce(
      (maximum, wall) => Math.max(maximum, wall.thicknessMeters),
      0,
    );
    const candidates = sides.flatMap((side) => {
      const normal = side.axis === "x" ? x : y;
      const along = side.axis === "x" ? y : x;
      const anchorNormal =
        side.axis === "x" ? mapping.anchor.x : mapping.anchor.y;
      const distance = (anchorNormal - normal) * side.sign;
      const depth = boundarySides.length
        ? Math.min(thickness, distance - radius)
        : 0;
      if (
        !Number.isFinite(distance) ||
        distance <= radius + EPSILON ||
        (boundarySides.length > 0 && depth <= EPSILON)
      )
        return [];
      const cut = normal + side.sign * depth;
      const crosses = (wall: Rectangle) =>
        side.axis === "x"
          ? wall.minX <= cut + EPSILON && wall.maxX >= cut - EPSILON
          : wall.minY <= cut + EPSILON && wall.maxY >= cut - EPSILON;
      let low = Number.NEGATIVE_INFINITY;
      let high = Number.POSITIVE_INFINITY;
      let blocked = false;
      for (const wall of wallFootprints) {
        if (!crosses(wall)) continue;
        const start = side.axis === "x" ? wall.minY : wall.minX;
        const end = side.axis === "x" ? wall.maxY : wall.maxX;
        if (end <= along - radius) low = Math.max(low, end);
        if (start >= along + radius) high = Math.min(high, start);
        if (start < along + radius && end > along - radius) blocked = true;
      }
      return Number.isFinite(low) && Number.isFinite(high) && !blocked
        ? [{ side, normal, cut, low, high }]
        : [];
    });
    if (candidates.length !== 1) {
      unsupportedEndpoint = true;
      continue;
    }
    const { side, normal, cut, low, high } = candidates[0];
    seals.push(
      side.axis === "x"
        ? {
            minX: cut - 2 * EPSILON,
            maxX: cut + 2 * EPSILON,
            minY: low - 2 * EPSILON,
            maxY: high + 2 * EPSILON,
          }
        : {
            minX: low - 2 * EPSILON,
            maxX: high + 2 * EPSILON,
            minY: cut - 2 * EPSILON,
            maxY: cut + 2 * EPSILON,
          },
    );
    endpointTunnels.push(
      side.axis === "x"
        ? {
            minX: Math.min(normal, cut),
            maxX: Math.max(normal, cut),
            minY: low,
            maxY: high,
          }
        : {
            minX: low,
            maxX: high,
            minY: Math.min(normal, cut),
            maxY: Math.max(normal, cut),
          },
    );
    endpointProbes.push(
      boundarySides.length
        ? { x, y }
        : side.axis === "x"
          ? { x: x + side.sign * 4 * EPSILON, y }
          : { x, y: y + side.sign * 4 * EPSILON },
    );
    exteriorProbes.push(
      side.axis === "x"
        ? { x: cut - side.sign * 4 * EPSILON, y }
        : { x, y: cut - side.sign * 4 * EPSILON },
    );
  }
  if (unsupportedEndpoint || seals.length !== 2) {
    return {
      issues: [
        {
          code: "resource-limit",
          message:
            "Exterior enclosure cannot be proven for the specified endpoint openings.",
          entityId: "perimeter",
        },
      ],
      exterior: [],
      endpointProbes: [],
    };
  }
  const margin = Math.max(1, minimumPassageWidthMeters);
  const allObstacles = [...obstacles, ...seals];
  const xs = uniqueSorted([
    -margin,
    geometry.boundsWidthMeters + margin,
    ...allObstacles.flatMap((item) => [item.minX, item.maxX]),
    ...endpointTunnels.flatMap((item) => [item.minX, item.maxX]),
    0,
    geometry.boundsWidthMeters,
  ]);
  const ys = uniqueSorted([
    -margin,
    geometry.boundsDepthMeters + margin,
    ...allObstacles.flatMap((item) => [item.minY, item.maxY]),
    ...endpointTunnels.flatMap((item) => [item.minY, item.maxY]),
    0,
    geometry.boundsDepthMeters,
  ]);
  const columns = xs.length - 1;
  const rows = ys.length - 1;
  const count = columns * rows;
  if (
    count > maximumCells ||
    columns * allObstacles.length > MAX_BARRIER_WITNESS_CHECKS
  ) {
    return {
      issues: [
        {
          code: "resource-limit",
          message:
            "Exterior enclosure reconstruction exceeds its technical work limit.",
        },
      ],
      exterior: [],
      endpointProbes: [],
    };
  }
  const obstaclesByColumn = Array.from({ length: columns }, (_, column) => {
    const centerX = (xs[column] + xs[column + 1]) / 2;
    return allObstacles.filter(
      (obstacle) => centerX > obstacle.minX && centerX < obstacle.maxX,
    );
  });
  const exterior = new Uint8Array(count);
  const queue: number[] = [];
  let obstacleChecks = 0;
  let obstacleWorkExceeded = false;
  const isFree = (index: number) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const point = {
      x: (xs[column] + xs[column + 1]) / 2,
      y: (ys[row] + ys[row + 1]) / 2,
    };
    for (const obstacle of obstaclesByColumn[column]) {
      obstacleChecks += 1;
      if (obstacleChecks > MAX_BARRIER_WITNESS_CHECKS) {
        obstacleWorkExceeded = true;
        return false;
      }
      if (point.y > obstacle.minY && point.y < obstacle.maxY) return false;
    }
    return true;
  };
  const enqueue = (index: number) => {
    if (!exterior[index] && isFree(index)) {
      exterior[index] = 1;
      queue.push(index);
    }
  };
  for (let column = 0; column < columns; column += 1) {
    enqueue(column);
    enqueue((rows - 1) * columns + column);
  }
  for (let row = 0; row < rows; row += 1) {
    enqueue(row * columns);
    enqueue(row * columns + columns - 1);
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const index = queue[cursor];
    const column = index % columns;
    const row = Math.floor(index / columns);
    if (column > 0) enqueue(index - 1);
    if (column + 1 < columns) enqueue(index + 1);
    if (row > 0) enqueue(index - columns);
    if (row + 1 < rows) enqueue(index + columns);
  }
  if (obstacleWorkExceeded) {
    return {
      issues: [
        {
          code: "resource-limit",
          message:
            "Exterior enclosure reconstruction exceeds its technical work limit.",
        },
      ],
      exterior: [],
      endpointProbes: [],
    };
  }
  if (
    mappings.some(({ anchor }) => {
      const column = coordinateIndex(xs, anchor.x);
      const row = coordinateIndex(ys, anchor.y);
      return column >= 0 && row >= 0 && exterior[row * columns + column] !== 0;
    })
  ) {
    return {
      issues: [
        {
          code: "invalid-geometry",
          message:
            "A topology anchor is reachable from the exterior away from the intentional openings.",
          entityId: "perimeter",
        },
      ],
      exterior: [],
      endpointProbes: [],
    };
  }
  if (
    exteriorProbes.some((point) => {
      const column = coordinateIndex(xs, point.x);
      const row = coordinateIndex(ys, point.y);
      return column < 0 || row < 0 || exterior[row * columns + column] === 0;
    })
  ) {
    return {
      issues: [
        {
          code: "invalid-geometry",
          message: "An endpoint does not open onto the exterior.",
          entityId: "perimeter",
        },
      ],
      exterior: [],
      endpointProbes: [],
    };
  }
  const excluded: Rectangle[] = [];
  for (let row = 0; row < rows; row += 1) {
    let start = -1;
    for (let column = 0; column <= columns; column += 1) {
      const point =
        column < columns
          ? {
              x: (xs[column] + xs[column + 1]) / 2,
              y: (ys[row] + ys[row + 1]) / 2,
            }
          : null;
      const omit =
        point !== null &&
        exterior[row * columns + column] !== 0 &&
        point.x > 0 &&
        point.x < geometry.boundsWidthMeters &&
        point.y > 0 &&
        point.y < geometry.boundsDepthMeters &&
        !endpointTunnels.some((tunnel) => contains(tunnel, point));
      if (omit && start < 0) start = column;
      if (!omit && start >= 0) {
        excluded.push({
          minX: xs[start],
          maxX: xs[column],
          minY: ys[row],
          maxY: ys[row + 1],
        });
        start = -1;
      }
    }
  }
  return { issues: [], exterior: excluded, endpointProbes };
}

function coordinateIndex(values: number[], value: number): number {
  if (
    values.length < 2 ||
    !Number.isFinite(value) ||
    value < values[0] ||
    value > values[values.length - 1]
  ) {
    return -1;
  }
  if (value >= values[values.length - 1] - EPSILON) return values.length - 2;
  for (let index = 0; index < values.length - 1; index += 1) {
    if (value >= values[index] && value < values[index + 1]) {
      return index;
    }
  }
  return -1;
}

function componentAt(
  point: Point2D,
  xCoordinates: number[],
  yCoordinates: number[],
  cells: GridCell[][],
): string | null {
  const xIndex = coordinateIndex(xCoordinates, point.x);
  const yIndex = coordinateIndex(yCoordinates, point.y);
  if (xIndex < 0 || yIndex < 0) return null;
  return cells[yIndex]?.[xIndex]?.regionId ?? null;
}

function passageJoinsMappedComponents(
  witness: PhysicalPassageWitness,
  fromComponentId: string | null,
  toComponentId: string | null,
  xCoordinates: number[],
  yCoordinates: number[],
  cells: GridCell[][],
  offset: number,
): boolean {
  if (
    !fromComponentId ||
    !toComponentId ||
    !isOrthogonalPassageWitness(witness)
  ) {
    return false;
  }
  const before =
    witness.axis === "vertical"
      ? { x: witness.coordinate - offset, y: witness.position.y }
      : { x: witness.position.x, y: witness.coordinate - offset };
  const after =
    witness.axis === "vertical"
      ? { x: witness.coordinate + offset, y: witness.position.y }
      : { x: witness.position.x, y: witness.coordinate + offset };
  return (
    componentAt(before, xCoordinates, yCoordinates, cells) ===
      fromComponentId &&
    componentAt(after, xCoordinates, yCoordinates, cells) === toComponentId
  );
}

function passageSidePositions(
  witness: PhysicalPassageWitness | ValidatedPassageWitness,
  offset: number,
  polarCenter?: Point2D,
): [Point2D, Point2D] {
  if ("geometry" in witness && witness.geometry === "curved") {
    if (witness.span.kind === "segment" && polarCenter) {
      const radius = Math.hypot(
        witness.position.x - polarCenter.x,
        witness.position.y - polarCenter.y,
      );
      const angle = Math.atan2(
        witness.position.y - polarCenter.y,
        witness.position.x - polarCenter.x,
      );
      const angleOffset = offset / radius;
      return [
        {
          x: polarCenter.x + radius * Math.cos(angle - angleOffset),
          y: polarCenter.y + radius * Math.sin(angle - angleOffset),
        },
        {
          x: polarCenter.x + radius * Math.cos(angle + angleOffset),
          y: polarCenter.y + radius * Math.sin(angle + angleOffset),
        },
      ];
    }
    return [
      {
        x: witness.position.x - witness.normal.x * offset,
        y: witness.position.y - witness.normal.y * offset,
      },
      {
        x: witness.position.x + witness.normal.x * offset,
        y: witness.position.y + witness.normal.y * offset,
      },
    ];
  }
  return witness.axis === "vertical"
    ? [
        { x: witness.coordinate - offset, y: witness.position.y },
        { x: witness.coordinate + offset, y: witness.position.y },
      ]
    : [
        { x: witness.position.x, y: witness.coordinate - offset },
        { x: witness.position.x, y: witness.coordinate + offset },
      ];
}

function topologyGridAxes(topology: IntendedTopology, geometry: MazeGeometry) {
  const gridNodeIds =
    topology.gridNodeIds ?? geometry.gridAllocation?.gridNodeIds;
  const rows =
    gridNodeIds?.length ??
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
      1;
  const columns =
    gridNodeIds?.reduce((maximum, row) => Math.max(maximum, row.length), 0) ??
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  if (rows < 1 || columns < 1) return null;
  const axes = geometry.polarGrid
    ? {
        columnCenters: Array.from(
          { length: columns },
          (_, index) => ((index + 0.5) * geometry.boundsWidthMeters) / columns,
        ),
        rowCenters: Array.from(
          { length: rows },
          (_, index) => ((index + 0.5) * geometry.boundsDepthMeters) / rows,
        ),
        columnBoundaries: Array.from(
          { length: columns + 1 },
          (_, index) => (index * geometry.boundsWidthMeters) / columns,
        ),
        rowBoundaries: Array.from(
          { length: rows + 1 },
          (_, index) => (index * geometry.boundsDepthMeters) / rows,
        ),
      }
    : (geometry.gridAllocation ?? {
        columnCenters: Array.from(
          { length: columns },
          (_, index) => ((index + 0.5) * geometry.boundsWidthMeters) / columns,
        ),
        rowCenters: Array.from(
          { length: rows },
          (_, index) => ((index + 0.5) * geometry.boundsDepthMeters) / rows,
        ),
        columnBoundaries: Array.from(
          { length: columns + 1 },
          (_, index) => (index * geometry.boundsWidthMeters) / columns,
        ),
        rowBoundaries: Array.from(
          { length: rows + 1 },
          (_, index) => (index * geometry.boundsDepthMeters) / rows,
        ),
      });
  const validAxis = (
    centers: number[],
    boundaries: number[],
    count: number,
    size: number,
  ) =>
    centers.length === count &&
    boundaries.length === count + 1 &&
    Math.abs(boundaries[0]) <= EPSILON &&
    Math.abs(boundaries[count] - size) <= EPSILON &&
    centers.every(
      (center, index) =>
        Number.isFinite(center) &&
        Number.isFinite(boundaries[index]) &&
        Number.isFinite(boundaries[index + 1]) &&
        boundaries[index + 1] > boundaries[index] &&
        center > boundaries[index] &&
        center < boundaries[index + 1],
    );
  return validAxis(
    axes.columnCenters,
    axes.columnBoundaries,
    columns,
    geometry.boundsWidthMeters,
  ) &&
    validAxis(
      axes.rowCenters,
      axes.rowBoundaries,
      rows,
      geometry.boundsDepthMeters,
    )
    ? axes
    : null;
}

function topologyNodeAtPoint(
  point: Point2D,
  topology: IntendedTopology,
  geometry: MazeGeometry,
): string | null {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    point.x < 0 ||
    point.y < 0 ||
    point.x > geometry.boundsWidthMeters ||
    point.y > geometry.boundsDepthMeters
  ) {
    return null;
  }
  const polar = geometry.polarGrid;
  if (polar) {
    const gridNodeIds = polar.gridNodeIds;
    const cell = polarGridCellAtPoint(point, polar);
    if (!cell) return null;
    if (
      topology.gridNodeIds &&
      (topology.gridNodeIds.length !== gridNodeIds.length ||
        topology.gridNodeIds.some(
          (row, index) =>
            row.length !== gridNodeIds[index]?.length ||
            row.some((id, column) => id !== gridNodeIds[index]?.[column]),
        ))
    ) {
      return null;
    }
    const nodeId = gridNodeIds[cell.row]?.[cell.column];
    return nodeId && topology.nodes.some((node) => node.id === nodeId)
      ? nodeId
      : null;
  }
  const rows =
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
    1;
  const columns =
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  if (
    rows < 1 ||
    columns < 1 ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    point.x < 0 ||
    point.y < 0 ||
    point.x > geometry.boundsWidthMeters ||
    point.y > geometry.boundsDepthMeters
  ) {
    return null;
  }
  const axes = topologyGridAxes(topology, geometry);
  if (!axes) return null;
  const column = coordinateIndex(axes.columnBoundaries, point.x);
  const row = coordinateIndex(axes.rowBoundaries, point.y);
  const gridNodeIds =
    topology.gridNodeIds ?? geometry.gridAllocation?.gridNodeIds;
  const nodeId = gridNodeIds
    ? gridNodeIds[row]?.[column]
    : `node-${row}-${column}`;
  if (!nodeId) return null;
  return topology.nodes.some((node) => node.id === nodeId) ? nodeId : null;
}

function topologyNodeCenter(
  node: IntendedTopology["nodes"][number],
  geometry: MazeGeometry,
  axes: NonNullable<ReturnType<typeof topologyGridAxes>>,
): Point2D {
  return (
    geometry.gridAllocation?.nodeCentersById?.[node.id] ?? {
      x:
        geometry.polarGrid?.nodeCentersById[node.id]?.x ??
        axes.columnCenters[node.column],
      y:
        geometry.polarGrid?.nodeCentersById[node.id]?.y ??
        axes.rowCenters[node.row],
    }
  );
}

function validateChamberBoundaries(
  topology: IntendedTopology,
  geometry: MazeGeometry,
  wallFootprints: readonly Rectangle[],
  minimumPassageWidthMeters: number,
): NavigationIssue[] {
  const issues: NavigationIssue[] = [];
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));
  const width =
    geometry.gridAllocation?.corridorWidthRangeMeters?.[0] ??
    geometry.gridAllocation?.corridorWidthMeters ??
    Math.min(
      geometry.gridAllocation?.horizontalCorridorWidthMeters ??
        minimumPassageWidthMeters,
      geometry.gridAllocation?.verticalCorridorWidthMeters ??
        minimumPassageWidthMeters,
    );
  if (!Number.isFinite(width) || width < minimumPassageWidthMeters - EPSILON) {
    return [
      {
        code: "invalid-geometry",
        message: "Allocated corridor width is invalid.",
      },
    ];
  }
  let work = 0;
  for (const chamber of geometry.chambers) {
    if (chamber.kind !== "rectangle" || chamber.points.length !== 4) continue;
    const minX = Math.min(...chamber.points.map((point) => point.x));
    const maxX = Math.max(...chamber.points.map((point) => point.x));
    const minY = Math.min(...chamber.points.map((point) => point.y));
    const maxY = Math.max(...chamber.points.map((point) => point.y));
    const chamberWidth = maxX - minX;
    const chamberDepth = maxY - minY;
    const chamberArea = chamberWidth * chamberDepth;
    const areaTolerance = EPSILON * Math.max(1, chamber.areaMetersSquared);
    if (
      Math.abs(chamberArea - chamber.areaMetersSquared) > areaTolerance ||
      Math.max(chamberWidth, chamberDepth) >
        2 * Math.min(chamberWidth, chamberDepth) + EPSILON
    ) {
      issues.push({
        code: "invalid-geometry",
        message:
          "Chamber area and aspect ratio must preserve the configured usable footprint and 2:1 maximum.",
        entityId: chamber.id,
      });
    }
    const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const nodeId = topologyNodeAtPoint(center, topology, geometry);
    const node = nodeId ? nodes.get(nodeId) : undefined;
    if (!node) {
      issues.push({
        code: "invalid-geometry",
        message: "Chamber has no allocated topology location.",
        entityId: chamber.id,
      });
      continue;
    }
    if (
      geometry.entrance.connectedRegionId === node.id ||
      geometry.exit.connectedRegionId === node.id
    ) {
      issues.push({
        code: "invalid-endpoint",
        message:
          "Entrance and exit must connect to ordinary corridor nodes, not chambers.",
        entityId: chamber.id,
      });
    }
    const sides = [
      {
        axis: "vertical" as const,
        coordinate: minX,
        start: minY,
        end: maxY,
        direction: "west",
      },
      {
        axis: "vertical" as const,
        coordinate: maxX,
        start: minY,
        end: maxY,
        direction: "east",
      },
      {
        axis: "horizontal" as const,
        coordinate: minY,
        start: minX,
        end: maxX,
        direction: "north",
      },
      {
        axis: "horizontal" as const,
        coordinate: maxY,
        start: minX,
        end: maxX,
        direction: "south",
      },
    ];
    for (const side of sides) {
      const sideWidth =
        side.axis === "vertical"
          ? (geometry.gridAllocation?.horizontalCorridorWidthMeters ??
            geometry.gridAllocation?.corridorWidthMeters ??
            width)
          : (geometry.gridAllocation?.verticalCorridorWidthMeters ??
            geometry.gridAllocation?.corridorWidthMeters ??
            width);
      const intervals: Array<[number, number]> = [];
      for (const wall of wallFootprints) {
        work += 1;
        if (work > MAX_CHAMBER_INTERSECTION_CHECKS) {
          return [
            ...issues,
            {
              code: "resource-limit",
              message:
                "Chamber boundary validation exceeds its technical work limit.",
            },
          ];
        }
        const aligned =
          side.direction === "west"
            ? Math.abs(wall.maxX - side.coordinate) <= EPSILON
            : side.direction === "east"
              ? Math.abs(wall.minX - side.coordinate) <= EPSILON
              : side.direction === "north"
                ? Math.abs(wall.maxY - side.coordinate) <= EPSILON
                : Math.abs(wall.minY - side.coordinate) <= EPSILON;
        if (aligned) {
          intervals.push(
            side.axis === "vertical"
              ? [Math.max(side.start, wall.minY), Math.min(side.end, wall.maxY)]
              : [
                  Math.max(side.start, wall.minX),
                  Math.min(side.end, wall.maxX),
                ],
          );
        }
      }
      const gridNodeIds =
        topology.gridNodeIds ?? geometry.gridAllocation?.gridNodeIds;
      const passageIntervals = topology.edges.flatMap(
        (edge): Array<[number, number]> => {
          if (edge.from !== node.id && edge.to !== node.id) return [];
          if (edge.interface && gridNodeIds) {
            const { first, second } = edge.interface;
            const firstId = gridNodeIds[first.row]?.[first.column];
            const secondId = gridNodeIds[second.row]?.[second.column];
            if (firstId !== node.id && secondId !== node.id) return [];
            const roomCell = firstId === node.id ? first : second;
            const otherCell = firstId === node.id ? second : first;
            const direction =
              roomCell.row === otherCell.row
                ? roomCell.column < otherCell.column
                  ? "east"
                  : "west"
                : roomCell.row < otherCell.row
                  ? "south"
                  : "north";
            if (direction !== side.direction) return [];
            const along =
              side.axis === "vertical"
                ? geometry.gridAllocation?.rowCenters[roomCell.row]
                : geometry.gridAllocation?.columnCenters[roomCell.column];
            return along === undefined
              ? []
              : [[along - sideWidth / 2, along + sideWidth / 2]];
          }
          const otherId = edge.from === node.id ? edge.to : edge.from;
          const other = nodes.get(otherId);
          if (!other) return [];
          const matches =
            side.direction === "west"
              ? other.row === node.row && other.column === node.column - 1
              : side.direction === "east"
                ? other.row === node.row && other.column === node.column + 1
                : side.direction === "north"
                  ? other.column === node.column && other.row === node.row - 1
                  : other.column === node.column && other.row === node.row + 1;
          if (!matches) return [];
          const along = side.axis === "vertical" ? center.y : center.x;
          return [[along - sideWidth / 2, along + sideWidth / 2]];
        },
      );
      const endpointOnSide = [geometry.entrance, geometry.exit].some(
        (endpoint) =>
          endpoint.connectedRegionId === node.id &&
          (side.direction === "west"
            ? endpoint.position.x <= minX + EPSILON
            : side.direction === "east"
              ? endpoint.position.x >= maxX - EPSILON
              : side.direction === "north"
                ? endpoint.position.y <= minY + EPSILON
                : endpoint.position.y >= maxY - EPSILON),
      );
      intervals.push(...passageIntervals);
      if (endpointOnSide) {
        const along = side.axis === "vertical" ? center.y : center.x;
        intervals.push([along - sideWidth / 2, along + sideWidth / 2]);
      }
      intervals.sort((left, right) => left[0] - right[0]);
      let covered = side.start;
      for (const [start, end] of intervals) {
        if (end <= covered + EPSILON) continue;
        if (start > covered + EPSILON) break;
        covered = Math.max(covered, end);
      }
      if (covered < side.end - EPSILON) {
        issues.push({
          code: "invalid-geometry",
          message: `Chamber ${side.direction} boundary has an unintended opening or missing wall.`,
          entityId: chamber.id,
        });
      }
    }
  }
  return issues;
}

function portalValidation(
  portal: DoorPortal,
  minimumPassageWidthMeters: number,
  boundsWidthMeters: number,
  boundsDepthMeters: number,
  regionIds: ReadonlySet<string>,
  xCoordinates: number[],
  yCoordinates: number[],
  cells: GridCell[][],
): PortalValidation {
  const connectedRegionIds = portal.connectedRegionIds;
  if (
    !Number.isFinite(portal.position.x) ||
    !Number.isFinite(portal.position.y) ||
    portal.position.x < 0 ||
    portal.position.y < 0 ||
    portal.position.x > boundsWidthMeters ||
    portal.position.y > boundsDepthMeters
  ) {
    return {
      portalId: portal.id,
      valid: false,
      regionId: null,
      message: "Portal position lies outside the configured design area.",
    };
  }
  if (
    !Number.isFinite(portal.widthMeters) ||
    portal.widthMeters <= 0 ||
    !Array.isArray(connectedRegionIds) ||
    connectedRegionIds.length !== 2 ||
    connectedRegionIds[0] === connectedRegionIds[1] ||
    connectedRegionIds.some((id) => !regionIds.has(id))
  ) {
    return {
      portalId: portal.id,
      valid: false,
      regionId: null,
      message:
        "Portal must have finite clearance and reference two distinct physical regions.",
    };
  }
  const regionId = componentAt(
    portal.position,
    xCoordinates,
    yCoordinates,
    cells,
  );
  if (portal.widthMeters + EPSILON < minimumPassageWidthMeters) {
    return {
      portalId: portal.id,
      valid: false,
      regionId,
      message: `Portal clearance must be at least ${minimumPassageWidthMeters} meters.`,
    };
  }
  if (!regionId) {
    return {
      portalId: portal.id,
      valid: false,
      regionId: null,
      message: "Portal position is not in physically traversable space.",
    };
  }
  return { portalId: portal.id, valid: true, regionId, message: null };
}

function canonicalEdge(from: string, to: string): string {
  return [from, to].sort().join("|");
}

function topologyStructureIssue(topology: IntendedTopology): string | null {
  const gridNodeIds = topology.gridNodeIds;
  const rows =
    gridNodeIds?.length ??
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
      1;
  const columns =
    gridNodeIds?.[0]?.length ??
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  const nodeIds = new Set(topology.nodes.map((node) => node.id));
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    nodeIds.size !== topology.nodes.length ||
    (!gridNodeIds && topology.nodes.length !== rows * columns) ||
    (gridNodeIds &&
      (gridNodeIds.length !== rows ||
        (!topology.wrapColumns &&
          gridNodeIds.some((row) => row.length !== columns)) ||
        gridNodeIds.flat().some((id) => id !== null && !nodeIds.has(id)) ||
        new Set(gridNodeIds.flat().filter((id): id is string => id !== null))
          .size !== nodeIds.size))
  ) {
    return "Intended topology must contain a complete physical-cell map with unique node identifiers.";
  }
  if (!gridNodeIds) {
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        if (!nodeIds.has(`node-${row}-${column}`)) {
          return "Intended topology must contain each canonical grid node.";
        }
      }
    }
  }
  const cellIds =
    gridNodeIds ??
    Array.from({ length: rows }, (_, row) =>
      Array.from({ length: columns }, (_, column) => `node-${row}-${column}`),
    );
  const firstCellById = new Map<string, { row: number; column: number }>();
  for (let row = 0; row < rows; row += 1) {
    const rowLength = cellIds[row]?.length ?? 0;
    for (let column = 0; column < rowLength; column += 1) {
      const id = cellIds[row]?.[column];
      if (id && !firstCellById.has(id)) firstCellById.set(id, { row, column });
    }
  }
  if (
    topology.nodes.some((node) => {
      const first = firstCellById.get(node.id);
      const mappedCells = cellIds.flatMap((row, rowIndex) =>
        row.flatMap((id, columnIndex) =>
          id === node.id ? [{ row: rowIndex, column: columnIndex }] : [],
        ),
      );
      const footprint = node.footprintCells;
      const footprintMatches =
        !footprint ||
        (footprint.length === mappedCells.length &&
          footprint.every(
            (cell, index) =>
              cell.row === mappedCells[index]?.row &&
              cell.column === mappedCells[index]?.column,
          ));
      return (
        !first ||
        node.row !== first.row ||
        node.column !== first.column ||
        !footprintMatches
      );
    })
  ) {
    return "Intended topology nodes must identify the first physical cell in each reserved footprint.";
  }
  const seenEdges = new Set<string>();
  for (const edge of topology.edges) {
    const from = topology.nodes.find((node) => node.id === edge.from);
    const to = topology.nodes.find((node) => node.id === edge.to);
    const key = canonicalEdge(edge.from, edge.to);
    if (!from || !to || seenEdges.has(key)) {
      return "Intended topology connections must be unique and join allocated nodes.";
    }
    if (edge.interface) {
      const { first, second } = edge.interface;
      const isInGrid = (cell: { row: number; column: number }) =>
        cell.row >= 0 &&
        cell.row < rows &&
        cell.column >= 0 &&
        cell.column < (cellIds?.[cell.row]?.length ?? 0);
      const adjacent =
        topology.wrapColumns === true && first.row !== second.row
          ? Math.abs(first.row - second.row) === 1
          : edge.interface.wrapColumns === true
            ? topology.wrapColumns === true &&
              first.row === second.row &&
              (cellIds?.[first.row]?.length ?? 0) > 1 &&
              ((first.column === 0 &&
                second.column === (cellIds?.[second.row]?.length ?? 0) - 1) ||
                (second.column === 0 &&
                  first.column === (cellIds?.[first.row]?.length ?? 0) - 1))
            : Math.abs(first.row - second.row) +
                Math.abs(first.column - second.column) ===
              1;
      if (
        !isInGrid(first) ||
        !isInGrid(second) ||
        !adjacent ||
        cellIds[first.row]?.[first.column] ===
          cellIds[second.row]?.[second.column] ||
        ![
          cellIds[first.row]?.[first.column],
          cellIds[second.row]?.[second.column],
        ].includes(edge.from) ||
        ![
          cellIds[first.row]?.[first.column],
          cellIds[second.row]?.[second.column],
        ].includes(edge.to)
      ) {
        return "Intended topology passage interfaces must join the edge endpoints in adjacent allocated cells.";
      }
    } else if (
      Math.abs(from.row - to.row) + Math.abs(from.column - to.column) !==
      1
    ) {
      return "A contracted topology passage must identify its physical cell interface.";
    }
    seenEdges.add(key);
  }
  return null;
}

function physicalObstacles(
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
  includeWallEnvelopes = true,
): Rectangle[] {
  const clearanceRadius = Math.max(0, minimumPassageWidthMeters / 2 - EPSILON);
  const wallObstacles = includeWallEnvelopes
    ? geometry.walls.flatMap((wall) => {
        if (
          wall.kind !== "straight" ||
          !Number.isFinite(wall.start.x) ||
          !Number.isFinite(wall.start.y) ||
          !Number.isFinite(wall.end.x) ||
          !Number.isFinite(wall.end.y) ||
          !Number.isFinite(wall.thicknessMeters) ||
          wall.thicknessMeters <= 0
        ) {
          return [];
        }
        return [inflated(wallFootprint(wall), clearanceRadius)];
      })
    : [];
  const solidObstacles = geometry.solidRegions.flatMap((region) => {
    const { minX, maxX, minY, maxY } = region.bounds;
    if (
      region.kind !== "rectangle" ||
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minY) ||
      !Number.isFinite(maxY) ||
      maxX - minX <= EPSILON ||
      maxY - minY <= EPSILON
    )
      return [];
    return [inflated(region.bounds, clearanceRadius)];
  });
  return [...wallObstacles, ...solidObstacles];
}

function boundaryWitnesses(
  axis: "horizontal" | "vertical",
  coordinate: number,
  start: number,
  end: number,
  obstacles: Rectangle[],
): {
  passages: PhysicalPassageWitness[];
  barrier: PhysicalPassageWitness | null;
} {
  const blockedIntervals = obstacles
    .filter((obstacle) =>
      axis === "vertical"
        ? obstacle.minX <= coordinate + EPSILON &&
          obstacle.maxX >= coordinate - EPSILON
        : obstacle.minY <= coordinate + EPSILON &&
          obstacle.maxY >= coordinate - EPSILON,
    )
    .map((obstacle) =>
      axis === "vertical"
        ? ([
            Math.max(start, obstacle.minY),
            Math.min(end, obstacle.maxY),
          ] as const)
        : ([
            Math.max(start, obstacle.minX),
            Math.min(end, obstacle.maxX),
          ] as const),
    )
    .filter(
      ([intervalStart, intervalEnd]) => intervalEnd > intervalStart + EPSILON,
    )
    .sort((left, right) => left[0] - right[0]);

  const merged: Array<[number, number]> = [];
  for (const [intervalStart, intervalEnd] of blockedIntervals) {
    const previous = merged[merged.length - 1];
    if (!previous || intervalStart > previous[1] + EPSILON) {
      merged.push([intervalStart, intervalEnd]);
    } else {
      previous[1] = Math.max(previous[1], intervalEnd);
    }
  }

  const passages: PhysicalPassageWitness[] = [];
  const addPassage = (intervalStart: number, intervalEnd: number) => {
    if (intervalEnd - intervalStart <= EPSILON) return;
    const along = (intervalStart + intervalEnd) / 2;
    passages.push({
      axis,
      coordinate,
      start: intervalStart,
      end: intervalEnd,
      position:
        axis === "vertical"
          ? { x: coordinate, y: along }
          : { x: along, y: coordinate },
    });
  };

  let cursor = start;
  for (const [intervalStart, intervalEnd] of merged) {
    addPassage(cursor, intervalStart);
    cursor = Math.max(cursor, intervalEnd);
  }
  addPassage(cursor, end);

  const fullyBlocked =
    merged.length > 0 &&
    merged[0][0] <= start + EPSILON &&
    merged[merged.length - 1][1] >= end - EPSILON &&
    merged.every(
      (interval, index) =>
        index === 0 || interval[0] <= merged[index - 1][1] + EPSILON,
    );
  const barrier =
    passages.length === 0 && fullyBlocked
      ? {
          axis,
          coordinate,
          start,
          end,
          position:
            axis === "vertical"
              ? { x: coordinate, y: (start + end) / 2 }
              : { x: (start + end) / 2, y: coordinate },
        }
      : null;
  return { passages, barrier };
}

function buildTopologyBoundaryEvidence(
  topology: IntendedTopology,
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
): TopologyBoundaryEvidence[] {
  if (topologyStructureIssue(topology)) return [];
  const gridNodeIds =
    topology.gridNodeIds ??
    geometry.gridAllocation?.gridNodeIds ??
    Array.from(
      {
        length:
          topology.nodes.reduce(
            (maximum, node) => Math.max(maximum, node.row),
            -1,
          ) + 1,
      },
      (_, row) =>
        Array.from(
          {
            length:
              topology.nodes.reduce(
                (maximum, node) => Math.max(maximum, node.column),
                -1,
              ) + 1,
          },
          (_, column) => `node-${row}-${column}`,
        ),
    );
  const rows = gridNodeIds.length;
  const columns = gridNodeIds[0]?.length ?? 0;
  if (rows < 1 || columns < 1) return [];
  const obstacles = physicalObstacles(geometry, minimumPassageWidthMeters);
  const axes = topologyGridAxes(topology, geometry);
  if (!axes) return [];
  const chamberBoundsByNodeId = new Map<string, Rectangle>();
  for (const chamber of geometry.chambers) {
    if (chamber.kind !== "rectangle" || chamber.points.length !== 4) continue;
    const center = {
      x:
        chamber.points.reduce((sum, point) => sum + point.x, 0) /
        chamber.points.length,
      y:
        chamber.points.reduce((sum, point) => sum + point.y, 0) /
        chamber.points.length,
    };
    const nodeId = topologyNodeAtPoint(center, topology, geometry);
    if (!nodeId) continue;
    chamberBoundsByNodeId.set(nodeId, {
      minX: Math.min(...chamber.points.map((point) => point.x)),
      maxX: Math.max(...chamber.points.map((point) => point.x)),
      minY: Math.min(...chamber.points.map((point) => point.y)),
      maxY: Math.max(...chamber.points.map((point) => point.y)),
    });
  }
  const evidence: TopologyBoundaryEvidence[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const from = gridNodeIds[row]?.[column];
      if (!from) continue;
      const neighbors = [
        {
          row: row,
          column: column + 1,
          axis: "vertical" as const,
          coordinate: axes.columnBoundaries[column + 1],
          start: axes.rowBoundaries[row],
          end: axes.rowBoundaries[row + 1],
        },
        {
          row: row + 1,
          column: column,
          axis: "horizontal" as const,
          coordinate: axes.rowBoundaries[row + 1],
          start: axes.columnBoundaries[column],
          end: axes.columnBoundaries[column + 1],
        },
      ];
      for (const neighbor of neighbors) {
        if (neighbor.row >= rows || neighbor.column >= columns) continue;
        const to = gridNodeIds[neighbor.row]?.[neighbor.column];
        if (!to || to === from) continue;
        const edge = topology.edges.find(
          (candidate) =>
            canonicalEdge(candidate.from, candidate.to) ===
              canonicalEdge(from, to) &&
            (!candidate.interface ||
              (candidate.interface.first.row === row &&
                candidate.interface.first.column === column &&
                candidate.interface.second.row === neighbor.row &&
                candidate.interface.second.column === neighbor.column) ||
              (candidate.interface.second.row === row &&
                candidate.interface.second.column === column &&
                candidate.interface.first.row === neighbor.row &&
                candidate.interface.first.column === neighbor.column)),
        );
        const chamberBounds =
          chamberBoundsByNodeId.get(from) ?? chamberBoundsByNodeId.get(to);
        const boundaryCoordinate = chamberBounds
          ? neighbor.axis === "vertical"
            ? chamberBoundsByNodeId.has(from)
              ? chamberBounds.maxX
              : chamberBounds.minX
            : chamberBoundsByNodeId.has(from)
              ? chamberBounds.maxY
              : chamberBounds.minY
          : neighbor.coordinate;
        const boundary = boundaryWitnesses(
          neighbor.axis,
          boundaryCoordinate,
          neighbor.start,
          neighbor.end,
          obstacles,
        );
        evidence.push({
          edgeId:
            edge?.id ??
            `boundary-${row}-${column}-${neighbor.row}-${neighbor.column}`,
          from,
          to,
          expectedTraversable: Boolean(edge),
          physicallyTraversable: boundary.passages.length > 0,
          passageWitnesses: boundary.passages,
          barrierWitness: boundary.barrier,
        });
      }
    }
  }
  return evidence;
}

function mismatchesFromEvidence(
  boundaryEvidence: TopologyBoundaryEvidence[],
): ConnectivityMismatch[] {
  return boundaryEvidence
    .filter(
      (boundary) =>
        boundary.expectedTraversable !== boundary.physicallyTraversable,
    )
    .map((boundary) => ({
      edgeId: boundary.edgeId,
      from: boundary.from,
      to: boundary.to,
      expectedTraversable: boundary.expectedTraversable,
      physicallyTraversable: boundary.physicallyTraversable,
      message: boundary.expectedTraversable
        ? "Intended connection is physically blocked or too narrow."
        : "Physical geometry contains an unintended shortcut.",
    }));
}

function portalOpeningHasClearWidth(
  portal: DoorPortal,
  geometry: MazeGeometry,
  axis: OrthogonalPhysicalPassageWitness["axis"],
  coordinate: number,
): boolean {
  const openingStart =
    axis === "vertical"
      ? portal.position.y - portal.widthMeters / 2
      : portal.position.x - portal.widthMeters / 2;
  const openingEnd =
    axis === "vertical"
      ? portal.position.y + portal.widthMeters / 2
      : portal.position.x + portal.widthMeters / 2;
  return geometry.walls.every((wall) => {
    let footprint: Rectangle;
    if (wall.kind === "straight") {
      footprint = wallFootprint(wall);
    } else {
      const radius = wall.radiusMeters + wall.thicknessMeters / 2;
      footprint = {
        minX: wall.center.x - radius,
        minY: wall.center.y - radius,
        maxX: wall.center.x + radius,
        maxY: wall.center.y + radius,
      };
    }
    const crossesOpening =
      axis === "vertical"
        ? footprint.minX < coordinate + EPSILON &&
          footprint.maxX > coordinate - EPSILON
        : footprint.minY < coordinate + EPSILON &&
          footprint.maxY > coordinate - EPSILON;
    if (!crossesOpening) return true;
    const wallStart = axis === "vertical" ? footprint.minY : footprint.minX;
    const wallEnd = axis === "vertical" ? footprint.maxY : footprint.maxX;
    return (
      Math.min(openingEnd, wallEnd) - Math.max(openingStart, wallStart) <=
      EPSILON
    );
  });
}

function curvedSpanStation(
  span: CurvedPhysicalPassageWitness["span"],
  point: Point2D,
): { stationMeters: number; spanLengthMeters: number } | null {
  const spanWall =
    span.kind === "segment"
      ? {
          id: "passage-span-query",
          kind: "straight" as const,
          start: span.start,
          end: span.end,
          thicknessMeters: 0,
        }
      : {
          id: "passage-span-query",
          kind: "circular" as const,
          center: span.center,
          radiusMeters: span.radiusMeters,
          startAngleRadians: span.startAngleRadians,
          endAngleRadians: span.endAngleRadians,
          thicknessMeters: 0,
        };
  if (!pointOnWallCenterline(spanWall, point)) return null;
  if (span.kind === "segment") {
    const dx = span.end.x - span.start.x;
    const dy = span.end.y - span.start.y;
    const length = Math.hypot(dx, dy);
    if (length <= EPSILON) return null;
    return {
      stationMeters:
        ((point.x - span.start.x) * dx + (point.y - span.start.y) * dy) /
        length,
      spanLengthMeters: length,
    };
  }
  const sweep = span.endAngleRadians - span.startAngleRadians;
  const angle = Math.atan2(point.y - span.center.y, point.x - span.center.x);
  const turn = 2 * Math.PI;
  const travel =
    sweep > 0
      ? (((angle - span.startAngleRadians) % turn) + turn) % turn
      : (((span.startAngleRadians - angle) % turn) + turn) % turn;
  return {
    stationMeters: span.radiusMeters * travel,
    spanLengthMeters: span.radiusMeters * Math.abs(sweep),
  };
}

function portalFitsWitness(
  portal: DoorPortal,
  witness: PhysicalPassageWitness,
  geometry: MazeGeometry,
): boolean {
  if (isOrthogonalPassageWitness(witness)) {
    const along =
      witness.axis === "vertical" ? portal.position.y : portal.position.x;
    if (along < witness.start - EPSILON || along > witness.end + EPSILON)
      return false;
    const onBoundary =
      witness.axis === "vertical"
        ? Math.abs(portal.position.x - witness.coordinate) <= EPSILON
        : Math.abs(portal.position.y - witness.coordinate) <= EPSILON;
    return (
      onBoundary &&
      portalOpeningHasClearWidth(
        portal,
        geometry,
        witness.axis,
        witness.coordinate,
      )
    );
  }
  if (
    portal.widthMeters > witness.clearWidthMeters + EPSILON ||
    !curvedSpanStation(witness.span, portal.position)
  ) {
    return false;
  }
  const delta = {
    x: portal.position.x - witness.position.x,
    y: portal.position.y - witness.position.y,
  };
  if (
    Math.abs(delta.x * witness.normal.x + delta.y * witness.normal.y) > EPSILON
  ) {
    return false;
  }
  const station = curvedSpanStation(witness.span, portal.position);
  return Boolean(
    station &&
    station.stationMeters + portal.widthMeters / 2 <=
      station.spanLengthMeters + EPSILON &&
    station.stationMeters - portal.widthMeters / 2 >= -EPSILON,
  );
}

function curvedWitnessIssue(
  witness: PhysicalPassageWitness,
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
): string | null {
  if (!("geometry" in witness) || witness.geometry !== "curved") return null;
  const spanPoints =
    witness.span.kind === "segment"
      ? [witness.span.start, witness.span.end]
      : [
          witness.span.center,
          {
            x:
              witness.span.center.x +
              witness.span.radiusMeters *
                Math.cos(witness.span.startAngleRadians),
            y:
              witness.span.center.y +
              witness.span.radiusMeters *
                Math.sin(witness.span.startAngleRadians),
          },
          {
            x:
              witness.span.center.x +
              witness.span.radiusMeters *
                Math.cos(witness.span.endAngleRadians),
            y:
              witness.span.center.y +
              witness.span.radiusMeters *
                Math.sin(witness.span.endAngleRadians),
          },
        ];
  const points = [witness.position, ...spanPoints];
  const values = [
    witness.position.x,
    witness.position.y,
    witness.normal.x,
    witness.normal.y,
    witness.tangent.x,
    witness.tangent.y,
    witness.clearWidthMeters,
    ...points.flatMap(({ x, y }) => [x, y]),
  ];
  if (
    !values.every(Number.isFinite) ||
    points.some(
      (point) =>
        point.x < -EPSILON ||
        point.y < -EPSILON ||
        point.x > geometry.boundsWidthMeters + EPSILON ||
        point.y > geometry.boundsDepthMeters + EPSILON,
    ) ||
    (witness.interfaceKind !== "transition" && !geometry.polarGrid) ||
    (witness.interfaceKind === "transition" &&
      (!geometry.polarGrid || !geometry.gridAllocation)) ||
    (witness.interfaceKind === "radial" && witness.span.kind !== "segment") ||
    (witness.interfaceKind === "circular" && witness.span.kind !== "arc") ||
    witness.clearWidthMeters + EPSILON < minimumPassageWidthMeters
  ) {
    return "Curved passage witness contains non-finite geometry or insufficient measured clearance.";
  }
  const normalLength = Math.hypot(witness.normal.x, witness.normal.y);
  const tangentLength = Math.hypot(witness.tangent.x, witness.tangent.y);
  if (
    Math.abs(normalLength - 1) > 1e-8 ||
    Math.abs(tangentLength - 1) > 1e-8 ||
    Math.abs(
      witness.normal.x * witness.tangent.x +
        witness.normal.y * witness.tangent.y,
    ) > 1e-8
  ) {
    return "Curved passage witness orientation must use orthonormal normal and tangent vectors.";
  }
  const spanWall =
    witness.span.kind === "segment"
      ? {
          id: "passage-span-validation",
          kind: "straight" as const,
          start: witness.span.start,
          end: witness.span.end,
          thicknessMeters: 0,
        }
      : {
          id: "passage-span-validation",
          kind: "circular" as const,
          center: witness.span.center,
          radiusMeters: witness.span.radiusMeters,
          startAngleRadians: witness.span.startAngleRadians,
          endAngleRadians: witness.span.endAngleRadians,
          thicknessMeters: 0,
        };
  if (
    (witness.span.kind === "segment" &&
      Math.hypot(
        witness.span.end.x - witness.span.start.x,
        witness.span.end.y - witness.span.start.y,
      ) <= EPSILON) ||
    (witness.span.kind === "arc" &&
      (!Number.isFinite(witness.span.radiusMeters) ||
        witness.span.radiusMeters <= 0 ||
        !Number.isFinite(witness.span.startAngleRadians) ||
        !Number.isFinite(witness.span.endAngleRadians) ||
        witness.span.endAngleRadians === witness.span.startAngleRadians ||
        Math.abs(
          witness.span.endAngleRadians - witness.span.startAngleRadians,
        ) >
          2 * Math.PI)) ||
    !pointOnWallCenterline(spanWall, witness.position)
  ) {
    return "Curved passage witness does not lie on a valid physical interface span.";
  }
  const sourceWallIds = witness.sourceWallIds;
  if (
    sourceWallIds.length === 0 ||
    new Set(sourceWallIds).size !== sourceWallIds.length ||
    sourceWallIds.some(
      (id, index) =>
        !geometry.walls.some((wall) => wall.id === id) ||
        (index > 0 && sourceWallIds[index - 1]! >= id),
    )
  ) {
    return "Curved passage witness source surfaces must be unique, sorted physical wall IDs.";
  }
  return null;
}

function measureCurvedInterfaceClearWidth(
  span: CurvedPhysicalPassageWitness["span"],
  position: Point2D,
  walls: readonly Wall[],
): number {
  const spanLength =
    span.kind === "segment"
      ? Math.hypot(span.end.x - span.start.x, span.end.y - span.start.y)
      : Math.min(
          span.radiusMeters *
            Math.abs(span.endAngleRadians - span.startAngleRadians),
          2 *
            span.radiusMeters *
            Math.sin(
              Math.min(
                Math.PI,
                Math.abs(span.endAngleRadians - span.startAngleRadians),
              ) / 2,
            ),
        );
  const endCapAllowance =
    span.kind === "arc"
      ? Math.max(0, ...walls.map((wall) => wall.thicknessMeters))
      : 0;
  const endpointBoundedWidth = Math.max(0, spanLength - endCapAllowance);
  const nearestWallSurface = Math.min(
    Number.POSITIVE_INFINITY,
    ...walls.map((wall) => wallClearanceAtPoint(position, wall)),
  );
  return Math.min(endpointBoundedWidth, nearestWallSurface * 2);
}

function topologyPortalValidation(
  portal: DoorPortal,
  minimumPassageWidthMeters: number,
  boundsWidthMeters: number,
  boundsDepthMeters: number,
  geometry: MazeGeometry,
  topology: IntendedTopology,
  boundaryEvidence: TopologyBoundaryEvidence[],
  xCoordinates: number[],
  yCoordinates: number[],
  cells: GridCell[][],
): PortalValidation {
  const [firstRegionId, secondRegionId] = portal.connectedRegionIds;
  const regionId = componentAt(
    portal.position,
    xCoordinates,
    yCoordinates,
    cells,
  );
  if (
    !Number.isFinite(portal.position.x) ||
    !Number.isFinite(portal.position.y) ||
    portal.position.x < 0 ||
    portal.position.y < 0 ||
    portal.position.x > boundsWidthMeters ||
    portal.position.y > boundsDepthMeters ||
    !Number.isFinite(portal.widthMeters) ||
    portal.widthMeters + EPSILON < minimumPassageWidthMeters ||
    !firstRegionId ||
    !secondRegionId ||
    firstRegionId === secondRegionId ||
    !topology.nodes.some((node) => node.id === firstRegionId) ||
    !topology.nodes.some((node) => node.id === secondRegionId)
  ) {
    return {
      portalId: portal.id,
      valid: false,
      regionId,
      message:
        "Portal must have valid bounds, clearance, and two distinct intended regions.",
    };
  }

  const matchingBoundary = boundaryEvidence.find(
    (boundary) =>
      canonicalEdge(boundary.from, boundary.to) ===
      canonicalEdge(firstRegionId, secondRegionId),
  );
  const passage = matchingBoundary?.passageWitnesses.find((witness) => {
    return portalFitsWitness(portal, witness, geometry);
  });
  if (!regionId || !passage) {
    return {
      portalId: portal.id,
      valid: false,
      regionId,
      message:
        "Portal opening does not physically join its declared adjacent regions.",
    };
  }
  return { portalId: portal.id, valid: true, regionId, message: null };
}

export function compareIntendedTopologyToPhysicalGeometry(
  topology: IntendedTopology,
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
): ConnectivityMismatch[] {
  const topologyIssue = topologyStructureIssue(topology);
  if (topologyIssue) {
    return [
      {
        edgeId: "topology-grid",
        from: "",
        to: "",
        expectedTraversable: false,
        physicallyTraversable: false,
        message: topologyIssue,
      },
    ];
  }
  return mismatchesFromEvidence(
    buildTopologyBoundaryEvidence(
      topology,
      geometry,
      minimumPassageWidthMeters,
    ),
  );
}

function reconstructPolarNavigation(
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
  maximumDecompositionCells: number,
  suppliedTopology?: IntendedTopology,
): PhysicalNavigation {
  const issues: NavigationIssue[] = [];
  const layout = geometry.polarGrid;
  if (!layout) {
    return {
      regions: [],
      connections: [],
      nodeMappings: [],
      boundaryEvidence: [],
      entranceRegionId: null,
      exitRegionId: null,
      entranceTopologyRegionId: null,
      exitTopologyRegionId: null,
      portalValidations: [],
      issues: [
        {
          code: "invalid-geometry",
          message:
            "Curved reconstruction requires an authoritative polar grid.",
        },
      ],
      decompositionCellCount: 0,
    };
  }
  const topology = suppliedTopology;
  const cellIds = topology?.gridNodeIds ?? layout.gridNodeIds;
  const rows = cellIds.length;
  const columns = cellIds.reduce(
    (maximum, row) => Math.max(maximum, row.length),
    0,
  );
  const nodeIds = new Set(
    cellIds.flatMap((row) =>
      row.filter((nodeId): nodeId is string => !!nodeId),
    ),
  );
  const radial = layout.radialBoundariesMeters;
  const angular = layout.angularBoundariesRadians;
  if (
    rows < 2 ||
    columns < 3 ||
    radial.length !== rows + 1 ||
    topologyStructureIssue(
      topology ?? {
        mode: "maze",
        seed: "polar-physical-reconstruction",
        nodes: [...nodeIds].map((id) => {
          const row = cellIds.findIndex((line) => line.includes(id));
          const column = cellIds[row]?.indexOf(id) ?? -1;
          return {
            id,
            row,
            column,
            kind: "corridor",
            region: "branching",
            footprintCells: cellIds.flatMap((line, rowIndex) =>
              line.flatMap((candidate, columnIndex) =>
                candidate === id
                  ? [{ row: rowIndex, column: columnIndex }]
                  : [],
              ),
            ),
          };
        }),
        edges: [],
        gridNodeIds: cellIds,
        wrapColumns: true,
      },
    ) !== null ||
    !radial.every(Number.isFinite) ||
    radial.some(
      (radius, index) =>
        radius < 0 || (index > 0 && radius <= (radial[index - 1] ?? radius)),
    ) ||
    !angular.every(Number.isFinite) ||
    angular.some(
      (angle, index) => index > 0 && angle <= (angular[index - 1] ?? angle),
    ) ||
    Math.abs((angular[columns] ?? 0) - (angular[0] ?? 0) - 2 * Math.PI) >
      1e-8 ||
    ![layout.center.x, layout.center.y].every(Number.isFinite) ||
    nodeIds.size === 0
  ) {
    return {
      regions: [],
      connections: [],
      nodeMappings: [],
      boundaryEvidence: [],
      entranceRegionId: null,
      exitRegionId: null,
      entranceTopologyRegionId: null,
      exitTopologyRegionId: null,
      portalValidations: [],
      issues: [
        {
          code: "invalid-geometry",
          message:
            "Polar grid boundaries and topology do not form a valid physical partition.",
        },
      ],
      decompositionCellCount: 0,
    };
  }
  if (nodeIds.size > maximumDecompositionCells) {
    return {
      regions: [],
      connections: [],
      nodeMappings: [],
      boundaryEvidence: [],
      entranceRegionId: null,
      exitRegionId: null,
      entranceTopologyRegionId: null,
      exitTopologyRegionId: null,
      portalValidations: [],
      issues: [
        {
          code: "resource-limit",
          message: "Polar physical reconstruction exceeded its region limit.",
        },
      ],
      decompositionCellCount: nodeIds.size,
    };
  }
  if (
    !geometry.polarGrid?.ringAngularBoundariesRadians &&
    (geometry.chambers.length > 0 || geometry.solidRegions.length > 0)
  ) {
    issues.push({
      code: "invalid-geometry",
      message:
        "Curved reconstruction requires chamber and solid-region surfaces to be represented by validated physical walls.",
    });
  }
  if (
    !geometry.polarGrid?.ringAngularBoundariesRadians &&
    geometry.portals.length > 0
  ) {
    issues.push({
      code: "invalid-portal",
      message:
        "Curved portal interfaces require geometry-specific reconstruction.",
    });
  }
  const pairChecks = (geometry.walls.length * (geometry.walls.length - 1)) / 2;
  if (pairChecks > MAX_BARRIER_WITNESS_CHECKS) {
    issues.push({
      code: "resource-limit",
      message: "Curved wall-intersection validation exceeded its work limit.",
    });
  } else {
    for (const overlap of findUnresolvedWallIntersections(geometry.walls)) {
      issues.push({
        code: "invalid-wall",
        message: `Walls ${overlap.firstWallId} and ${overlap.secondWallId} have unresolved physical overlap.`,
        entityId: overlap.secondWallId,
      });
    }
  }
  for (const wall of geometry.walls) {
    if (wall.kind === "circular") {
      const wallIssues = validateCircularWall(wall, null, {
        widthMeters: geometry.boundsWidthMeters,
        depthMeters: geometry.boundsDepthMeters,
      });
      for (const message of wallIssues) {
        issues.push({
          code: "invalid-wall",
          message,
          entityId: wall.id,
        });
      }
    } else {
      const bounds = {
        minX: Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2,
        minY: Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2,
        maxX: Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2,
        maxY: Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2,
      };
      if (
        ![
          wall.start.x,
          wall.start.y,
          wall.end.x,
          wall.end.y,
          wall.thicknessMeters,
        ].every(Number.isFinite) ||
        wall.thicknessMeters <= 0 ||
        Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) <=
          EPSILON ||
        bounds.minX < -EPSILON ||
        bounds.minY < -EPSILON ||
        bounds.maxX > geometry.boundsWidthMeters + EPSILON ||
        bounds.maxY > geometry.boundsDepthMeters + EPSILON
      ) {
        issues.push({
          code: "invalid-wall",
          message:
            "Straight wall must have positive finite thickness and remain inside the design bounds.",
          entityId: wall.id,
        });
      }
    }
  }
  if (topology && !topology.wrapColumns) {
    issues.push({
      code: "invalid-geometry",
      message: "Polar topology must include angular seam adjacency.",
    });
  }
  const nodeById = new Map(
    (
      topology?.nodes ??
      [...nodeIds].map((id) => {
        const row = cellIds.findIndex((line) => line.includes(id));
        const column = cellIds[row]?.indexOf(id) ?? -1;
        return {
          id,
          row,
          column,
          kind: "corridor" as const,
          region: "branching" as const,
          footprintCells: cellIds.flatMap((line, rowIndex) =>
            line.flatMap((candidate, columnIndex) =>
              candidate === id ? [{ row: rowIndex, column: columnIndex }] : [],
            ),
          ),
        };
      })
    ).map((node) => [node.id, node]),
  );
  const nodeCenters = new Map<string, Point2D>();
  const nodeMappings: TopologyNodeMapping[] = [];
  for (const nodeId of nodeIds) {
    const anchor = layout.nodeCentersById[nodeId];
    if (!anchor) {
      issues.push({
        code: "invalid-geometry",
        message: `Polar node ${nodeId} has no physical center.`,
        entityId: nodeId,
      });
      continue;
    }
    nodeCenters.set(nodeId, anchor);
    const clear = geometry.walls.every(
      (wall) =>
        wallClearanceAtPoint(anchor, wall) >=
        minimumPassageWidthMeters / 2 - EPSILON,
    );
    if (!clear) {
      issues.push({
        code: "invalid-geometry",
        message: `Polar node ${nodeId} does not have minimum physical clearance at its independently checked anchor.`,
        entityId: nodeId,
      });
    }
    nodeMappings.push({
      nodeId,
      anchor: { ...anchor },
      physicalComponentId: clear ? nodeId : null,
    });
  }
  const expectedPairs = new Set(
    (topology?.edges ?? []).map((edge) => canonicalEdge(edge.from, edge.to)),
  );
  const boundaryEvidence: TopologyBoundaryEvidence[] = [];
  const connections: PhysicalNavigationConnection[] = [];
  const nodeClear = new Map(
    nodeMappings.map((mapping) => [
      mapping.nodeId,
      mapping.physicalComponentId !== null,
    ]),
  );
  const maximumWallThickness = Math.max(
    0,
    ...geometry.walls.map((wall) => wall.thicknessMeters),
  );
  const appendBoundary = (
    edgeId: string,
    from: string,
    to: string,
    position: Point2D,
    normal: Point2D,
    tangent: Point2D,
    span: CurvedPhysicalPassageWitness["span"],
  ) => {
    const expectedTraversable = expectedPairs.has(canonicalEdge(from, to));
    const offset = maximumWallThickness / 2 + EPSILON * 4;
    const fromAnchor = nodeCenters.get(from);
    const toAnchor = nodeCenters.get(to);
    const fromSide = {
      x: position.x - normal.x * offset,
      y: position.y - normal.y * offset,
    };
    const toSide = {
      x: position.x + normal.x * offset,
      y: position.y + normal.y * offset,
    };
    const anchorReachesSide = (anchor: Point2D | undefined, side: Point2D) => {
      if (!anchor) return false;
      return segmentHasPhysicalClearance(
        anchor,
        side,
        geometry.walls,
        minimumPassageWidthMeters / 2,
      );
    };
    const pathChecks: [boolean, boolean, boolean] = [
      anchorReachesSide(fromAnchor, fromSide),
      segmentHasPhysicalClearance(
        fromSide,
        toSide,
        geometry.walls,
        minimumPassageWidthMeters / 2,
      ),
      anchorReachesSide(toAnchor, toSide),
    ];
    const [fromPathClear, crossingPathClear, toPathClear] = pathChecks;
    const measuredClearWidth = measureCurvedInterfaceClearWidth(
      span,
      position,
      geometry.walls,
    );
    const physicallyTraversable =
      measuredClearWidth + EPSILON >= minimumPassageWidthMeters &&
      Boolean(
        fromAnchor &&
        toAnchor &&
        nodeClear.get(from) &&
        nodeClear.get(to) &&
        fromPathClear &&
        crossingPathClear &&
        toPathClear,
      );
    const passageWitnesses: PhysicalPassageWitness[] = [];
    if (physicallyTraversable) {
      const spanEndpoints =
        span.kind === "segment"
          ? [span.start, span.end]
          : [
              pointAtArc(
                {
                  id: "interface",
                  kind: "circular",
                  center: span.center,
                  radiusMeters: span.radiusMeters,
                  startAngleRadians: span.startAngleRadians,
                  endAngleRadians: span.endAngleRadians,
                  thicknessMeters: 0,
                },
                span.startAngleRadians,
              ),
              pointAtArc(
                {
                  id: "interface",
                  kind: "circular",
                  center: span.center,
                  radiusMeters: span.radiusMeters,
                  startAngleRadians: span.startAngleRadians,
                  endAngleRadians: span.endAngleRadians,
                  thicknessMeters: 0,
                },
                span.endAngleRadians,
              ),
            ];
      const sourceWallIds = geometry.walls
        .map((wall) => ({
          id: wall.id,
          distance: Math.min(
            ...spanEndpoints.map((endpoint) =>
              Math.abs(wallClearanceAtPoint(endpoint, wall)),
            ),
          ),
        }))
        .sort(
          (left, right) =>
            left.distance - right.distance || left.id.localeCompare(right.id),
        )
        .slice(0, Math.min(2, geometry.walls.length))
        .map(({ id }) => id)
        .sort();
      const witness: CurvedPhysicalPassageWitness = {
        geometry: "curved",
        interfaceKind: span.kind === "arc" ? "circular" : "radial",
        span,
        position,
        normal,
        tangent,
        clearWidthMeters: measuredClearWidth,
        sourceWallIds,
      };
      passageWitnesses.push(witness);
      connections.push({
        id: edgeId,
        fromRegionId: from,
        toRegionId: to,
        witness,
      });
    }
    boundaryEvidence.push({
      edgeId,
      from,
      to,
      expectedTraversable,
      physicallyTraversable,
      passageWitnesses,
      barrierWitness: null,
    });
  };
  for (let row = 0; row < rows - 1; row += 1) {
    const outerBoundaries =
      layout.ringAngularBoundariesRadians?.[row] ?? angular;
    for (
      let sector = 0;
      sector < (cellIds[row + 1]?.length ?? 0);
      sector += 1
    ) {
      const to = cellIds[row + 1]?.[sector];
      const fromCandidates =
        row === 0
          ? (cellIds[row] ?? [])
          : (cellIds[row] ?? []).filter((_from, innerSector) => {
              const innerBoundaries =
                layout.ringAngularBoundariesRadians?.[row - 1] ?? angular;
              const innerStart = innerBoundaries[innerSector];
              const innerEnd = innerBoundaries[innerSector + 1];
              const outerStart = outerBoundaries[sector];
              const outerEnd = outerBoundaries[sector + 1];
              return (
                innerStart !== undefined &&
                innerEnd !== undefined &&
                outerStart !== undefined &&
                outerEnd !== undefined &&
                innerEnd > outerStart &&
                innerStart < outerEnd
              );
            });
      for (const from of fromCandidates) {
        if (!from || !to) continue;
        const radius = radial[row + 1];
        const startAngle = outerBoundaries[sector];
        const endAngle = outerBoundaries[sector + 1];
        if (
          !from ||
          !to ||
          from === to ||
          radius === undefined ||
          startAngle === undefined ||
          endAngle === undefined
        )
          continue;
        const angle = (startAngle + endAngle) / 2;
        const normal = { x: Math.cos(angle), y: Math.sin(angle) };
        const tangent = { x: -Math.sin(angle), y: Math.cos(angle) };
        appendBoundary(
          `polar-radial-${row}-${sector}-${from}-${to}`,
          from,
          to,
          {
            x: layout.center.x + radius * normal.x,
            y: layout.center.y + radius * normal.y,
          },
          normal,
          tangent,
          {
            kind: "arc",
            center: { ...layout.center },
            radiusMeters: radius,
            startAngleRadians: startAngle,
            endAngleRadians: endAngle,
          },
        );
      }
    }
  }
  for (let row = 1; row < rows; row += 1) {
    const innerRadius = radial[row];
    const outerRadius = radial[row + 1];
    if (innerRadius === undefined || outerRadius === undefined) continue;
    const rowBoundaries =
      layout.ringAngularBoundariesRadians?.[row - 1] ?? angular;
    const rowCells = cellIds[row] ?? [];
    for (let sector = 0; sector < rowCells.length; sector += 1) {
      const nextSector = (sector + 1) % rowCells.length;
      const from = rowCells[sector];
      const to = cellIds[row]?.[nextSector];
      const angle = rowBoundaries[nextSector];
      if (!from || !to || from === to || angle === undefined) continue;
      const radialStart = innerRadius + maximumWallThickness / 2;
      const radialEnd = outerRadius - maximumWallThickness / 2;
      const normal = { x: -Math.sin(angle), y: Math.cos(angle) };
      const tangent = { x: Math.cos(angle), y: Math.sin(angle) };
      const middleRadius = (radialStart + radialEnd) / 2;
      appendBoundary(
        `polar-angular-${row}-${sector}`,
        from,
        to,
        {
          x: layout.center.x + middleRadius * tangent.x,
          y: layout.center.y + middleRadius * tangent.y,
        },
        normal,
        tangent,
        {
          kind: "segment",
          start: {
            x: layout.center.x + radialStart * tangent.x,
            y: layout.center.y + radialStart * tangent.y,
          },
          end: {
            x: layout.center.x + radialEnd * tangent.x,
            y: layout.center.y + radialEnd * tangent.y,
          },
        },
      );
    }
  }
  const entranceRegionId = geometry.entrance.connectedRegionId;
  const exitRegionId = geometry.exit.connectedRegionId;
  const centerClear = (regionId: string, position: Point2D) =>
    Boolean(
      nodeIds.has(regionId) &&
      nodeClear.get(regionId) &&
      nodeCenters.get(regionId) &&
      segmentHasPhysicalClearance(
        nodeCenters.get(regionId)!,
        position,
        geometry.walls,
        minimumPassageWidthMeters / 2,
      ),
    );
  if (!centerClear(entranceRegionId, geometry.entrance.position)) {
    issues.push({
      code: "invalid-endpoint",
      message:
        "Circular entrance does not have a physically clear passage to its declared region.",
      entityId: geometry.entrance.id,
    });
  }
  if (!centerClear(exitRegionId, geometry.exit.position)) {
    issues.push({
      code: "invalid-endpoint",
      message:
        "Circular exit does not have a physically clear passage to its declared region.",
      entityId: geometry.exit.id,
    });
  }
  const topologyNodes =
    topology?.nodes ?? [...nodeIds].map((id) => nodeById.get(id)!);
  const topologyNodeIds = new Set(topologyNodes.map((node) => node.id));
  const navigation: PhysicalNavigation = {
    regions: [...nodeIds].map((id) => ({ id, cellCount: 1 })),
    connections,
    nodeMappings,
    boundaryEvidence,
    entranceRegionId: nodeIds.has(entranceRegionId) ? entranceRegionId : null,
    exitRegionId: nodeIds.has(exitRegionId) ? exitRegionId : null,
    entranceTopologyRegionId: topologyNodeIds.has(entranceRegionId)
      ? entranceRegionId
      : null,
    exitTopologyRegionId: topologyNodeIds.has(exitRegionId)
      ? exitRegionId
      : null,
    portalValidations: [],
    issues,
    decompositionCellCount: nodeIds.size,
  };
  navigationExterior.set(navigation, []);
  return navigation;
}

export function reconstructPhysicalNavigation(
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
  maximumDecompositionCells = 250_000,
  topology?: IntendedTopology,
): PhysicalNavigation {
  const issues: NavigationIssue[] = [];
  if (
    !Number.isFinite(geometry.boundsWidthMeters) ||
    !Number.isFinite(geometry.boundsDepthMeters) ||
    geometry.boundsWidthMeters <= 0 ||
    geometry.boundsDepthMeters <= 0 ||
    !Number.isFinite(minimumPassageWidthMeters) ||
    minimumPassageWidthMeters <= 0
  ) {
    return {
      regions: [],
      connections: [],
      nodeMappings: [],
      boundaryEvidence: [],
      entranceRegionId: null,
      exitRegionId: null,
      entranceTopologyRegionId: null,
      exitTopologyRegionId: null,
      portalValidations: [],
      issues: [
        {
          code: "invalid-geometry",
          message:
            "Design bounds and minimum passage width must be positive finite values.",
        },
      ],
      decompositionCellCount: 0,
    };
  }
  if (geometry.polarGrid) {
    return reconstructPolarNavigation(
      geometry,
      minimumPassageWidthMeters,
      maximumDecompositionCells,
      topology,
    );
  }
  const clearanceRadius = Math.max(0, minimumPassageWidthMeters / 2 - EPSILON);
  const obstacles: Rectangle[] = [];
  const wallFootprints: Rectangle[] = [];
  const seenFootprints = new Set<string>();
  const endpointIssues = validateEndpoints(geometry);
  const endpointIssueFields = new Set(
    endpointIssues.map((issue) => issue.field),
  );
  for (const issue of endpointIssues) {
    issues.push({
      code: "invalid-endpoint",
      message: issue.message,
      entityId: issue.field,
    });
  }

  for (const wall of geometry.walls) {
    if (wall.kind !== "straight") {
      issues.push({
        code: "invalid-wall",
        message:
          "Physical navigation requires a geometry-specific curved reconstruction.",
        entityId: wall.id,
      });
      continue;
    }
    if (
      !Number.isFinite(wall.start.x) ||
      !Number.isFinite(wall.start.y) ||
      !Number.isFinite(wall.end.x) ||
      !Number.isFinite(wall.end.y) ||
      !Number.isFinite(wall.thicknessMeters)
    ) {
      issues.push({
        code: "invalid-wall",
        message: "Wall coordinates and thickness must be finite.",
        entityId: wall.id,
      });
      continue;
    }
    if (
      wall.thicknessMeters <= 0 ||
      (Math.abs(wall.start.x - wall.end.x) > EPSILON &&
        Math.abs(wall.start.y - wall.end.y) > EPSILON)
    ) {
      issues.push({
        code: "invalid-wall",
        message: "Wall must have positive thickness and be axis-aligned.",
        entityId: wall.id,
      });
      continue;
    }
    const footprint = wallFootprint(wall);
    if (
      footprint.minX < -EPSILON ||
      footprint.minY < -EPSILON ||
      footprint.maxX > geometry.boundsWidthMeters + EPSILON ||
      footprint.maxY > geometry.boundsDepthMeters + EPSILON
    ) {
      issues.push({
        code: "invalid-wall",
        message: "Wall footprint extends outside the configured design area.",
        entityId: wall.id,
      });
      continue;
    }
    const footprintKey = [
      footprint.minX,
      footprint.minY,
      footprint.maxX,
      footprint.maxY,
    ]
      .map((value) => value.toFixed(7))
      .join("|");
    if (seenFootprints.has(footprintKey)) {
      issues.push({
        code: "invalid-wall",
        message: "Duplicate wall footprints overlap exactly.",
        entityId: wall.id,
      });
      continue;
    }
    seenFootprints.add(footprintKey);
    wallFootprints.push(footprint);
    obstacles.push(inflated(footprint, clearanceRadius));
  }

  const solidFootprints: Rectangle[] = [];
  const solidIds = new Set<string>();
  const solidKeys = new Set<string>();
  for (const region of geometry.solidRegions) {
    const { minX, maxX, minY, maxY } = region.bounds;
    const validBounds =
      region.kind === "rectangle" &&
      [minX, maxX, minY, maxY].every(Number.isFinite) &&
      maxX - minX > EPSILON &&
      maxY - minY > EPSILON &&
      minX >= -EPSILON &&
      minY >= -EPSILON &&
      maxX <= geometry.boundsWidthMeters + EPSILON &&
      maxY <= geometry.boundsDepthMeters + EPSILON;
    if (!region.id.trim() || solidIds.has(region.id) || !validBounds) {
      issues.push({
        code: "invalid-geometry",
        message:
          "A solid region must have a unique identity and positive finite bounds inside the design area.",
        entityId: region.id,
      });
      continue;
    }
    solidIds.add(region.id);
    const footprint = { minX, maxX, minY, maxY };
    const footprintKey = [minX, maxX, minY, maxY]
      .map((value) => value.toFixed(7))
      .join("|");
    if (solidKeys.has(footprintKey)) {
      issues.push({
        code: "invalid-geometry",
        message: "Duplicate solid-region footprints overlap exactly.",
        entityId: region.id,
      });
      continue;
    }
    solidKeys.add(footprintKey);
    if (
      wallFootprints.some(
        (wall) =>
          Math.min(wall.maxX, maxX) - Math.max(wall.minX, minX) > EPSILON &&
          Math.min(wall.maxY, maxY) - Math.max(wall.minY, minY) > EPSILON,
      )
    ) {
      issues.push({
        code: "invalid-geometry",
        message: "A solid region overlaps a removable wall footprint.",
        entityId: region.id,
      });
    }
    if (
      solidFootprints.some(
        (other) =>
          Math.min(other.maxX, maxX) - Math.max(other.minX, minX) > EPSILON &&
          Math.min(other.maxY, maxY) - Math.max(other.minY, minY) > EPSILON,
      )
    ) {
      issues.push({
        code: "invalid-geometry",
        message: "Solid regions must not overlap.",
        entityId: region.id,
      });
    }
    solidFootprints.push(footprint);
    obstacles.push(inflated(footprint, clearanceRadius));
  }

  const rectangularChambers: Array<Rectangle & { id: string }> = [];
  let chamberIntersectionChecks = 0;
  for (const chamber of geometry.chambers) {
    if (
      !Number.isFinite(chamber.areaMetersSquared) ||
      chamber.points.some(
        (point) =>
          !Number.isFinite(point.x) ||
          !Number.isFinite(point.y) ||
          point.x < 0 ||
          point.y < 0 ||
          point.x > geometry.boundsWidthMeters ||
          point.y > geometry.boundsDepthMeters,
      )
    ) {
      issues.push({
        code: "invalid-geometry",
        message:
          "Chamber area and points must be finite and inside the configured design area.",
        entityId: chamber.id,
      });
      continue;
    }
    if (chamber.kind === "rectangle") {
      if (chamber.points.length !== 4) {
        issues.push({
          code: "invalid-geometry",
          message: "A rectangular chamber boundary must have four corners.",
          entityId: chamber.id,
        });
        continue;
      }
      const xs = chamber.points.map(({ x }) => x);
      const ys = chamber.points.map(({ y }) => y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const area = (maxX - minX) * (maxY - minY);
      const corners = new Set(chamber.points.map(({ x, y }) => `${x},${y}`));
      const isRectangle =
        corners.size === 4 &&
        chamber.points.every((point, index) => {
          const next = chamber.points[(index + 1) % chamber.points.length];
          return (
            (Math.abs(point.x - minX) <= EPSILON ||
              Math.abs(point.x - maxX) <= EPSILON) &&
            (Math.abs(point.y - minY) <= EPSILON ||
              Math.abs(point.y - maxY) <= EPSILON) &&
            (Math.abs(point.x - next.x) <= EPSILON ||
              Math.abs(point.y - next.y) <= EPSILON)
          );
        });
      if (
        !isRectangle ||
        area <= EPSILON ||
        Math.abs(area - chamber.areaMetersSquared) > EPSILON
      ) {
        issues.push({
          code: "invalid-geometry",
          message:
            "Rectangular chamber boundary and declared usable area do not agree.",
          entityId: chamber.id,
        });
        continue;
      }
      let overlapsWall = false;
      for (const wall of wallFootprints) {
        chamberIntersectionChecks += 1;
        if (chamberIntersectionChecks > MAX_CHAMBER_INTERSECTION_CHECKS) break;
        if (
          Math.min(wall.maxX, maxX) - Math.max(wall.minX, minX) > EPSILON &&
          Math.min(wall.maxY, maxY) - Math.max(wall.minY, minY) > EPSILON
        ) {
          overlapsWall = true;
          break;
        }
      }
      if (chamberIntersectionChecks > MAX_CHAMBER_INTERSECTION_CHECKS) break;
      if (overlapsWall) {
        issues.push({
          code: "invalid-geometry",
          message:
            "A wall footprint overlaps the declared usable chamber interior.",
          entityId: chamber.id,
        });
      }
      rectangularChambers.push({ id: chamber.id, minX, maxX, minY, maxY });
    }
  }
  for (const solid of solidFootprints) {
    if (
      rectangularChambers.some(
        (chamber) =>
          Math.min(chamber.maxX, solid.maxX) -
            Math.max(chamber.minX, solid.minX) >
            EPSILON &&
          Math.min(chamber.maxY, solid.maxY) -
            Math.max(chamber.minY, solid.minY) >
            EPSILON,
      )
    ) {
      issues.push({
        code: "invalid-geometry",
        message: "A solid region overlaps a declared usable chamber interior.",
      });
    }
  }

  let overlappingChambers = false;
  for (let first = 0; first < rectangularChambers.length; first += 1) {
    for (
      let second = first + 1;
      second < rectangularChambers.length;
      second += 1
    ) {
      chamberIntersectionChecks += 1;
      if (chamberIntersectionChecks > MAX_CHAMBER_INTERSECTION_CHECKS) break;
      const left = rectangularChambers[first];
      const right = rectangularChambers[second];
      if (
        Math.min(left.maxX, right.maxX) - Math.max(left.minX, right.minX) >
          EPSILON &&
        Math.min(left.maxY, right.maxY) - Math.max(left.minY, right.minY) >
          EPSILON
      ) {
        issues.push({
          code: "invalid-geometry",
          message: `Chamber interiors ${left.id} and ${right.id} overlap.`,
          entityId: right.id,
        });
        overlappingChambers = true;
        break;
      }
    }
    if (
      overlappingChambers ||
      chamberIntersectionChecks > MAX_CHAMBER_INTERSECTION_CHECKS
    )
      break;
  }
  if (chamberIntersectionChecks > MAX_CHAMBER_INTERSECTION_CHECKS) {
    issues.push({
      code: "resource-limit",
      message: "Chamber overlap validation exceeds its technical work limit.",
    });
  }

  const topologyIssue = topology ? topologyStructureIssue(topology) : null;
  if (topologyIssue) {
    issues.push({
      code: "invalid-geometry",
      message: topologyIssue,
      entityId: "topology-grid",
    });
  }
  if (topology?.wrapColumns) {
    issues.push({
      code: "invalid-geometry",
      message:
        "Angular-wrap topology requires independently reconstructed polar navigation.",
      entityId: "topology-grid",
    });
  }
  const topologyAxes = topology ? topologyGridAxes(topology, geometry) : null;
  if (topology && !topologyAxes) {
    issues.push({
      code: "invalid-geometry",
      message:
        "Allocated topology axes are invalid or do not match the physical bounds.",
      entityId: "topology-grid",
    });
  }
  if (topology && geometry.gridAllocation) {
    const allocation = geometry.gridAllocation;
    const topologyGrid = topology.gridNodeIds;
    const allocationGrid = allocation.gridNodeIds ?? topologyGrid;
    const rows = topologyGrid?.length ?? allocationGrid?.length ?? 0;
    const columns =
      topologyGrid?.[0]?.length ?? allocationGrid?.[0]?.length ?? 0;
    const mapsMatch =
      !topologyGrid ||
      (Boolean(allocationGrid) &&
        topologyGrid.length === allocationGrid?.length &&
        topologyGrid.every(
          (row, rowIndex) =>
            row.length === allocationGrid?.[rowIndex]?.length &&
            row.every(
              (id, columnIndex) =>
                id === allocationGrid?.[rowIndex]?.[columnIndex],
            ),
        ));
    const validGrid =
      !allocationGrid ||
      (allocationGrid.length === rows &&
        allocationGrid.every((row) => row.length === columns) &&
        new Set(allocationGrid.flat().filter((id): id is string => id !== null))
          .size === topology.nodes.length);
    const hasNodeBounds = Boolean(
      allocation.nodeCentersById && allocation.nodeBoundsById,
    );
    const validNodeBounds =
      !hasNodeBounds ||
      topology.nodes.every((node) => {
        const center = allocation.nodeCentersById?.[node.id];
        const bounds = allocation.nodeBoundsById?.[node.id];
        return (
          center &&
          bounds &&
          Number.isFinite(center.x) &&
          Number.isFinite(center.y) &&
          center.x >= bounds.minX - EPSILON &&
          center.x <= bounds.maxX + EPSILON &&
          center.y >= bounds.minY - EPSILON &&
          center.y <= bounds.maxY + EPSILON &&
          bounds.minX >= -EPSILON &&
          bounds.maxX <= geometry.boundsWidthMeters + EPSILON &&
          bounds.minY >= -EPSILON &&
          bounds.maxY <= geometry.boundsDepthMeters + EPSILON
        );
      });
    const validMappings = mapsMatch && validGrid && validNodeBounds;
    if (!validMappings) {
      issues.push({
        code: "invalid-geometry",
        message:
          "Allocated cell reservations and topology node footprints must agree and remain inside the design bounds.",
        entityId: "topology-grid",
      });
    }
    const chamberNodeIds = new Set(
      topology.nodes
        .filter((node) => node.kind === "chamber")
        .map((node) => node.id),
    );
    const geometryChamberNodeIds = new Set(
      geometry.chambers.flatMap((chamber) => {
        const center = {
          x:
            chamber.points.reduce((sum, point) => sum + point.x, 0) /
            chamber.points.length,
          y:
            chamber.points.reduce((sum, point) => sum + point.y, 0) /
            chamber.points.length,
        };
        const id = topologyNodeAtPoint(center, topology, geometry);
        return id ? [id] : [];
      }),
    );
    if (
      chamberNodeIds.size !== geometry.chambers.length ||
      chamberNodeIds.size !== geometryChamberNodeIds.size ||
      [...chamberNodeIds].some((id) => !geometryChamberNodeIds.has(id))
    ) {
      issues.push({
        code: "invalid-geometry",
        message:
          "Every internal chamber must correspond to exactly one contracted chamber topology node.",
        entityId: "topology-grid",
      });
    }
  }
  let exterior: Rectangle[] = [];
  let enclosureIssues: NavigationIssue[] = [];
  let endpointProbes = [geometry.entrance.position, geometry.exit.position];
  if (topology && topologyAxes && issues.length === 0) {
    const anchors = topology.nodes.map((node) => ({
      nodeId: node.id,
      anchor: topologyNodeCenter(node, geometry, topologyAxes),
      physicalComponentId: null,
    }));
    const enclosure = validateExteriorEnclosure(
      geometry,
      anchors,
      wallFootprints,
      minimumPassageWidthMeters,
      maximumDecompositionCells,
    );
    enclosureIssues = enclosure.issues;
    exterior = enclosure.exterior;
    if (enclosure.endpointProbes.length === 2)
      endpointProbes = enclosure.endpointProbes;
    obstacles.push(...exterior);
  }

  const clampX = (value: number) =>
    Math.max(0, Math.min(geometry.boundsWidthMeters, value));
  const clampY = (value: number) =>
    Math.max(0, Math.min(geometry.boundsDepthMeters, value));
  const xCoordinates = uniqueSorted([
    0,
    geometry.boundsWidthMeters,
    ...obstacles.flatMap((obstacle) => [
      clampX(obstacle.minX),
      clampX(obstacle.maxX),
    ]),
  ]);
  const yCoordinates = uniqueSorted([
    0,
    geometry.boundsDepthMeters,
    ...obstacles.flatMap((obstacle) => [
      clampY(obstacle.minY),
      clampY(obstacle.maxY),
    ]),
  ]);
  xCoordinates[xCoordinates.length - 1] = geometry.boundsWidthMeters;
  yCoordinates[yCoordinates.length - 1] = geometry.boundsDepthMeters;
  const columns = xCoordinates.length - 1;
  const rows = yCoordinates.length - 1;
  const decompositionCellCount = Math.max(0, columns) * Math.max(0, rows);

  if (decompositionCellCount > maximumDecompositionCells) {
    issues.push({
      code: "resource-limit",
      message: `Physical navigation decomposition exceeds the ${maximumDecompositionCells} cell technical limit.`,
    });
    return {
      regions: [],
      connections: [],
      nodeMappings: [],
      boundaryEvidence: [],
      entranceRegionId: null,
      exitRegionId: null,
      entranceTopologyRegionId: null,
      exitTopologyRegionId: null,
      portalValidations: [],
      issues,
      decompositionCellCount,
    };
  }
  if (columns * obstacles.length > MAX_BARRIER_WITNESS_CHECKS) {
    issues.push({
      code: "resource-limit",
      message:
        "Physical navigation obstacle indexing exceeds its technical work limit.",
    });
    return {
      regions: [],
      connections: [],
      nodeMappings: [],
      boundaryEvidence: [],
      entranceRegionId: null,
      exitRegionId: null,
      entranceTopologyRegionId: null,
      exitTopologyRegionId: null,
      portalValidations: [],
      issues,
      decompositionCellCount,
    };
  }

  const obstaclesByColumn = Array.from({ length: columns }, (_, xIndex) => {
    const centerX = (xCoordinates[xIndex] + xCoordinates[xIndex + 1]) / 2;
    return obstacles.filter(
      (obstacle) => centerX > obstacle.minX && centerX < obstacle.maxX,
    );
  });
  const cells: GridCell[][] = [];
  for (let yIndex = 0; yIndex < rows; yIndex += 1) {
    const row: GridCell[] = [];
    for (let xIndex = 0; xIndex < columns; xIndex += 1) {
      const center = {
        x: (xCoordinates[xIndex] + xCoordinates[xIndex + 1]) / 2,
        y: (yCoordinates[yIndex] + yCoordinates[yIndex + 1]) / 2,
      };
      const blocked = obstaclesByColumn[xIndex].some(
        (obstacle) => center.y > obstacle.minY && center.y < obstacle.maxY,
      );
      row.push({
        xIndex,
        yIndex,
        center,
        regionId: blocked ? null : "",
        visited: false,
      });
    }
    cells.push(row);
  }

  const regions: NavigationRegion[] = [];
  for (let yIndex = 0; yIndex < rows; yIndex += 1) {
    for (let xIndex = 0; xIndex < columns; xIndex += 1) {
      const first = cells[yIndex][xIndex];
      if (first.regionId === null || first.visited) continue;
      const regionId = `physical-region-${regions.length + 1}`;
      const pending = [first];
      first.visited = true;
      let cellCount = 0;
      while (pending.length > 0) {
        const cell = pending.pop();
        if (!cell) continue;
        cell.regionId = regionId;
        cellCount += 1;
        for (const [nextX, nextY] of [
          [cell.xIndex - 1, cell.yIndex],
          [cell.xIndex + 1, cell.yIndex],
          [cell.xIndex, cell.yIndex - 1],
          [cell.xIndex, cell.yIndex + 1],
        ]) {
          const neighbor = cells[nextY]?.[nextX];
          if (neighbor && neighbor.regionId !== null && !neighbor.visited) {
            neighbor.visited = true;
            pending.push(neighbor);
          }
        }
      }
      regions.push({ id: regionId, cellCount });
    }
  }

  const entranceRegionId = componentAt(
    endpointProbes[0],
    xCoordinates,
    yCoordinates,
    cells,
  );
  const exitRegionId = componentAt(
    endpointProbes[1],
    xCoordinates,
    yCoordinates,
    cells,
  );
  if (!entranceRegionId && !endpointIssueFields.has("entrance")) {
    issues.push({
      code: "invalid-endpoint",
      message: "Entrance is not connected to physical free space.",
      entityId: geometry.entrance.id,
    });
  }
  if (!exitRegionId && !endpointIssueFields.has("exit")) {
    issues.push({
      code: "invalid-endpoint",
      message: "Exit is not connected to physical free space.",
      entityId: geometry.exit.id,
    });
  }

  if (
    topology &&
    topologyAxes &&
    !issues.some((issue) => issue.code === "resource-limit")
  ) {
    issues.push(
      ...validateChamberBoundaries(
        topology,
        geometry,
        wallFootprints,
        minimumPassageWidthMeters,
      ),
    );
  }
  const nodeMappings =
    topology && topologyAxes
      ? topology.nodes.map((node) => {
          const anchor = topologyNodeCenter(node, geometry, topologyAxes);
          return {
            nodeId: node.id,
            anchor,
            physicalComponentId: componentAt(
              anchor,
              xCoordinates,
              yCoordinates,
              cells,
            ),
          };
        })
      : [];
  for (const mapping of nodeMappings) {
    if (!mapping.physicalComponentId) {
      issues.push({
        code: "invalid-geometry",
        message:
          "An intended topology node has no traversable physical anchor.",
        entityId: mapping.nodeId,
      });
    }
  }
  if (topology) {
    const mappedPhysicalComponents = new Set(
      nodeMappings.flatMap((mapping) =>
        mapping.physicalComponentId ? [mapping.physicalComponentId] : [],
      ),
    );
    for (const region of regions) {
      if (!mappedPhysicalComponents.has(region.id)) {
        issues.push({
          code: "invalid-geometry",
          message:
            "A physical free-space region has no intended topology mapping.",
          entityId: region.id,
        });
      }
    }
    if (geometry.gridAllocation) {
      for (const chamber of geometry.chambers) {
        const center = {
          x:
            chamber.points.reduce((sum, point) => sum + point.x, 0) /
            chamber.points.length,
          y:
            chamber.points.reduce((sum, point) => sum + point.y, 0) /
            chamber.points.length,
        };
        const component = componentAt(
          center,
          xCoordinates,
          yCoordinates,
          cells,
        );
        if (!component || !mappedPhysicalComponents.has(component)) {
          issues.push({
            code: "invalid-geometry",
            message: "A chamber has no traversable intended topology mapping.",
            entityId: chamber.id,
          });
        }
      }
    }
  }
  const entranceTopologyRegionId = topology
    ? topologyNodeAtPoint(geometry.entrance.position, topology, geometry)
    : null;
  const exitTopologyRegionId = topology
    ? topologyNodeAtPoint(geometry.exit.position, topology, geometry)
    : null;
  const nodeMappingById = new Map(
    nodeMappings.map((mapping) => [mapping.nodeId, mapping]),
  );
  const topologyNodesById = new Map(
    (topology?.nodes ?? []).map((node) => [node.id, node]),
  );
  if (
    topology &&
    (!entranceTopologyRegionId ||
      geometry.entrance.connectedRegionId !== entranceTopologyRegionId ||
      topologyNodesById.get(entranceTopologyRegionId)?.kind !== "corridor" ||
      nodeMappingById.get(entranceTopologyRegionId)?.physicalComponentId !==
        entranceRegionId)
  ) {
    issues.push({
      code: "invalid-endpoint",
      message:
        "Entrance does not map to its declared traversable topology region.",
      entityId: geometry.entrance.id,
    });
  }
  if (
    topology &&
    (!exitTopologyRegionId ||
      geometry.exit.connectedRegionId !== exitTopologyRegionId ||
      topologyNodesById.get(exitTopologyRegionId)?.kind !== "corridor" ||
      nodeMappingById.get(exitTopologyRegionId)?.physicalComponentId !==
        exitRegionId)
  ) {
    issues.push({
      code: "invalid-endpoint",
      message: "Exit does not map to its declared traversable topology region.",
      entityId: geometry.exit.id,
    });
  }
  const rawBoundaryEvidence = topology
    ? buildTopologyBoundaryEvidence(
        topology,
        geometry,
        minimumPassageWidthMeters,
      )
    : [];
  const nodeMappingsById = new Map(
    nodeMappings.map((mapping) => [mapping.nodeId, mapping]),
  );
  const boundaryObstacles = physicalObstacles(
    geometry,
    minimumPassageWidthMeters,
  );
  const crossingOffset = Math.min(
    1e-4,
    Math.max(
      2 * EPSILON,
      Math.min(
        geometry.boundsWidthMeters /
          Math.max(topologyAxes?.columnCenters.length ?? 0, 1),
        geometry.boundsDepthMeters /
          Math.max(topologyAxes?.rowCenters.length ?? 0, 1),
      ) / 4,
    ),
  );
  let barrierChecks = 0;
  let barrierLimitReached = false;
  const boundaryEvidence = rawBoundaryEvidence.map((boundary) => {
    const from = nodeMappingsById.get(boundary.from);
    const to = nodeMappingsById.get(boundary.to);
    const fromNode = topologyNodesById.get(boundary.from);
    const toNode = topologyNodesById.get(boundary.to);
    const passageWitnesses = boundary.passageWitnesses.filter((witness) =>
      passageJoinsMappedComponents(
        witness,
        from?.physicalComponentId ?? null,
        to?.physicalComponentId ?? null,
        xCoordinates,
        yCoordinates,
        cells,
        crossingOffset,
      ),
    );
    let barrierWitness = boundary.barrierWitness;
    if (
      geometry.gridAllocation &&
      !boundary.expectedTraversable &&
      passageWitnesses.length === 0 &&
      !barrierWitness &&
      from &&
      to &&
      fromNode &&
      toNode &&
      topologyAxes
    ) {
      const axis = fromNode.row === toNode.row ? "vertical" : "horizontal";
      const center = axis === "vertical" ? from.anchor.y : from.anchor.x;
      barrierWitness = boundaryWitnesses(
        axis,
        axis === "vertical"
          ? topologyAxes.columnBoundaries[
              Math.max(fromNode.column, toNode.column)
            ]
          : topologyAxes.rowBoundaries[Math.max(fromNode.row, toNode.row)],
        center - minimumPassageWidthMeters / 2,
        center + minimumPassageWidthMeters / 2,
        boundaryObstacles,
      ).barrier;
      if (!barrierWitness) {
        const low =
          axis === "vertical"
            ? Math.min(from.anchor.x, to.anchor.x)
            : Math.min(from.anchor.y, to.anchor.y);
        const high =
          axis === "vertical"
            ? Math.max(from.anchor.x, to.anchor.x)
            : Math.max(from.anchor.y, to.anchor.y);
        for (const obstacle of boundaryObstacles) {
          const start = Math.max(
            low,
            axis === "vertical" ? obstacle.minX : obstacle.minY,
          );
          const end = Math.min(
            high,
            axis === "vertical" ? obstacle.maxX : obstacle.maxY,
          );
          if (end - start <= EPSILON) continue;
          barrierChecks += boundaryObstacles.length;
          if (barrierChecks > MAX_BARRIER_WITNESS_CHECKS) {
            if (!barrierLimitReached) {
              issues.push({
                code: "resource-limit",
                message:
                  "Barrier witness reconstruction exceeds its technical work limit.",
              });
              barrierLimitReached = true;
            }
            break;
          }
          barrierWitness = boundaryWitnesses(
            axis,
            (start + end) / 2,
            center - minimumPassageWidthMeters / 2,
            center + minimumPassageWidthMeters / 2,
            boundaryObstacles,
          ).barrier;
          if (barrierWitness) break;
        }
      }
    }
    if (passageWitnesses.length === 0 && !barrierWitness) {
      issues.push({
        code: "invalid-geometry",
        message:
          "A topology boundary has neither a verified passage nor a continuous barrier witness.",
        entityId: boundary.edgeId,
      });
    }
    return {
      ...boundary,
      barrierWitness,
      physicallyTraversable: passageWitnesses.length > 0,
      passageWitnesses,
    };
  });
  const connections = boundaryEvidence.flatMap((boundary) =>
    boundary.passageWitnesses.map((witness, index) => {
      const portal = geometry.portals.find(
        (candidate) =>
          canonicalEdge(...candidate.connectedRegionIds) ===
            canonicalEdge(boundary.from, boundary.to) &&
          portalFitsWitness(candidate, witness, geometry),
      );
      return {
        id: `${boundary.edgeId}-passage-${index + 1}`,
        fromRegionId: boundary.from,
        toRegionId: boundary.to,
        witness,
        ...(portal ? { portalId: portal.id } : {}),
      };
    }),
  );
  const regionIds = new Set(regions.map((region) => region.id));
  const portalValidations = geometry.portals.map((portal) =>
    topology
      ? topologyPortalValidation(
          portal,
          minimumPassageWidthMeters,
          geometry.boundsWidthMeters,
          geometry.boundsDepthMeters,
          geometry,
          topology,
          boundaryEvidence,
          xCoordinates,
          yCoordinates,
          cells,
        )
      : portalValidation(
          portal,
          minimumPassageWidthMeters,
          geometry.boundsWidthMeters,
          geometry.boundsDepthMeters,
          regionIds,
          xCoordinates,
          yCoordinates,
          cells,
        ),
  );
  for (const validation of portalValidations) {
    if (!validation.valid) {
      issues.push({
        code: "invalid-portal",
        message: validation.message ?? "Portal is physically invalid.",
        entityId: validation.portalId,
      });
    }
  }

  if (issues.length === 0) issues.push(...enclosureIssues);
  const navigation: PhysicalNavigation = {
    regions,
    connections,
    nodeMappings,
    boundaryEvidence,
    entranceRegionId,
    exitRegionId,
    entranceTopologyRegionId,
    exitTopologyRegionId,
    portalValidations,
    issues,
    decompositionCellCount,
  };
  navigationExterior.set(navigation, exterior);
  return navigation;
}

export function validatePhysicalCandidate(
  topology: IntendedTopology,
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
  maximumDecompositionCells = 250_000,
): PhysicalCandidateValidation {
  const navigation = reconstructPhysicalNavigation(
    geometry,
    minimumPassageWidthMeters,
    maximumDecompositionCells,
    topology,
  );
  const checkedWitnesses = new Set<string>();
  for (const boundary of navigation.boundaryEvidence) {
    const witnesses = [
      ...boundary.passageWitnesses,
      ...(boundary.barrierWitness ? [boundary.barrierWitness] : []),
    ];
    for (const witness of witnesses) {
      if (
        isOrthogonalPassageWitness(witness) ||
        checkedWitnesses.has(passageWitnessKey(witness))
      ) {
        continue;
      }
      checkedWitnesses.add(passageWitnessKey(witness));
      const message = curvedWitnessIssue(
        witness,
        geometry,
        minimumPassageWidthMeters,
      );
      if (message) {
        navigation.issues.push({
          code: "invalid-geometry",
          message,
          entityId: boundary.edgeId,
        });
      }
    }
  }
  const exhausted = navigation.issues.some(
    (issue) => issue.code === "resource-limit",
  );
  if (exhausted) {
    return {
      status: "incomplete",
      eligibleForVerification: false,
      navigation,
      validatedNavigation: null,
      nodeMappings: navigation.nodeMappings,
      boundaryEvidence: navigation.boundaryEvidence,
      connectivityMismatches: [],
    };
  }
  const connectivityMismatches =
    navigation.boundaryEvidence.length > 0
      ? mismatchesFromEvidence(navigation.boundaryEvidence)
      : compareIntendedTopologyToPhysicalGeometry(
          topology,
          geometry,
          minimumPassageWidthMeters,
        );
  const status =
    navigation.issues.length === 0 && connectivityMismatches.length === 0
      ? "valid"
      : "invalid";
  const validatedNavigation =
    status === "valid"
      ? mintValidatedNavigationArtifact(
          topology,
          geometry,
          minimumPassageWidthMeters,
          navigation,
        )
      : null;
  return {
    status,
    eligibleForVerification: status === "valid",
    navigation,
    validatedNavigation,
    nodeMappings: navigation.nodeMappings,
    boundaryEvidence: navigation.boundaryEvidence,
    connectivityMismatches,
  };
}

interface RouteLocation {
  id: string;
  regionId: string;
  position: Point2D;
  kind: "entrance" | "exit" | "passage-side" | "topology-node";
  connectionId?: string;
}

interface RouteTravel {
  fromLocationId: string;
  toLocationId: string;
  distanceMeters: number;
  waypoints: Point2D[];
}

interface RoutePassage {
  connectionId: string;
  fromLocationId: string;
  toLocationId: string;
  distanceMeters: number;
  encounterOffsetMeters: number;
  portalId?: string;
}

interface RouteMetricData {
  status: "complete" | "incomplete";
  locations: RouteLocation[];
  travel: RouteTravel[];
  passages: RoutePassage[];
}

const MAX_ROUTE_VISIBILITY_POINTS_PER_REGION = 600;
const MAX_ROUTE_VISIBILITY_WORK = 2_000_000;

function intervalWithinOpenRange(
  start: number,
  delta: number,
  minimum: number,
  maximum: number,
): [number, number] | null {
  const lower = minimum + EPSILON;
  const upper = maximum - EPSILON;
  if (upper <= lower) return null;
  if (Math.abs(delta) <= EPSILON) {
    return start > lower && start < upper ? [0, 1] : null;
  }
  const first = (lower - start) / delta;
  const second = (upper - start) / delta;
  return [Math.min(first, second), Math.max(first, second)];
}

function segmentCrossesObstacleInterior(
  start: Point2D,
  end: Point2D,
  obstacle: Rectangle,
): boolean {
  const xInterval = intervalWithinOpenRange(
    start.x,
    end.x - start.x,
    obstacle.minX,
    obstacle.maxX,
  );
  if (!xInterval) return false;
  const yInterval = intervalWithinOpenRange(
    start.y,
    end.y - start.y,
    obstacle.minY,
    obstacle.maxY,
  );
  if (!yInterval) return false;
  const entry = Math.max(0, xInterval[0], yInterval[0]);
  const exit = Math.min(1, xInterval[1], yInterval[1]);
  return exit > entry + Number.EPSILON;
}

function polarCellContainsPoint(
  point: Point2D,
  row: number,
  column: number,
  layout: NonNullable<MazeGeometry["polarGrid"]>,
): boolean {
  const innerRadius = layout.radialBoundariesMeters[row];
  const outerRadius = layout.radialBoundariesMeters[row + 1];
  if (innerRadius === undefined || outerRadius === undefined) {
    return false;
  }
  const radius = Math.hypot(
    point.x - layout.center.x,
    point.y - layout.center.y,
  );
  if (row === 0) {
    return radius >= innerRadius - EPSILON && radius <= outerRadius + EPSILON;
  }
  const rowAngles =
    layout.ringAngularBoundariesRadians?.[row - 1] ??
    layout.angularBoundariesRadians;
  const startAngle = rowAngles[column];
  const endAngle = rowAngles[column + 1];
  if (startAngle === undefined || endAngle === undefined) return false;
  const angle = Math.atan2(
    point.y - layout.center.y,
    point.x - layout.center.x,
  );
  const angleInSector = [-2, -1, 0, 1, 2].some((turn) => {
    const unwrapped = angle + turn * 2 * Math.PI;
    return unwrapped >= startAngle - EPSILON && unwrapped <= endAngle + EPSILON;
  });
  return (
    radius >= innerRadius - EPSILON &&
    radius <= outerRadius + EPSILON &&
    angleInSector
  );
}

function segmentInsidePolarCell(
  start: Point2D,
  end: Point2D,
  row: number,
  column: number,
  layout: NonNullable<MazeGeometry["polarGrid"]>,
): boolean {
  if (
    !polarCellContainsPoint(start, row, column, layout) ||
    !polarCellContainsPoint(end, row, column, layout)
  ) {
    return false;
  }
  const innerRadius = layout.radialBoundariesMeters[row];
  const outerRadius = layout.radialBoundariesMeters[row + 1];
  if (innerRadius === undefined || outerRadius === undefined) return false;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const projection =
    lengthSquared <= EPSILON * EPSILON
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((layout.center.x - start.x) * dx +
              (layout.center.y - start.y) * dy) /
              lengthSquared,
          ),
        );
  const closestRadius = Math.hypot(
    start.x + projection * dx - layout.center.x,
    start.y + projection * dy - layout.center.y,
  );
  return (
    closestRadius >= innerRadius - EPSILON &&
    Math.max(
      Math.hypot(start.x - layout.center.x, start.y - layout.center.y),
      Math.hypot(end.x - layout.center.x, end.y - layout.center.y),
    ) <=
      outerRadius + EPSILON
  );
}

function polarCellBounds(
  row: number,
  column: number,
  layout: NonNullable<MazeGeometry["polarGrid"]>,
): Rectangle | null {
  const innerRadius = layout.radialBoundariesMeters[row];
  const outerRadius = layout.radialBoundariesMeters[row + 1];
  if (row === 0 && innerRadius !== undefined && outerRadius !== undefined) {
    return {
      minX: layout.center.x - outerRadius,
      maxX: layout.center.x + outerRadius,
      minY: layout.center.y - outerRadius,
      maxY: layout.center.y + outerRadius,
    };
  }
  const rowAngles =
    layout.ringAngularBoundariesRadians?.[row - 1] ??
    layout.angularBoundariesRadians;
  const startAngle = rowAngles[column];
  const endAngle = rowAngles[column + 1];
  if (
    innerRadius === undefined ||
    outerRadius === undefined ||
    startAngle === undefined ||
    endAngle === undefined
  ) {
    return null;
  }
  const angles = [
    startAngle,
    endAngle,
    ...[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].filter((angle) =>
      [-2, -1, 0, 1, 2].some((turn) => {
        const unwrapped = angle + turn * 2 * Math.PI;
        return unwrapped >= startAngle && unwrapped <= endAngle;
      }),
    ),
  ];
  const points = angles.flatMap((angle) =>
    [innerRadius, outerRadius].map((radius) => ({
      x: layout.center.x + radius * Math.cos(angle),
      y: layout.center.y + radius * Math.sin(angle),
    })),
  );
  if (innerRadius === 0) points.push(layout.center);
  return {
    minX: Math.min(...points.map(({ x }) => x)),
    maxX: Math.max(...points.map(({ x }) => x)),
    minY: Math.min(...points.map(({ y }) => y)),
    maxY: Math.max(...points.map(({ y }) => y)),
  };
}

function polarArcEdgeDistance(
  start: Point2D,
  end: Point2D,
  row: number,
  column: number,
  layout: NonNullable<MazeGeometry["polarGrid"]>,
  walls: readonly Wall[],
  minimumClearanceMeters: number,
): number | null {
  const radius = Math.hypot(
    start.x - layout.center.x,
    start.y - layout.center.y,
  );
  const endRadius = Math.hypot(
    end.x - layout.center.x,
    end.y - layout.center.y,
  );
  if (
    radius <= EPSILON ||
    Math.abs(radius - endRadius) > EPSILON ||
    !polarCellContainsPoint(start, row, column, layout) ||
    !polarCellContainsPoint(end, row, column, layout)
  ) {
    return null;
  }
  const rowAngles =
    layout.ringAngularBoundariesRadians?.[row - 1] ??
    layout.angularBoundariesRadians;
  const startAngle = rowAngles[column];
  const endAngle = rowAngles[column + 1];
  if (startAngle === undefined || endAngle === undefined) return null;
  const unwrap = (point: Point2D) => {
    const angle = Math.atan2(
      point.y - layout.center.y,
      point.x - layout.center.x,
    );
    return [angle - 2 * Math.PI, angle, angle + 2 * Math.PI].find(
      (candidate) =>
        candidate >= startAngle - EPSILON && candidate <= endAngle + EPSILON,
    );
  };
  const from = unwrap(start);
  const to = unwrap(end);
  if (
    from === undefined ||
    to === undefined ||
    Math.abs(to - from) <= EPSILON
  ) {
    return null;
  }
  return arcPathHasPhysicalClearance(
    layout.center,
    radius,
    from,
    to,
    walls,
    minimumClearanceMeters,
  )
    ? radius * Math.abs(to - from)
    : null;
}

function shortestVisibilityDistances(
  bounds: Rectangle,
  obstacles: readonly Rectangle[],
  locations: readonly RouteLocation[],
  work: { count: number },
  pointAllowed: (point: Point2D) => boolean = () => true,
  segmentAllowed: (start: Point2D, end: Point2D) => boolean = () => true,
  curvedEdgeDistance?: (start: Point2D, end: Point2D) => number | null,
): Array<
  Array<{ distanceMeters: number; waypoints: Point2D[] } | null>
> | null {
  work.count += obstacles.length;
  if (work.count > MAX_ROUTE_VISIBILITY_WORK) return null;
  const relevantObstacles = obstacles.filter(
    (obstacle) =>
      obstacle.minX < bounds.maxX &&
      obstacle.maxX > bounds.minX &&
      obstacle.minY < bounds.maxY &&
      obstacle.maxY > bounds.minY,
  );
  const clippedObstacles = relevantObstacles.flatMap((obstacle) => {
    const clipped = {
      minX: Math.max(bounds.minX, obstacle.minX),
      minY: Math.max(bounds.minY, obstacle.minY),
      maxX: Math.min(bounds.maxX, obstacle.maxX),
      maxY: Math.min(bounds.maxY, obstacle.maxY),
    };
    return clipped.maxX > clipped.minX + EPSILON &&
      clipped.maxY > clipped.minY + EPSILON
      ? [clipped]
      : [];
  });
  const xCoordinates = uniqueSorted([
    bounds.minX,
    bounds.maxX,
    ...clippedObstacles.flatMap(({ minX, maxX }) => [minX, maxX]),
  ]);
  const yCoordinates = uniqueSorted([
    bounds.minY,
    bounds.maxY,
    ...clippedObstacles.flatMap(({ minY, maxY }) => [minY, maxY]),
  ]);
  const coordinatePointCount = xCoordinates.length * yCoordinates.length;
  work.count += coordinatePointCount * Math.max(relevantObstacles.length, 1);
  if (work.count > MAX_ROUTE_VISIBILITY_WORK) return null;
  const points: Point2D[] = locations.map(({ position }) => ({ ...position }));
  for (const x of xCoordinates) {
    for (const y of yCoordinates) {
      const point = { x, y };
      if (
        pointAllowed(point) &&
        !relevantObstacles.some((obstacle) => contains(obstacle, point))
      ) {
        points.push(point);
      }
    }
  }
  if (points.length > MAX_ROUTE_VISIBILITY_POINTS_PER_REGION) return null;
  const pairCount = (points.length * (points.length - 1)) / 2;
  const estimatedWork =
    (pairCount + points.length + locations.length) *
      Math.max(relevantObstacles.length, 1) +
    2 * locations.length * points.length * points.length;
  if (work.count + estimatedWork > MAX_ROUTE_VISIBILITY_WORK) return null;
  work.count += estimatedWork;
  for (const location of locations) {
    if (
      !pointAllowed(location.position) ||
      relevantObstacles.some((obstacle) =>
        contains(obstacle, location.position),
      )
    ) {
      return null;
    }
  }

  const adjacency = points.map(
    () => [] as Array<{ index: number; distance: number }>,
  );
  for (let first = 0; first < points.length; first += 1) {
    for (let second = first + 1; second < points.length; second += 1) {
      const start = points[first]!;
      const end = points[second]!;
      const straightClear =
        segmentAllowed(start, end) &&
        !relevantObstacles.some((obstacle) =>
          segmentCrossesObstacleInterior(start, end, obstacle),
        );
      const distance = straightClear
        ? Math.hypot(start.x - end.x, start.y - end.y)
        : curvedEdgeDistance?.(start, end);
      if (distance === null || distance === undefined) continue;
      adjacency[first].push({ index: second, distance });
      adjacency[second].push({ index: first, distance });
    }
  }

  const results: Array<
    Array<{ distanceMeters: number; waypoints: Point2D[] } | null>
  > = [];
  for (let source = 0; source < locations.length; source += 1) {
    const distances = points.map(() => Number.POSITIVE_INFINITY);
    const predecessors = points.map(() => -1);
    const visited = points.map(() => false);
    distances[source] = 0;
    for (let step = 0; step < points.length; step += 1) {
      let next = -1;
      for (let index = 0; index < points.length; index += 1) {
        if (!visited[index] && (next < 0 || distances[index] < distances[next]))
          next = index;
      }
      if (next < 0 || !Number.isFinite(distances[next])) break;
      visited[next] = true;
      for (const edge of adjacency[next]) {
        const candidateDistance = distances[next] + edge.distance;
        if (candidateDistance < distances[edge.index]) {
          distances[edge.index] = candidateDistance;
          predecessors[edge.index] = next;
        }
      }
    }
    results.push(
      locations.map((_, target) => {
        if (!Number.isFinite(distances[target])) return null;
        const waypoints: Point2D[] = [];
        for (let index = target; index !== -1; index = predecessors[index]) {
          waypoints.push({ ...points[index] });
          if (index === source) break;
        }
        return {
          distanceMeters: distances[target],
          waypoints: waypoints.reverse(),
        };
      }),
    );
  }
  return results;
}

function buildRouteMetricData(
  topology: IntendedTopology,
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
  navigation: PhysicalNavigation,
): RouteMetricData {
  const locations: RouteLocation[] = [];
  const passages: RoutePassage[] = [];
  const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
  const rows =
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
    1;
  const columns =
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  const axes = topologyGridAxes(topology, geometry);
  if (!axes) return { status: "incomplete", locations, travel: [], passages };
  const cellWidth = geometry.boundsWidthMeters / columns;
  const cellDepth = geometry.boundsDepthMeters / rows;
  let status: RouteMetricData["status"] = "complete";
  const crossingOffset = Math.min(
    1e-4,
    Math.max(2 * EPSILON, Math.min(cellWidth, cellDepth) / 4),
  );

  if (
    !navigation.entranceTopologyRegionId ||
    !navigation.exitTopologyRegionId
  ) {
    status = "incomplete";
  } else {
    locations.push({
      id: "route-entrance",
      regionId: navigation.entranceTopologyRegionId,
      position: { ...geometry.entrance.position },
      kind: "entrance",
    });
    locations.push({
      id: "route-exit",
      regionId: navigation.exitTopologyRegionId,
      position: { ...geometry.exit.position },
      kind: "exit",
    });
  }

  for (const mapping of navigation.nodeMappings) {
    if (mapping.physicalComponentId === null) continue;
    locations.push({
      id: `route-node:${mapping.nodeId}`,
      regionId: mapping.nodeId,
      position: { ...mapping.anchor },
      kind: "topology-node",
    });
  }

  for (const connection of navigation.connections) {
    const fromNode = nodeById.get(connection.fromRegionId);
    const toNode = nodeById.get(connection.toRegionId);
    if (!fromNode || !toNode) {
      status = "incomplete";
      continue;
    }
    const fromLocationId = `route-passage:${connection.id}:from`;
    const toLocationId = `route-passage:${connection.id}:to`;
    const [fromPosition, toPosition] = passageSidePositions(
      connection.witness,
      crossingOffset,
      geometry.polarGrid?.center,
    );
    locations.push({
      id: fromLocationId,
      regionId: connection.fromRegionId,
      position: fromPosition,
      kind: "passage-side",
      connectionId: connection.id,
    });
    locations.push({
      id: toLocationId,
      regionId: connection.toRegionId,
      position: toPosition,
      kind: "passage-side",
      connectionId: connection.id,
    });
    const distanceMeters = Math.hypot(
      toPosition.x - fromPosition.x,
      toPosition.y - fromPosition.y,
    );
    passages.push({
      connectionId: connection.id,
      fromLocationId,
      toLocationId,
      distanceMeters,
      encounterOffsetMeters: crossingOffset,
      ...(connection.portalId ? { portalId: connection.portalId } : {}),
    });
    const edge = topology.edges.find(
      (candidate) =>
        (candidate.from === connection.fromRegionId &&
          candidate.to === connection.toRegionId) ||
        (candidate.to === connection.fromRegionId &&
          candidate.from === connection.toRegionId),
    );
    const interfaceCells = edge?.interface;
    const columns =
      topology.gridNodeIds?.reduce(
        (maximum, row) => Math.max(maximum, row.length),
        0,
      ) ?? 0;
    const columnDifference = interfaceCells
      ? Math.abs(interfaceCells.first.column - interfaceCells.second.column)
      : Math.abs(fromNode.column - toNode.column);
    const rowDifference = interfaceCells
      ? Math.abs(interfaceCells.first.row - interfaceCells.second.row)
      : Math.abs(fromNode.row - toNode.row);
    const sameRow = interfaceCells
      ? interfaceCells.first.row === interfaceCells.second.row
      : fromNode.row === toNode.row;
    const sameColumn = interfaceCells
      ? interfaceCells.first.column === interfaceCells.second.column
      : fromNode.column === toNode.column;
    const wrapsColumns = edge?.interface?.wrapColumns === true;
    const interfaceIsAdjacent = isOrthogonalPassageWitness(connection.witness)
      ? interfaceCells
        ? Math.abs(interfaceCells.first.row - interfaceCells.second.row) +
            Math.abs(
              interfaceCells.first.column - interfaceCells.second.column,
            ) ===
            1 && (connection.witness.axis === "vertical" ? sameRow : sameColumn)
        : connection.witness.axis === "vertical"
          ? sameRow && columnDifference === 1
          : sameColumn && rowDifference === 1
      : geometry.polarGrid?.ringAngularBoundariesRadians
        ? connection.witness.interfaceKind === "radial"
          ? sameRow &&
            (columnDifference === 1 ||
              (wrapsColumns && columns > 1 && columnDifference === columns - 1))
          : connection.witness.interfaceKind === "circular"
            ? rowDifference === 1
            : Math.abs(rowDifference) + Math.abs(columnDifference) === 1
        : connection.witness.interfaceKind === "radial"
          ? sameRow &&
            (columnDifference === 1 ||
              (wrapsColumns && columns > 1 && columnDifference === columns - 1))
          : connection.witness.interfaceKind === "circular"
            ? sameColumn && rowDifference === 1
            : Math.abs(rowDifference) + Math.abs(columnDifference) === 1;
    if (!interfaceIsAdjacent) {
      status = "incomplete";
    }
  }

  const exterior = navigationExterior.get(navigation);
  if (!exterior)
    throw new Error(
      "Validated navigation is missing its exterior isolation domain.",
    );
  const routeBoundsByRegion = new Map<string, Rectangle>();
  const polarLayout = geometry.polarGrid;
  const obstacles = [
    ...physicalObstacles(
      geometry,
      minimumPassageWidthMeters,
      polarLayout === undefined,
    ),
    ...exterior,
  ];
  const gridNodeIds =
    topology.gridNodeIds ?? geometry.gridAllocation?.gridNodeIds;
  if (gridNodeIds && !polarLayout) {
    for (let row = 0; row < gridNodeIds.length; row += 1) {
      for (
        let column = 0;
        column < (gridNodeIds[row]?.length ?? 0);
        column += 1
      ) {
        const regionId = gridNodeIds[row][column];
        const minX = axes.columnBoundaries[column];
        const maxX = axes.columnBoundaries[column + 1];
        const minY = axes.rowBoundaries[row];
        const maxY = axes.rowBoundaries[row + 1];
        if (
          !regionId ||
          minX === undefined ||
          maxX === undefined ||
          minY === undefined ||
          maxY === undefined
        )
          continue;
        const cellBounds = { minX, maxX, minY, maxY };
        const existing =
          routeBoundsByRegion.get(regionId) ??
          geometry.gridAllocation?.nodeBoundsById?.[regionId];
        routeBoundsByRegion.set(
          regionId,
          existing
            ? {
                minX: Math.min(existing.minX, cellBounds.minX),
                maxX: Math.max(existing.maxX, cellBounds.maxX),
                minY: Math.min(existing.minY, cellBounds.minY),
                maxY: Math.max(existing.maxY, cellBounds.maxY),
              }
            : cellBounds,
        );
      }
    }
  }
  if (polarLayout) {
    for (let row = 0; row < polarLayout.gridNodeIds.length; row += 1) {
      for (
        let column = 0;
        column < (polarLayout.gridNodeIds[row]?.length ?? 0);
        column += 1
      ) {
        const regionId = polarLayout.gridNodeIds[row]?.[column];
        const bounds = polarCellBounds(row, column, polarLayout);
        if (regionId && bounds) {
          const existing = routeBoundsByRegion.get(regionId);
          routeBoundsByRegion.set(
            regionId,
            existing
              ? {
                  minX: Math.min(existing.minX, bounds.minX),
                  maxX: Math.max(existing.maxX, bounds.maxX),
                  minY: Math.min(existing.minY, bounds.minY),
                  maxY: Math.max(existing.maxY, bounds.maxY),
                }
              : bounds,
          );
        }
      }
    }
  }
  const locationsByRegion = new Map<string, RouteLocation[]>();
  for (const location of locations) {
    const regionLocations = locationsByRegion.get(location.regionId) ?? [];
    regionLocations.push(location);
    locationsByRegion.set(location.regionId, regionLocations);
  }
  const travel: RouteTravel[] = [];
  const work = { count: 0 };
  for (const [regionId, regionLocations] of locationsByRegion) {
    const node = nodeById.get(regionId);
    if (!node) {
      status = "incomplete";
      continue;
    }
    const bounds = routeBoundsByRegion.get(regionId) ?? {
      minX: axes.columnBoundaries[node.column],
      maxX: axes.columnBoundaries[node.column + 1],
      minY: axes.rowBoundaries[node.row],
      maxY: axes.rowBoundaries[node.row + 1],
    };
    const polarHub =
      polarLayout?.gridNodeIds[0]?.[0] === node.id &&
      polarLayout.gridNodeIds[0]?.every((cellId) => cellId === node.id);
    const hubRadius = polarHub
      ? polarLayout?.radialBoundariesMeters[1]
      : undefined;
    const distances = shortestVisibilityDistances(
      bounds,
      obstacles,
      regionLocations,
      work,
      polarLayout
        ? (point) =>
            polarHub && hubRadius !== undefined
              ? Math.hypot(
                  point.x - polarLayout.center.x,
                  point.y - polarLayout.center.y,
                ) <=
                hubRadius + EPSILON
              : polarCellContainsPoint(
                  point,
                  node.row,
                  node.column,
                  polarLayout,
                )
        : undefined,
      polarLayout
        ? (start, end) =>
            (polarHub && hubRadius !== undefined
              ? Math.max(
                  Math.hypot(
                    start.x - polarLayout.center.x,
                    start.y - polarLayout.center.y,
                  ),
                  Math.hypot(
                    end.x - polarLayout.center.x,
                    end.y - polarLayout.center.y,
                  ),
                ) <=
                hubRadius + EPSILON
              : segmentInsidePolarCell(
                  start,
                  end,
                  node.row,
                  node.column,
                  polarLayout,
                )) &&
            segmentHasPhysicalClearance(
              start,
              end,
              geometry.walls,
              minimumPassageWidthMeters / 2,
            )
        : undefined,
      polarLayout
        ? polarHub
          ? undefined
          : (start, end) =>
              polarArcEdgeDistance(
                start,
                end,
                node.row,
                node.column,
                polarLayout,
                geometry.walls,
                minimumPassageWidthMeters / 2,
              )
        : undefined,
    );
    if (!distances) {
      status = "incomplete";
      continue;
    }
    for (
      let fromIndex = 0;
      fromIndex < regionLocations.length;
      fromIndex += 1
    ) {
      for (let toIndex = 0; toIndex < regionLocations.length; toIndex += 1) {
        if (fromIndex === toIndex) continue;
        const route = distances[fromIndex][toIndex];
        if (!route) {
          status = "incomplete";
          continue;
        }
        travel.push({
          fromLocationId: regionLocations[fromIndex].id,
          toLocationId: regionLocations[toIndex].id,
          distanceMeters: route.distanceMeters,
          waypoints: route.waypoints,
        });
      }
    }
  }
  return {
    status,
    locations,
    travel,
    passages,
  };
}

function freezePassageWitness(
  witness: PhysicalPassageWitness,
): ValidatedPassageWitness {
  if ("geometry" in witness && witness.geometry === "curved") {
    return Object.freeze({
      ...witness,
      position: Object.freeze({ ...witness.position }),
      normal: Object.freeze({ ...witness.normal }),
      tangent: Object.freeze({ ...witness.tangent }),
      span:
        witness.span.kind === "segment"
          ? Object.freeze({
              ...witness.span,
              start: Object.freeze({ ...witness.span.start }),
              end: Object.freeze({ ...witness.span.end }),
            })
          : Object.freeze({
              ...witness.span,
              center: Object.freeze({ ...witness.span.center }),
            }),
      sourceWallIds: Object.freeze([...witness.sourceWallIds]),
    });
  }
  return Object.freeze({
    ...witness,
    position: Object.freeze({ ...witness.position }),
  });
}

function mintValidatedNavigationArtifact(
  topology: IntendedTopology,
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
  navigation: PhysicalNavigation,
): ValidatedNavigationArtifact {
  const portals = Object.freeze(
    geometry.portals.map((portal) =>
      Object.freeze({
        id: portal.id,
        kind: "portal" as const,
        type: portal.type,
        position: Object.freeze({ ...portal.position }),
        widthMeters: portal.widthMeters,
        connectedRegionIds: Object.freeze([
          portal.connectedRegionIds[0],
          portal.connectedRegionIds[1],
        ]) as readonly [string, string],
        dependencies: Object.freeze([...portal.dependencies]),
      }),
    ),
  );
  const connections = Object.freeze(
    navigation.connections.map((connection) =>
      Object.freeze({
        id: connection.id,
        fromRegionId: connection.fromRegionId,
        toRegionId: connection.toRegionId,
        witness: freezePassageWitness(connection.witness),
        ...(connection.portalId ? { portalId: connection.portalId } : {}),
      }),
    ),
  );
  const nodeMappings = Object.freeze(
    navigation.nodeMappings.map((mapping) =>
      Object.freeze({
        nodeId: mapping.nodeId,
        anchor: Object.freeze({ ...mapping.anchor }),
        physicalComponentId: mapping.physicalComponentId,
      }),
    ),
  );
  const boundaryEvidence = Object.freeze(
    navigation.boundaryEvidence.map((boundary) =>
      Object.freeze({
        ...boundary,
        passageWitnesses: Object.freeze(
          boundary.passageWitnesses.map((witness) =>
            freezePassageWitness(witness),
          ),
        ),
        barrierWitness: boundary.barrierWitness
          ? freezePassageWitness(boundary.barrierWitness)
          : null,
      }),
    ),
  );
  const routeMetrics = buildRouteMetricData(
    topology,
    geometry,
    minimumPassageWidthMeters,
    navigation,
  );
  const artifact: ValidatedNavigationArtifact = Object.freeze({
    [validatedNavigationBrand]: true as const,
    candidateId: geometry.levelId,
    minimumPassageWidthMeters,
    regions: Object.freeze(topology.nodes.map((node) => node.id)),
    connections,
    portals,
    entranceRegionId: navigation.entranceTopologyRegionId!,
    exitRegionId: navigation.exitTopologyRegionId!,
    nodeMappings,
    boundaryEvidence,
    routeMetricStatus: routeMetrics.status,
    routeLocations: Object.freeze(
      routeMetrics.locations.map((location) =>
        Object.freeze({
          ...location,
          position: Object.freeze({ ...location.position }),
        }),
      ),
    ),
    routeTravel: Object.freeze(
      routeMetrics.travel.map((route) =>
        Object.freeze({
          ...route,
          waypoints: Object.freeze(
            route.waypoints.map((point) => Object.freeze({ ...point })),
          ),
        }),
      ),
    ),
    routePassages: Object.freeze(
      routeMetrics.passages.map((passage) => Object.freeze(passage)),
    ),
  });
  validatedNavigationArtifacts.add(artifact);
  return artifact;
}

export function isValidatedNavigationArtifact(
  value: unknown,
): value is ValidatedNavigationArtifact {
  return (
    typeof value === "object" &&
    value !== null &&
    validatedNavigationArtifacts.has(value)
  );
}
