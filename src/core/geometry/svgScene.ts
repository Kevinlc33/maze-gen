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
