import { describe, expect, it } from "vitest";
import type { MazeGeometry } from "./models";
import { buildSvgScene } from "./svgScene";

describe("physical SVG scene", () => {
  it("preserves physical dimensions and straight-wall thickness", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "reference",
      boundsWidthMeters: 20,
      boundsDepthMeters: 10,
      walls: [
        {
          id: "straight",
          kind: "straight",
          start: { x: 1, y: 2 },
          end: { x: 5, y: 2 },
          thicknessMeters: 0.5,
        },
      ],
      solidRegions: [
        {
          id: "solid",
          kind: "rectangle",
          bounds: { minX: 6, maxX: 8, minY: 6, maxY: 8 },
        },
      ],
      chambers: [],
      portals: [],
      entrance: {
        id: "in",
        kind: "entrance",
        position: { x: 1, y: 1 },
        connectedRegionId: "a",
      },
      exit: {
        id: "out",
        kind: "exit",
        position: { x: 19, y: 9 },
        connectedRegionId: "b",
      },
    };
    const before = structuredClone(geometry);
    const scene = buildSvgScene(geometry);

    expect(scene).toEqual({
      widthMeters: 20,
      depthMeters: 10,
      walls: [
        {
          id: "straight",
          kind: "line",
          x1: 1,
          y1: 2,
          x2: 5,
          y2: 2,
          width: 0.5,
        },
      ],
      solidRegions: geometry.solidRegions,
      chambers: [],
      portals: [],
      entrance: geometry.entrance,
      exit: geometry.exit,
    });
    expect(geometry).toEqual(before);
  });

  it("copies chamber and portal data without changing the source geometry", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "details",
      boundsWidthMeters: 10,
      boundsDepthMeters: 10,
      walls: [],
      solidRegions: [],
      chambers: [
        {
          id: "room",
          kind: "rectangle",
          areaMetersSquared: 4,
          points: [
            { x: 1, y: 1 },
            { x: 3, y: 1 },
            { x: 3, y: 3 },
            { x: 1, y: 3 },
          ],
        },
      ],
      portals: [
        {
          id: "door",
          kind: "portal",
          type: "secret",
          position: { x: 4, y: 5 },
          widthMeters: 1,
          connectedRegionIds: ["a", "b"],
          dependencies: ["key"],
        },
      ],
      entrance: {
        id: "in",
        kind: "entrance",
        position: { x: 1, y: 1 },
        connectedRegionId: "a",
      },
      exit: {
        id: "out",
        kind: "exit",
        position: { x: 9, y: 9 },
        connectedRegionId: "b",
      },
    };
    const before = structuredClone(geometry);
    const scene = buildSvgScene(geometry);
    scene.chambers[0].points[0].x = 9;
    scene.portals[0].dependencies.push("other");
    scene.portals[0].position.x = 9;
    expect(geometry).toEqual(before);
  });
});
