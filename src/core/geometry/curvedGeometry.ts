import {
  arc as flattenArc,
  point as flattenPoint,
  segment as flattenSegment,
  Utils as flattenUtils,
} from "@flatten-js/core";
import type { Point2D } from "../domain/types";
import type { CircularWall, StraightWall, Wall } from "./models";
import { GEOMETRY_EPSILON_METERS } from "./precision";

const EPSILON = GEOMETRY_EPSILON_METERS;
const FULL_TURN = 2 * Math.PI;

export interface GeometryBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type WallIntersection =
  | { kind: "disjoint"; clearanceMeters: number }
  | { kind: "endpoint-join"; point: Point2D }
  | { kind: "unresolved-overlap"; clearanceMeters: number };

export interface WallIntersectionIssue {
  firstWallId: string;
  secondWallId: string;
  clearanceMeters: number;
}

function distance(first: Point2D, second: Point2D): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function endpoint(wall: Wall, start: boolean): Point2D {
  if (wall.kind === "straight") return start ? wall.start : wall.end;
  const angle = start ? wall.startAngleRadians : wall.endAngleRadians;
  return {
    x: wall.center.x + wall.radiusMeters * Math.cos(angle),
    y: wall.center.y + wall.radiusMeters * Math.sin(angle),
  };
}

function withFlattenTolerance<T>(operation: () => T): T {
  const previousTolerance = flattenUtils.getTolerance();
  flattenUtils.setTolerance(EPSILON);
  try {
    return operation();
  } finally {
    flattenUtils.setTolerance(previousTolerance);
  }
}

function flattenCenterline(wall: Wall) {
  if (wall.kind === "straight") {
    return flattenSegment(
      flattenPoint(wall.start.x, wall.start.y),
      flattenPoint(wall.end.x, wall.end.y),
    );
  }
  return flattenArc(
    flattenPoint(wall.center.x, wall.center.y),
    wall.radiusMeters,
    wall.startAngleRadians,
    wall.endAngleRadians,
    wall.endAngleRadians - wall.startAngleRadians > 0,
  );
}

export function wallFootprintContainsPoint(
  wall: Wall,
  point: Point2D,
): boolean {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(wall.thicknessMeters) ||
    wall.thicknessMeters <= 0
  )
    return false;
  const halfThickness = wall.thicknessMeters / 2;
  if (wall.kind === "straight") {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (!Number.isFinite(length) || length <= EPSILON) return false;
    const projection =
      ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) /
      (length * length);
    const perpendicularDistance =
      Math.abs(
        dx * (wall.start.y - point.y) - (wall.start.x - point.x) * dy,
      ) / length;
    return (
      projection >= -EPSILON &&
      projection <= 1 + EPSILON &&
      perpendicularDistance <= halfThickness + EPSILON
    );
  }
  const sweep = arcSweepRadians(wall);
  if (
    sweep === null ||
    !Number.isFinite(wall.radiusMeters) ||
    wall.radiusMeters <= 0 ||
    !Number.isFinite(wall.center.x) ||
    !Number.isFinite(wall.center.y)
  )
    return false;
  const dx = point.x - wall.center.x;
  const dy = point.y - wall.center.y;
  const radialDistance = Math.hypot(dx, dy);
  const outerRadius = wall.radiusMeters + halfThickness;
  const innerRadius = wall.radiusMeters - halfThickness;
  if (
    radialDistance >= Math.max(0, innerRadius) - EPSILON &&
    radialDistance <= outerRadius + EPSILON &&
    pointOnArc(wall, Math.atan2(dy, dx), EPSILON / wall.radiusMeters)
  )
    return true;
  if (Math.abs(sweep) === FULL_TURN) return false;
  const startOuter = pointAtArc(
    { ...wall, radiusMeters: outerRadius },
    wall.startAngleRadians,
  );
  const endOuter = pointAtArc(
    { ...wall, radiusMeters: outerRadius },
    wall.endAngleRadians,
  );
  const startInner =
    innerRadius > 0
      ? pointAtArc(
          { ...wall, radiusMeters: innerRadius },
          wall.startAngleRadians,
        )
      : wall.center;
  const endInner =
    innerRadius > 0
      ? pointAtArc(
          { ...wall, radiusMeters: innerRadius },
          wall.endAngleRadians,
        )
      : wall.center;
  return (
    pointSegmentDistance(point, startInner, startOuter) <= EPSILON ||
    pointSegmentDistance(point, endInner, endOuter) <= EPSILON
  );
}

export function wallCenterlineIntersections(
  first: Wall,
  second: Wall,
): Point2D[] {
  return withFlattenTolerance(() =>
    flattenCenterline(first)
      .intersect(flattenCenterline(second))
      .map(({ x, y }) => ({ x, y }))
      .filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))
      .sort((left, right) => left.x - right.x || left.y - right.y)
      .filter(
        (point, index, points) =>
          index === 0 || distance(point, points[index - 1]!) > EPSILON,
      ),
  );
}

export function pointOnWallCenterline(wall: Wall, point: Point2D): boolean {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  return withFlattenTolerance(() =>
    flattenCenterline(wall).contains(flattenPoint(point.x, point.y)),
  );
}

function centerlinesOverlap(first: Wall, second: Wall): boolean {
  if (
    first.kind === "circular" &&
    second.kind === "circular" &&
    distance(first.center, second.center) <= EPSILON &&
    Math.abs(first.radiusMeters - second.radiusMeters) <= EPSILON
  ) {
    const sharedEndpoints = [true, false].flatMap((firstStart) =>
      [true, false]
        .map((secondStart) => ({
          first: endpoint(first, firstStart),
          second: endpoint(second, secondStart),
        }))
        .filter(
          ({ first: left, second: right }) => distance(left, right) <= EPSILON,
        )
        .map(({ first: point }) => point),
    );
    const candidateAngles = [
      first.startAngleRadians,
      first.endAngleRadians,
      (first.startAngleRadians + first.endAngleRadians) / 2,
      second.startAngleRadians,
      second.endAngleRadians,
      (second.startAngleRadians + second.endAngleRadians) / 2,
    ];
    return candidateAngles.some((angle) => {
      if (!pointOnArc(first, angle) || !pointOnArc(second, angle)) return false;
      const overlapPoint = pointAtArc(first, angle);
      return sharedEndpoints.every(
        (sharedEndpoint) => distance(overlapPoint, sharedEndpoint) > EPSILON,
      );
    });
  }
  return false;
}

export function arcSweepRadians(wall: CircularWall): number | null {
  const sweep = wall.endAngleRadians - wall.startAngleRadians;
  return Number.isFinite(sweep) && sweep !== 0 && Math.abs(sweep) <= FULL_TURN
    ? sweep
    : null;
}

export function pointOnArc(
  wall: CircularWall,
  angle: number,
  tolerance = EPSILON,
): boolean {
  const sweep = arcSweepRadians(wall);
  if (sweep === null || !Number.isFinite(angle)) return false;
  if (Math.abs(sweep) === FULL_TURN) return true;
  const direction = Math.sign(sweep);
  const traveled =
    direction > 0
      ? (((angle - wall.startAngleRadians) % FULL_TURN) + FULL_TURN) % FULL_TURN
      : (((wall.startAngleRadians - angle) % FULL_TURN) + FULL_TURN) %
        FULL_TURN;
  return traveled <= Math.abs(sweep) + tolerance;
}

export function pointAtArc(wall: CircularWall, angle: number): Point2D {
  return {
    x: wall.center.x + wall.radiusMeters * Math.cos(angle),
    y: wall.center.y + wall.radiusMeters * Math.sin(angle),
  };
}

export function circularWallBounds(wall: CircularWall): GeometryBounds {
  const sweep = arcSweepRadians(wall);
  if (sweep === null || wall.radiusMeters <= 0 || wall.thicknessMeters <= 0) {
    throw new RangeError("Circular wall dimensions and sweep must be valid.");
  }
  const outer = wall.radiusMeters + wall.thicknessMeters / 2;
  const inner = Math.max(0, wall.radiusMeters - wall.thicknessMeters / 2);
  const angles = [
    wall.startAngleRadians,
    wall.endAngleRadians,
    0,
    Math.PI / 2,
    Math.PI,
    (3 * Math.PI) / 2,
  ].filter(
    (angle, index) =>
      index < 2 || pointOnArc(wall, angle, EPSILON / wall.radiusMeters),
  );
  const points = angles.flatMap((angle) => [
    {
      x: wall.center.x + outer * Math.cos(angle),
      y: wall.center.y + outer * Math.sin(angle),
    },
    {
      x: wall.center.x + inner * Math.cos(angle),
      y: wall.center.y + inner * Math.sin(angle),
    },
  ]);
  return {
    minX: Math.min(...points.map(({ x }) => x)),
    minY: Math.min(...points.map(({ y }) => y)),
    maxX: Math.max(...points.map(({ x }) => x)),
    maxY: Math.max(...points.map(({ y }) => y)),
  };
}

export function circularWallIntersectsBounds(
  wall: CircularWall,
  bounds: GeometryBounds,
): boolean {
  const sweep = arcSweepRadians(wall);
  if (sweep === null || wall.radiusMeters <= 0 || wall.thicknessMeters <= 0)
    return false;
  const contains = (point: Point2D) =>
    point.x >= bounds.minX - EPSILON &&
    point.x <= bounds.maxX + EPSILON &&
    point.y >= bounds.minY - EPSILON &&
    point.y <= bounds.maxY + EPSILON;
  if (contains(endpoint(wall, true)) || contains(endpoint(wall, false)))
    return true;
  if (
    [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].some(
      (angle) =>
        pointOnArc(wall, angle, EPSILON / wall.radiusMeters) &&
        contains(pointAtArc(wall, angle)),
    )
  )
    return true;
  const corners = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];
  const edges = corners.map((start, index) => ({
    start,
    end: corners[(index + 1) % corners.length] ?? start,
  }));
  return edges.some(({ start, end }) => {
    const edge: StraightWall = {
      id: "bounds-edge",
      kind: "straight",
      start,
      end,
      thicknessMeters: 0,
    };
    return (
      straightArcDistance(edge, wall) <= wall.thicknessMeters / 2 + EPSILON
    );
  });
}

export function isOnConstructionIncrement(
  value: number,
  incrementMeters: number | null,
): boolean {
  if (incrementMeters === null) return true;
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(incrementMeters) ||
    incrementMeters <= 0
  ) {
    return false;
  }
  const increments = value / incrementMeters;
  return (
    Number.isFinite(increments) &&
    Math.abs(increments - Math.round(increments)) <=
      1e-7 * Math.max(1, Math.abs(increments))
  );
}

export function validateCircularWall(
  wall: CircularWall,
  incrementMeters: number | null,
  bounds?: { widthMeters: number; depthMeters: number },
): string[] {
  const issues: string[] = [];
  const sweep = arcSweepRadians(wall);
  if (
    !Number.isFinite(wall.center.x) ||
    !Number.isFinite(wall.center.y) ||
    !Number.isFinite(wall.radiusMeters) ||
    !Number.isFinite(wall.thicknessMeters) ||
    !Number.isFinite(wall.startAngleRadians) ||
    !Number.isFinite(wall.endAngleRadians) ||
    wall.radiusMeters <= 0 ||
    wall.thicknessMeters <= 0 ||
    wall.radiusMeters <= wall.thicknessMeters / 2 ||
    sweep === null
  ) {
    return [
      "Circular wall must have finite positive dimensions and a valid nonzero sweep no larger than one revolution.",
    ];
  }
  if (
    !isOnConstructionIncrement(wall.center.x, incrementMeters) ||
    !isOnConstructionIncrement(wall.center.y, incrementMeters) ||
    !isOnConstructionIncrement(wall.radiusMeters, incrementMeters) ||
    !isOnConstructionIncrement(wall.thicknessMeters, incrementMeters)
  ) {
    issues.push(
      "Circular wall center, radius, and thickness must lie on the configured construction increment.",
    );
  }
  if (bounds) {
    const footprint = circularWallBounds(wall);
    if (
      footprint.minX < -EPSILON ||
      footprint.minY < -EPSILON ||
      footprint.maxX > bounds.widthMeters + EPSILON ||
      footprint.maxY > bounds.depthMeters + EPSILON
    ) {
      issues.push("Circular wall footprint extends outside the design bounds.");
    }
  }
  return issues;
}

function pointSegmentDistance(
  point: Point2D,
  start: Point2D,
  end: Point2D,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const ratio =
    lengthSquared <= EPSILON * EPSILON
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - start.x) * dx + (point.y - start.y) * dy) /
              lengthSquared,
          ),
        );
  return distance(point, { x: start.x + ratio * dx, y: start.y + ratio * dy });
}

function pointArcDistance(point: Point2D, wall: CircularWall): number {
  const angle = Math.atan2(point.y - wall.center.y, point.x - wall.center.x);
  const radialDistance = Math.abs(
    distance(point, wall.center) - wall.radiusMeters,
  );
  if (pointOnArc(wall, angle)) return radialDistance;
  return Math.min(
    distance(point, endpoint(wall, true)),
    distance(point, endpoint(wall, false)),
  );
}

function segmentCircleIntersections(
  start: Point2D,
  end: Point2D,
  wall: CircularWall,
): Point2D[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const fx = start.x - wall.center.x;
  const fy = start.y - wall.center.y;
  const a = dx * dx + dy * dy;
  if (a <= EPSILON * EPSILON) return [];
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - wall.radiusMeters * wall.radiusMeters;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < -EPSILON) return [];
  const root = Math.sqrt(Math.max(0, discriminant));
  return [-1, 1]
    .map((sign) => (-b + sign * root) / (2 * a))
    .filter(
      (ratio, index, values) =>
        ratio >= -EPSILON &&
        ratio <= 1 + EPSILON &&
        values.findIndex((other) => Math.abs(ratio - other) <= EPSILON) ===
          index,
    )
    .map((ratio) => ({
      x: start.x + ratio * dx,
      y: start.y + ratio * dy,
    }))
    .filter((point) =>
      pointOnArc(
        wall,
        Math.atan2(point.y - wall.center.y, point.x - wall.center.x),
      ),
    );
}

function straightArcDistance(
  straight: StraightWall,
  arc: CircularWall,
): number {
  if (segmentCircleIntersections(straight.start, straight.end, arc).length > 0)
    return 0;
  const segmentX = straight.end.x - straight.start.x;
  const segmentY = straight.end.y - straight.start.y;
  const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
  const projectionRatio =
    segmentLengthSquared <= EPSILON * EPSILON
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((arc.center.x - straight.start.x) * segmentX +
              (arc.center.y - straight.start.y) * segmentY) /
              segmentLengthSquared,
          ),
        );
  const centerProjection = {
    x: straight.start.x + projectionRatio * segmentX,
    y: straight.start.y + projectionRatio * segmentY,
  };
  return Math.min(
    pointArcDistance(straight.start, arc),
    pointArcDistance(straight.end, arc),
    pointArcDistance(centerProjection, arc),
    pointSegmentDistance(endpoint(arc, true), straight.start, straight.end),
    pointSegmentDistance(endpoint(arc, false), straight.start, straight.end),
  );
}

function circleIntersections(
  first: CircularWall,
  second: CircularWall,
): Point2D[] {
  const dx = second.center.x - first.center.x;
  const dy = second.center.y - first.center.y;
  const centerDistance = Math.hypot(dx, dy);
  if (
    centerDistance <= EPSILON ||
    centerDistance > first.radiusMeters + second.radiusMeters + EPSILON ||
    centerDistance <
      Math.abs(first.radiusMeters - second.radiusMeters) - EPSILON
  ) {
    return [];
  }
  const along =
    (first.radiusMeters ** 2 - second.radiusMeters ** 2 + centerDistance ** 2) /
    (2 * centerDistance);
  const heightSquared = first.radiusMeters ** 2 - along ** 2;
  if (heightSquared < -EPSILON) return [];
  const height = Math.sqrt(Math.max(0, heightSquared));
  const base = {
    x: first.center.x + (along * dx) / centerDistance,
    y: first.center.y + (along * dy) / centerDistance,
  };
  const offsetX = (-dy * height) / centerDistance;
  const offsetY = (dx * height) / centerDistance;
  return [
    { x: base.x + offsetX, y: base.y + offsetY },
    { x: base.x - offsetX, y: base.y - offsetY },
  ].filter(
    (point) =>
      pointOnArc(
        first,
        Math.atan2(point.y - first.center.y, point.x - first.center.x),
      ) &&
      pointOnArc(
        second,
        Math.atan2(point.y - second.center.y, point.x - second.center.x),
      ),
  );
}

function arcArcDistance(first: CircularWall, second: CircularWall): number {
  if (circleIntersections(first, second).length > 0) return 0;
  const candidates = [
    pointArcDistance(endpoint(first, true), second),
    pointArcDistance(endpoint(first, false), second),
    pointArcDistance(endpoint(second, true), first),
    pointArcDistance(endpoint(second, false), first),
  ];
  const centerAngle = Math.atan2(
    second.center.y - first.center.y,
    second.center.x - first.center.x,
  );
  const firstAngles = [centerAngle, centerAngle + Math.PI];
  const secondAngles = [centerAngle, centerAngle + Math.PI];
  for (const firstAngle of firstAngles) {
    if (!pointOnArc(first, firstAngle)) continue;
    const firstPoint = pointAtArc(first, firstAngle);
    candidates.push(pointArcDistance(firstPoint, second));
  }
  for (const secondAngle of secondAngles) {
    if (!pointOnArc(second, secondAngle)) continue;
    const secondPoint = pointAtArc(second, secondAngle);
    candidates.push(pointArcDistance(secondPoint, first));
  }
  if (distance(first.center, second.center) <= EPSILON) {
    const hasSharedAngle = [
      first.startAngleRadians,
      first.endAngleRadians,
      second.startAngleRadians,
      second.endAngleRadians,
      0,
    ].some((angle) => pointOnArc(first, angle) && pointOnArc(second, angle));
    if (hasSharedAngle) {
      candidates.push(Math.abs(first.radiusMeters - second.radiusMeters));
    }
  }
  return Math.min(...candidates);
}

function wallCenterlineDistance(first: Wall, second: Wall): number {
  if (first.kind === "straight" && second.kind === "circular")
    return straightArcDistance(first, second);
  if (first.kind === "circular" && second.kind === "straight")
    return straightArcDistance(second, first);
  if (first.kind === "circular" && second.kind === "circular")
    return arcArcDistance(first, second);
  const a = first as StraightWall;
  const b = second as StraightWall;
  const cross = (origin: Point2D, left: Point2D, right: Point2D) =>
    (left.x - origin.x) * (right.y - origin.y) -
    (left.y - origin.y) * (right.x - origin.x);
  const orientation = (value: number) =>
    value > EPSILON ? 1 : value < -EPSILON ? -1 : 0;
  const onSegment = (start: Point2D, end: Point2D, point: Point2D) =>
    point.x >= Math.min(start.x, end.x) - EPSILON &&
    point.x <= Math.max(start.x, end.x) + EPSILON &&
    point.y >= Math.min(start.y, end.y) - EPSILON &&
    point.y <= Math.max(start.y, end.y) + EPSILON;
  const firstCross = cross(a.start, a.end, b.start);
  const secondCross = cross(a.start, a.end, b.end);
  const thirdCross = cross(b.start, b.end, a.start);
  const fourthCross = cross(b.start, b.end, a.end);
  const firstSide = orientation(firstCross);
  const secondSide = orientation(secondCross);
  const thirdSide = orientation(thirdCross);
  const fourthSide = orientation(fourthCross);
  if (
    (firstSide !== secondSide &&
      thirdSide !== fourthSide &&
      firstSide !== 0 &&
      secondSide !== 0 &&
      thirdSide !== 0 &&
      fourthSide !== 0) ||
    (firstSide === 0 && onSegment(a.start, a.end, b.start)) ||
    (secondSide === 0 && onSegment(a.start, a.end, b.end)) ||
    (thirdSide === 0 && onSegment(b.start, b.end, a.start)) ||
    (fourthSide === 0 && onSegment(b.start, b.end, a.end))
  ) {
    return 0;
  }
  return Math.min(
    pointSegmentDistance(a.start, b.start, b.end),
    pointSegmentDistance(a.end, b.start, b.end),
    pointSegmentDistance(b.start, a.start, a.end),
    pointSegmentDistance(b.end, a.start, a.end),
  );
}

function wallFootprintBoundaryWalls(wall: Wall): Wall[] {
  if (wall.kind === "straight") {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length <= EPSILON) return [];
    const offsetX = (-dy / length) * (wall.thicknessMeters / 2);
    const offsetY = (dx / length) * (wall.thicknessMeters / 2);
    const corners = [
      { x: wall.start.x + offsetX, y: wall.start.y + offsetY },
      { x: wall.end.x + offsetX, y: wall.end.y + offsetY },
      { x: wall.end.x - offsetX, y: wall.end.y - offsetY },
      { x: wall.start.x - offsetX, y: wall.start.y - offsetY },
    ];
    return corners.map((start, index) => ({
      id: `${wall.id}-footprint-edge-${index}`,
      kind: "straight",
      start,
      end: corners[(index + 1) % corners.length]!,
      thicknessMeters: 0,
    }));
  }
  const outerRadius = wall.radiusMeters + wall.thicknessMeters / 2;
  const innerRadius = wall.radiusMeters - wall.thicknessMeters / 2;
  const outer: CircularWall = {
    ...wall,
    id: `${wall.id}-outer-surface`,
    radiusMeters: outerRadius,
    thicknessMeters: 0,
  };
  if (Math.abs(wall.endAngleRadians - wall.startAngleRadians) === FULL_TURN) {
    return innerRadius > EPSILON
      ? [
          outer,
          {
            ...wall,
            id: `${wall.id}-inner-surface`,
            radiusMeters: innerRadius,
            startAngleRadians: wall.endAngleRadians,
            endAngleRadians: wall.startAngleRadians,
            thicknessMeters: 0,
          },
        ]
      : [outer];
  }
  const inner: CircularWall | null =
    innerRadius > EPSILON
      ? {
          ...wall,
          id: `${wall.id}-inner-surface`,
          radiusMeters: innerRadius,
          startAngleRadians: wall.endAngleRadians,
          endAngleRadians: wall.startAngleRadians,
          thicknessMeters: 0,
        }
      : null;
  const startOuter = endpoint(outer, true);
  const endOuter = endpoint(outer, false);
  const startInner = inner ? endpoint(inner, false) : wall.center;
  const endInner = inner ? endpoint(inner, true) : wall.center;
  const cap = (
    id: string,
    start: Point2D,
    end: Point2D,
  ): StraightWall => ({
    id,
    kind: "straight",
    start,
    end,
    thicknessMeters: 0,
  });
  return [
    outer,
    ...(inner ? [inner] : []),
    cap(`${wall.id}-start-cap`, startInner, startOuter),
    cap(`${wall.id}-end-cap`, endOuter, endInner),
  ];
}

function pointWallFootprintDistance(point: Point2D, wall: Wall): number {
  if (wallFootprintContainsPoint(wall, point)) return -EPSILON;
  return Math.min(
    ...wallFootprintBoundaryWalls(wall).map((boundary) =>
      boundary.kind === "straight"
        ? pointSegmentDistance(point, boundary.start, boundary.end)
        : pointArcDistance(point, boundary),
    ),
  );
}

function segmentWallFootprintDistance(
  start: Point2D,
  end: Point2D,
  wall: Wall,
): number {
  if (
    wallFootprintContainsPoint(wall, start) ||
    wallFootprintContainsPoint(wall, end)
  ) {
    return 0;
  }
  const path: StraightWall = {
    id: "clearance-query",
    kind: "straight",
    start,
    end,
    thicknessMeters: 0,
  };
  return wallPathFootprintDistance(path, wall);
}

function wallPathFootprintDistance(path: Wall, wall: Wall): number {
  const pathPoints =
    path.kind === "straight"
      ? [path.start, path.end]
      : [
          endpoint(path, true),
          pointAtArc(
            path,
            (path.startAngleRadians + path.endAngleRadians) / 2,
          ),
          endpoint(path, false),
        ];
  if (pathPoints.some((point) => wallFootprintContainsPoint(wall, point)))
    return 0;
  const boundaries = wallFootprintBoundaryWalls(wall);
  let minimumDistance = Number.POSITIVE_INFINITY;
  for (const boundary of boundaries) {
    if (wallCenterlineIntersections(path, boundary).length > 0) return 0;
    minimumDistance = Math.min(
      minimumDistance,
      wallCenterlineDistance(path, boundary),
    );
  }
  return minimumDistance;
}

export function wallClearanceAtPoint(point: Point2D, wall: Wall): number {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(wall.thicknessMeters) ||
    wall.thicknessMeters < 0
  ) {
    return Number.NEGATIVE_INFINITY;
  }
  return pointWallFootprintDistance(point, wall);
}

export function wallCenterlineClearanceMeters(
  first: Wall,
  second: Wall,
): number {
  return (
    wallCenterlineDistance(first, second) -
    (first.thicknessMeters + second.thicknessMeters) / 2
  );
}

export function classifyWallIntersection(
  first: Wall,
  second: Wall,
): WallIntersection {
  const clearanceMeters = wallCenterlineClearanceMeters(first, second);
  const intersections = wallCenterlineIntersections(first, second);
  const overlappingCenterlines = centerlinesOverlap(first, second);
  if (
    clearanceMeters > EPSILON &&
    intersections.length === 0 &&
    !overlappingCenterlines
  ) {
    return { kind: "disjoint", clearanceMeters };
  }
  const sharedEndpoint = [true, false]
    .flatMap((firstStart) =>
      [true, false].map((secondStart) => ({
        first: endpoint(first, firstStart),
        second: endpoint(second, secondStart),
      })),
    )
    .find(({ first: left, second: right }) => distance(left, right) <= EPSILON);
  if (
    sharedEndpoint &&
    intersections.every(
      (intersection) => distance(intersection, sharedEndpoint.first) <= EPSILON,
    ) &&
    !overlappingCenterlines
  )
    return { kind: "endpoint-join", point: sharedEndpoint.first };
  return {
    kind: "unresolved-overlap",
    clearanceMeters: Math.min(0, clearanceMeters),
  };
}

export function findUnresolvedWallIntersections(
  walls: readonly Wall[],
): WallIntersectionIssue[] {
  const issues: WallIntersectionIssue[] = [];
  for (let firstIndex = 0; firstIndex < walls.length; firstIndex += 1) {
    const first = walls[firstIndex];
    if (!first) continue;
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < walls.length;
      secondIndex += 1
    ) {
      const second = walls[secondIndex];
      if (!second) continue;
      const intersection = classifyWallIntersection(first, second);
      if (intersection.kind === "unresolved-overlap") {
        issues.push({
          firstWallId: first.id,
          secondWallId: second.id,
          clearanceMeters: intersection.clearanceMeters,
        });
      }
    }
  }
  return issues;
}

export function segmentHasPhysicalClearance(
  start: Point2D,
  end: Point2D,
  walls: readonly Wall[],
  minimumClearanceMeters: number,
): boolean {
  if (
    !Number.isFinite(minimumClearanceMeters) ||
    minimumClearanceMeters < 0 ||
    ![start.x, start.y, end.x, end.y].every(Number.isFinite)
  ) {
    return false;
  }
  return walls.every(
    (wall) =>
      segmentWallFootprintDistance(start, end, wall) >=
      minimumClearanceMeters - EPSILON,
  );
}

export function arcPathHasPhysicalClearance(
  center: Point2D,
  radiusMeters: number,
  startAngleRadians: number,
  endAngleRadians: number,
  walls: readonly Wall[],
  minimumClearanceMeters: number,
): boolean {
  if (
    ![center.x, center.y, radiusMeters, startAngleRadians, endAngleRadians].every(
      Number.isFinite,
    ) ||
    radiusMeters <= 0 ||
    endAngleRadians === startAngleRadians ||
    Math.abs(endAngleRadians - startAngleRadians) > FULL_TURN ||
    !Number.isFinite(minimumClearanceMeters) ||
    minimumClearanceMeters < 0
  ) {
    return false;
  }
  const path: CircularWall = {
    id: "arc-clearance-query",
    kind: "circular",
    center,
    radiusMeters,
    startAngleRadians,
    endAngleRadians,
    thicknessMeters: 0,
  };
  return walls.every(
    (wall) =>
      wallPathFootprintDistance(path, wall) >=
      minimumClearanceMeters - EPSILON,
  );
}
