import type { MazeConfig } from "../domain/types";
import type { MazeGeometry } from "../geometry/models";
import type { ValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import type { IntendedTopology } from "../topology/generator";
import {
  analyzePhysicalModificationImpact,
  type PhysicalModification,
  type PhysicalModificationImpactResult,
} from "../verification/modificationImpact";
import type { ProgressionVerificationConfig } from "../verification/finiteStateVerifier";
import {
  wallForProductionConnection,
  type VerifiedTogglePair,
} from "./productionWallToggle";

export interface ModificationCandidateEntry {
  modification: PhysicalModification;
  impact: PhysicalModificationImpactResult;
}

export type ModificationCandidates =
  | {
      status: "complete" | "incomplete";
      entries: ModificationCandidateEntry[];
      reason?: string;
    }
  | { status: "unavailable"; entries: []; reason: string };

const MAX_MODIFICATION_CANDIDATES = 64;

export async function buildProductionModificationCandidates(
  geometry: MazeGeometry,
  topology: IntendedTopology,
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig,
  config: Readonly<MazeConfig>,
  isCancelled: () => boolean,
  togglePair: VerifiedTogglePair | null,
): Promise<ModificationCandidates> {
  const connections = [...navigation.connections].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const objectiveIds = progression.objectives.map(({ id }) => id).sort();
  function* modifications(): Generator<PhysicalModification> {
    if (
      togglePair &&
      geometry.walls.some(({ id }) => id === togglePair.wall.id)
    ) {
      yield {
        kind: "wall",
        action: "remove",
        wallId: togglePair.wall.id,
        affectedConnectionId: togglePair.connectionId,
        modifiedTopology: togglePair.withoutWall.topology,
      };
    }
    for (const connection of connections) {
      const edge = topology.edges.find(
        ({ from, to }) =>
          (from === connection.fromRegionId && to === connection.toRegionId) ||
          (to === connection.fromRegionId && from === connection.toRegionId),
      );
      if (!edge) continue;
      if (!connection.portalId) {
        const wall = wallForProductionConnection(
          geometry,
          topology,
          config,
          connection,
        );
        if (wall) {
          yield {
            kind: "wall",
            action: "add",
            wall,
            affectedConnectionId: connection.id,
            modifiedTopology: {
              ...topology,
              edges: topology.edges.filter(({ id }) => id !== edge.id),
            },
          };
        }
        yield {
          kind: "door",
          action: "add",
          portalId: `impact-${connection.id}`,
          connectionId: connection.id,
          type: "permanently-inaccessible",
          dependencies: [],
        };
        for (const objectiveId of objectiveIds) {
          yield {
            kind: "door",
            action: "add",
            portalId: `impact-${connection.id}-${objectiveId}`,
            connectionId: connection.id,
            type: "subgoal-dependent",
            dependencies: [objectiveId],
          };
        }
      } else {
        const portal = navigation.portals.find(
          ({ id }) => id === connection.portalId,
        );
        if (!portal || portal.type === "permanently-inaccessible") continue;
        yield {
          kind: "door",
          action: "modify",
          portalId: portal.id,
          type: "permanently-inaccessible",
          dependencies: [],
        };
        for (const objectiveId of objectiveIds) {
          const dependencies = [
            ...new Set([...portal.dependencies, objectiveId]),
          ].sort();
          if (
            portal.type === "subgoal-dependent" &&
            dependencies.length === portal.dependencies.length
          )
            continue;
          yield {
            kind: "door",
            action: "modify",
            portalId: portal.id,
            type: "subgoal-dependent",
            dependencies,
          };
        }
      }
    }
  }
  const entries: ModificationCandidateEntry[] = [];
  for (const modification of modifications()) {
    if (entries.length >= MAX_MODIFICATION_CANDIDATES) {
      return {
        status: "incomplete",
        entries,
        reason: "Modification candidate resource limit reached.",
      };
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (isCancelled())
      return {
        status: "incomplete",
        entries,
        reason: "Modification analysis cancelled.",
      };
    const impact = analyzePhysicalModificationImpact(
      {
        geometry,
        topology,
        progression,
        minimumPassageWidthMeters: config.minimumPassageWidthMeters,
        modification,
      },
      { isCancelled },
    );
    entries.push({ modification, impact });
    if (
      impact.status === "complete" &&
      [impact.baseline, impact.modified].some(
        (state) =>
          state.physicalValidation.status === "incomplete" ||
          state.verification?.status === "verification-incomplete" ||
          state.routeTiming?.status === "incomplete" ||
          (state.metrics.status === "unavailable" &&
            state.metrics.reason.endsWith("-incomplete")),
      )
    ) {
      return {
        status: "incomplete",
        entries,
        reason: "Modification verification or analysis was incomplete.",
      };
    }
  }
  return { status: "complete", entries };
}
