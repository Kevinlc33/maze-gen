import { deriveCandidateSeed } from "../config/seed";
import type {
  MazeConfig,
  ChamberConfig,
  PerimeterWall,
  PerimeterWallPreference,
  ResolvedEndpoint,
} from "../domain/types";
import type { IntendedTopology } from "../topology/generator";
import {
  findUnresolvedWallIntersections,
  validateCircularWall,
} from "./curvedGeometry";
import type {
  CircularWall,
  MazeGeometry,
  PolarGridLayout,
  Wall,
} from "./models";

const FULL_TURN = 2 * Math.PI;
const EPSILON = 1e-8;

export interface PolarGeometryConstructionResult {
  geometry: MazeGeometry | null;
  issues: readonly string[];
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function canonicalPair(first: string, second: string): string {
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

function positiveAngle(angle: number): number {
  return ((angle % FULL_TURN) + FULL_TURN) % FULL_TURN;
}

function positiveSweep(start: number, end: number): number {
  return positiveAngle(end - start);
}

function cardinalAngle(wall: PerimeterWall): number {
  switch (wall) {
    case "north":
      return -Math.PI / 2;
    case "east":
      return 0;
    case "south":
      return Math.PI / 2;
    case "west":
      return Math.PI;
  }
}

function resolveWallPreference(
  preference: PerimeterWallPreference,
  random: () => number,
): PerimeterWall {
  if (preference !== "random") return preference;
  const walls: PerimeterWall[] = ["north", "east", "south", "west"];
  return walls[Math.floor(random() * walls.length)] ?? "north";
}

function resolveEndpoint(
  preference: MazeConfig["entrancePlacement"],
  layout: PolarGridLayout,
  random: () => number,
): ResolvedEndpoint | null {
  const wall = resolveWallPreference(preference.wall, random);
  const direction =
    wall === "north" || wall === "east" ? 1 : -1;
  const positionOffset =
    preference.position === "start"
      ? -Math.PI / 4
      : preference.position === "end"
        ? Math.PI / 4
        : preference.position === "random"
          ? (random() - 0.5) * (Math.PI / 2)
          : 0;
  const targetAngle = positiveAngle(
    cardinalAngle(wall) + direction * positionOffset,
  );
  const angles = layout.angularBoundariesRadians;
  const sectorCount = angles.length - 1;
  const outerRow = layout.gridNodeIds[layout.gridNodeIds.length - 1];
  if (!outerRow || outerRow.length !== sectorCount || sectorCount < 1)
    return null;
  let selectedNodeId: string | null = null;
  let selectedAngle = 0;
  let selectedDistance = Number.POSITIVE_INFINITY;
  for (let sector = 0; sector < sectorCount; sector += 1) {
    const start = angles[sector];
    const end = angles[sector + 1];
    const nodeId = outerRow[sector];
    if (start === undefined || end === undefined || !nodeId) continue;
    const middle = positiveAngle((start + end) / 2);
    const clockwiseDistance = positiveAngle(middle - targetAngle);
    const distance = Math.min(clockwiseDistance, FULL_TURN - clockwiseDistance);
    if (distance < selectedDistance) {
      selectedNodeId = nodeId;
      selectedAngle = middle;
      selectedDistance = distance;
    }
  }
  if (!selectedNodeId) return null;
  const outerRadius =
    layout.radialBoundariesMeters[layout.radialBoundariesMeters.length - 1];
  if (outerRadius === undefined) return null;
  return {
    wall,
    nodeId: selectedNodeId,
    position: {
      x:
        layout.center.x +
        outerRadius * Math.cos(selectedAngle),
      y:
        layout.center.y +
        outerRadius * Math.sin(selectedAngle),
    },
  };
}

function makeCircularWall(
  id: string,
  layout: PolarGridLayout,
  radiusMeters: number,
  startAngleRadians: number,
  endAngleRadians: number,
  thicknessMeters: number,
): CircularWall {
  return {
    id,
    kind: "circular",
    center: { ...layout.center },
    radiusMeters,
    startAngleRadians,
    endAngleRadians,
    thicknessMeters,
  };
}

function makePerimeterWalls(
  layout: PolarGridLayout,
  radiusMeters: number,
  thicknessMeters: number,
  openingWidthMeters: number,
  endpoints: readonly ResolvedEndpoint[],
  splitAngles: readonly number[],
): CircularWall[] | null {
  const innerSurfaceRadius = radiusMeters - thicknessMeters / 2;
  if (innerSurfaceRadius <= 0) return null;
  if (openingWidthMeters >= 2 * innerSurfaceRadius) return null;
  const openingHalfAngle =
    Math.asin(openingWidthMeters / (2 * innerSurfaceRadius)) +
    EPSILON / innerSurfaceRadius;
  const openings = endpoints
    .map((endpoint) => {
      const angle = positiveAngle(
        Math.atan2(
          endpoint.position.y - layout.center.y,
          endpoint.position.x - layout.center.x,
        ),
      );
      return {
        angle,
        start: positiveAngle(angle - openingHalfAngle),
        end: positiveAngle(angle + openingHalfAngle),
      };
    })
    .sort((left, right) => left.angle - right.angle);
  for (let index = 0; index < openings.length; index += 1) {
    const current = openings[index];
    const next = openings[(index + 1) % openings.length];
    if (!current || !next) return null;
    const remaining = positiveSweep(current.end, next.start);
    if (remaining <= EPSILON) return null;
  }
  return openings.flatMap((opening, index) => {
    const next = openings[(index + 1) % openings.length];
    if (!next) return [];
    const end = next.start;
    const sweep = positiveSweep(opening.end, end);
    if (sweep <= EPSILON) return [];
    const cuts = splitAngles
      .map((angle) => positiveAngle(angle))
      .map((angle) => ({
        angle,
        offset: positiveSweep(opening.end, angle),
      }))
      .filter(({ offset }) => offset > EPSILON && offset < sweep - EPSILON)
      .sort((left, right) => left.offset - right.offset);
    const points = [
      opening.end,
      ...cuts.map(({ offset }) => opening.end + offset),
      opening.end + sweep,
    ];
    const segments: CircularWall[] = [];
    for (let pointIndex = 0; pointIndex < points.length - 1; pointIndex += 1) {
      const start = points[pointIndex];
      const finish = points[pointIndex + 1];
      if (start === undefined || finish === undefined || finish - start <= EPSILON)
        continue;
      segments.push(
        makeCircularWall(
          `polar-perimeter-${index}-${pointIndex}`,
          layout,
          radiusMeters,
          start,
          finish,
          thicknessMeters,
        ),
      );
    }
    return segments;
  });
}

function enabledChamberIssue(chambers: readonly ChamberConfig[]): string | null {
  return chambers.some((chamber) => chamber.enabled)
    ? "Polar construction cannot omit configured rectangular chamber reservations."
    : null;
}

export function constructPolarGeometry(
  topology: IntendedTopology,
  config: MazeConfig,
  layout: PolarGridLayout,
  candidateIndex: number,
  chambers: readonly ChamberConfig[] = [],
): PolarGeometryConstructionResult {
  const chamberIssue = enabledChamberIssue(chambers);
  if (chamberIssue) {
    return { geometry: null, issues: [chamberIssue] };
  }
  const nodeIds = new Set(topology.nodes.map((node) => node.id));
  if (
    topology.wrapColumns !== true ||
    topology.nodes.length === 0 ||
    layout.gridNodeIds.some((row) =>
      row.some((nodeId) => nodeId !== null && !nodeIds.has(nodeId)),
    )
  ) {
    return {
      geometry: null,
      issues: ["Polar topology and allocated ring-sector cells are inconsistent."],
    };
  }
  const random = seededRandom(deriveCandidateSeed(config.seed, candidateIndex));
  const entrance = resolveEndpoint(
    config.entrancePlacement,
    layout,
    random,
  );
  const exit = resolveEndpoint(config.exitPlacement, layout, random);
  if (!entrance || !exit || entrance.nodeId === exit.nodeId) {
    return {
      geometry: null,
      issues: [
        "Circular endpoint preferences do not resolve to distinct perimeter sectors.",
      ],
    };
  }
  const radialBoundaries = layout.radialBoundariesMeters;
  const angularBoundaries = layout.angularBoundariesRadians;
  const outerRadius = radialBoundaries[radialBoundaries.length - 1];
  if (
    outerRadius === undefined ||
    radialBoundaries.length < 3 ||
    angularBoundaries.length < 4
  ) {
    return {
      geometry: null,
      issues: ["Polar construction requires at least one annular ring."],
    };
  }
  const connectedPairs = new Set(
    topology.edges.map((edge) => canonicalPair(edge.from, edge.to)),
  );
  const walls: Wall[] = [];
  const sectors = angularBoundaries.length - 1;
  for (
    let boundaryRow = 1;
    boundaryRow < radialBoundaries.length - 1;
    boundaryRow += 1
  ) {
    const radius = radialBoundaries[boundaryRow];
    const innerRow = layout.gridNodeIds[boundaryRow - 1];
    const outerRow = layout.gridNodeIds[boundaryRow];
    if (radius === undefined || !innerRow || !outerRow) {
      return {
        geometry: null,
        issues: ["A polar radial interface is incomplete."],
      };
    }
    for (let sector = 0; sector < sectors; sector += 1) {
      const from = innerRow[sector];
      const to = outerRow[sector];
      const start = angularBoundaries[sector];
      const end = angularBoundaries[sector + 1];
      if (!from || !to || start === undefined || end === undefined) continue;
      if (connectedPairs.has(canonicalPair(from, to))) continue;
      walls.push(
        makeCircularWall(
          `polar-radial-interface-${boundaryRow}-${sector}`,
          layout,
          radius,
          start,
          end,
          config.wallThicknessMeters,
        ),
      );
    }
  }
  for (let row = 1; row < layout.gridNodeIds.length; row += 1) {
    const cells = layout.gridNodeIds[row];
    const innerRadius = radialBoundaries[row];
    const outerRingRadius = radialBoundaries[row + 1];
    if (!cells || innerRadius === undefined || outerRingRadius === undefined)
      continue;
    for (let sector = 0; sector < sectors; sector += 1) {
      const nextSector = (sector + 1) % sectors;
      const from = cells[sector];
      const to = cells[nextSector];
      const angle = angularBoundaries[nextSector];
      if (!from || !to || angle === undefined) continue;
      if (connectedPairs.has(canonicalPair(from, to))) continue;
      const startRadius = innerRadius;
      const endRadius = outerRingRadius;
      if (endRadius <= startRadius) {
        return {
          geometry: null,
          issues: ["Polar angular interfaces have no positive clear span."],
        };
      }
      walls.push({
        id: `polar-angular-interface-${row}-${sector}`,
        kind: "straight",
        start: {
          x: layout.center.x + startRadius * Math.cos(angle),
          y: layout.center.y + startRadius * Math.sin(angle),
        },
        end: {
          x: layout.center.x + endRadius * Math.cos(angle),
          y: layout.center.y + endRadius * Math.sin(angle),
        },
        thicknessMeters: config.wallThicknessMeters,
      });
    }
  }
  const perimeterWalls = makePerimeterWalls(
    layout,
    outerRadius,
    config.wallThicknessMeters,
    config.minimumPassageWidthMeters,
    [entrance, exit],
    angularBoundaries.slice(0, -1),
  );
  if (!perimeterWalls) {
    return {
      geometry: null,
      issues: ["Circular perimeter openings overlap or cannot be resolved."],
    };
  }
  walls.push(...perimeterWalls);
  const invalidCircularWalls = walls.flatMap((wall) =>
    wall.kind === "circular"
      ? validateCircularWall(
          wall,
          config.constructionIncrementMeters,
          {
            widthMeters: config.widthMeters,
            depthMeters: config.depthMeters,
          },
        )
      : [],
  );
  if (invalidCircularWalls.length > 0) {
    return { geometry: null, issues: invalidCircularWalls };
  }
  const intersections = findUnresolvedWallIntersections(walls);
  if (intersections.length > 0) {
    return {
      geometry: null,
      issues: intersections.map(
        ({ firstWallId, secondWallId }) =>
          `Polar walls ${firstWallId} and ${secondWallId} intersect without a valid endpoint join.`,
      ),
    };
  }
  return {
    geometry: {
      schemaVersion: "3",
      levelId: "polar-candidate",
      boundsWidthMeters: config.widthMeters,
      boundsDepthMeters: config.depthMeters,
      walls,
      solidRegions: [],
      chambers: [],
      portals: [],
      entrance: {
        id: "entrance",
        kind: "entrance",
        position: { ...entrance.position },
        connectedRegionId: entrance.nodeId,
        wall: entrance.wall,
      },
      exit: {
        id: "exit",
        kind: "exit",
        position: { ...exit.position },
        connectedRegionId: exit.nodeId,
        wall: exit.wall,
      },
      endpointPlacement: {
        preferences: {
          entrance: { ...config.entrancePlacement },
          exit: { ...config.exitPlacement },
        },
        resolved: { entrance, exit },
      },
      polarGrid: layout,
    },
    issues: [],
  };
}
