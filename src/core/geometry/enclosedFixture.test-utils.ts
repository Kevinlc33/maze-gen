import type { MazeGeometry, StraightWall } from "./models";

export function encloseFixture(geometry: MazeGeometry): MazeGeometry {
  const width = geometry.boundsWidthMeters;
  const depth = geometry.boundsDepthMeters;
  const entranceY = geometry.entrance.position.y;
  const exitY = geometry.exit.position.y;
  const wall = (
    id: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): StraightWall => ({
    id,
    kind: "straight",
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thicknessMeters: 1,
  });
  return {
    ...geometry,
    walls: [
      ...geometry.walls,
      wall("fixture-north", 0.5, 0.5, width - 0.5, 0.5),
      wall("fixture-south", 0.5, depth - 0.5, width - 0.5, depth - 0.5),
      wall("fixture-west-north", 0.5, 0.5, 0.5, entranceY - 1),
      wall("fixture-west-south", 0.5, entranceY + 1, 0.5, depth - 0.5),
      wall("fixture-east-north", width - 0.5, 0.5, width - 0.5, exitY - 1),
      wall(
        "fixture-east-south",
        width - 0.5,
        exitY + 1,
        width - 0.5,
        depth - 0.5,
      ),
    ],
    entrance: { ...geometry.entrance, position: { x: 0, y: entranceY } },
    exit: { ...geometry.exit, position: { x: width, y: exitY } },
  };
}
