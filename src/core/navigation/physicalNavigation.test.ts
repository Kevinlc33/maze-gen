import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { encloseFixture } from "../geometry/enclosedFixture.test-utils";
import { DEFAULT_MAZE_CONFIG } from "../config/defaults";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";
import { constructOrthogonalGeometry } from "../geometry/orthogonalConstruction";
import type { MazeGeometry, Wall } from "../geometry/models";
import { verifySolvability } from "../verification/finiteStateVerifier";
import { buildVerifiedCompletionRoute } from "../verification/verifiedCompletionRoute";
import {
  compareIntendedTopologyToPhysicalGeometry,
  reconstructPhysicalNavigation,
  routeSegmentIsClear,
  validateModificationImpactCandidate,
  validatePhysicalCandidate,
  validateValidatedRoutePassage,
} from "./physicalNavigation";

function referenceGeometry(wallList: Wall[]): MazeGeometry {
  return {
    schemaVersion: "2",
    levelId: "reference",
    boundsWidthMeters: 10,
    boundsDepthMeters: 10,
    walls: wallList,
    solidRegions: [],
    chambers: [],
    portals: [],
    entrance: {
      id: "entrance",
      kind: "entrance",
      position: { x: 1, y: 5 },
      connectedRegionId: "untrusted-intended-id",
    },
    exit: {
      id: "exit",
      kind: "exit",
      position: { x: 9, y: 5 },
      connectedRegionId: "untrusted-intended-id",
    },
  };
}

function referenceTwoCellTopology(withConnection: boolean): IntendedTopology {
  return {
    mode: "maze",
    seed: "independent-physical-reference",
    nodes: [0, 1].map((column) => ({
      id: `node-0-${column}`,
      row: 0,
      column,
      kind: "corridor",
      region: "branching",
    })),
    edges: withConnection
      ? [
          {
            id: "reference-edge",
            from: "node-0-0",
            to: "node-0-1",
            kind: "corridor",
          },
        ]
      : [],
  };
}

function enclosedReferenceGeometry(): MazeGeometry {
  const geometry = referenceGeometry([
    {
      id: "north",
      kind: "straight",
      start: { x: 0.5, y: 0.5 },
      end: { x: 9.5, y: 0.5 },
      thicknessMeters: 1,
    },
    {
      id: "south",
      kind: "straight",
      start: { x: 0.5, y: 9.5 },
      end: { x: 9.5, y: 9.5 },
      thicknessMeters: 1,
    },
    {
      id: "west-north",
      kind: "straight",
      start: { x: 0.5, y: 0.5 },
      end: { x: 0.5, y: 4 },
      thicknessMeters: 1,
    },
    {
      id: "west-south",
      kind: "straight",
      start: { x: 0.5, y: 6 },
      end: { x: 0.5, y: 9.5 },
      thicknessMeters: 1,
    },
    {
      id: "east-north",
      kind: "straight",
      start: { x: 9.5, y: 0.5 },
      end: { x: 9.5, y: 4 },
      thicknessMeters: 1,
    },
    {
      id: "east-south",
      kind: "straight",
      start: { x: 9.5, y: 6 },
      end: { x: 9.5, y: 9.5 },
      thicknessMeters: 1,
    },
  ]);
  geometry.entrance.position = { x: 0, y: 5 };
  geometry.exit.position = { x: 10, y: 5 };
  geometry.entrance.connectedRegionId = "node-0-0";
  geometry.exit.connectedRegionId = "node-0-0";
  return geometry;
}

function exteriorBypassGeometry(interiorWalls: Wall[]): MazeGeometry {
  const geometry = enclosedReferenceGeometry();
  geometry.gridAllocation = {
    corridorWidthMeters: 2,
    columnCenters: [5.5],
    rowCenters: [5],
    columnBoundaries: [0, 10],
    rowBoundaries: [0, 10],
  };
  geometry.walls = [
    {
      id: "north",
      kind: "straight",
      start: { x: 1.5, y: 1.5 },
      end: { x: 8.5, y: 1.5 },
      thicknessMeters: 1,
    },
    {
      id: "south",
      kind: "straight",
      start: { x: 1.5, y: 8.5 },
      end: { x: 8.5, y: 8.5 },
      thicknessMeters: 1,
    },
    {
      id: "west-north",
      kind: "straight",
      start: { x: 1.5, y: 2.5 },
      end: { x: 1.5, y: 3.5 },
      thicknessMeters: 1,
    },
    {
      id: "west-south",
      kind: "straight",
      start: { x: 1.5, y: 6.5 },
      end: { x: 1.5, y: 7.5 },
      thicknessMeters: 1,
    },
    {
      id: "east-north",
      kind: "straight",
      start: { x: 8.5, y: 2.5 },
      end: { x: 8.5, y: 3.5 },
      thicknessMeters: 1,
    },
    {
      id: "east-south",
      kind: "straight",
      start: { x: 8.5, y: 6.5 },
      end: { x: 8.5, y: 7.5 },
      thicknessMeters: 1,
    },
    ...interiorWalls,
  ];
  return geometry;
}

function separatedRoomGrid() {
  return Array.from({ length: 450 }, (_, index) => {
    const x = 1 + (index % 30) * 4;
    const y = 1 + Math.floor(index / 30) * 4;
    return {
      id: `room-${index}`,
      kind: "rectangle" as const,
      areaMetersSquared: 16,
      points: [
        { x, y },
        { x: x + 4, y },
        { x: x + 4, y: y + 4 },
        { x, y: y + 4 },
      ],
    };
  });
}

describe("physical navigation reconstruction", () => {
  const singleCell: IntendedTopology = {
    mode: "maze",
    seed: "independent-enclosure",
    nodes: [
      {
        id: "node-0-0",
        row: 0,
        column: 0,
        kind: "corridor",
        region: "branching",
      },
    ],
    edges: [],
  };

  it("exempts only the selected opening while retaining overlapping boundary representations", () => {
    const domain = [{ minX: 0, minY: 0, maxX: 10, maxY: 10 }];
    const opening = {
      connectionId: "opening-a",
      fromRegionId: "region-a",
      toRegionId: "region-b",
      axis: "vertical" as const,
      coordinate: 5,
      start: 0,
      end: 10,
      openingStart: 1,
      openingEnd: 2,
    };
    const sibling = {
      ...opening,
      connectionId: "opening-b",
      openingStart: 8,
      openingEnd: 9,
    };
    const overlappingBoundary = {
      ...opening,
      connectionId: "overlapping-boundary",
      start: 0.5,
      end: 9.5,
      openingStart: 1.5,
      openingEnd: 2.5,
    };
    const crossesOpeningA = [
      { x: 4, y: 1.75 },
      { x: 6, y: 1.75 },
    ];
    const crossesSiblingB = [
      { x: 4, y: 8.5 },
      { x: 6, y: 8.5 },
    ];
    const adjacentOpenings = [
      opening,
      {
        ...opening,
        connectionId: "adjacent-opening",
        openingStart: 2,
        openingEnd: 3,
      },
    ];

    expect(
      routeSegmentIsClear(
        crossesOpeningA[0]!,
        crossesOpeningA[1]!,
        domain,
        [],
        () => true,
        [opening, sibling, overlappingBoundary],
        "opening-a",
      ),
    ).toBe(true);
    expect(
      routeSegmentIsClear(
        crossesSiblingB[0]!,
        crossesSiblingB[1]!,
        domain,
        [],
        () => true,
        [opening, sibling],
        "opening-a",
      ),
    ).toBe(false);
    expect(
      routeSegmentIsClear(
        { x: 4, y: 2 },
        { x: 6, y: 2 },
        domain,
        [],
        () => true,
        adjacentOpenings,
        "opening-a",
      ),
    ).toBe(true);
    expect(
      routeSegmentIsClear(
        crossesOpeningA[0]!,
        crossesOpeningA[1]!,
        domain,
        [],
        () => true,
        [
          opening,
          {
            ...opening,
            connectionId: "unrelated-opening",
            fromRegionId: "region-c",
            toRegionId: "region-d",
          },
        ],
        "opening-a",
      ),
    ).toBe(false);
  });

  it("does not let overlapping region bounds authorize a boundary crossing", () => {
    const overlappingDomains = [
      { minX: 0, minY: 0, maxX: 6, maxY: 10 },
      { minX: 4, minY: 0, maxX: 10, maxY: 10 },
    ];
    const boundary = {
      connectionId: "validated-opening",
      fromRegionId: "region-a",
      toRegionId: "region-b",
      axis: "vertical" as const,
      coordinate: 5,
      start: 0,
      end: 10,
      openingStart: 1,
      openingEnd: 2,
    };

    expect(
      routeSegmentIsClear(
        { x: 4, y: 5 },
        { x: 6, y: 5 },
        overlappingDomains,
        [],
        () => true,
        [boundary],
      ),
    ).toBe(false);
  });

  it("rejects a sibling opening for every disjoint generated interval pair", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        (start, firstWidth, gap, secondWidth) => {
          const firstEnd = start + firstWidth;
          const secondStart = firstEnd + gap;
          const secondEnd = secondStart + secondWidth;
          const interfaces = [
            {
              connectionId: "first",
              fromRegionId: "region-a",
              toRegionId: "region-b",
              axis: "vertical" as const,
              coordinate: 5,
              start: 0,
              end: 20,
              openingStart: start,
              openingEnd: firstEnd,
            },
            {
              connectionId: "second",
              fromRegionId: "region-a",
              toRegionId: "region-b",
              axis: "vertical" as const,
              coordinate: 5,
              start: 0,
              end: 20,
              openingStart: secondStart,
              openingEnd: secondEnd,
            },
          ];
          const segment = [
            { x: 4, y: (secondStart + secondEnd) / 2 },
            { x: 6, y: (secondStart + secondEnd) / 2 },
          ];
          const validDomain = [{ minX: 0, minY: 0, maxX: 10, maxY: 20 }];

          expect(
            routeSegmentIsClear(
              segment[0]!,
              segment[1]!,
              validDomain,
              [],
              () => true,
              interfaces,
              "first",
            ),
          ).toBe(false);
          expect(
            routeSegmentIsClear(
              segment[0]!,
              segment[1]!,
              validDomain,
              [],
              () => true,
              interfaces,
              "second",
            ),
          ).toBe(true);
        },
      ),
      { numRuns: 64 },
    );
  });

  it("limits chamber-edge exemptions to the selected opening interval", () => {
    const chamberEdge = {
      connectionId: "chamber-opening",
      fromRegionId: "corridor",
      toRegionId: "chamber",
      axis: "vertical" as const,
      coordinate: 5,
      start: 0,
      end: 20,
      openingStart: 9,
      openingEnd: 11,
    };
    const domain = [{ minX: 0, minY: 0, maxX: 10, maxY: 20 }];
    const segmentAtOpening = [
      { x: 4, y: 10 },
      { x: 6, y: 10 },
    ];
    const segmentAtClosedBoundary = [
      { x: 4, y: 4 },
      { x: 6, y: 4 },
    ];

    expect(
      routeSegmentIsClear(
        segmentAtOpening[0]!,
        segmentAtOpening[1]!,
        domain,
        [],
        () => true,
        [chamberEdge],
        "chamber-opening",
      ),
    ).toBe(true);
    expect(
      routeSegmentIsClear(
        segmentAtClosedBoundary[0]!,
        segmentAtClosedBoundary[1]!,
        domain,
        [],
        () => true,
        [chamberEdge],
        "chamber-opening",
      ),
    ).toBe(false);
  });

  it("rejects a perimeter breach even when interior connectivity is unchanged", () => {
    const enclosed = enclosedReferenceGeometry();
    const breached = {
      ...enclosed,
      walls: enclosed.walls.filter((wall) => wall.id !== "north"),
    };

    expect(validatePhysicalCandidate(singleCell, enclosed, 1).status).toBe(
      "valid",
    );
    expect(validatePhysicalCandidate(singleCell, breached, 1).status).toBe(
      "invalid",
    );
  });

  it("rejects an accidental perimeter gap narrower than the movement clearance", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.walls = geometry.walls.filter((wall) => wall.id !== "north");
    geometry.walls.push(
      {
        id: "north-west",
        kind: "straight",
        start: { x: 0.5, y: 0.5 },
        end: { x: 4, y: 0.5 },
        thicknessMeters: 1,
      },
      {
        id: "north-east",
        kind: "straight",
        start: { x: 5.5, y: 0.5 },
        end: { x: 9.5, y: 0.5 },
        thicknessMeters: 1,
      },
    );
    expect(validatePhysicalCandidate(singleCell, geometry, 1)).toMatchObject({
      status: "invalid",
      eligibleForVerification: false,
    });
  });

  it("proves enclosure with north and south openings", () => {
    const geometry = enclosedReferenceGeometry();
    const rotate = (point: { x: number; y: number }) => ({
      x: point.y,
      y: 10 - point.x,
    });
    geometry.walls = geometry.walls.map((wall) => {
      if (wall.kind !== "straight")
        throw new Error("Expected straight reference walls");
      return { ...wall, start: rotate(wall.start), end: rotate(wall.end) };
    });
    geometry.entrance.position = rotate(geometry.entrance.position);
    geometry.exit.position = rotate(geometry.exit.position);
    expect(validatePhysicalCandidate(singleCell, geometry, 1).status).toBe(
      "valid",
    );
  });

  it("does not connect separated interiors through exterior space inside the design bounds", () => {
    const geometry = exteriorBypassGeometry([
      {
        id: "divider",
        kind: "straight",
        start: { x: 6.5, y: 2.5 },
        end: { x: 6.5, y: 7.5 },
        thicknessMeters: 1,
      },
    ]);

    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.entranceRegionId).not.toBe(
      result.navigation.exitRegionId,
    );
  });

  it("calculates route distances inside the perimeter rather than taking an exterior shortcut", () => {
    const geometry = exteriorBypassGeometry([
      {
        id: "first",
        kind: "straight",
        start: { x: 4.5, y: 2.5 },
        end: { x: 4.5, y: 6.5 },
        thicknessMeters: 1,
      },
      {
        id: "second",
        kind: "straight",
        start: { x: 6.5, y: 3.5 },
        end: { x: 6.5, y: 7.5 },
        thicknessMeters: 1,
      },
    ]);
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("valid");
    const travel = result.validatedNavigation?.routeTravel.find(
      (item) =>
        item.fromLocationId === "route-entrance" &&
        item.toLocationId === "route-exit",
    );
    expect(travel?.distanceMeters).toBeGreaterThan(14);
    expect(travel?.waypoints.some((point) => point.y > 7 && point.y < 8)).toBe(
      true,
    );
    expect(travel?.waypoints.some((point) => point.y > 2 && point.y < 3)).toBe(
      true,
    );
  });

  it("keeps same-side openings connected through the interior rather than the exterior", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.walls = geometry.walls.filter(
      (wall) =>
        !["west-north", "west-south", "east-north", "east-south"].includes(
          wall.id,
        ),
    );
    geometry.walls.push(
      {
        id: "west-top",
        kind: "straight",
        start: { x: 0.5, y: 0.5 },
        end: { x: 0.5, y: 2 },
        thicknessMeters: 1,
      },
      {
        id: "west-middle",
        kind: "straight",
        start: { x: 0.5, y: 4 },
        end: { x: 0.5, y: 6 },
        thicknessMeters: 1,
      },
      {
        id: "west-bottom",
        kind: "straight",
        start: { x: 0.5, y: 8 },
        end: { x: 0.5, y: 9.5 },
        thicknessMeters: 1,
      },
      {
        id: "east",
        kind: "straight",
        start: { x: 9.5, y: 0.5 },
        end: { x: 9.5, y: 9.5 },
        thicknessMeters: 1,
      },
    );
    geometry.entrance.position = { x: 0, y: 3 };
    geometry.exit.position = { x: 0, y: 7 };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("valid");
    const travel = result.validatedNavigation?.routeTravel.find(
      (item) =>
        item.fromLocationId === "route-entrance" &&
        item.toLocationId === "route-exit",
    );
    expect(travel?.distanceMeters).toBeGreaterThan(4);
    expect(travel?.waypoints.some((point) => point.x > 1)).toBe(true);
  });

  it("supports openings at the interior faces of a perimeter inside the design bounds", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.boundsWidthMeters = 14;
    geometry.boundsDepthMeters = 14;
    geometry.walls = geometry.walls.map((wall) => {
      if (wall.kind !== "straight")
        throw new Error("Expected straight reference walls");
      return {
        ...wall,
        start: { x: wall.start.x + 2, y: wall.start.y + 2 },
        end: { x: wall.end.x + 2, y: wall.end.y + 2 },
      };
    });
    geometry.entrance.position = { x: 3, y: 7 };
    geometry.exit.position = { x: 11, y: 7 };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("valid");
    expect(result.validatedNavigation?.routeMetricStatus).toBe("complete");
    expect(
      result.validatedNavigation?.routeTravel.find(
        (item) =>
          item.fromLocationId === "route-entrance" &&
          item.toLocationId === "route-exit",
      )?.distanceMeters,
    ).toBeCloseTo(8);
  });

  it("supports inset openings on the north and south sides", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.boundsWidthMeters = 14;
    geometry.boundsDepthMeters = 14;
    const rotate = (point: { x: number; y: number }) => ({
      x: point.y + 2,
      y: 12 - point.x,
    });
    geometry.walls = geometry.walls.map((wall) => {
      if (wall.kind !== "straight")
        throw new Error("Expected straight reference walls");
      return { ...wall, start: rotate(wall.start), end: rotate(wall.end) };
    });
    geometry.entrance.position = { x: 7, y: 11 };
    geometry.exit.position = { x: 7, y: 3 };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("valid");
    expect(
      result.validatedNavigation?.routeTravel.find(
        (item) =>
          item.fromLocationId === "route-entrance" &&
          item.toLocationId === "route-exit",
      )?.distanceMeters,
    ).toBeCloseTo(8);
  });

  it("rejects inset openings whose outer sides are trapped inside another enclosure", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.boundsWidthMeters = 14;
    geometry.boundsDepthMeters = 14;
    geometry.walls = geometry.walls.map((wall) => {
      if (wall.kind !== "straight")
        throw new Error("Expected straight reference walls");
      return {
        ...wall,
        start: { x: wall.start.x + 2, y: wall.start.y + 2 },
        end: { x: wall.end.x + 2, y: wall.end.y + 2 },
      };
    });
    geometry.walls.push(
      {
        id: "outer-north",
        kind: "straight",
        start: { x: 0.5, y: 0.5 },
        end: { x: 13.5, y: 0.5 },
        thicknessMeters: 1,
      },
      {
        id: "outer-south",
        kind: "straight",
        start: { x: 0.5, y: 13.5 },
        end: { x: 13.5, y: 13.5 },
        thicknessMeters: 1,
      },
      {
        id: "outer-west",
        kind: "straight",
        start: { x: 0.5, y: 0.5 },
        end: { x: 0.5, y: 13.5 },
        thicknessMeters: 1,
      },
      {
        id: "outer-east",
        kind: "straight",
        start: { x: 13.5, y: 0.5 },
        end: { x: 13.5, y: 13.5 },
        thicknessMeters: 1,
      },
    );
    geometry.entrance.position = { x: 3, y: 7 };
    geometry.exit.position = { x: 11, y: 7 };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        message: "An endpoint does not open onto the exterior.",
      }),
    );
  });

  it("measures a wider off-center opening from wall surfaces without allocation metadata", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.walls = geometry.walls.map((wall) => {
      if (wall.kind !== "straight")
        throw new Error("Expected straight reference walls");
      if (wall.id === "west-north") return { ...wall, end: { x: 0.5, y: 3 } };
      if (wall.id === "west-south") return { ...wall, start: { x: 0.5, y: 7 } };
      return wall;
    });
    geometry.entrance.position = { x: 0, y: 4.5 };
    expect(validatePhysicalCandidate(singleCell, geometry, 1).status).toBe(
      "valid",
    );
  });

  it("reports incomplete rather than accepting an unsupported interior endpoint mapping", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.entrance.position = { x: 5, y: 5 };
    expect(validatePhysicalCandidate(singleCell, geometry, 1)).toMatchObject({
      status: "incomplete",
      eligibleForVerification: false,
    });
  });

  it("does not assume which perimeter side a corner endpoint opens onto", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.entrance.position = { x: 0, y: 0 };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-endpoint",
        entityId: "entrance",
      }),
    );
  });

  it("does not prove an opening from an unknown connected topology region", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.entrance.connectedRegionId = "missing";
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-endpoint",
        entityId: "entrance",
      }),
    );
  });

  it("rejects malformed allocated axes rather than trusting their topology mapping", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.gridAllocation = {
      corridorWidthMeters: 1,
      columnCenters: [11],
      rowCenters: [5],
      columnBoundaries: [0, 10],
      rowBoundaries: [0, 10],
    };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        entityId: "topology-grid",
      }),
    );
  });

  it("rejects allocation metadata that claims a corridor narrower than required clearance", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.gridAllocation = {
      corridorWidthMeters: 0.5,
      columnCenters: [5],
      rowCenters: [5],
      columnBoundaries: [0, 10],
      rowBoundaries: [0, 10],
    };
    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        message: "Allocated corridor width is invalid.",
      }),
    );
  });

  it("rejects an unbounded decorative chamber despite its nominal area", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "unbounded-room",
        kind: "rectangle",
        areaMetersSquared: 16,
        points: [
          { x: 3, y: 3 },
          { x: 7, y: 3 },
          { x: 7, y: 7 },
          { x: 3, y: 7 },
        ],
      },
    ];
    const chamberTopology: IntendedTopology = {
      ...singleCell,
      nodes: [{ ...singleCell.nodes[0], kind: "chamber" }],
    };

    expect(validatePhysicalCandidate(chamberTopology, geometry, 1).status).toBe(
      "invalid",
    );
  });

  it("rejects a chamber assigned to the entrance and exit topology nodes", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "room",
        kind: "rectangle",
        areaMetersSquared: 64,
        points: [
          { x: 1, y: 1 },
          { x: 9, y: 1 },
          { x: 9, y: 9 },
          { x: 1, y: 9 },
        ],
      },
    ];
    const chamberTopology: IntendedTopology = {
      ...singleCell,
      nodes: [{ ...singleCell.nodes[0], kind: "chamber" }],
    };

    const result = validatePhysicalCandidate(chamberTopology, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-endpoint",
        message:
          "Entrance and exit must connect to ordinary corridor nodes, not chambers.",
      }),
    );
  });

  it("treats a solid region as a non-traversable physical obstacle", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.solidRegions = [
      {
        id: "solid-divider",
        kind: "rectangle",
        bounds: { minX: 4.5, maxX: 5.5, minY: 1, maxY: 9 },
      },
    ];

    const result = validatePhysicalCandidate(singleCell, geometry, 1);

    expect(result.status).toBe("invalid");
    expect(result.eligibleForVerification).toBe(false);
  });

  it("rejects overlapping solid regions independently of navigation", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.solidRegions = [
      {
        id: "first-solid",
        kind: "rectangle",
        bounds: { minX: 2, maxX: 5, minY: 2, maxY: 5 },
      },
      {
        id: "second-solid",
        kind: "rectangle",
        bounds: { minX: 4, maxX: 7, minY: 4, maxY: 7 },
      },
    ];

    const result = validatePhysicalCandidate(singleCell, geometry, 1);

    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        entityId: "second-solid",
        message: "Solid regions must not overlap.",
      }),
    );
  });

  it("rejects a chamber whose declared area differs from its physical interior", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "room",
        kind: "rectangle",
        areaMetersSquared: 16,
        points: [
          { x: 1, y: 1 },
          { x: 9, y: 1 },
          { x: 9, y: 9 },
          { x: 1, y: 9 },
        ],
      },
    ];
    const chamberTopology: IntendedTopology = {
      ...singleCell,
      nodes: [{ ...singleCell.nodes[0], kind: "chamber" }],
    };

    expect(validatePhysicalCandidate(chamberTopology, geometry, 1).status).toBe(
      "invalid",
    );
  });

  it("rejects a wall inside the declared chamber floor even when navigation remains connected", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "room-with-obstacle",
        kind: "rectangle",
        areaMetersSquared: 64,
        points: [
          { x: 1, y: 1 },
          { x: 9, y: 1 },
          { x: 9, y: 9 },
          { x: 1, y: 9 },
        ],
      },
    ];
    geometry.walls.push({
      id: "interior-wall",
      kind: "straight",
      start: { x: 5, y: 3 },
      end: { x: 5, y: 7 },
      thicknessMeters: 1,
    });
    const chamberTopology: IntendedTopology = {
      ...singleCell,
      nodes: [{ ...singleCell.nodes[0], kind: "chamber" }],
    };

    const result = validatePhysicalCandidate(chamberTopology, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        entityId: "room-with-obstacle",
        message: expect.stringContaining("wall footprint"),
      }),
    );
  });

  it("rejects overlapping rectangular chamber interiors independently of connectivity", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "first-room",
        kind: "rectangle",
        areaMetersSquared: 16,
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 5, y: 5 },
          { x: 1, y: 5 },
        ],
      },
      {
        id: "second-room",
        kind: "rectangle",
        areaMetersSquared: 16,
        points: [
          { x: 4, y: 4 },
          { x: 8, y: 4 },
          { x: 8, y: 8 },
          { x: 4, y: 8 },
        ],
      },
    ];

    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        message: expect.stringContaining("overlap"),
      }),
    );
  });

  it("does not classify chamber floors that only touch as overlapping", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "first-room",
        kind: "rectangle",
        areaMetersSquared: 16,
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 5, y: 5 },
          { x: 1, y: 5 },
        ],
      },
      {
        id: "second-room",
        kind: "rectangle",
        areaMetersSquared: 16,
        points: [
          { x: 5, y: 1 },
          { x: 9, y: 1 },
          { x: 9, y: 5 },
          { x: 5, y: 5 },
        ],
      },
    ];

    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(
      result.navigation.issues.some((issue) =>
        issue.message.includes("overlap"),
      ),
    ).toBe(false);
  });

  it("reports incomplete validation when chamber-overlap analysis exceeds its work limit", () => {
    const geometry = referenceGeometry([]);
    geometry.boundsWidthMeters = 122;
    geometry.boundsDepthMeters = 62;
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.connectedRegionId = "node-0-0";
    geometry.chambers = separatedRoomGrid();

    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result).toMatchObject({
      status: "incomplete",
      eligibleForVerification: false,
    });
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "resource-limit",
        message: expect.stringContaining("Chamber overlap"),
      }),
    );
  });

  it("reports incomplete validation when chamber-wall checks exceed the work limit", () => {
    const walls: Wall[] = Array.from({ length: 224 }, (_, index) => {
      const x = 0.5 + index * 0.5;
      return {
        id: `wall-${index}`,
        kind: "straight",
        start: { x, y: 61.4 },
        end: { x, y: 61.6 },
        thicknessMeters: 0.1,
      };
    });
    const geometry = referenceGeometry(walls);
    geometry.boundsWidthMeters = 122;
    geometry.boundsDepthMeters = 62;
    geometry.chambers = separatedRoomGrid();
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.connectedRegionId = "node-0-0";

    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result).toMatchObject({
      status: "incomplete",
      eligibleForVerification: false,
    });
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "resource-limit",
        message: expect.stringContaining("Chamber overlap"),
      }),
    );
  });

  it("rejects a self-crossing rectangle even when its bounding box has the declared area", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "crossed-room",
        kind: "rectangle",
        areaMetersSquared: 64,
        points: [
          { x: 1, y: 1 },
          { x: 9, y: 9 },
          { x: 9, y: 1 },
          { x: 1, y: 9 },
        ],
      },
    ];
    const chamberTopology: IntendedTopology = {
      ...singleCell,
      nodes: [{ ...singleCell.nodes[0], kind: "chamber" }],
    };

    expect(validatePhysicalCandidate(chamberTopology, geometry, 1).status).toBe(
      "invalid",
    );
  });

  it("rejects a rectangular chamber without four boundary corners", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "incomplete-room",
        kind: "rectangle",
        areaMetersSquared: 64,
        points: [
          { x: 1, y: 1 },
          { x: 9, y: 1 },
          { x: 9, y: 9 },
        ],
      },
    ];
    const chamberTopology: IntendedTopology = {
      ...singleCell,
      nodes: [{ ...singleCell.nodes[0], kind: "chamber" }],
    };

    expect(validatePhysicalCandidate(chamberTopology, geometry, 1).status).toBe(
      "invalid",
    );
  });

  it("rejects non-finite chamber area before using its boundary", () => {
    const geometry = enclosedReferenceGeometry();
    geometry.chambers = [
      {
        id: "invalid-area",
        kind: "rectangle",
        areaMetersSquared: Number.NaN,
        points: [
          { x: 1, y: 1 },
          { x: 9, y: 1 },
          { x: 9, y: 9 },
          { x: 1, y: 9 },
        ],
      },
    ];

    const result = validatePhysicalCandidate(singleCell, geometry, 1);
    expect(result.status).toBe("invalid");
    expect(result.navigation.issues).toContainEqual(
      expect.objectContaining({
        code: "invalid-geometry",
        entityId: "invalid-area",
      }),
    );
  });

  it("rejects a missing physical perimeter rather than relying on design bounds", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "independent-missing-perimeter",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [],
    };
    const geometry = referenceGeometry([]);
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.connectedRegionId = "node-0-0";

    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.status).toBe("invalid");
    expect(validation.eligibleForVerification).toBe(false);
  });

  it("retains a deterministic clearance-valid path around an internal wall", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "detour",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [],
    };
    const reference = referenceGeometry([
      {
        id: "obstacle",
        kind: "straight",
        start: { x: 3, y: 3 },
        end: { x: 3, y: 7 },
        thicknessMeters: 1,
      },
    ]);
    reference.entrance.connectedRegionId = "node-0-0";
    reference.exit.connectedRegionId = "node-0-0";
    const geometry = encloseFixture(reference);
    const first = validatePhysicalCandidate(topology, geometry, 1);
    const second = validatePhysicalCandidate(topology, geometry, 1);
    expect(first.status).toBe("valid");
    const travel = first.validatedNavigation?.routeTravel.find(
      (item) =>
        item.fromLocationId === "route-entrance" &&
        item.toLocationId === "route-exit",
    );
    expect(travel?.waypoints).toHaveLength(6);
    const expected = [
      { x: 0, y: 5 },
      { x: 1.5, y: 5 },
      { x: 2, y: 8 },
      { x: 4, y: 8 },
      { x: 8.5, y: 5 },
      { x: 10, y: 5 },
    ];
    travel?.waypoints.forEach((point, index) => {
      expect(point.x).toBeCloseTo(expected[index].x, 6);
      expect(point.y).toBeCloseTo(expected[index].y, 6);
    });
    expect(travel?.distanceMeters).toBeCloseTo(
      5 + Math.sqrt(9.25) + Math.sqrt(29.25),
    );
    expect(second.validatedNavigation?.routeTravel).toEqual(
      first.validatedNavigation?.routeTravel,
    );
    expect(Object.isFrozen(travel?.waypoints)).toBe(true);
    expect(Object.isFrozen(travel?.waypoints[1])).toBe(true);
  });

  it("keeps solvability conclusive when physical route geometry exceeds its work limit", () => {
    const topology: IntendedTopology = {
      mode: "maze",
      seed: "route-budget",
      nodes: [
        {
          id: "node-0-0",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
      ],
      edges: [],
    };
    const geometry = referenceGeometry(
      Array.from({ length: 60 }, (_, index) => ({
        id: `wall-${index}`,
        kind: "straight" as const,
        start: { x: 2 + index * 2, y: 1 },
        end: { x: 2 + index * 2, y: 20 },
        thicknessMeters: 1,
      })),
    );
    geometry.boundsWidthMeters = 160;
    geometry.boundsDepthMeters = 80;
    geometry.entrance.position = { x: 1, y: 40 };
    geometry.exit.position = { x: 159, y: 40 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.connectedRegionId = "node-0-0";
    const physical = validatePhysicalCandidate(
      topology,
      encloseFixture(geometry),
      1,
    );
    expect(physical.status).toBe("valid");
    if (!physical.validatedNavigation)
      throw new Error("Expected valid navigation");
    expect(physical.validatedNavigation.routeMetricStatus).toBe("incomplete");
    const verification = verifySolvability(physical.validatedNavigation, null);
    expect(verification.status).toBe("solvable");
    expect(verification.scope).toBe("navigation-reachability");
    expect(
      buildVerifiedCompletionRoute(physical.validatedNavigation, null),
    ).toEqual({ status: "unavailable", reason: "route-evidence-incomplete" });
  });

  it("rejects a wall-end shortcut in the independently specified 20 by 10 m fixture", () => {
    const topology = referenceTwoCellTopology(false);
    const geometry = referenceGeometry([
      {
        id: "short-divider",
        kind: "straight",
        start: { x: 10, y: 3 },
        end: { x: 10, y: 7 },
        thicknessMeters: 1,
      },
    ]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 5, y: 5 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 5 };
    geometry.exit.connectedRegionId = "node-0-1";

    const validation = validatePhysicalCandidate(
      topology,
      encloseFixture(geometry),
      1,
    );

    expect(validation.navigation.issues).toEqual([]);
    expect(validation.navigation.regions).toHaveLength(1);
    expect(validation.navigation.entranceRegionId).toBe(
      validation.navigation.exitRegionId,
    );
    expect(validation.eligibleForVerification).toBe(false);
    const crossingEvidence = validation.boundaryEvidence.find(
      (boundary) => boundary.from === "node-0-0" && boundary.to === "node-0-1",
    );
    expect(crossingEvidence?.physicallyTraversable).toBe(true);
    expect(crossingEvidence?.passageWitnesses[0].position.y).toBeCloseTo(1.75);
    expect(crossingEvidence?.passageWitnesses[1].position.y).toBeCloseTo(8.25);
    expect(validation.navigation.connections).toHaveLength(2);
    expect(validation.connectivityMismatches).toEqual([
      expect.objectContaining({
        expectedTraversable: false,
        physicallyTraversable: true,
      }),
    ]);
  });

  it("accepts a passage exactly at the configured physical clearance", () => {
    const topology = referenceTwoCellTopology(true);
    const geometry = referenceGeometry([
      {
        id: "divider-lower",
        kind: "straight",
        start: { x: 10, y: 0.5 },
        end: { x: 10, y: 4 },
        thicknessMeters: 1,
      },
      {
        id: "divider-upper",
        kind: "straight",
        start: { x: 10, y: 6 },
        end: { x: 10, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 5, y: 5 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 5 };
    geometry.exit.connectedRegionId = "node-0-1";

    const validation = validatePhysicalCandidate(
      topology,
      encloseFixture(geometry),
      1,
    );

    expect(validation.status).toBe("valid");
    expect(validation.validatedNavigation).not.toBeNull();
  });

  it("binds two sibling openings to their own validated passage identities", () => {
    const topology = referenceTwoCellTopology(true);
    const geometry = referenceGeometry([
      {
        id: "divider-lower",
        kind: "straight",
        start: { x: 10, y: 0.5 },
        end: { x: 10, y: 2 },
        thicknessMeters: 1,
      },
      {
        id: "divider-middle",
        kind: "straight",
        start: { x: 10, y: 4.5 },
        end: { x: 10, y: 5.5 },
        thicknessMeters: 1,
      },
      {
        id: "divider-upper",
        kind: "straight",
        start: { x: 10, y: 8 },
        end: { x: 10, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 5, y: 3 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 3 };
    geometry.exit.connectedRegionId = "node-0-1";

    const validation = validatePhysicalCandidate(
      topology,
      encloseFixture(geometry),
      1,
    );
    const navigation = validation.validatedNavigation;
    expect(validation.status).toBe("valid");
    if (!navigation) throw new Error("Expected validated navigation");

    const connections = navigation.connections.filter(
      (connection) =>
        connection.fromRegionId === "node-0-0" &&
        connection.toRegionId === "node-0-1",
    );
    expect(connections).toHaveLength(2);
    expect(connections[0]!.witness.end).toBeLessThan(
      connections[1]!.witness.start,
    );
    const passages = connections.map((connection) =>
      navigation.routePassages.find(
        (passage) => passage.connectionId === connection.id,
      ),
    );
    expect(passages.every(Boolean)).toBe(true);

    for (let index = 0; index < connections.length; index += 1) {
      const connection = connections[index]!;
      const passage = passages[index]!;
      const siblingPassage = passages[1 - index]!;
      expect(
        validateValidatedRoutePassage(
          navigation,
          connection.id,
          passage.fromLocationId,
          passage.toLocationId,
        ).status,
      ).toBe("valid");
      expect(
        validateValidatedRoutePassage(
          navigation,
          connection.id,
          siblingPassage.fromLocationId,
          siblingPassage.toLocationId,
        ).status,
      ).toBe("invalid");
    }
  });

  it("records a physical barrier witness for an intended non-edge", () => {
    const topology = referenceTwoCellTopology(false);
    const geometry = referenceGeometry([
      {
        id: "full-divider",
        kind: "straight",
        start: { x: 10, y: 0.5 },
        end: { x: 10, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 5, y: 5 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 5 };
    geometry.exit.connectedRegionId = "node-0-1";

    const validation = validatePhysicalCandidate(
      topology,
      encloseFixture(geometry),
      1,
    );

    expect(validation.status).toBe("valid");
    expect(
      validation.nodeMappings.map((mapping) => mapping.physicalComponentId),
    ).toEqual(["physical-region-1", "physical-region-2"]);
    expect(validation.boundaryEvidence[0]).toMatchObject({
      expectedTraversable: false,
      physicallyTraversable: false,
    });
    expect(validation.boundaryEvidence[0].barrierWitness).not.toBeNull();
    expect(validation.navigation.connections).toEqual([]);
  });

  it("rejects a disconnected physical free-space pocket outside the intended topology", () => {
    const topology = referenceTwoCellTopology(true);
    const geometry = referenceGeometry([
      {
        id: "pocket-north",
        kind: "straight",
        start: { x: 1, y: 1 },
        end: { x: 4, y: 1 },
        thicknessMeters: 1,
      },
      {
        id: "pocket-south",
        kind: "straight",
        start: { x: 1, y: 4 },
        end: { x: 4, y: 4 },
        thicknessMeters: 1,
      },
      {
        id: "pocket-west",
        kind: "straight",
        start: { x: 1, y: 1 },
        end: { x: 1, y: 4 },
        thicknessMeters: 1,
      },
      {
        id: "pocket-east",
        kind: "straight",
        start: { x: 4, y: 1 },
        end: { x: 4, y: 4 },
        thicknessMeters: 1,
      },
    ]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 7, y: 7 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 5 };
    geometry.exit.connectedRegionId = "node-0-1";

    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.navigation.regions).toHaveLength(2);
    expect(validation.status).toBe("invalid");
    expect(validation.eligibleForVerification).toBe(false);
    expect(validation.navigation.issues).toContainEqual(
      expect.objectContaining({
        message:
          "A physical free-space region has no intended topology mapping.",
      }),
    );
  });

  it("keeps reference connectivity stable when free space is subdivided without a cut", () => {
    const topology = referenceTwoCellTopology(true);
    const openGeometry = referenceGeometry([]);
    const subdividedGeometry = referenceGeometry([
      {
        id: "local-subdivision",
        kind: "straight",
        start: { x: 5, y: 2 },
        end: { x: 5, y: 3 },
        thicknessMeters: 1,
      },
    ]);
    for (const geometry of [openGeometry, subdividedGeometry]) {
      geometry.boundsWidthMeters = 20;
      geometry.entrance.position = { x: 5, y: 6 };
      geometry.exit.position = { x: 15, y: 6 };
    }

    const openNavigation = reconstructPhysicalNavigation(openGeometry, 1);
    const subdividedNavigation = reconstructPhysicalNavigation(
      subdividedGeometry,
      1,
    );
    const openValidation = validatePhysicalCandidate(topology, openGeometry, 1);
    const subdividedValidation = validatePhysicalCandidate(
      topology,
      subdividedGeometry,
      1,
    );

    expect(openNavigation.regions).toHaveLength(1);
    expect(subdividedNavigation.regions).toHaveLength(1);
    expect(openNavigation.entranceRegionId).toBe(openNavigation.exitRegionId);
    expect(subdividedNavigation.entranceRegionId).toBe(
      subdividedNavigation.exitRegionId,
    );
    expect(subdividedNavigation.decompositionCellCount).toBeGreaterThan(
      openNavigation.decompositionCellCount,
    );
    expect(
      compareIntendedTopologyToPhysicalGeometry(topology, openGeometry, 1),
    ).toEqual([]);
    expect(
      compareIntendedTopologyToPhysicalGeometry(
        topology,
        subdividedGeometry,
        1,
      ),
    ).toEqual([]);
    expect(subdividedValidation.boundaryEvidence).toEqual(
      openValidation.boundaryEvidence,
    );
    expect(subdividedValidation.nodeMappings).toEqual(
      openValidation.nodeMappings,
    );
  });

  it("rejects a portal with valid-looking region IDs that do not meet at its opening", () => {
    const topology = referenceTwoCellTopology(true);
    const geometry = referenceGeometry([
      {
        id: "continuous-divider",
        kind: "straight",
        start: { x: 10, y: 0.5 },
        end: { x: 10, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 5, y: 5 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 5 };
    geometry.exit.connectedRegionId = "node-0-1";
    geometry.portals = [
      {
        id: "misplaced-portal",
        kind: "portal",
        type: "ordinary",
        position: { x: 2, y: 5 },
        widthMeters: 1,
        connectedRegionIds: ["node-0-0", "node-0-1"],
        dependencies: [],
      },
    ];

    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.navigation.regions).toHaveLength(2);
    expect(validation.navigation.portalValidations[0]).toMatchObject({
      valid: false,
      portalId: "misplaced-portal",
    });
    expect(
      validation.navigation.issues.some(
        (issue) =>
          issue.code === "invalid-portal" &&
          issue.entityId === "misplaced-portal",
      ),
    ).toBe(true);
    expect(validation.boundaryEvidence[0].barrierWitness).not.toBeNull();
  });

  it("records portal evidence only for a physically open adjacent-region crossing", () => {
    const topology = referenceTwoCellTopology(true);
    const geometry = referenceGeometry([]);
    geometry.boundsWidthMeters = 20;
    geometry.entrance.position = { x: 5, y: 5 };
    geometry.entrance.connectedRegionId = "node-0-0";
    geometry.exit.position = { x: 15, y: 5 };
    geometry.exit.connectedRegionId = "node-0-1";
    geometry.portals = [
      {
        id: "valid-crossing-portal",
        kind: "portal",
        type: "ordinary",
        position: { x: 10, y: 5 },
        widthMeters: 1,
        connectedRegionIds: ["node-0-0", "node-0-1"],
        dependencies: [],
      },
    ];

    const validation = validatePhysicalCandidate(
      topology,
      encloseFixture(geometry),
      1,
    );

    expect(validation.eligibleForVerification).toBe(true);
    expect(validation.navigation.portalValidations[0]).toMatchObject({
      valid: true,
      portalId: "valid-crossing-portal",
    });
    expect(validation.navigation.connections).toContainEqual(
      expect.objectContaining({
        portalId: "valid-crossing-portal",
        fromRegionId: "node-0-0",
        toRegionId: "node-0-1",
      }),
    );
  });

  it.each(["secret", "permanently-inaccessible"] as const)(
    "rejects a %s portal assigned to an existing base passage",
    (type) => {
      const topology = referenceTwoCellTopology(true);
      const geometry = referenceGeometry([]);
      geometry.boundsWidthMeters = 20;
      geometry.entrance.position = { x: 5, y: 5 };
      geometry.entrance.connectedRegionId = "node-0-0";
      geometry.exit.position = { x: 15, y: 5 };
      geometry.exit.connectedRegionId = "node-0-1";
      geometry.portals = [
        {
          id: "misassigned-typed-portal",
          kind: "portal",
          type,
          position: { x: 10, y: 5 },
          widthMeters: 1,
          connectedRegionIds: ["node-0-0", "node-0-1"],
          dependencies: [],
        },
      ];

      const validation = validatePhysicalCandidate(
        topology,
        encloseFixture(geometry),
        1,
      );

      expect(validation.navigation.portalValidations[0]).toMatchObject({
        valid: false,
        portalId: "misassigned-typed-portal",
      });
      expect(validation.navigation.issues).toContainEqual(
        expect.objectContaining({
          code: "invalid-portal",
          entityId: "misassigned-typed-portal",
        }),
      );
      const modificationValidation = validateModificationImpactCandidate(
        topology,
        encloseFixture(geometry),
        1,
      );
      expect(modificationValidation.eligibleForVerification).toBe(true);
      expect(
        modificationValidation.navigation.portalValidations[0],
      ).toMatchObject({
        valid: true,
        portalId: "misassigned-typed-portal",
      });
    },
  );

  it("rejects an ordinary portal that physically adds a non-base connection", () => {
    const topology = referenceTwoCellTopology(false);
    const construction = constructOrthogonalGeometry(
      topology,
      {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 20,
        depthMeters: 10,
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
      },
      {
        portals: [
          {
            id: "added-connection",
            type: "secret",
            dependencies: [],
            fromRegionId: "node-0-0",
            toRegionId: "node-0-1",
          },
        ],
      },
    );
    if (!construction.geometry) {
      throw new Error("Expected an open typed portal construction.");
    }
    construction.geometry.portals[0].type = "ordinary";

    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      1,
    );

    expect(validation.navigation.portalValidations[0]).toMatchObject({
      valid: false,
      portalId: "added-connection",
    });
  });

  it("does not allow a caller-built graph to enter production verification", () => {
    const callerBuiltGraph = {
      geometryValid: true,
      minimumPassageWidthMeters: 1,
      progressionMode: "unordered",
      regions: ["entrance", "exit"],
      connections: [
        { id: "caller-edge", fromRegionId: "entrance", toRegionId: "exit" },
      ],
      objectives: [],
      entranceRegionId: "entrance",
      exitRegionId: "exit",
      exitDependencies: [],
    };
    const progression = {
      progressionMode: "unordered" as const,
      objectives: [],
      exitDependencies: [],
    };

    expect(
      Reflect.apply(verifySolvability, undefined, [
        callerBuiltGraph,
        progression,
      ]),
    ).toMatchObject({
      status: "invalid-geometry",
      exploredStates: 0,
    });
  });

  it("independently reconstructs connected traversability from generated wall footprints", () => {
    const topology = generateIntendedTopology({
      rows: 4,
      columns: 4,
      mode: "maze",
      seed: "physical-reference",
    });
    const construction = constructOrthogonalGeometry(topology, {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 40,
      depthMeters: 40,
    });
    expect(construction.geometry).not.toBeNull();
    const navigation = reconstructPhysicalNavigation(construction.geometry!, 1);

    expect(navigation.issues).toEqual([]);
    expect(navigation.regions).toHaveLength(1);
    expect(navigation.entranceRegionId).toBe(navigation.exitRegionId);
    expect(
      compareIntendedTopologyToPhysicalGeometry(
        topology,
        construction.geometry!,
        1,
      ),
    ).toEqual([]);
  });

  it("detects an unintended physical shortcut absent from intended topology", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "shortcut-reference",
    });
    const construction = constructOrthogonalGeometry(topology, {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 20,
    });
    expect(construction.geometry).not.toBeNull();
    const intendedEdges = new Set(
      topology.edges.map((edge) => [edge.from, edge.to].sort().join("|")),
    );
    let removedWallId: string | null = null;
    for (const [from, to, wallId] of [
      ["node-0-0", "node-0-1", "wall-v-0-0"],
      ["node-1-0", "node-1-1", "wall-v-1-0"],
      ["node-0-0", "node-1-0", "wall-h-0-0"],
      ["node-0-1", "node-1-1", "wall-h-0-1"],
    ]) {
      if (!intendedEdges.has([from, to].sort().join("|"))) {
        removedWallId = wallId;
        break;
      }
    }
    expect(removedWallId).not.toBeNull();
    construction.geometry!.walls = construction.geometry!.walls.filter(
      (wall) => wall.id !== removedWallId,
    );

    const mismatches = compareIntendedTopologyToPhysicalGeometry(
      topology,
      construction.geometry!,
      1,
    );
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0].physicallyTraversable).toBe(true);
    expect(mismatches[0].expectedTraversable).toBe(false);
  });

  it("prevents a narrow physical opening from reaching progression verification", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 2,
      mode: "maze",
      seed: "narrow-opening",
    });
    const construction = constructOrthogonalGeometry(topology, {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 10,
    });
    expect(construction.geometry).not.toBeNull();
    const first = construction.geometry!.walls.find(
      (wall) => wall.id === "wall-v-0-0-a",
    );
    const second = construction.geometry!.walls.find(
      (wall) => wall.id === "wall-v-0-0-b",
    );
    expect(first?.kind).toBe("straight");
    expect(second?.kind).toBe("straight");
    if (first?.kind !== "straight" || second?.kind !== "straight") return;
    first.end.y = 4.5;
    second.start.y = 5.5;

    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry!,
      1,
    );
    expect(validation.eligibleForVerification).toBe(false);
    expect(validation.connectivityMismatches[0].expectedTraversable).toBe(true);
    expect(validation.connectivityMismatches[0].physicallyTraversable).toBe(
      false,
    );
  });

  it("rejects nearly touching wall ends that leave only a microscopic gap", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 2,
      mode: "maze",
      seed: "microscopic-gap",
    });
    const construction = constructOrthogonalGeometry(topology, {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 10,
    });
    expect(construction.geometry).not.toBeNull();
    const first = construction.geometry!.walls.find(
      (wall) => wall.id === "wall-v-0-0-a",
    );
    const second = construction.geometry!.walls.find(
      (wall) => wall.id === "wall-v-0-0-b",
    );
    expect(first?.kind).toBe("straight");
    expect(second?.kind).toBe("straight");
    if (first?.kind !== "straight" || second?.kind !== "straight") return;
    first.end.y = 5 - 1e-8;
    second.start.y = 5 + 1e-8;

    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry!,
      1,
    );

    expect(validation.eligibleForVerification).toBe(false);
    expect(
      validation.connectivityMismatches.some(
        (mismatch) =>
          mismatch.expectedTraversable && !mismatch.physicallyTraversable,
      ),
    ).toBe(true);
  });

  it("rejects coincident and diagonal walls before verification", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 1,
      mode: "maze",
      seed: "wall-errors",
    });
    const geometry = referenceGeometry([
      {
        id: "straight",
        kind: "straight",
        start: { x: 5, y: 1 },
        end: { x: 5, y: 9 },
        thicknessMeters: 1,
      },
      {
        id: "duplicate",
        kind: "straight",
        start: { x: 5, y: 1 },
        end: { x: 5, y: 9 },
        thicknessMeters: 1,
      },
      {
        id: "diagonal",
        kind: "straight",
        start: { x: 1, y: 1 },
        end: { x: 2, y: 2 },
        thicknessMeters: 1,
      },
    ]);
    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.eligibleForVerification).toBe(false);
    expect(
      validation.navigation.issues.filter(
        (issue) => issue.code === "invalid-wall",
      ).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("rejects out-of-bounds endpoints and portals instead of mapping them to edge cells", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 1,
      mode: "maze",
      seed: "out-of-bounds-endpoint",
    });
    const geometry = referenceGeometry([]);
    geometry.exit.position.x = 1000;
    geometry.portals = [
      {
        id: "out-of-bounds-portal",
        kind: "portal",
        type: "ordinary",
        position: { x: 1000, y: 5 },
        widthMeters: 1,
        connectedRegionIds: ["physical-region-1", "physical-region-2"],
        dependencies: [],
      },
    ];

    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.eligibleForVerification).toBe(false);
    expect(
      validation.navigation.issues.some(
        (issue) =>
          issue.code === "invalid-endpoint" && issue.entityId === "exit",
      ),
    ).toBe(true);
    expect(
      validation.navigation.issues.some(
        (issue) =>
          issue.code === "invalid-portal" &&
          issue.entityId === "out-of-bounds-portal",
      ),
    ).toBe(true);
  });

  it("rejects portal region declarations that do not match physical regions", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 1,
      mode: "maze",
      seed: "portal-region-mismatch",
    });
    const geometry = referenceGeometry([
      {
        id: "divider",
        kind: "straight",
        start: { x: 5, y: 0.5 },
        end: { x: 5, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    geometry.portals = [
      {
        id: "wrong-region-pair",
        kind: "portal",
        type: "ordinary",
        position: { x: 2, y: 5 },
        widthMeters: 1,
        connectedRegionIds: ["physical-region-99", "physical-region-2"],
        dependencies: [],
      },
    ];

    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.eligibleForVerification).toBe(false);
    expect(
      validation.navigation.issues.some(
        (issue) =>
          issue.code === "invalid-portal" &&
          issue.entityId === "wrong-region-pair",
      ),
    ).toBe(true);
  });

  it("rejects non-finite physical wall dimensions before decomposition", () => {
    const topology = generateIntendedTopology({
      rows: 1,
      columns: 1,
      mode: "maze",
      seed: "non-finite-wall",
    });
    const geometry = referenceGeometry([
      {
        id: "nan-thickness",
        kind: "straight",
        start: { x: 5, y: 1 },
        end: { x: 5, y: 9 },
        thicknessMeters: Number.NaN,
      },
    ]);

    const validation = validatePhysicalCandidate(topology, geometry, 1);

    expect(validation.eligibleForVerification).toBe(false);
    expect(
      validation.navigation.issues.some(
        (issue) =>
          issue.code === "invalid-wall" && issue.entityId === "nan-thickness",
      ),
    ).toBe(true);
  });

  it("finds two regions separated by a continuous physical wall independent of intended IDs", () => {
    const geometry = referenceGeometry([
      {
        id: "divider",
        kind: "straight",
        start: { x: 5, y: 0.5 },
        end: { x: 5, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    const navigation = reconstructPhysicalNavigation(geometry, 1);

    expect(navigation.regions).toHaveLength(2);
    expect(navigation.entranceRegionId).not.toBe(navigation.exitRegionId);
    expect(navigation.issues).toEqual([]);
  });

  it("rejects undersized portals and portals inside wall obstacles", () => {
    const geometry = referenceGeometry([
      {
        id: "wall",
        kind: "straight",
        start: { x: 5, y: 0.5 },
        end: { x: 5, y: 9.5 },
        thicknessMeters: 1,
      },
    ]);
    geometry.portals = [
      {
        id: "small",
        kind: "portal",
        type: "ordinary",
        position: { x: 2, y: 2 },
        widthMeters: 0.5,
        connectedRegionIds: ["a", "b"],
        dependencies: [],
      },
      {
        id: "blocked",
        kind: "portal",
        type: "ordinary",
        position: { x: 5, y: 5 },
        widthMeters: 1,
        connectedRegionIds: ["a", "b"],
        dependencies: [],
      },
    ];
    const navigation = reconstructPhysicalNavigation(geometry, 1);

    expect(navigation.portalValidations.map((portal) => portal.valid)).toEqual([
      false,
      false,
    ]);
    expect(
      navigation.issues.filter((issue) => issue.code === "invalid-portal"),
    ).toHaveLength(2);
  });

  it("reports an explicit technical resource limit", () => {
    const geometry = referenceGeometry([]);
    const navigation = reconstructPhysicalNavigation(geometry, 1, 0);

    expect(navigation.issues[0].code).toBe("resource-limit");
    expect(navigation.regions).toEqual([]);

    const validation = validatePhysicalCandidate(
      referenceTwoCellTopology(true),
      geometry,
      1,
      0,
    );
    expect(validation.status).toBe("incomplete");
    expect(validation.eligibleForVerification).toBe(false);
    expect(validation.connectivityMismatches).toEqual([]);
  });
});
