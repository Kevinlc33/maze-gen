import type { Point2D, VerificationProvenance } from "../domain/types";
import { isValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import {
  verifySolvability,
  type ProgressionVerificationConfig,
  type VerificationOptions,
} from "./finiteStateVerifier";

export const COMPLETION_ROUTE_ALGORITHM_VERSION = "completion-route-v1";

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
      algorithmVersion: typeof COMPLETION_ROUTE_ALGORITHM_VERSION;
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
  progression: ProgressionVerificationConfig,
  options: VerificationOptions = {},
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
  if (navigation.routeMetricStatus !== "complete") {
    return { status: "unavailable", reason: "route-metrics-incomplete" };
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
  const addTravel = (destination: string): boolean => {
    if (current === destination) return true;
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
        return { status: "unavailable", reason: "route-evidence-incomplete" };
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
      return { status: "unavailable", reason: "route-evidence-incomplete" };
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
  if (!addTravel("route-exit"))
    return { status: "unavailable", reason: "route-evidence-incomplete" };
  return Object.freeze({
    status: "complete",
    algorithmVersion: COMPLETION_ROUTE_ALGORITHM_VERSION,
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
  });
}
