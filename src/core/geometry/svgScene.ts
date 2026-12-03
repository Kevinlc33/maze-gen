import type { MazeGeometry } from "./models";

export interface SvgWall {
  id: string;
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}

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

export type PortalOrientation = "horizontal" | "vertical";

export function derivePortalOrientation(
  geometry: MazeGeometry,
  portal: MazeGeometry["portals"][number],
): PortalOrientation {
  const centers = geometry.gridAllocation?.nodeCentersById;
  const [fromId, toId] = portal.connectedRegionIds;
  if (centers?.[fromId] && centers[toId]) {
    const from = centers[fromId];
    const to = centers[toId];
    return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)
      ? "vertical"
      : "horizontal";
  }
  const nearestWall = geometry.walls
    .map((wall) => {
      const dx = wall.end.x - wall.start.x;
      const dy = wall.end.y - wall.start.y;
      const length = Math.hypot(dx, dy);
      const t =
        length > 0
          ? Math.max(
              0,
              Math.min(
                1,
                ((portal.position.x - wall.start.x) * dx +
                  (portal.position.y - wall.start.y) * dy) /
                  (length * length),
              ),
            )
          : 0;
      const x = wall.start.x + t * dx;
      const y = wall.start.y + t * dy;
      return {
        wall,
        distance: Math.hypot(
          portal.position.x - x,
          portal.position.y - y,
        ),
      };
    })
    .sort((left, right) => left.distance - right.distance)[0]?.wall;
  if (nearestWall) {
    return Math.abs(nearestWall.end.x - nearestWall.start.x) >=
      Math.abs(nearestWall.end.y - nearestWall.start.y)
      ? "horizontal"
      : "vertical";
  }
  return "vertical";
}

export function buildSvgScene(geometry: MazeGeometry): SvgScene {
  return {
    widthMeters: geometry.boundsWidthMeters,
    depthMeters: geometry.boundsDepthMeters,
    solidRegions: geometry.solidRegions.map((region) => ({
      ...region,
      bounds: { ...region.bounds },
    })),
    walls: geometry.walls.map((wall) => ({
      id: wall.id,
      kind: "line" as const,
      x1: wall.start.x,
      y1: wall.start.y,
      x2: wall.end.x,
      y2: wall.end.y,
      width: wall.thicknessMeters,
    })),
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
