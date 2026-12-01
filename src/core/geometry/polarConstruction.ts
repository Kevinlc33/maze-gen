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
  const direction = wall === "north" || wall === "east" ? 1 : -1;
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
      x: layout.center.x + outerRadius * Math.cos(selectedAngle),
      y: layout.center.y + outerRadius * Math.sin(selectedAngle),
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
      if (
        start === undefined ||
        finish === undefined ||
        finish - start <= EPSILON
      )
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

export function constructPolarGeometry(
  topology: IntendedTopology,
  config: MazeConfig,
  layout: PolarGridLayout,
  candidateIndex: number,
  chamberConfigs: readonly ChamberConfig[] = [],
  portalAssignments: readonly {
    id: string;
    topologyEdgeId: string;
    type: import("../domain/types").DoorType;
    dependencies: string[];
  }[] = [],
): PolarGeometryConstructionResult {
  const nodeIds = new Set(topology.nodes.map((node) => node.id));
  if (
    topology.nodes.length === 0 ||
    !layout.gridNodeIds.some((row) =>
      row.some((nodeId) => nodeId !== null && nodeIds.has(nodeId)),
    )
  ) {
    return {
      geometry: null,
      issues: [
        "Polar topology and allocated ring-sector cells are inconsistent.",
      ],
    };
  }
  const random = seededRandom(deriveCandidateSeed(config.seed, candidateIndex));
  const entrance = resolveEndpoint(config.entrancePlacement, layout, random);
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
    const outerBoundaries =
      layout.ringAngularBoundariesRadians?.[boundaryRow - 1] ??
      angularBoundaries;
    for (let sector = 0; sector < outerRow.length; sector += 1) {
      const to = outerRow[sector];
      const start = outerBoundaries[sector];
      const end = outerBoundaries[sector + 1];
      if (!to || start === undefined || end === undefined) continue;
      const fromCandidates =
        boundaryRow === 1
          ? innerRow
          : innerRow.filter((from) => {
              const node = topology.nodes.find(
                (candidate) => candidate.id === from,
              );
              if (!node) return false;
              const innerBoundaries =
                layout.ringAngularBoundariesRadians?.[boundaryRow - 2] ??
                angularBoundaries;
              const fromStart = innerBoundaries[node.column];
              const fromEnd = innerBoundaries[node.column + 1];
              return (
                fromStart !== undefined &&
                fromEnd !== undefined &&
                fromEnd > start &&
                fromStart < end
              );
            });
      const traversable = fromCandidates.some(
        (from) => from && connectedPairs.has(canonicalPair(from, to)),
      );
      if (traversable) {
        for (const from of fromCandidates) {
          if (!from || connectedPairs.has(canonicalPair(from, to))) continue;
          const innerBoundaries =
            boundaryRow > 1
              ? layout.ringAngularBoundariesRadians?.[boundaryRow - 2]
              : null;
          const innerNode = topology.nodes.find((node) => node.id === from);
          const innerStart =
            innerNode && innerBoundaries
              ? innerBoundaries[innerNode.column]
              : start;
          const innerEnd =
            innerNode && innerBoundaries
              ? innerBoundaries[innerNode.column + 1]
              : end;
          if (
            innerStart === undefined ||
            innerEnd === undefined ||
            innerEnd <= innerStart
          )
            continue;
          const overlapStart = Math.max(start, innerStart);
          const overlapEnd = Math.min(end, innerEnd);
          if (overlapEnd <= overlapStart) continue;
          walls.push(
            makeCircularWall(
              `polar-radial-interface-${boundaryRow}-${sector}-${from}`,
              layout,
              radius,
              overlapStart,
              overlapEnd,
              config.wallThicknessMeters,
            ),
          );
        }
        continue;
      }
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
    const rowBoundaries =
      layout.ringAngularBoundariesRadians?.[row - 1] ?? angularBoundaries;
    for (let sector = 0; sector < cells.length; sector += 1) {
      const nextSector = (sector + 1) % cells.length;
      const from = cells[sector];
      const to = cells[nextSector];
      const angle = rowBoundaries[nextSector];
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
      ? validateCircularWall(wall, config.constructionIncrementMeters, {
          widthMeters: config.widthMeters,
          depthMeters: config.depthMeters,
        })
      : [],
  );
  if (invalidCircularWalls.length > 0) {
    return { geometry: null, issues: invalidCircularWalls };
  }
  const constructChambers = (configuredChambers: readonly ChamberConfig[]) =>
    configuredChambers.flatMap((chamber, index) => {
      if (!chamber.enabled) return [];
      const radius = Math.sqrt(chamber.areaMetersSquared / Math.PI);
      const hubRadius = layout.radialBoundariesMeters[1] ?? 0;
      const hubCanFit = radius * 2 <= hubRadius * 2;
      const nodeRow = hubCanFit ? 0 : 1;
      const nodeId =
        nodeRow === 0
          ? "polar-hub"
          : layout.gridNodeIds[nodeRow]?.[
              (index * 2) % (layout.gridNodeIds[nodeRow]?.length ?? 1)
            ];
      if (!nodeId) return [];
      const center = layout.nodeCentersById[nodeId];
      if (!center) return [];
      const ringInner = layout.radialBoundariesMeters[nodeRow];
      const ringOuter = layout.radialBoundariesMeters[nodeRow + 1];
      if (
        ringInner === undefined ||
        ringOuter === undefined ||
        radius * 2 >
          (nodeRow === 0 ? 2 * (ringOuter - ringInner) : ringOuter - ringInner)
      )
        return [];
      const points = Array.from({ length: 32 }, (_, pointIndex) => {
        const angle = (2 * Math.PI * pointIndex) / 32;
        return {
          x: center.x + radius * Math.cos(angle),
          y: center.y + radius * Math.sin(angle),
        };
      });
      return [
        {
          id: chamber.id,
          kind: "circle" as const,
          areaMetersSquared: chamber.areaMetersSquared,
          points,
        },
      ];
    });
  const constructedChambers = constructChambers(chamberConfigs);
  const enabledChamberCount = chamberConfigs.filter(
    (chamber) => chamber.enabled,
  ).length;
  if (constructedChambers.length !== enabledChamberCount) {
    return {
      geometry: null,
      issues: [
        "Polar construction cannot omit configured rectangular chamber reservations.",
      ],
    };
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
      levelId:
        config.geometry === "mixed"
          ? "mixed-polar-candidate"
          : "polar-candidate",
      boundsWidthMeters: config.widthMeters,
      boundsDepthMeters: config.depthMeters,
      walls,
      solidRegions: [],
      chambers: constructedChambers,
      portals: portalAssignments.flatMap((assignment) => {
        const edge = topology.edges.find(
          (candidate) => candidate.id === assignment.topologyEdgeId,
        );
        if (!edge) return [];
        const first = layout.nodeCentersById[edge.from];
        const second = layout.nodeCentersById[edge.to];
        if (!first || !second) return [];
        return [
          {
            id: assignment.id,
            kind: "portal" as const,
            type: assignment.type,
            position: {
              x: (first.x + second.x) / 2,
              y: (first.y + second.y) / 2,
            },
            widthMeters: config.minimumPassageWidthMeters,
            connectedRegionIds: [edge.from, edge.to] as [string, string],
            dependencies: [...assignment.dependencies],
          },
        ];
      }),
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
      gridAllocation: {
        corridorWidthRangeMeters: layout.corridorWidthRangeMeters ?? [
          config.minimumPassageWidthMeters,
          Math.max(
            config.minimumPassageWidthMeters,
            layout.minimumAngularClearanceMeters ??
              config.minimumPassageWidthMeters,
          ),
        ],
        corridorWidthMeters: layout.corridorWidthRangeMeters?.[0],
        columnCenters: [],
        rowCenters: [],
        columnBoundaries: [],
        rowBoundaries: [],
        gridNodeIds: layout.gridNodeIds,
        nodeCentersById: layout.nodeCentersById,
      },
      ...(config.geometry === "mixed"
        ? (() => {
            const hubRadius = layout.radialBoundariesMeters[1] ?? 0;
            return {
              mixedTransition: {
                id: "polar-cartesian-transition",
                polarRegionId: "polar-hub",
                cartesianRegionId: "mixed-cartesian-core",
                position: {
                  x: layout.center.x + hubRadius,
                  y: layout.center.y,
                },
                normal: { x: 1, y: 0 },
                tangent: { x: 0, y: 1 },
                clearWidthMeters: config.minimumPassageWidthMeters,
                sourceWallIds: walls
                  .filter(
                    (wall) =>
                      wall.id.includes("radial-interface") ||
                      wall.id.includes("perimeter"),
                  )
                  .map((wall) => wall.id)
                  .slice(0, 2),
              },
            };
          })()
        : {}),
    },
    issues: [],
  };
}
