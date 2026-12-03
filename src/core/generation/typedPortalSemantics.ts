import type { DoorPortal } from "../geometry/models";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import type { ValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import {
  DEFAULT_MAX_VERIFICATION_STATES,
  authoredMandatoryObjectiveClosure,
  verifyObjectiveActionReachability,
  type ProgressionVerificationConfig,
  type VerificationOptions,
} from "../verification/finiteStateVerifier";
import { evaluateDoorAccess } from "../verification/doorAccess";

export interface TypedPortalAssessment {
  status: "eligible" | "ineligible" | "incomplete";
  reason:
    | "finite-benefit"
    | "meaningful-gate"
    | "no-finite-benefit"
    | "insufficient-benefit"
    | "missing-navigation-passage"
    | "no-progression-gate"
    | "prerequisites-not-achievable"
    | "route-metrics-incomplete"
    | "cancelled"
    | "resource-limit";
  unavailableDistanceMeters: number | null;
  availableDistanceMeters: number | null;
}

interface RouteEdge {
  toLocationId: string;
  distanceMeters: number;
  connectionId?: string;
}

interface RouteGraph {
  adjacency: ReadonlyMap<string, readonly RouteEdge[]>;
  portalById: ReadonlyMap<
    string,
    ValidatedNavigationArtifact["portals"][number]
  >;
  connectionById: ReadonlyMap<
    string,
    ValidatedNavigationArtifact["connections"][number]
  >;
}

interface DistanceBudget {
  maximum: number;
  used: number;
}

type RouteSearchResult =
  | { status: "complete"; distances: ReadonlyMap<string, number> }
  | {
      status: "incomplete";
      reason: "cancelled" | "resource-limit" | "route-metrics-incomplete";
    };

interface HeapEntry {
  locationId: string;
  distanceMeters: number;
}

class MinDistanceHeap {
  private readonly values: HeapEntry[] = [];

  get size(): number {
    return this.values.length;
  }

  push(value: HeapEntry): void {
    this.values.push(value);
    let index = this.values.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.values[parent].distanceMeters <= value.distanceMeters) break;
      this.values[index] = this.values[parent];
      index = parent;
    }
    this.values[index] = value;
  }

  pop(): HeapEntry | undefined {
    const first = this.values[0];
    const last = this.values.pop();
    if (!first || !last || this.values.length === 0) return first;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      if (left >= this.values.length) break;
      const child =
        right < this.values.length &&
        this.values[right].distanceMeters < this.values[left].distanceMeters
          ? right
          : left;
      if (this.values[child].distanceMeters >= last.distanceMeters) break;
      this.values[index] = this.values[child];
      index = child;
    }
    this.values[index] = last;
    return first;
  }
}

function ineligible(
  reason: TypedPortalAssessment["reason"],
  unavailableDistanceMeters: number | null = null,
  availableDistanceMeters: number | null = null,
): TypedPortalAssessment {
  return {
    status: "ineligible",
    reason,
    unavailableDistanceMeters,
    availableDistanceMeters,
  };
}

function incomplete(
  reason: Extract<
    TypedPortalAssessment["reason"],
    "route-metrics-incomplete" | "cancelled" | "resource-limit"
  >,
): TypedPortalAssessment {
  return {
    status: "incomplete",
    reason,
    unavailableDistanceMeters: null,
    availableDistanceMeters: null,
  };
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareTypedPortalSavings(
  left: TypedPortalAssessment,
  right: TypedPortalAssessment,
): number {
  const savings = (assessment: TypedPortalAssessment): number =>
    assessment.status === "eligible" &&
    assessment.unavailableDistanceMeters !== null &&
    assessment.availableDistanceMeters !== null
      ? assessment.unavailableDistanceMeters -
        assessment.availableDistanceMeters
      : Number.NEGATIVE_INFINITY;
  const leftSavings = savings(left);
  const rightSavings = savings(right);
  if (leftSavings === rightSavings) return 0;
  return rightSavings - leftSavings;
}

function createRouteGraph(
  navigation: ValidatedNavigationArtifact,
): RouteGraph | null {
  if (navigation.routeMetricStatus !== "complete") return null;
  const locations = new Map(
    navigation.routeLocations.map((location) => [location.id, location]),
  );
  const connectionById = new Map(
    navigation.connections.map((connection) => [connection.id, connection]),
  );
  const portalById = new Map(
    navigation.portals.map((portal) => [portal.id, portal]),
  );
  if (
    locations.size !== navigation.routeLocations.length ||
    connectionById.size !== navigation.connections.length ||
    portalById.size !== navigation.portals.length
  ) {
    return null;
  }
  const adjacency = new Map(
    navigation.routeLocations.map((location) => [
      location.id,
      [] as RouteEdge[],
    ]),
  );
  if (!adjacency.has("route-entrance")) return null;
  const addUndirectedEdge = (
    fromLocationId: string,
    toLocationId: string,
    distanceMeters: number,
    connectionId?: string,
  ): void => {
    adjacency.get(fromLocationId)?.push({
      toLocationId,
      distanceMeters,
      ...(connectionId ? { connectionId } : {}),
    });
    adjacency.get(toLocationId)?.push({
      toLocationId: fromLocationId,
      distanceMeters,
      ...(connectionId ? { connectionId } : {}),
    });
  };

  for (const travel of navigation.routeTravel) {
    const from = locations.get(travel.fromLocationId);
    const to = locations.get(travel.toLocationId);
    if (
      !from ||
      !to ||
      from.regionId !== to.regionId ||
      !Number.isFinite(travel.distanceMeters) ||
      travel.distanceMeters < 0
    ) {
      return null;
    }
    addUndirectedEdge(
      travel.fromLocationId,
      travel.toLocationId,
      travel.distanceMeters,
    );
  }

  const passageByConnectionId = new Map(
    navigation.routePassages.map((passage) => [passage.connectionId, passage]),
  );
  if (passageByConnectionId.size !== navigation.routePassages.length) {
    return null;
  }
  for (const connection of navigation.connections) {
    const passage = passageByConnectionId.get(connection.id);
    const from = passage ? locations.get(passage.fromLocationId) : undefined;
    const to = passage ? locations.get(passage.toLocationId) : undefined;
    if (
      !passage ||
      !from ||
      !to ||
      from.regionId !== connection.fromRegionId ||
      to.regionId !== connection.toRegionId ||
      passage.portalId !== connection.portalId ||
      !Number.isFinite(passage.distanceMeters) ||
      passage.distanceMeters <= 0 ||
      (connection.portalId && !portalById.has(connection.portalId))
    ) {
      return null;
    }
    addUndirectedEdge(
      passage.fromLocationId,
      passage.toLocationId,
      passage.distanceMeters,
      connection.id,
    );
  }

  return { adjacency, portalById, connectionById };
}

function asDoorPortal(
  portal: ValidatedNavigationArtifact["portals"][number],
): DoorPortal {
  return {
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
  };
}

function connectionIsAvailable(
  graph: RouteGraph,
  connectionId: string,
  assessedPortalId: string,
  assessedAvailability: "available" | "unavailable",
  completedObjectiveIds: ReadonlySet<string>,
  secretAvailabilityPolicy:
    "configured-secrets-available" | "all-secrets-unavailable",
  unavailablePortalIds: ReadonlySet<string>,
  minimumPassageWidthMeters: number,
): boolean {
  const connection = graph.connectionById.get(connectionId);
  if (!connection) return false;
  const portalId = connection.portalId;
  if (!portalId) return true;
  if (portalId === assessedPortalId)
    return assessedAvailability === "available";
  if (unavailablePortalIds.has(portalId)) return false;
  const portal = graph.portalById.get(portalId);
  if (!portal) return false;
  return evaluateDoorAccess(
    asDoorPortal(portal),
    completedObjectiveIds,
    minimumPassageWidthMeters,
    secretAvailabilityPolicy,
  ).traversable;
}

function routeDistances(
  graph: RouteGraph,
  startLocationId: string,
  assessedPortalId: string,
  assessedAvailability: "available" | "unavailable",
  completedObjectiveIds: ReadonlySet<string>,
  navigation: ValidatedNavigationArtifact,
  options: VerificationOptions,
  budget: DistanceBudget,
): RouteSearchResult {
  if (!graph.adjacency.has(startLocationId)) {
    return { status: "incomplete", reason: "route-metrics-incomplete" };
  }
  const distances = new Map<string, number>([[startLocationId, 0]]);
  const pending = new MinDistanceHeap();
  pending.push({ locationId: startLocationId, distanceMeters: 0 });
  const unavailablePortalIds = new Set(options.unavailablePortalIds ?? []);
  const secretAvailabilityPolicy =
    options.secretAvailabilityPolicy ?? "configured-secrets-available";

  while (pending.size > 0) {
    if (options.isCancelled?.())
      return { status: "incomplete", reason: "cancelled" };
    if (budget.used >= budget.maximum)
      return { status: "incomplete", reason: "resource-limit" };
    budget.used += 1;
    const current = pending.pop();
    if (
      !current ||
      current.distanceMeters !== distances.get(current.locationId)
    )
      continue;
    for (const edge of graph.adjacency.get(current.locationId) ?? []) {
      if (
        edge.connectionId &&
        !connectionIsAvailable(
          graph,
          edge.connectionId,
          assessedPortalId,
          assessedAvailability,
          completedObjectiveIds,
          secretAvailabilityPolicy,
          unavailablePortalIds,
          navigation.minimumPassageWidthMeters,
        )
      ) {
        continue;
      }
      const nextDistance = current.distanceMeters + edge.distanceMeters;
      if (nextDistance < (distances.get(edge.toLocationId) ?? Infinity)) {
        distances.set(edge.toLocationId, nextDistance);
        pending.push({
          locationId: edge.toLocationId,
          distanceMeters: nextDistance,
        });
      }
    }
  }
  return { status: "complete", distances };
}

function prerequisiteClosure(
  progression: ProgressionVerificationConfig,
  objectiveIds: readonly string[],
): ReadonlySet<string> | null {
  const objectives = new Map(
    progression.objectives.map((objective) => [objective.id, objective]),
  );
  const closure = new Set<string>();
  const pending = [...objectiveIds];
  while (pending.length > 0) {
    const id = pending.shift()!;
    if (closure.has(id)) continue;
    const objective = objectives.get(id);
    if (!objective) return null;
    closure.add(id);
    pending.push(...objective.dependencies);
    if (progression.progressionMode === "ordered" && objective.required) {
      const sequence =
        progression.orderedRequiredObjectiveIds ??
        progression.objectives
          .filter((candidate) => candidate.required)
          .map((candidate) => candidate.id);
      const index = sequence.indexOf(id);
      if (index >= 0) pending.push(...sequence.slice(0, index));
    }
  }
  return closure;
}

function actionReachabilityAssessment(
  status: "reachable" | "unreachable" | "invalid" | "incomplete",
  reason?: "cancelled" | "resource-limit",
): TypedPortalAssessment | null {
  if (status === "reachable") return null;
  if (status === "incomplete") return incomplete(reason ?? "resource-limit");
  return ineligible("prerequisites-not-achievable");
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
  if (matchingConnections.length !== 1)
    return ineligible("missing-navigation-passage");
  const connection = matchingConnections[0];
  const navigationPortal = navigation.portals.find(
    (candidate) => candidate.id === portal.id,
  );
  if (!navigationPortal) return ineligible("missing-navigation-passage");
  if (navigation.routeMetricStatus !== "complete")
    return incomplete("route-metrics-incomplete");
  const graph = createRouteGraph(navigation);
  if (!graph) return incomplete("route-metrics-incomplete");

  const maximumStates =
    options.maximumStates ?? DEFAULT_MAX_VERIFICATION_STATES;
  if (!Number.isSafeInteger(maximumStates) || maximumStates < 1) {
    throw new RangeError(
      "Maximum verification state count must be a positive integer.",
    );
  }
  const budget: DistanceBudget = { maximum: maximumStates, used: 0 };
  let completedObjectiveIds = new Set<string>();
  let prerequisiteIds = new Set<string>();
  if (navigationPortal.type === "subgoal-dependent") {
    if (!progression || navigationPortal.dependencies.length === 0) {
      return ineligible("prerequisites-not-achievable");
    }
    const closure = prerequisiteClosure(
      progression,
      navigationPortal.dependencies,
    );
    if (!closure) return ineligible("prerequisites-not-achievable");
    prerequisiteIds = new Set(closure);
    const allowedActions =
      options.availableObjectiveActionIds === undefined
        ? [...closure]
        : [...closure].filter((id) =>
            options.availableObjectiveActionIds?.includes(id),
          );
    const reachability = verifyObjectiveActionReachability(
      navigation,
      progression,
      [...closure],
      {
        ...options,
        availableObjectiveActionIds: allowedActions,
        unavailablePortalIds: [
          ...new Set([...(options.unavailablePortalIds ?? []), portal.id]),
        ],
      },
    );
    const invalidAssessment = actionReachabilityAssessment(
      reachability.status,
      reachability.status === "incomplete" ? reachability.reason : undefined,
    );
    if (invalidAssessment) return invalidAssessment;
    if (reachability.status !== "reachable")
      return ineligible("prerequisites-not-achievable");
    completedObjectiveIds = new Set(reachability.completedObjectiveIds);
  }

  if (
    navigationPortal.type === "subgoal-dependent" &&
    progression &&
    [...prerequisiteIds].every((id) =>
      authoredMandatoryObjectiveClosure(progression).has(id),
    )
  ) {
    const mandatoryClosure = authoredMandatoryObjectiveClosure(progression);
    const gateTargets = [
      ...new Set([
        ...[...mandatoryClosure]
          .filter((id) => !prerequisiteIds.has(id))
          .map(
            (id) =>
              progression.objectives.find((objective) => objective.id === id)
                ?.regionId,
          )
          .filter((regionId): regionId is string => regionId !== undefined),
        navigation.exitRegionId,
      ]),
    ].sort(compareText);
    const before = routeDistances(
      graph,
      "route-entrance",
      portal.id,
      "unavailable",
      completedObjectiveIds,
      navigation,
      options,
      budget,
    );
    if (before.status === "incomplete") return incomplete(before.reason);
    const after = routeDistances(
      graph,
      "route-entrance",
      portal.id,
      "available",
      completedObjectiveIds,
      navigation,
      options,
      budget,
    );
    if (after.status === "incomplete") return incomplete(after.reason);
    for (const targetRegionId of gateTargets) {
      const targetLocationId = `route-node:${targetRegionId}`;
      const beforeDistance = before.distances.get(targetLocationId);
      const afterDistance = after.distances.get(targetLocationId);
      if (beforeDistance === undefined && afterDistance !== undefined) {
        return {
          status: "eligible",
          reason: "meaningful-gate",
          unavailableDistanceMeters: null,
          availableDistanceMeters: afterDistance,
        };
      }
    }
  }

  const fromLocationId = `route-node:${connection.fromRegionId}`;
  const toLocationId = `route-node:${connection.toRegionId}`;
  const unavailable = routeDistances(
    graph,
    fromLocationId,
    portal.id,
    "unavailable",
    completedObjectiveIds,
    navigation,
    options,
    budget,
  );
  if (unavailable.status === "incomplete")
    return incomplete(unavailable.reason);
  const available = routeDistances(
    graph,
    fromLocationId,
    portal.id,
    "available",
    completedObjectiveIds,
    navigation,
    options,
    budget,
  );
  if (available.status === "incomplete") return incomplete(available.reason);
  const unavailableDistance = unavailable.distances.get(toLocationId) ?? null;
  const availableDistance = available.distances.get(toLocationId) ?? null;
  if (unavailableDistance === null || availableDistance === null) {
    return ineligible(
      navigationPortal.type === "subgoal-dependent"
        ? "no-progression-gate"
        : "no-finite-benefit",
      unavailableDistance,
      availableDistance,
    );
  }
  if (
    unavailableDistance > 0 &&
    availableDistance > 0 &&
    unavailableDistance - availableDistance > GEOMETRY_EPSILON_METERS
  ) {
    return {
      status: "eligible",
      reason: "finite-benefit",
      unavailableDistanceMeters: unavailableDistance,
      availableDistanceMeters: availableDistance,
    };
  }
  return ineligible(
    "insufficient-benefit",
    unavailableDistance,
    availableDistance,
  );
}
