import type { MazeConfig, WallPlacementPreference } from "../domain/types";
import { cloneGeometry, cloneWall } from "../geometry/clone";
import type { MazeGeometry, StraightWall } from "../geometry/models";
import {
  validatePhysicalCandidate,
  type ValidatedNavigationArtifact,
} from "../navigation/physicalNavigation";
import type { IntendedTopology } from "../topology/generator";
import {
  hasMatchingFullProgressionProvenance,
  verifySolvability,
  type ProgressionVerificationConfig,
  type SolvabilityResult,
} from "../verification/finiteStateVerifier";
import { verifySingleWallToggle } from "../verification/wallToggle";

export interface ToggleState {
  geometry: MazeGeometry;
  topology: IntendedTopology;
  navigation: ValidatedNavigationArtifact;
  verification: SolvabilityResult;
}

export interface VerifiedTogglePair {
  wall: StraightWall;
  connectionId: string;
  withWall: ToggleState;
  withoutWall: ToggleState;
}

export type ProductionToggleResult =
  | { status: "complete"; pair: VerifiedTogglePair }
  | { status: "no-match" }
  | { status: "incomplete"; reason: "cancelled" | "resource-limit" };

const MAX_TOGGLE_CANDIDATES = 64;

function isOnIncrement(value: number, increment: number | null): boolean {
  return (
    increment === null ||
    Math.abs(value / increment - Math.round(value / increment)) <= 1e-7
  );
}

export function wallForProductionConnection(
  geometry: MazeGeometry,
  topology: IntendedTopology,
  config: Readonly<MazeConfig>,
  connection: ValidatedNavigationArtifact["connections"][number],
): StraightWall | null {
  const from = topology.nodes.find(
    (node) => node.id === connection.fromRegionId,
  );
  const to = topology.nodes.find((node) => node.id === connection.toRegionId);
  if (!from || !to) return null;
  const rows =
    topology.nodes.reduce((max, node) => Math.max(max, node.row), -1) + 1;
  const columns =
    topology.nodes.reduce((max, node) => Math.max(max, node.column), -1) + 1;
  const cellWidth = geometry.boundsWidthMeters / columns;
  const cellDepth = geometry.boundsDepthMeters / rows;
  const halfOpening = geometry.gridAllocation
    ? Math.max(
        0,
        ((connection.witness.axis === "vertical"
          ? (geometry.gridAllocation.horizontalCorridorWidthMeters ??
            geometry.gridAllocation.corridorWidthMeters ??
            geometry.gridAllocation.corridorWidthRangeMeters?.[0] ??
            config.minimumPassageWidthMeters)
          : (geometry.gridAllocation.verticalCorridorWidthMeters ??
            geometry.gridAllocation.corridorWidthMeters ??
            geometry.gridAllocation.corridorWidthRangeMeters?.[0] ??
            config.minimumPassageWidthMeters)) -
          config.wallThicknessMeters) /
          2,
      )
    : ((config.uniformCorridorWidthMeters ?? config.minimumPassageWidthMeters) +
        config.wallThicknessMeters) /
      2;
  const center = geometry.gridAllocation
    ? connection.witness.position
    : connection.witness.axis === "vertical"
      ? {
          x: Math.max(from.column, to.column) * cellWidth,
          y: (from.row + 0.5) * cellDepth,
        }
      : {
          x: (from.column + 0.5) * cellWidth,
          y: Math.max(from.row, to.row) * cellDepth,
        };
  const wall: StraightWall = {
    id: `designated-${connection.id}`,
    kind: "straight",
    start:
      connection.witness.axis === "vertical"
        ? { x: center.x, y: center.y - halfOpening }
        : { x: center.x - halfOpening, y: center.y },
    end:
      connection.witness.axis === "vertical"
        ? { x: center.x, y: center.y + halfOpening }
        : { x: center.x + halfOpening, y: center.y },
    thicknessMeters: config.wallThicknessMeters,
  };
  const halfThickness = wall.thicknessMeters / 2;
  const surfaces = [
    Math.min(wall.start.x, wall.end.x) - halfThickness,
    Math.max(wall.start.x, wall.end.x) + halfThickness,
    Math.min(wall.start.y, wall.end.y) - halfThickness,
    Math.max(wall.start.y, wall.end.y) + halfThickness,
  ];
  return geometry.walls.some(({ id }) => id === wall.id) ||
    surfaces.some(
      (value) => !isOnIncrement(value, config.constructionIncrementMeters),
    )
    ? null
    : wall;
}

export function selectProductionWallToggle(
  geometry: MazeGeometry,
  topology: IntendedTopology,
  progression: ProgressionVerificationConfig,
  config: Readonly<MazeConfig>,
  preference: WallPlacementPreference,
  isCancelled: () => boolean,
): ProductionToggleResult {
  const baseline = validatePhysicalCandidate(
    topology,
    geometry,
    config.minimumPassageWidthMeters,
  );
  if (baseline.status === "incomplete")
    return { status: "incomplete", reason: "resource-limit" };
  const navigation = baseline.validatedNavigation;
  if (!navigation) return { status: "no-match" };
  const ordered = [...navigation.connections].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  let considered = 0;
  for (const connection of ordered) {
    if (isCancelled()) return { status: "incomplete", reason: "cancelled" };
    if (connection.portalId) continue;
    const edge = topology.edges.find(
      ({ from, to }) =>
        (from === connection.fromRegionId && to === connection.toRegionId) ||
        (to === connection.fromRegionId && from === connection.toRegionId),
    );
    if (!edge) continue;
    if (considered >= MAX_TOGGLE_CANDIDATES) {
      return { status: "incomplete", reason: "resource-limit" };
    }
    considered += 1;
    const wall = wallForProductionConnection(
      geometry,
      topology,
      config,
      connection,
    );
    if (!wall) continue;
    const topologyWithWall = {
      ...topology,
      edges: topology.edges.filter(({ id }) => id !== edge.id),
    };
    const withWallGeometry = cloneGeometry(geometry);
    withWallGeometry.walls.push(cloneWall(wall));
    const withWall = validatePhysicalCandidate(
      topologyWithWall,
      withWallGeometry,
      config.minimumPassageWidthMeters,
    );
    if (withWall.status === "incomplete")
      return { status: "incomplete", reason: "resource-limit" };
    if (!withWall.validatedNavigation) continue;
    const result = verifySingleWallToggle(
      {
        mode: "single-wall-addition",
        designatedWallId: wall.id,
        affectedConnectionId: connection.id,
        wallToAdd: wall,
        placementPreference: preference,
        minimumPassageWidthMeters: config.minimumPassageWidthMeters,
        geometry,
        topologyWithWall,
        topologyWithoutWall: topology,
        progression,
      },
      { isCancelled },
    );
    if (
      result.withWallResult.status === "verification-incomplete" ||
      result.withoutWallResult.status === "verification-incomplete" ||
      result.progressionTiming?.status === "incomplete"
    )
      return {
        status: "incomplete",
        reason: isCancelled() ? "cancelled" : "resource-limit",
      };
    if (
      !result.valid ||
      result.withWallResult.status !== "unsolvable" ||
      result.withoutWallResult.status !== "solvable" ||
      !hasMatchingFullProgressionProvenance(
        navigation,
        progression,
        result.withoutWallResult,
      )
    )
      continue;
    const withWallVerification = verifySolvability(
      withWall.validatedNavigation,
      progression,
      { isCancelled },
    );
    if (withWallVerification.status === "verification-incomplete") {
      return { status: "incomplete", reason: withWallVerification.reason };
    }
    if (
      withWallVerification.status !== "unsolvable" ||
      withWallVerification.scope !== "full-progression" ||
      withWallVerification.provenance?.progressionSchemaVersion !== 1 ||
      JSON.stringify(withWallVerification.provenance) !==
        JSON.stringify(result.withWallResult.provenance)
    )
      continue;
    return {
      status: "complete",
      pair: {
        wall,
        connectionId: connection.id,
        withWall: {
          geometry: withWallGeometry,
          topology: topologyWithWall,
          navigation: withWall.validatedNavigation,
          verification: withWallVerification,
        },
        withoutWall: {
          geometry,
          topology,
          navigation,
          verification: result.withoutWallResult,
        },
      },
    };
  }
  return { status: "no-match" };
}
