import { describe, expect, it } from "vitest";
import type { MazeGeometry } from "./models";
import { buildSvgScene } from "./svgScene";

describe("physical SVG scene", () => {
  it("preserves physical dimensions, wall thickness, and arc endpoints", () => {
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
        {
          id: "arc",
          kind: "circular",
          center: { x: 10, y: 5 },
          radiusMeters: 2,
          startAngleRadians: 0,
          endAngleRadians: Math.PI / 2,
          thicknessMeters: 1,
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
        { id: "arc", kind: "path", d: "M 12 5 A 2 2 0 0 1 10 7", width: 1 },
      ],
      solidRegions: geometry.solidRegions,
      chambers: [],
      portals: [],
      entrance: geometry.entrance,
      exit: geometry.exit,
    });
    expect(geometry).toEqual(before);
  });

  it("renders a full circle with two arc segments instead of coincident SVG endpoints", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "circle",
      boundsWidthMeters: 10,
      boundsDepthMeters: 10,
      walls: [
        {
          id: "circle",
          kind: "circular",
          center: { x: 5, y: 5 },
          radiusMeters: 2,
          startAngleRadians: 0,
          endAngleRadians: 2 * Math.PI,
          thicknessMeters: 0.5,
        },
      ],
      solidRegions: [],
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
        position: { x: 9, y: 9 },
        connectedRegionId: "b",
      },
    };
    expect(buildSvgScene(geometry).walls[0]).toMatchObject({
      d: "M 7 5 A 2 2 0 0 1 3 5 A 2 2 0 0 1 7 5",
    });
  });

  it("preserves signed sweeps including reverse and large arcs without normalizing angles", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "sweeps",
      boundsWidthMeters: 10,
      boundsDepthMeters: 10,
      walls: [
        {
          id: "reverse",
          kind: "circular",
          center: { x: 5, y: 5 },
          radiusMeters: 2,
          startAngleRadians: Math.PI / 2,
          endAngleRadians: 0,
          thicknessMeters: 0.5,
        },
        {
          id: "large",
          kind: "circular",
          center: { x: 5, y: 5 },
          radiusMeters: 2,
          startAngleRadians: 0,
          endAngleRadians: (3 * Math.PI) / 2,
          thicknessMeters: 0.5,
        },
        {
          id: "reverse-circle",
          kind: "circular",
          center: { x: 5, y: 5 },
          radiusMeters: 2,
          startAngleRadians: 0,
          endAngleRadians: -2 * Math.PI,
          thicknessMeters: 0.5,
        },
      ],
      solidRegions: [],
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
        position: { x: 9, y: 9 },
        connectedRegionId: "b",
      },
    };
    expect(
      buildSvgScene(geometry).walls.map(
        (wall) => wall.kind === "path" && wall.d,
      ),
    ).toEqual([
      "M 5 7 A 2 2 0 0 0 7 5",
      "M 7 5 A 2 2 0 1 1 5 3",
      "M 7 5 A 2 2 0 0 0 3 5 A 2 2 0 0 0 7 5",
    ]);
    for (const endAngleRadians of [0, Infinity, 3 * Math.PI]) {
      const wall = geometry.walls[0];
      if (wall.kind !== "circular") throw new Error("Expected circular wall");
      expect(() =>
        buildSvgScene({
          ...geometry,
          walls: [{ ...wall, startAngleRadians: 0, endAngleRadians }],
        }),
      ).toThrow(RangeError);
    }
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
