import type { Point2D, VerificationProvenance } from "../domain/types";
import {
  isValidatedNavigationArtifact,
  MAX_ROUTE_VISIBILITY_WORK,
  resolveValidatedRouteTravel,
  validateValidatedRoutePassage,
} from "../navigation/physicalNavigation";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import {
  verifySolvability,
  type ProgressionVerificationConfig,
  type VerificationOptions,
} from "./finiteStateVerifier";
import { analyzeDifficultyMetrics } from "../optimization/difficultyMetrics";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import { CANONICAL_COMPLETION_ROUTE_ALGORITHM_VERSION as CANONICAL_ROUTE_IDENTITY } from "../algorithmVersions";

export const COMPLETION_ROUTE_ALGORITHM_VERSION = "completion-route-v4";
export const EXACT_CANONICAL_COMPLETION_ROUTE_ALGORITHM_VERSION =
  CANONICAL_ROUTE_IDENTITY;
const LEGACY_COMPLETION_ROUTE_ALGORITHM_VERSION = "completion-route-v3";

export type CompletionRouteStep =
  | {
      kind: "travel";
      waypoints: readonly Readonly<Point2D>[];
      distanceMeters: number;
    }
  | {
      kind: "passage";
      connectionId: string;
      waypoints: readonly Readonly<Point2D>[];
      distanceMeters: number;
    }
  | {
      kind: "objective-action";
      objectiveId: string;
      position: Readonly<Point2D>;
    };

export type CompletionRouteResult =
  | {
      status: "complete";
      algorithmVersion: typeof LEGACY_COMPLETION_ROUTE_ALGORITHM_VERSION;
      provenance: VerificationProvenance;
      steps: readonly CompletionRouteStep[];
      distanceMeters: number;
    }
  | {
      status: "complete";
      algorithmVersion: typeof EXACT_CANONICAL_COMPLETION_ROUTE_ALGORITHM_VERSION;
      routeKind: "exact-canonical";
      provenance: VerificationProvenance;
      steps: readonly CompletionRouteStep[];
      distanceMeters: number;
    }
  | {
      status: "complete";
      algorithmVersion: typeof COMPLETION_ROUTE_ALGORITHM_VERSION;
      routeKind: "legal-witness";
      reconstructionWorkUnits: number;
      provenance: VerificationProvenance;
      steps: readonly CompletionRouteStep[];
      distanceMeters: number;
    }
  | {
      status: "unavailable";
      reason:
        | "unvalidated-navigation"
        | "route-metrics-incomplete"
        | "route-evidence-incomplete"
        | "cancelled"
        | "resource-limit"
        | "not-solvable";
    };

export function buildVerifiedCompletionRoute(
  navigation: unknown,
  progression: ProgressionVerificationConfig | null,
  options: VerificationOptions = {},
): CompletionRouteResult {
  if (!isValidatedNavigationArtifact(navigation)) {
    return { status: "unavailable", reason: "unvalidated-navigation" };
  }
  if (!progression) {
    return { status: "unavailable", reason: "route-evidence-incomplete" };
  }

  const verification = verifySolvability(navigation, progression, options);
  if (verification.status === "verification-incomplete") {
    return { status: "unavailable", reason: verification.reason };
  }
  if (verification.status !== "solvable" || !verification.provenance) {
    return { status: "unavailable", reason: "not-solvable" };
  }

  const evidence = buildValidatedDifficultyEvidence(
    navigation,
    progression,
    verification,
    {
      maximumStates: options.maximumStates,
      isCancelled: options.isCancelled,
      availableObjectiveActionIds: options.availableObjectiveActionIds,
      unavailablePortalIds: options.unavailablePortalIds,
    },
  );
  if (evidence.status === "incomplete") {
    return {
      status: "unavailable",
      reason:
        evidence.reason === "cancelled"
          ? "cancelled"
          : evidence.reason === "resource-limit"
            ? "resource-limit"
            : "route-metrics-incomplete",
    };
  }
  if (evidence.status !== "complete") {
    return { status: "unavailable", reason: "route-evidence-incomplete" };
  }

  const metrics = analyzeDifficultyMetrics(evidence.evidence, {
    maximumSearchStates: options.maximumStates ?? 250_000,
    isCancelled: options.isCancelled,
  });
  if (metrics.status === "incomplete") {
    return {
      status: "unavailable",
      reason: metrics.reason === "cancelled" ? "cancelled" : "resource-limit",
    };
  }
  if (metrics.status === "unreachable") {
    return { status: "unavailable", reason: "not-solvable" };
  }
  if (metrics.status !== "complete") {
    return { status: "unavailable", reason: "route-evidence-incomplete" };
  }

  const transitionsByKey = new Map(
    evidence.evidence.transitions.map((transition) => [
      `${transition.kind}:${transition.id}`,
      transition,
    ]),
  );
  const locations = new Map(
    navigation.routeLocations.map((location) => [location.id, location]),
  );
  const travel = new Map(
    navigation.routeTravel.map((route) => [
      JSON.stringify([route.fromLocationId, route.toLocationId]),
      route,
    ]),
  );
  const passages = new Map(
    navigation.routePassages.map((passage) => [passage.connectionId, passage]),
  );
  const connections = new Map(
    navigation.connections.map((connection) => [connection.id, connection]),
  );
  const steps: CompletionRouteStep[] = [];
  let current = "route-entrance";
  let routeValidationWorkUnits = 0;
  let routeEvidenceFailure:
    "cancelled" | "resource-limit" | "route-evidence-incomplete" | null = null;
  const distancesMatch = (left: number, right: number) =>
    Math.abs(left - right) <=
    GEOMETRY_EPSILON_METERS * Math.max(1, Math.abs(left), Math.abs(right));
  const addTravel = (destination: string): boolean => {
    if (current === destination) return true;
    const route = travel.get(JSON.stringify([current, destination]));
    if (!route) return false;
    const resolved = resolveValidatedRouteTravel(
      navigation,
      current,
      destination,
      {
        isCancelled: options.isCancelled,
        maximumWork: Math.max(
          0,
          MAX_ROUTE_VISIBILITY_WORK - routeValidationWorkUnits,
        ),
      },
    );
    routeValidationWorkUnits += resolved.workUnits;
    if (resolved.status !== "complete") {
      routeEvidenceFailure =
        resolved.status === "cancelled"
          ? "cancelled"
          : resolved.status === "resource-limit"
            ? "resource-limit"
            : "route-evidence-incomplete";
      return false;
    }
    if (!distancesMatch(resolved.distanceMeters, route.distanceMeters)) {
      routeEvidenceFailure = "route-evidence-incomplete";
      return false;
    }
    steps.push({
      kind: "travel",
      waypoints: resolved.waypoints,
      distanceMeters: resolved.distanceMeters,
    });
    current = destination;
    return true;
  };

  for (const key of metrics.canonicalRouteKeys) {
    if (options.isCancelled?.())
      return { status: "unavailable", reason: "cancelled" };
    const transition = transitionsByKey.get(key);
    if (!transition)
      return { status: "unavailable", reason: "route-evidence-incomplete" };
    if (transition.kind === "objective-action") {
      const state = evidence.evidence.states.find(
        (candidate) => candidate.id === transition.toStateId,
      );
      if (!state) {
        return { status: "unavailable", reason: "route-evidence-incomplete" };
      }
      const objectiveLocationId = `route-node:${state.locationId}`;
      const location = locations.get(objectiveLocationId);
      if (!location || !addTravel(objectiveLocationId)) {
        return {
          status: "unavailable",
          reason: routeEvidenceFailure ?? "route-evidence-incomplete",
        };
      }
      steps.push({
        kind: "objective-action",
        objectiveId: transition.objectiveId,
        position: location.position,
      });
      continue;
    }

    const connection = connections.get(transition.passageId);
    const passage = passages.get(transition.passageId);
    if (!connection || !passage) {
      return { status: "unavailable", reason: "route-evidence-incomplete" };
    }
    const forward =
      connection.fromRegionId === transition.fromLocationId &&
      connection.toRegionId === transition.toLocationId;
    const reverse =
      connection.toRegionId === transition.fromLocationId &&
      connection.fromRegionId === transition.toLocationId;
    if (!forward && !reverse) {
      return { status: "unavailable", reason: "route-evidence-incomplete" };
    }
    const from = forward ? passage.fromLocationId : passage.toLocationId;
    const to = forward ? passage.toLocationId : passage.fromLocationId;
    const start = locations.get(from);
    const end = locations.get(to);
    if (!start || !end || !addTravel(from)) {
      return {
        status: "unavailable",
        reason: routeEvidenceFailure ?? "route-evidence-incomplete",
      };
    }
    const passageCheck = validateValidatedRoutePassage(
      navigation,
      transition.passageId,
      from,
      to,
      {
        isCancelled: options.isCancelled,
        maximumWork: Math.max(
          0,
          MAX_ROUTE_VISIBILITY_WORK - routeValidationWorkUnits,
        ),
      },
    );
    routeValidationWorkUnits += passageCheck.workUnits;
    if (passageCheck.status !== "valid") {
      return {
        status: "unavailable",
        reason:
          passageCheck.status === "cancelled"
            ? "cancelled"
            : passageCheck.status === "resource-limit"
              ? "resource-limit"
              : "route-evidence-incomplete",
      };
    }
    const passageDistance = Math.hypot(
      end.position.x - start.position.x,
      end.position.y - start.position.y,
    );
    if (!distancesMatch(passageDistance, passage.distanceMeters)) {
      return { status: "unavailable", reason: "route-evidence-incomplete" };
    }
    steps.push({
      kind: "passage",
      connectionId: transition.passageId,
      waypoints: [start.position, end.position],
      distanceMeters: passage.distanceMeters,
    });
    current = to;
  }

  if (!addTravel("route-exit")) {
    return {
      status: "unavailable",
      reason: routeEvidenceFailure ?? "route-evidence-incomplete",
    };
  }
  return Object.freeze({
    status: "complete" as const,
    algorithmVersion: EXACT_CANONICAL_COMPLETION_ROUTE_ALGORITHM_VERSION,
    routeKind: "exact-canonical" as const,
    provenance: Object.freeze({ ...verification.provenance }),
    steps: Object.freeze(
      steps.map((step) =>
        Object.freeze(
          step.kind === "objective-action"
            ? { ...step, position: Object.freeze({ ...step.position }) }
            : {
                ...step,
                waypoints: Object.freeze(
                  step.waypoints.map((point) => Object.freeze({ ...point })),
                ),
              },
        ),
      ),
    ),
    distanceMeters: metrics.raw.distanceMeters,
  });
}

export function buildLegalCompletionRouteWitness(
  navigation: unknown,
  progression: ProgressionVerificationConfig | null,
  options: VerificationOptions = {},
): CompletionRouteResult {
  return buildCompletionRoute(navigation, progression, options, true);
}

function buildCompletionRoute(
  navigation: unknown,
  progression: ProgressionVerificationConfig | null,
  options: VerificationOptions,
  reconstructMissingEvidence: boolean,
): CompletionRouteResult {
  if (!isValidatedNavigationArtifact(navigation)) {
    return { status: "unavailable", reason: "unvalidated-navigation" };
  }
  const verification = verifySolvability(navigation, progression, options);
  if (verification.status === "verification-incomplete") {
    return { status: "unavailable", reason: verification.reason };
  }
  if (verification.status !== "solvable" || !verification.provenance) {
    return { status: "unavailable", reason: "not-solvable" };
  }
  const locations = new Map(
    navigation.routeLocations.map((location) => [location.id, location]),
  );
  const travel = new Map(
    navigation.routeTravel.map((route) => [
      JSON.stringify([route.fromLocationId, route.toLocationId]),
      route,
    ]),
  );
  const passages = new Map(
    navigation.routePassages.map((passage) => [passage.connectionId, passage]),
  );
  const connections = new Map(
    navigation.connections.map((connection) => [connection.id, connection]),
  );
  const steps: CompletionRouteStep[] = [];
  let current = "route-entrance";
  let distanceMeters = 0;
  let reconstructionWorkUnits = 0;
  let reconstructionFailure:
    "cancelled" | "resource-limit" | "route-evidence-incomplete" | null = null;
  const addTravel = (destination: string): boolean => {
    if (current === destination) return true;
    if (reconstructMissingEvidence) {
      const result = resolveValidatedRouteTravel(
        navigation,
        current,
        destination,
        {
          isCancelled: options.isCancelled,
          maximumWork: Math.max(
            0,
            MAX_ROUTE_VISIBILITY_WORK - reconstructionWorkUnits,
          ),
        },
      );
      reconstructionWorkUnits += result.workUnits;
      if (result.status !== "complete") {
        reconstructionFailure =
          result.status === "cancelled"
            ? "cancelled"
            : result.status === "resource-limit"
              ? "resource-limit"
              : "route-evidence-incomplete";
        return false;
      }
      steps.push({
        kind: "travel",
        waypoints: result.waypoints,
        distanceMeters: result.distanceMeters,
      });
      distanceMeters += result.distanceMeters;
      current = destination;
      return true;
    }
    const route = travel.get(JSON.stringify([current, destination]));
    if (!route) return false;
    steps.push({
      kind: "travel",
      waypoints: route.waypoints,
      distanceMeters: route.distanceMeters,
    });
    distanceMeters += route.distanceMeters;
    current = destination;
    return true;
  };

  for (const step of verification.routeSteps) {
    if (options.isCancelled?.())
      return { status: "unavailable", reason: "cancelled" };
    if (step.kind === "objective-action") {
      const locationId = `route-node:${step.regionId}`;
      const location = locations.get(locationId);
      if (!location || !addTravel(locationId)) {
        return {
          status: "unavailable",
          reason: reconstructionFailure ?? "route-evidence-incomplete",
        };
      }
      steps.push({
        kind: "objective-action",
        objectiveId: step.objectiveId,
        position: location.position,
      });
      continue;
    }

    const connection = connections.get(step.connectionId);
    const passage = passages.get(step.connectionId);
    if (!connection || !passage) {
      return { status: "unavailable", reason: "route-evidence-incomplete" };
    }
    const forward =
      connection.fromRegionId === step.fromRegionId &&
      connection.toRegionId === step.toRegionId;
    const reverse =
      connection.toRegionId === step.fromRegionId &&
      connection.fromRegionId === step.toRegionId;
    if (!forward && !reverse)
      return { status: "unavailable", reason: "route-evidence-incomplete" };
    const from = forward ? passage.fromLocationId : passage.toLocationId;
    const to = forward ? passage.toLocationId : passage.fromLocationId;
    const start = locations.get(from);
    const end = locations.get(to);
    if (!start || !end || !addTravel(from)) {
      return {
        status: "unavailable",
        reason: reconstructionFailure ?? "route-evidence-incomplete",
      };
    }
    if (reconstructMissingEvidence) {
      const crossing = validateValidatedRoutePassage(
        navigation,
        step.connectionId,
        from,
        to,
        {
          isCancelled: options.isCancelled,
          maximumWork: Math.max(
            0,
            MAX_ROUTE_VISIBILITY_WORK - reconstructionWorkUnits,
          ),
        },
      );
      reconstructionWorkUnits += crossing.workUnits;
      if (crossing.status !== "valid") {
        const reason =
          crossing.status === "cancelled"
            ? "cancelled"
            : crossing.status === "resource-limit"
              ? "resource-limit"
              : "route-evidence-incomplete";
        return { status: "unavailable", reason };
      }
    }
    steps.push({
      kind: "passage",
      connectionId: step.connectionId,
      waypoints: [start.position, end.position],
      distanceMeters: passage.distanceMeters,
    });
    distanceMeters += passage.distanceMeters;
    current = to;
  }
  if (!addTravel("route-exit")) {
    return {
      status: "unavailable",
      reason: reconstructionFailure ?? "route-evidence-incomplete",
    };
  }
  const routeData = {
    status: "complete",
    provenance: Object.freeze({ ...verification.provenance }),
    steps: Object.freeze(
      steps.map((step) =>
        Object.freeze(
          step.kind === "objective-action"
            ? { ...step, position: Object.freeze({ ...step.position }) }
            : {
                ...step,
                waypoints: Object.freeze(
                  step.waypoints.map((point) => Object.freeze({ ...point })),
                ),
              },
        ),
      ),
    ),
    distanceMeters,
  } as const;
  return reconstructMissingEvidence
    ? Object.freeze({
        ...routeData,
        algorithmVersion: COMPLETION_ROUTE_ALGORITHM_VERSION,
        routeKind: "legal-witness" as const,
        reconstructionWorkUnits,
      })
    : Object.freeze({
        ...routeData,
        algorithmVersion: LEGACY_COMPLETION_ROUTE_ALGORITHM_VERSION,
      });
}

export function completionRouteUnavailableMessage(
  reason: Extract<CompletionRouteResult, { status: "unavailable" }>["reason"],
): string {
  switch (reason) {
    case "unvalidated-navigation":
      return "Physical navigation has not been validated.";
    case "route-metrics-incomplete":
    case "route-evidence-incomplete":
      return "Continuous physical route evidence is incomplete.";
    case "cancelled":
      return "Route verification was cancelled.";
    case "resource-limit":
      return "Route verification reached its resource limit.";
    case "not-solvable":
      return "The published physical state has no verified completion route.";
  }
}
