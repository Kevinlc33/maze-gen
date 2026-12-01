import type { MazeGeometry } from "./models";

export type SvgWall =
  | {
      id: string;
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      width: number;
    }
  | { id: string; kind: "path"; d: string; width: number };

export interface SvgScene {
  widthMeters: number;
  depthMeters: number;
  walls: SvgWall[];
  solidRegions: MazeGeometry["solidRegions"];
  chambers: MazeGeometry["chambers"];
  portals: MazeGeometry["portals"];
  entrance: MazeGeometry["entrance"];
  exit: MazeGeometry["exit"];
}

function coordinate(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

function point(
  center: { x: number; y: number },
  radius: number,
  angle: number,
) {
  return {
    x: coordinate(center.x + radius * coordinate(Math.cos(angle))),
    y: coordinate(center.y + radius * coordinate(Math.sin(angle))),
  };
}

function arcPath(
  center: { x: number; y: number },
  radius: number,
  start: number,
  end: number,
): string {
  const sweep = end - start;
  if (!Number.isFinite(sweep) || Math.abs(sweep) > 2 * Math.PI || sweep === 0) {
    throw new RangeError(
      "Circular walls require a nonzero arc of at most one revolution.",
    );
  }
  const startPoint = point(center, radius, start);
  const endPoint = point(center, radius, end);
  const direction = sweep > 0 ? 1 : 0;
  const arc = (target: { x: number; y: number }, large: number) =>
    `A ${radius} ${radius} 0 ${large} ${direction} ${target.x} ${target.y}`;
  if (Math.abs(sweep) === 2 * Math.PI) {
    const midpoint = point(center, radius, start + sweep / 2);
    return `M ${startPoint.x} ${startPoint.y} ${arc(midpoint, 0)} ${arc(endPoint, 0)}`;
  }
  return `M ${startPoint.x} ${startPoint.y} ${arc(endPoint, Math.abs(sweep) > Math.PI ? 1 : 0)}`;
}

export function buildSvgScene(geometry: MazeGeometry): SvgScene {
  return {
    widthMeters: geometry.boundsWidthMeters,
    depthMeters: geometry.boundsDepthMeters,
    solidRegions: geometry.solidRegions.map((region) => ({
      ...region,
      bounds: { ...region.bounds },
    })),
    walls: geometry.walls.map((wall): SvgWall =>
      wall.kind === "straight"
        ? {
            id: wall.id,
            kind: "line",
            x1: wall.start.x,
            y1: wall.start.y,
            x2: wall.end.x,
            y2: wall.end.y,
            width: wall.thicknessMeters,
          }
        : {
            id: wall.id,
            kind: "path",
            d: arcPath(
              wall.center,
              wall.radiusMeters,
              wall.startAngleRadians,
              wall.endAngleRadians,
            ),
            width: wall.thicknessMeters,
          },
    ),
    chambers: geometry.chambers.map((chamber) => ({
      ...chamber,
      points: chamber.points.map((vertex) => ({ ...vertex })),
    })),
    portals: geometry.portals.map((portal) => ({
      ...portal,
      position: { ...portal.position },
      connectedRegionIds: [...portal.connectedRegionIds],
      dependencies: [...portal.dependencies],
    })),
    entrance: {
      ...geometry.entrance,
      position: { ...geometry.entrance.position },
    },
    exit: { ...geometry.exit, position: { ...geometry.exit.position } },
  };
}
