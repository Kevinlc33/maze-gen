import { describe, expect, it } from "vitest";
import type { MazeGeometry } from "./models";
import { buildSvgScene } from "./svgScene";
import { buildExportSvg } from "../persistence/svgExport";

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

  it("builds an independent opaque export scene with every grid interval", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "export",
      boundsWidthMeters: 10,
      boundsDepthMeters: 5,
      walls: [
        {
          id: "wall",
          kind: "straight",
          start: { x: 2, y: 0 },
          end: { x: 2, y: 5 },
          thicknessMeters: 0.5,
        },
      ],
      solidRegions: [],
      chambers: [],
      portals: [],
      entrance: {
        id: "in",
        kind: "entrance",
        position: { x: 0, y: 2.5 },
        connectedRegionId: "a",
      },
      exit: {
        id: "out",
        kind: "exit",
        position: { x: 10, y: 2.5 },
        connectedRegionId: "b",
      },
    };
    const svg = buildExportSvg(geometry, {
      grid: true,
      constructionIncrementMeters: 0.5,
    });
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('viewBox="-0.5');
    expect(svg).toContain('x1="0.5"');
    expect(svg).toContain('x1="10"');
    expect(svg).toContain('stroke="#171a21"');
  });

  it("renders selected dimensions, route, designated-wall and candidate overlays", () => {
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "overlays",
      boundsWidthMeters: 10,
      boundsDepthMeters: 10,
      walls: [],
      solidRegions: [],
      chambers: [],
      portals: [],
      entrance: {
        id: "in",
        kind: "entrance",
        position: { x: 0, y: 5 },
        connectedRegionId: "a",
      },
      exit: {
        id: "out",
        kind: "exit",
        position: { x: 10, y: 5 },
        connectedRegionId: "b",
      },
    };
    const designatedWall = {
      id: "toggle",
      kind: "straight" as const,
      start: { x: 5, y: 2 },
      end: { x: 5, y: 8 },
      thicknessMeters: 0.5,
    };
    const candidateGeometry: MazeGeometry = {
      ...geometry,
      walls: [designatedWall],
    };
    const svg = buildExportSvg(geometry, {
      dimensions: true,
      designatedWall,
      completionRoute: [
        { x: 0, y: 5 },
        { x: 5, y: 5 },
        { x: 10, y: 5 },
      ],
      candidateGeometry,
    });
    expect(svg).toContain("<text");
    expect(svg).toContain("10.00000 m");
    expect(svg).toContain("<polyline");
    expect(svg).toContain('stroke="#b10e1e"');
    expect(svg).toContain("stroke-dasharray");
  });
});
