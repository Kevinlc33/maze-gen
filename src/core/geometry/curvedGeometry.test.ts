import { describe, expect, it } from "vitest";
import { Utils as flattenUtils } from "@flatten-js/core";
import {
  arcSweepRadians,
  circularWallIntersectsBounds,
  circularWallBounds,
  classifyWallIntersection,
  findUnresolvedWallIntersections,
  arcPathHasPhysicalClearance,
  pointOnWallCenterline,
  pointAtArc,
  pointOnArc,
  segmentHasPhysicalClearance,
  validateCircularWall,
  wallFootprintContainsPoint,
  wallCenterlineIntersections,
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

  it("uses deterministic geometry-kernel intersections and containment", () => {
    const crossing: StraightWall = {
      id: "crossing",
      kind: "straight",
      start: { x: 10, y: 12 },
      end: { x: 16, y: 12 },
      thicknessMeters: 0.1,
    };
    const intersections = wallCenterlineIntersections(quarterArc, crossing);

    expect(intersections).toHaveLength(1);
    expect(intersections[0]?.x).toBeCloseTo(10 + Math.sqrt(21));
    expect(intersections[0]?.y).toBeCloseTo(12);
    expect(wallCenterlineIntersections(quarterArc, crossing)).toEqual(
      intersections,
    );
    expect(pointOnWallCenterline(quarterArc, { x: 10, y: 15 })).toBe(true);
    expect(pointOnWallCenterline(quarterArc, { x: 10, y: 14 })).toBe(false);
  });

  it("restores the geometry library tolerance after kernel operations", () => {
    const previousTolerance = flattenUtils.getTolerance();
    wallCenterlineIntersections(quarterArc, {
      id: "radial",
      kind: "straight",
      start: { x: 10, y: 10 },
      end: { x: 10, y: 16 },
      thicknessMeters: 0.2,
    });

    expect(flattenUtils.getTolerance()).toBe(previousTolerance);
  });

  it("measures straight and swept-arc wall footprint containment", () => {
    const straight: StraightWall = {
      id: "straight",
      kind: "straight",
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
      thicknessMeters: 1,
    };
    const fullCircle: CircularWall = {
      ...quarterArc,
      id: "full-circle",
      startAngleRadians: 0,
      endAngleRadians: 2 * Math.PI,
    };

    expect(wallFootprintContainsPoint(straight, { x: 2, y: 0.4 })).toBe(true);
    expect(wallFootprintContainsPoint(straight, { x: 2, y: 0.6 })).toBe(false);
    expect(
      wallFootprintContainsPoint(quarterArc, {
        x: 10 + 5 * Math.SQRT1_2,
        y: 10 + 5 * Math.SQRT1_2,
      }),
    ).toBe(true);
    expect(wallFootprintContainsPoint(fullCircle, { x: 10, y: 10 })).toBe(
      false,
    );
    expect(wallFootprintContainsPoint(fullCircle, { x: 15.2, y: 10 })).toBe(
      true,
    );
  });

  it("quantizes polar arc dimensions while deriving endpoints from angles", () => {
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
    ).toEqual([]);
    expect(
      validateCircularWall({ ...quarterArc, radiusMeters: 5.25 }, 0.5),
    ).toContain(
      "Circular wall center, radius, and thickness must lie on the configured construction increment.",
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

  it("does not mistake a shared endpoint for a join when centerlines overlap", () => {
    const intersection = classifyWallIntersection(
      {
        id: "first",
        kind: "straight",
        start: { x: 0, y: 0 },
        end: { x: 2, y: 0 },
        thicknessMeters: 0.2,
      },
      {
        id: "second",
        kind: "straight",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        thicknessMeters: 0.2,
      },
    );

    expect(intersection.kind).toBe("unresolved-overlap");
  });

  it("reports unresolved arc overlaps while preserving deliberate joins", () => {
    const adjacent: CircularWall = {
      ...quarterArc,
      id: "adjacent",
      startAngleRadians: Math.PI / 2,
      endAngleRadians: Math.PI,
    };
    const overlapping: CircularWall = {
      ...quarterArc,
      id: "overlapping",
      radiusMeters: 5.5,
      startAngleRadians: Math.PI / 8,
      endAngleRadians: (3 * Math.PI) / 8,
    };

    expect(findUnresolvedWallIntersections([quarterArc, adjacent])).toEqual([]);
    expect(findUnresolvedWallIntersections([quarterArc, overlapping])).toEqual([
      {
        firstWallId: "quarter",
        secondWallId: "overlapping",
        clearanceMeters: -0.5,
      },
    ]);
  });

  it("reports mixed straight-arc crossings and tangencies", () => {
    const crossing: StraightWall = {
      id: "crossing",
      kind: "straight",
      start: { x: 12, y: 9 },
      end: { x: 12, y: 16 },
      thicknessMeters: 1,
    };
    const tangent: StraightWall = {
      id: "tangent",
      kind: "straight",
      start: { x: 9, y: 15.5 },
      end: { x: 16, y: 15.5 },
      thicknessMeters: 1,
    };

    expect(findUnresolvedWallIntersections([quarterArc, crossing])).toEqual([
      {
        firstWallId: "quarter",
        secondWallId: "crossing",
        clearanceMeters: -1,
      },
    ]);
    expect(findUnresolvedWallIntersections([quarterArc, tangent])).toEqual([
      {
        firstWallId: "quarter",
        secondWallId: "tangent",
        clearanceMeters: -0.5,
      },
    ]);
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

  it("measures curved travel against actual arc footprints instead of chord sagitta", () => {
    const circularBarrier: CircularWall = {
      id: "circular-barrier",
      kind: "circular",
      center: { x: 0, y: 0 },
      radiusMeters: 2,
      startAngleRadians: 0,
      endAngleRadians: 2 * Math.PI,
      thicknessMeters: 0.2,
    };

    expect(
      arcPathHasPhysicalClearance(
        { x: 0, y: 0 },
        2.5,
        -0.5,
        0.5,
        [circularBarrier],
        0.35,
      ),
    ).toBe(true);
    expect(
      segmentHasPhysicalClearance(
        { x: 2.5 * Math.cos(-0.5), y: 2.5 * Math.sin(-0.5) },
        { x: 2.5 * Math.cos(0.5), y: 2.5 * Math.sin(0.5) },
        [circularBarrier],
        0.35,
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
