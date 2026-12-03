import type { ValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import type {
  ProgressionVerificationConfig,
  VerificationOptions,
} from "../verification/finiteStateVerifier";
import { evaluateDoorAccess } from "../verification/doorAccess";

export interface TypedPortalAssessment {
  status: "eligible" | "ineligible";
  reason:
    | "finite-benefit"
    | "no-finite-benefit"
    | "insufficient-benefit"
    | "missing-navigation-passage"
    | "no-progression-gate"
    | "prerequisites-not-achievable";
  unavailableDistanceMeters: number | null;
  availableDistanceMeters: number | null;
}

export function compareTypedPortalSavings(
  left: TypedPortalAssessment,
  right: TypedPortalAssessment,
): number {
  const leftSavings =
    left.status === "eligible" &&
    left.unavailableDistanceMeters !== null &&
    left.availableDistanceMeters !== null
      ? left.unavailableDistanceMeters - left.availableDistanceMeters
      : Number.NEGATIVE_INFINITY;
  const rightSavings =
    right.status === "eligible" &&
    right.unavailableDistanceMeters !== null &&
    right.availableDistanceMeters !== null
      ? right.unavailableDistanceMeters - right.availableDistanceMeters
      : Number.NEGATIVE_INFINITY;
  return rightSavings - leftSavings;
}

function shortestDistance(
  navigation: ValidatedNavigationArtifact,
  startRegionId: string,
  exitRegionId: string,
  assessedPortalId: string,
  assessedAvailability: "available" | "unavailable",
  completedObjectiveIds: ReadonlySet<string>,
  secretAvailabilityPolicy:
    | "configured-secrets-available"
    | "all-secrets-unavailable" = "configured-secrets-available",
): number | null {
  const distances = new Map<string, number>([[startRegionId, 0]]);
  const queue = [startRegionId];
  while (queue.length > 0) {
    let smallestIndex = 0;
    for (let index = 1; index < queue.length; index += 1) {
      const current = distances.get(queue[index])!;
      const smallest = distances.get(queue[smallestIndex])!;
      if (current < smallest) smallestIndex = index;
    }
    const regionId = queue.splice(smallestIndex, 1)[0];
    const distance = distances.get(regionId);
    if (distance === undefined) continue;
    if (regionId === exitRegionId) return distance;
    for (const connection of navigation.connections) {
      if (connection.portalId) {
        const portal = navigation.portals.find(
          (candidate) => candidate.id === connection.portalId,
        );
        if (!portal) continue;
        if (portal.id === assessedPortalId) {
          if (assessedAvailability === "unavailable") continue;
        } else {
          const access = evaluateDoorAccess(
            {
              id: portal.id,
              kind: "portal",
              type: portal.type,
              dependencies: [...portal.dependencies],
              position: { ...portal.position },
              widthMeters: portal.widthMeters,
              connectedRegionIds: [
                portal.connectedRegionIds[0],
                portal.connectedRegionIds[1],
              ],
            },
            completedObjectiveIds,
            navigation.minimumPassageWidthMeters,
            secretAvailabilityPolicy,
          );
          if (!access.traversable) continue;
        }
      }
      let neighbor: string | null = null;
      if (connection.fromRegionId === regionId)
        neighbor = connection.toRegionId;
      else if (connection.toRegionId === regionId)
        neighbor = connection.fromRegionId;
      if (!neighbor) continue;
      const passage = navigation.routePassages.find(
        (candidate) => candidate.connectionId === connection.id,
      );
      const edgeDistance =
        passage?.distanceMeters ??
        navigation.routeTravel.find(
          (travel) =>
            travel.fromLocationId === `route-node:${connection.fromRegionId}` &&
            travel.toLocationId === `route-node:${connection.toRegionId}`,
        )?.distanceMeters;
      if (!Number.isFinite(edgeDistance) || (edgeDistance ?? 0) <= 0) continue;
      const nextDistance = distance + (edgeDistance ?? 0);
      if (
        !distances.has(neighbor) ||
        nextDistance + GEOMETRY_EPSILON_METERS < distances.get(neighbor)!
      ) {
        distances.set(neighbor, nextDistance);
        queue.push(neighbor);
      }
    }
  }
  return null;
}

export function assessCounterfactualPortalBenefit(
  navigation: ValidatedNavigationArtifact,
  portal: {
    readonly id: string;
  },
  progression: ProgressionVerificationConfig | null = null,
  options: VerificationOptions = {},
): TypedPortalAssessment {
  const matchingConnections = navigation.connections.filter(
    (connection) => connection.portalId === portal.id,
  );
  if (matchingConnections.length !== 1) {
    return {
      status: "ineligible",
      reason: "missing-navigation-passage",
      unavailableDistanceMeters: null,
      availableDistanceMeters: null,
    };
  }
  const connection = matchingConnections[0];
  const navigationPortal = navigation.portals.find(
    (candidate) => candidate.id === portal.id,
  );
  if (!navigationPortal) {
    return {
      status: "ineligible",
      reason: "missing-navigation-passage",
      unavailableDistanceMeters: null,
      availableDistanceMeters: null,
    };
  }
  const prerequisiteIds =
    navigationPortal.type === "subgoal-dependent"
      ? navigationPortal.dependencies
      : [];
  const objectiveIds = new Set(
    progression?.objectives.map((objective) => objective.id) ?? [],
  );
  if (
    navigationPortal.type === "subgoal-dependent" &&
    prerequisiteIds.some((id) => !objectiveIds.has(id))
  ) {
    return {
      status: "ineligible",
      reason: "prerequisites-not-achievable",
      unavailableDistanceMeters: null,
      availableDistanceMeters: null,
    };
  }
  const completedObjectiveIds = new Set(prerequisiteIds);
  const prerequisiteClosure = new Set(prerequisiteIds);
  const pending = [...prerequisiteIds];
  while (pending.length > 0) {
    const id = pending.shift()!;
    const objective = progression?.objectives.find(
      (candidate) => candidate.id === id,
    );
    if (!objective) continue;
    for (const dependency of objective.dependencies) {
      if (!prerequisiteClosure.has(dependency)) {
        prerequisiteClosure.add(dependency);
        pending.push(dependency);
      }
    }
  }
  for (const id of prerequisiteClosure) completedObjectiveIds.add(id);
  const secretAvailabilityPolicy =
    options.secretAvailabilityPolicy ?? "configured-secrets-available";
  if (navigationPortal.type === "subgoal-dependent") {
    const targets = new Set(
      (
        progression?.objectives.map((objective) => objective.regionId) ?? []
      ).concat(navigation.exitRegionId),
    );
    for (const target of targets) {
      const before = shortestDistance(
        navigation,
        navigation.entranceRegionId,
        target,
        portal.id,
        "unavailable",
        new Set(),
        secretAvailabilityPolicy,
      );
      const after = shortestDistance(
        navigation,
        navigation.entranceRegionId,
        target,
        portal.id,
        "available",
        completedObjectiveIds,
        secretAvailabilityPolicy,
      );
      if (before === null && after !== null) {
        return {
          status: "eligible",
          reason: "finite-benefit",
          unavailableDistanceMeters: null,
          availableDistanceMeters: after,
        };
      }
    }
  }
  const unavailable = shortestDistance(
    navigation,
    connection.fromRegionId,
    connection.toRegionId,
    portal.id,
    "unavailable",
    completedObjectiveIds,
    secretAvailabilityPolicy,
  );
  const available = shortestDistance(
    navigation,
    connection.fromRegionId,
    connection.toRegionId,
    portal.id,
    "available",
    completedObjectiveIds,
    secretAvailabilityPolicy,
  );
  if (unavailable === null || available === null) {
    return {
      status: "ineligible",
      reason: "no-finite-benefit",
      unavailableDistanceMeters: unavailable,
      availableDistanceMeters: available,
    };
  }
  if (unavailable - available > GEOMETRY_EPSILON_METERS) {
    return {
      status: "eligible",
      reason: "finite-benefit",
      unavailableDistanceMeters: unavailable,
      availableDistanceMeters: available,
    };
  }
  return {
    status: "ineligible",
    reason: "insufficient-benefit",
    unavailableDistanceMeters: unavailable,
    availableDistanceMeters: available,
  };
}
