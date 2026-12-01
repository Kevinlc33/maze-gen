import { describe, expect, it } from "vitest";
import {
  arcSweepRadians,
  circularWallIntersectsBounds,
  circularWallBounds,
  classifyWallIntersection,
  pointAtArc,
  pointOnArc,
  segmentHasPhysicalClearance,
  validateCircularWall,
  wallCenterlineClearanceMeters,
} from "./curvedGeometry";
import type { CircularWall, StraightWall } from "./models";

const quarterArc: CircularWall = {
  id: "quarter",
  kind: "circular",
  center: { x: 10, y: 10 },
  radiusMeters: 5,
  startAngleRadians: 0,
  endAngleRadians: Math.PI / 2,
  thicknessMeters: 1,
};

describe("authoritative circular-wall geometry", () => {
  it("uses the signed sweep without normalizing its angles", () => {
    expect(arcSweepRadians(quarterArc)).toBe(Math.PI / 2);
    expect(
      pointOnArc(
        { ...quarterArc, startAngleRadians: Math.PI / 2, endAngleRadians: 0 },
        Math.PI / 4,
      ),
    ).toBe(true);
    expect(
      pointOnArc(
        {
          ...quarterArc,
          startAngleRadians: Math.PI / 2,
          endAngleRadians: -2 * Math.PI,
        },
        Math.PI,
      ),
    ).toBe(false);
    expect(
      pointOnArc(
        { ...quarterArc, startAngleRadians: 0, endAngleRadians: 2 * Math.PI },
        -Math.PI,
      ),
    ).toBe(true);
  });

  it("computes the actual swept footprint including wall thickness", () => {
    expect(circularWallBounds(quarterArc)).toEqual({
      minX: 10,
      minY: 10,
      maxX: 15.5,
      maxY: 15.5,
    });
    expect(pointAtArc(quarterArc, Math.PI / 2).y).toBeCloseTo(15);
  });

  it("uses arc-to-rectangle distance rather than the arc bounding box", () => {
    expect(
      circularWallIntersectsBounds(quarterArc, {
        minX: 11,
        maxX: 12,
        minY: 11,
        maxY: 12,
      }),
    ).toBe(false);
    expect(
      circularWallIntersectsBounds(quarterArc, {
        minX: 14.8,
        maxX: 15.2,
        minY: 9.8,
        maxY: 10.2,
      }),
    ).toBe(true);
    expect(
      circularWallIntersectsBounds(quarterArc, {
        minX: 14.9,
        maxX: 15.1,
        minY: 9.9,
        maxY: 10.1,
      }),
    ).toBe(true);
  });

  it("validates arc defining dimensions, endpoints, and design bounds", () => {
    expect(
      validateCircularWall(quarterArc, 0.5, {
        widthMeters: 20,
        depthMeters: 20,
      }),
    ).toEqual([]);
    expect(
      validateCircularWall({ ...quarterArc, endAngleRadians: 0 }, 0.5),
    ).toHaveLength(1);
    expect(
      validateCircularWall(
        { ...quarterArc, endAngleRadians: 3 * Math.PI },
        0.5,
      ),
    ).toHaveLength(1);
    expect(
      validateCircularWall(quarterArc, 0.5, {
        widthMeters: 15,
        depthMeters: 20,
      }),
    ).toContain("Circular wall footprint extends outside the design bounds.");
    expect(
      validateCircularWall(
        { ...quarterArc, endAngleRadians: Math.PI / 4 },
        0.5,
      ),
    ).toContain(
      "Circular wall defining dimensions and endpoints must lie on the configured construction increment.",
    );
  });

  it("distinguishes connected wall ends from unresolved crossings and tangencies", () => {
    const joined: StraightWall = {
      id: "joined",
      kind: "straight",
      start: { x: 15, y: 10 },
      end: { x: 18, y: 10 },
      thicknessMeters: 1,
    };
    const crossing: StraightWall = {
      ...joined,
      id: "crossing",
      start: { x: 12, y: 9 },
      end: { x: 12, y: 16 },
    };
    const tangent: StraightWall = {
      ...joined,
      id: "tangent",
      start: { x: 9, y: 15.5 },
      end: { x: 16, y: 15.5 },
    };
    expect(classifyWallIntersection(quarterArc, joined).kind).toBe(
      "endpoint-join",
    );
    expect(classifyWallIntersection(quarterArc, crossing).kind).toBe(
      "unresolved-overlap",
    );
    expect(classifyWallIntersection(quarterArc, tangent).kind).toBe(
      "unresolved-overlap",
    );
  });

  it("measures physical clearance from a straight path to an arc", () => {
    expect(
      segmentHasPhysicalClearance(
        { x: 10, y: 17 },
        { x: 15, y: 17 },
        [quarterArc],
        1,
      ),
    ).toBe(true);
    expect(
      segmentHasPhysicalClearance(
        { x: 10, y: 15.4 },
        { x: 15, y: 15.4 },
        [quarterArc],
        1,
      ),
    ).toBe(false);
  });

  it("finds closest points inside the swept portions of straight and concentric walls", () => {
    const horizontal: StraightWall = {
      id: "horizontal",
      kind: "straight",
      start: { x: 0, y: 16 },
      end: { x: 20, y: 16 },
      thicknessMeters: 0,
    };
    expect(wallCenterlineClearanceMeters(horizontal, quarterArc)).toBeCloseTo(
      0.5,
    );

    const concentric: CircularWall = {
      ...quarterArc,
      id: "concentric",
      radiusMeters: 7,
      startAngleRadians: Math.PI / 8,
      endAngleRadians: (3 * Math.PI) / 8,
    };
    expect(wallCenterlineClearanceMeters(quarterArc, concentric)).toBeCloseTo(
      1,
    );
  });
});
