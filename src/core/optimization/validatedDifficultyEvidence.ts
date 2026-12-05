import { stableFingerprint } from "../config/seed";
import type { DoorPortal } from "../geometry/models";
import type {
  ProgressionVerificationConfig,
  SolvabilityResult,
} from "../verification/finiteStateVerifier";
import {
  fingerprintProgressionAnchorMappings,
  hasMatchingFullProgressionProvenance,
  type VerificationOptions,
} from "../verification/finiteStateVerifier";
import { ProgressionController } from "../verification/progressionState";
import {
  isValidatedNavigationArtifact,
  passageWitnessKey,
  type ValidatedNavigationArtifact,
} from "../navigation/physicalNavigation";
import { evaluateDoorAccess } from "../verification/doorAccess";
import type {
  DifficultyEvidence,
  DifficultyMovementTransition,
  DifficultyState,
  DifficultyTransition,
} from "./difficultyMetrics";

export type DifficultyEvidenceBuildResult =
  | { status: "complete"; evidence: DifficultyEvidence }
  | {
      status: "incomplete";
      reason:
        | "cancelled"
        | "resource-limit"
        | "incomplete-route-metrics"
        | "incomplete-route-distance";
    }
  | {
      status: "invalid";
      reason:
        | "unvalidated-navigation"
        | "missing-full-progression-provenance"
        | "invalid-corridor-groups";
    };

export function deriveMandatoryObjectiveClosure(
  evidence: DifficultyEvidence,
): ReadonlySet<string> {
  const completionStates = evidence.completionStateIds
    .map((id) => evidence.states.find((state) => state.id === id))
    .filter((state): state is DifficultyState => state !== undefined);
  if (completionStates.length === 0) return new Set();
  const objectiveIds = evidence.objectives.map(({ id }) => id);
  const mandatory = new Set(objectiveIds);
  for (const state of completionStates) {
    for (const objectiveId of objectiveIds) {
      if (!state.completionFlags[objectiveId]) mandatory.delete(objectiveId);
    }
  }
  return mandatory;
}

export interface DifficultyEvidenceBuildOptions {
  maximumStates?: number;
  isCancelled?: () => boolean;
  availableObjectiveActionIds?: readonly string[];
  unavailablePortalIds?: readonly string[];
}

interface PassageMetric {
  id: string;
  from: string;
  to: string;
  corridorGroupId: string;
  distanceMeters: number;
  passageLengthMeters: number;
  dependencies: readonly string[];
  portal?: DoorPortal;
}

export interface ValidatedCorridorGroup {
  id: string;
  connectionIds: readonly string[];
  fromRegionId: string;
  toRegionId: string;
}

export interface ValidatedCorridorGrouping {
  groups: readonly ValidatedCorridorGroup[];
  semanticRegionIds: readonly string[];
}

export type ValidatedPassageMetric = PassageMetric;

function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalPair(left: string, right: string): string {
  return left < right ? `${left}\u0000${right}` : `${right}\u0000${left}`;
}

export function deriveValidatedCorridorGroups(
  navigation: ValidatedNavigationArtifact,
  objectiveRegions: readonly string[],
  excludedConnectionIds: ReadonlySet<string> = new Set(),
): ValidatedCorridorGrouping | null {
  const regionIds = new Set(navigation.regions);
  if (
    new Set(navigation.regions).size !== navigation.regions.length ||
    objectiveRegions.some((regionId) => !regionIds.has(regionId))
  )
    return null;
  const adjacency = new Map(
    navigation.regions.map((regionId) => [
      regionId,
      [] as Array<ValidatedNavigationArtifact["connections"][number]>,
    ]),
  );
  const allConnectionIds = new Set<string>();
  for (const connection of navigation.connections) {
    if (allConnectionIds.has(connection.id)) return null;
    allConnectionIds.add(connection.id);
  }
  const connections = navigation.connections
    .filter(({ id }) => !excludedConnectionIds.has(id))
    .sort((left, right) => compareOrdinal(left.id, right.id));
  const connectionIds = new Set<string>();
  for (const connection of connections) {
    if (
      connectionIds.has(connection.id) ||
      connection.fromRegionId === connection.toRegionId ||
      !regionIds.has(connection.fromRegionId) ||
      !regionIds.has(connection.toRegionId) ||
      !adjacency.has(connection.fromRegionId) ||
      !adjacency.has(connection.toRegionId)
    )
      return null;
    connectionIds.add(connection.id);
    const hasPhysicalEvidence = navigation.boundaryEvidence.some(
      (evidence) =>
        canonicalPair(evidence.from, evidence.to) ===
          canonicalPair(connection.fromRegionId, connection.toRegionId) &&
        // Typed physical shortcuts are not topology passages, so only portal
        // connections may rely on unexpected-but-physical boundary evidence.
        (evidence.expectedTraversable || Boolean(connection.portalId)) &&
        evidence.physicallyTraversable &&
        evidence.passageWitnesses.some(
          (witness) =>
            passageWitnessKey(witness) ===
            passageWitnessKey(connection.witness),
        ),
    );
    if (!hasPhysicalEvidence) return null;
    adjacency.get(connection.fromRegionId)?.push(connection);
    adjacency.get(connection.toRegionId)?.push(connection);
  }

  const semanticRegions = new Set([
    navigation.entranceRegionId,
    navigation.exitRegionId,
    ...objectiveRegions,
  ]);
  for (const [regionId, incident] of adjacency) {
    if (incident.length !== 2) semanticRegions.add(regionId);
  }
  for (const connection of connections) {
    if (connection.portalId) {
      semanticRegions.add(connection.fromRegionId);
      semanticRegions.add(connection.toRegionId);
    }
  }

  const groups = new Map<string, ValidatedCorridorGroup>();
  const groupIds = new Set<string>();
  for (const first of connections) {
    if (groups.has(first.id)) continue;
    if (first.portalId) {
      const groupId = `portal:${first.portalId}`;
      if (groupIds.has(groupId)) return null;
      groupIds.add(groupId);
      groups.set(first.id, {
        id: groupId,
        connectionIds: [first.id],
        fromRegionId: first.fromRegionId,
        toRegionId: first.toRegionId,
      });
      continue;
    }

    const starts = [first.fromRegionId, first.toRegionId]
      .filter((regionId) => semanticRegions.has(regionId))
      .sort(compareOrdinal);
    let startRegion =
      starts[0] ??
      [first.fromRegionId, first.toRegionId].sort(compareOrdinal)[0];
    let firstConnection = first;
    const reverseVisited = new Set<string>();
    while (
      !semanticRegions.has(startRegion) &&
      !reverseVisited.has(startRegion)
    ) {
      reverseVisited.add(startRegion);
      const previous = adjacency
        .get(startRegion)
        ?.find(({ id }) => id !== firstConnection.id);
      if (!previous || previous.portalId) return null;
      firstConnection = previous;
      startRegion =
        previous.fromRegionId === startRegion
          ? previous.toRegionId
          : previous.fromRegionId;
    }
    if (reverseVisited.has(startRegion)) {
      startRegion = [first.fromRegionId, first.toRegionId].sort(
        compareOrdinal,
      )[0];
      firstConnection = first;
    }
    let currentRegion = startRegion;
    let currentConnection = firstConnection;
    const path: string[] = [];
    const visitedRegions = new Set<string>([startRegion]);
    let closedLoop = false;
    let endRegion = startRegion;

    while (true) {
      if (groups.has(currentConnection.id)) return null;
      path.push(currentConnection.id);
      const nextRegion =
        currentConnection.fromRegionId === currentRegion
          ? currentConnection.toRegionId
          : currentConnection.fromRegionId;
      if (nextRegion === startRegion) {
        closedLoop = true;
        break;
      }
      if (semanticRegions.has(nextRegion)) {
        endRegion = nextRegion;
        break;
      }
      if (
        visitedRegions.has(nextRegion) ||
        adjacency.get(nextRegion)?.length !== 2
      ) {
        return null;
      }
      visitedRegions.add(nextRegion);
      const nextConnection = adjacency
        .get(nextRegion)
        ?.find(({ id }) => id !== currentConnection.id);
      if (!nextConnection || nextConnection.portalId) return null;
      currentRegion = nextRegion;
      currentConnection = nextConnection;
    }

    const groupId = `corridor:${stableFingerprint(
      JSON.stringify([
        closedLoop
          ? startRegion
          : [startRegion, endRegion].sort(compareOrdinal),
        [...path].sort(compareOrdinal),
      ]),
    )}`;
    if (groupIds.has(groupId)) return null;
    groupIds.add(groupId);
    const group = {
      id: groupId,
      connectionIds: [...path],
      fromRegionId: startRegion,
      toRegionId: closedLoop ? startRegion : endRegion,
    };
    for (const connectionId of path) groups.set(connectionId, group);
  }
  return groups.size === connections.length
    ? {
        groups: [
          ...new Map(
            [...groups.values()].map((group) => [group.id, group]),
          ).values(),
        ],
        semanticRegionIds: [...semanticRegions].sort(compareOrdinal),
      }
    : null;
}

function groupMapping(
  grouping: ValidatedCorridorGrouping,
): Map<string, string> {
  const mapping = new Map<string, string>();
  for (const group of grouping.groups) {
    for (const connectionId of group.connectionIds) {
      mapping.set(connectionId, group.id);
    }
  }
  return mapping;
}

export function createValidatedPassageMetrics(
  navigation: ValidatedNavigationArtifact,
  corridorGroups: ReadonlyMap<string, string>,
): Map<string, ValidatedPassageMetric> | null {
  const routeLocations = new Map(
    navigation.routeLocations.map((location) => [location.id, location]),
  );
  const travel = new Map(
    navigation.routeTravel.map((route) => [
      JSON.stringify([route.fromLocationId, route.toLocationId]),
      route.distanceMeters,
    ]),
  );
  const passages = new Map(
    navigation.routePassages.map((passage) => [passage.connectionId, passage]),
  );
  const portalById = new Map(
    navigation.portals.map((portal) => [portal.id, portal]),
  );
  const evidence: Map<string, ValidatedPassageMetric> = new Map();

  for (const connection of navigation.connections.filter(({ id }) =>
    corridorGroups.has(id),
  )) {
    const passage = passages.get(connection.id);
    const passageFrom = passage
      ? routeLocations.get(passage.fromLocationId)
      : undefined;
    const passageTo = passage
      ? routeLocations.get(passage.toLocationId)
      : undefined;
    const fromAnchorId = `route-node:${connection.fromRegionId}`;
    const toAnchorId = `route-node:${connection.toRegionId}`;
    const fromAnchor = routeLocations.get(fromAnchorId);
    const toAnchor = routeLocations.get(toAnchorId);
    const fromDistance = passageFrom
      ? travel.get(JSON.stringify([fromAnchorId, passageFrom.id]))
      : undefined;
    const toDistance = passageTo
      ? travel.get(JSON.stringify([passageTo.id, toAnchorId]))
      : undefined;
    const portal = connection.portalId
      ? portalById.get(connection.portalId)
      : undefined;
    if (
      !passage ||
      !passageFrom ||
      !passageTo ||
      passageFrom.regionId !== connection.fromRegionId ||
      passageTo.regionId !== connection.toRegionId ||
      !fromAnchor ||
      !toAnchor ||
      fromAnchor.regionId !== connection.fromRegionId ||
      toAnchor.regionId !== connection.toRegionId ||
      fromDistance === undefined ||
      toDistance === undefined ||
      !Number.isFinite(passage.distanceMeters) ||
      passage.distanceMeters <= 0 ||
      (connection.portalId && !portal)
    )
      return null;

    const distanceMeters = fromDistance + passage.distanceMeters + toDistance;
    if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return null;
    const door: DoorPortal | undefined = portal
      ? {
          id: portal.id,
          kind: "portal",
          type: portal.type,
          position: { x: portal.position.x, y: portal.position.y },
          widthMeters: portal.widthMeters,
          connectedRegionIds: [
            portal.connectedRegionIds[0],
            portal.connectedRegionIds[1],
          ],
          dependencies: [...portal.dependencies],
        }
      : undefined;
    evidence.set(connection.id, {
      id: connection.id,
      from: connection.fromRegionId,
      to: connection.toRegionId,
      corridorGroupId: corridorGroups.get(connection.id)!,
      distanceMeters,
      passageLengthMeters: passage.distanceMeters,
      dependencies:
        portal?.type === "subgoal-dependent" ? portal.dependencies : [],
      ...(door ? { portal: door } : {}),
    });
  }
  return evidence;
}

function stateKey(
  locationId: string,
  objectiveIds: readonly string[],
  completionFlags: Readonly<Record<string, boolean>>,
): string {
  return JSON.stringify([
    locationId,
    objectiveIds.map((id) => (completionFlags[id] ? 1 : 0)),
  ]);
}

export function buildValidatedDifficultyEvidence(
  navigation: unknown,
  progression: ProgressionVerificationConfig,
  verification: SolvabilityResult,
  options: DifficultyEvidenceBuildOptions = {},
): DifficultyEvidenceBuildResult {
  if (!isValidatedNavigationArtifact(navigation)) {
    return { status: "invalid", reason: "unvalidated-navigation" };
  }
  if (
    !verification.provenance ||
    !hasMatchingFullProgressionProvenance(
      navigation,
      progression,
      verification,
      options satisfies VerificationOptions,
    ) ||
    verification.provenance.candidateId !== navigation.candidateId ||
    verification.provenance.progressionSchemaVersion !== 1 ||
    !progression.provenance ||
    fingerprintProgressionAnchorMappings(progression.provenance) !==
      verification.provenance.anchorMappingFingerprint
  ) {
    return { status: "invalid", reason: "missing-full-progression-provenance" };
  }
  if (navigation.routeMetricStatus !== "complete") {
    return { status: "incomplete", reason: "incomplete-route-metrics" };
  }

  const corridorGrouping = deriveValidatedCorridorGroups(
    navigation,
    progression.objectives.map(({ regionId }) => regionId),
  );
  if (!corridorGrouping)
    return { status: "invalid", reason: "invalid-corridor-groups" };
  const passageMetrics = createValidatedPassageMetrics(
    navigation,
    groupMapping(corridorGrouping),
  );
  if (!passageMetrics) {
    return { status: "incomplete", reason: "incomplete-route-distance" };
  }
  const objectiveIds = progression.objectives
    .map(({ id }) => id)
    .sort(compareOrdinal);
  const availableObjectiveActionIds =
    options.availableObjectiveActionIds === undefined
      ? null
      : new Set(options.availableObjectiveActionIds);
  const unavailablePortalIds = new Set(options.unavailablePortalIds ?? []);
  const objectivesById = new Map(
    progression.objectives.map((objective) => [objective.id, objective]),
  );
  const controller = new ProgressionController(
    progression.progressionMode,
    progression.objectives,
    progression.orderedRequiredObjectiveIds,
  );
  const maximumStates = options.maximumStates ?? 250_000;
  if (!Number.isSafeInteger(maximumStates) || maximumStates < 1) {
    throw new RangeError(
      "Maximum difficulty evidence state count must be a positive integer.",
    );
  }

  const states = new Map<string, DifficultyState>();
  const pending: string[] = [];
  const transitions: DifficultyTransition[] = [];
  const completionStateIds: string[] = [];
  const addState = (
    locationId: string,
    completionFlags: Readonly<Record<string, boolean>>,
  ): string | null => {
    const id = stateKey(locationId, objectiveIds, completionFlags);
    if (!states.has(id)) {
      if (states.size >= maximumStates) return null;
      states.set(id, {
        id,
        locationId,
        completionFlags: { ...completionFlags },
      });
      pending.push(id);
    }
    return id;
  };
  const initialState = controller.createInitialState();
  const startStateId = addState(
    navigation.entranceRegionId,
    initialState.completionFlags,
  );
  if (!startStateId) return { status: "incomplete", reason: "resource-limit" };
  const orderedConnections = [...passageMetrics.values()].sort((left, right) =>
    compareOrdinal(left.id, right.id),
  );
  let cursor = 0;
  while (cursor < pending.length) {
    if (options.isCancelled?.())
      return { status: "incomplete", reason: "cancelled" };
    const fromStateId = pending[cursor];
    cursor += 1;
    const state = states.get(fromStateId)!;
    const completed = new Set(
      objectiveIds.filter((id) => state.completionFlags[id]),
    );
    if (
      state.locationId === navigation.exitRegionId &&
      controller.requiredObjectivesComplete(state) &&
      progression.exitDependencies.every((id) => state.completionFlags[id])
    )
      completionStateIds.push(state.id);

    for (const passage of orderedConnections) {
      if (
        passage.portal &&
        (unavailablePortalIds.has(passage.portal.id) ||
          !evaluateDoorAccess(
            passage.portal,
            completed,
            navigation.minimumPassageWidthMeters,
          ).traversable)
      )
        continue;
      const toLocationId =
        passage.from === state.locationId
          ? passage.to
          : passage.to === state.locationId
            ? passage.from
            : undefined;
      if (!toLocationId) continue;
      const toStateId = addState(toLocationId, state.completionFlags);
      if (!toStateId) return { status: "incomplete", reason: "resource-limit" };
      const transition: DifficultyMovementTransition = {
        kind: "movement",
        id: JSON.stringify([fromStateId, passage.id, toLocationId]),
        fromStateId,
        toStateId,
        fromLocationId: state.locationId,
        toLocationId,
        passageId: passage.id,
        corridorGroupId: passage.corridorGroupId,
        distanceMeters: passage.distanceMeters,
        passageLengthMeters: passage.passageLengthMeters,
        dependencies: [...passage.dependencies],
      };
      transitions.push(transition);
    }

    for (const objectiveId of controller.availableObjectiveIds(state)) {
      if (
        availableObjectiveActionIds &&
        !availableObjectiveActionIds.has(objectiveId)
      )
        continue;
      const objective = objectivesById.get(objectiveId);
      if (!objective || objective.regionId !== state.locationId) continue;
      const nextState = controller.completeObjective(state, objectiveId);
      const toStateId = addState(state.locationId, nextState.completionFlags);
      if (!toStateId) return { status: "incomplete", reason: "resource-limit" };
      transitions.push({
        kind: "objective-action",
        id: JSON.stringify([fromStateId, "action", objectiveId]),
        fromStateId,
        toStateId,
        objectiveId,
      });
    }
  }

  return {
    status: "complete",
    evidence: {
      completeness: { status: "complete" },
      progressionMode: progression.progressionMode,
      ...(progression.orderedRequiredObjectiveIds !== undefined
        ? {
            orderedRequiredObjectiveIds: [
              ...progression.orderedRequiredObjectiveIds,
            ],
          }
        : {}),
      states: [...states.values()],
      transitions,
      objectives: progression.objectives.map((objective) => ({
        id: objective.id,
        locationId: objective.regionId,
        required: objective.required,
        dependencies: [...objective.dependencies],
      })),
      entranceLocationId: navigation.entranceRegionId,
      exitLocationId: navigation.exitRegionId,
      exitDependencies: [...progression.exitDependencies],
      startStateId,
      completionStateIds,
    },
  };
}
