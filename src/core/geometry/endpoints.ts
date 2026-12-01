import type {
  MazeConfig,
  PerimeterWall,
  Point2D,
  ResolvedEndpoint,
} from "../domain/types";
import type { EntranceExit, MazeGeometry } from "./models";
import { GEOMETRY_EPSILON_METERS } from "./precision";

export interface EndpointIssue {
  field: "entrance" | "exit";
  message: string;
}

export interface EndpointGrid {
  gridNodeIds: Array<Array<string | null>>;
  nodeCentersById: Record<string, Point2D>;
  widthMeters: number;
  depthMeters: number;
  corridorWidthMeters: number;
  northSouthOpeningWidthMeters?: number;
  eastWestOpeningWidthMeters?: number;
  wallThicknessMeters: number;
}

export interface ResolvedEndpointPair {
  preferences: {
    entrance: MazeConfig["entrancePlacement"];
    exit: MazeConfig["exitPlacement"];
  };
  resolved: {
    entrance: ResolvedEndpoint;
    exit: ResolvedEndpoint;
  };
}

interface EndpointChoice extends ResolvedEndpoint {
  along: number;
}

const WALLS: readonly PerimeterWall[] = ["north", "south", "east", "west"];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

function compareSeeded(left: string, right: string, seed: string): number {
  return (
    hashString(`${seed}:${left}`) - hashString(`${seed}:${right}`) ||
    left.localeCompare(right)
  );
}

function endpointChoices(
  grid: EndpointGrid,
  wall: PerimeterWall,
): EndpointChoice[] {
  const rows = grid.gridNodeIds.length;
  const columns = grid.gridNodeIds[0]?.length ?? 0;
  const choices: EndpointChoice[] = [];
  for (
    let index = 0;
    index < (wall === "north" || wall === "south" ? columns : rows);
    index += 1
  ) {
    const row = wall === "north" ? 0 : wall === "south" ? rows - 1 : index;
    const column = wall === "west" ? 0 : wall === "east" ? columns - 1 : index;
    const nodeId = grid.gridNodeIds[row]?.[column];
    const center = nodeId ? grid.nodeCentersById[nodeId] : undefined;
    if (!nodeId || !center) continue;
    const along = wall === "north" || wall === "south" ? center.x : center.y;
    const position =
      wall === "north"
        ? { x: center.x, y: 0 }
        : wall === "south"
          ? { x: center.x, y: grid.depthMeters }
          : wall === "west"
            ? { x: 0, y: center.y }
            : { x: grid.widthMeters, y: center.y };
    choices.push({ wall, position, nodeId, along });
  }
  return choices;
}

function rankChoices(
  choices: EndpointChoice[],
  position: MazeConfig["entrancePlacement"]["position"],
  wallLength: number,
  seed: string,
): EndpointChoice[] {
  if (position === "random") {
    return [...choices].sort((left, right) =>
      compareSeeded(
        `${left.wall}:${left.nodeId}`,
        `${right.wall}:${right.nodeId}`,
        seed,
      ),
    );
  }
  const target =
    position === "start" ? 0 : position === "end" ? wallLength : wallLength / 2;
  return [...choices].sort(
    (left, right) =>
      Math.abs(left.along - target) - Math.abs(right.along - target) ||
      compareSeeded(
        `${left.wall}:${left.nodeId}`,
        `${right.wall}:${right.nodeId}`,
        seed,
      ),
  );
}

function choicesForPreference(
  grid: EndpointGrid,
  preference: MazeConfig["entrancePlacement"],
  seed: string,
  endpointName: "entrance" | "exit",
): EndpointChoice[] {
  const walls =
    preference.wall === "random"
      ? [...WALLS].sort((left, right) =>
          compareSeeded(left, right, `${seed}:${endpointName}:wall`),
        )
      : [preference.wall];
  return walls.flatMap((wall) => {
    const wallLength =
      wall === "north" || wall === "south"
        ? grid.widthMeters
        : grid.depthMeters;
    const ranked = rankChoices(
      endpointChoices(grid, wall),
      preference.position,
      wallLength,
      `${seed}:${endpointName}:${wall}:position`,
    );
    return ranked;
  });
}

function endpointPairDoesNotConflict(
  entrance: EndpointChoice,
  exit: EndpointChoice,
  grid: EndpointGrid,
): boolean {
  if (entrance.nodeId === exit.nodeId) return false;
  const openingWidth =
    entrance.wall === "north" || entrance.wall === "south"
      ? (grid.northSouthOpeningWidthMeters ?? grid.corridorWidthMeters)
      : (grid.eastWestOpeningWidthMeters ?? grid.corridorWidthMeters);
  return (
    entrance.wall !== exit.wall ||
    Math.abs(entrance.along - exit.along) >=
      openingWidth + grid.wallThicknessMeters - GEOMETRY_EPSILON_METERS
  );
}

export function resolvePerimeterEndpoints(
  grid: EndpointGrid,
  config: MazeConfig,
): ResolvedEndpointPair | null {
  if (
    config.entrancePlacement.wall !== "random" &&
    config.exitPlacement.wall !== "random" &&
    config.entrancePlacement.wall === config.exitPlacement.wall &&
    config.entrancePlacement.position !== "random" &&
    config.entrancePlacement.position === config.exitPlacement.position
  )
    return null;
  const entrances = choicesForPreference(
    grid,
    config.entrancePlacement,
    config.seed,
    "entrance",
  );
  const exits = choicesForPreference(
    grid,
    config.exitPlacement,
    config.seed,
    "exit",
  );
  const pairs = entrances
    .flatMap((entrance, entranceRank) =>
      exits.map((exit, exitRank) => ({
        entrance,
        exit,
        entranceRank,
        exitRank,
      })),
    )
    .sort(
      (left, right) =>
        left.entranceRank +
          left.exitRank -
          right.entranceRank -
          right.exitRank ||
        left.entranceRank - right.entranceRank ||
        left.exitRank - right.exitRank,
    );
  for (const { entrance, exit } of pairs) {
    if (!endpointPairDoesNotConflict(entrance, exit, grid)) continue;
    return {
      preferences: {
        entrance: { ...config.entrancePlacement },
        exit: { ...config.exitPlacement },
      },
      resolved: {
        entrance: {
          wall: entrance.wall,
          position: entrance.position,
          nodeId: entrance.nodeId,
        },
        exit: { wall: exit.wall, position: exit.position, nodeId: exit.nodeId },
      },
    };
  }
  return null;
}

export function validateEndpoints(geometry: MazeGeometry): EndpointIssue[] {
  const issues: EndpointIssue[] = [];

  if (geometry.entrance.kind !== "entrance") {
    issues.push({
      field: "entrance",
      message: "The level must contain exactly one entrance.",
    });
  }
  if (geometry.exit.kind !== "exit") {
    issues.push({
      field: "exit",
      message: "The level must contain exactly one final exit.",
    });
  }
  if (
    !pointInsideBounds(geometry.entrance.position, geometry) ||
    !geometry.entrance.connectedRegionId
  ) {
    issues.push({
      field: "entrance",
      message: "The entrance must have valid bounds and physical access.",
    });
  }
  if (
    !pointInsideBounds(geometry.exit.position, geometry) ||
    !geometry.exit.connectedRegionId
  ) {
    issues.push({
      field: "exit",
      message: "The exit must have valid bounds and physical access.",
    });
  }
  const placement = geometry.endpointPlacement;
  if (placement) {
    const matches = (endpoint: EntranceExit, resolved: ResolvedEndpoint) =>
      endpoint.wall === resolved.wall &&
      endpoint.connectedRegionId === resolved.nodeId &&
      endpoint.position.x === resolved.position.x &&
      endpoint.position.y === resolved.position.y;
    if (!matches(geometry.entrance, placement.resolved.entrance)) {
      issues.push({
        field: "entrance",
        message:
          "Resolved entrance provenance does not match the physical opening.",
      });
    }
    if (!matches(geometry.exit, placement.resolved.exit)) {
      issues.push({
        field: "exit",
        message:
          "Resolved exit provenance does not match the physical opening.",
      });
    }
    if (
      geometry.entrance.connectedRegionId === geometry.exit.connectedRegionId ||
      (placement.resolved.entrance.wall === placement.resolved.exit.wall &&
        geometry.gridAllocation &&
        Math.abs(
          placement.resolved.entrance.wall === "north" ||
            placement.resolved.entrance.wall === "south"
            ? geometry.entrance.position.x - geometry.exit.position.x
            : geometry.entrance.position.y - geometry.exit.position.y,
        ) <
          (placement.resolved.entrance.wall === "north" ||
          placement.resolved.entrance.wall === "south"
            ? (geometry.gridAllocation.verticalCorridorWidthMeters ??
              geometry.gridAllocation.corridorWidthMeters ??
              geometry.gridAllocation.corridorWidthRangeMeters?.[1] ??
              0)
            : (geometry.gridAllocation.horizontalCorridorWidthMeters ??
              geometry.gridAllocation.corridorWidthMeters ??
              geometry.gridAllocation.corridorWidthRangeMeters?.[1] ??
              0)) +
            geometry.walls.reduce(
              (maximum, wall) => Math.max(maximum, wall.thicknessMeters),
              0,
            ) -
            GEOMETRY_EPSILON_METERS)
    ) {
      issues.push({
        field: "exit",
        message:
          "Entrance and exit must use distinct logical terminal nodes and nonoverlapping openings.",
      });
    }
  }

  return issues;
}

function pointInsideBounds(
  point: EntranceExit["position"],
  geometry: MazeGeometry,
): boolean {
  return (
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    Number.isFinite(geometry.boundsWidthMeters) &&
    Number.isFinite(geometry.boundsDepthMeters) &&
    geometry.boundsWidthMeters > 0 &&
    geometry.boundsDepthMeters > 0 &&
    point.x >= 0 &&
    point.y >= 0 &&
    point.x <= geometry.boundsWidthMeters &&
    point.y <= geometry.boundsDepthMeters
  );
}
