import type {
  ProgressionAnchorProvenance,
  ProgressionMode,
  VerificationProvenance,
  VerificationScope,
} from "../domain/types";
import { stableFingerprint } from "../config/seed";
import type { DoorPortal } from "../geometry/models";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import { evaluateDoorAccess } from "./doorAccess";
import {
  ProgressionController,
  type ProgressionObjective,
  type ProgressionState,
} from "./progressionState";
import {
  isValidatedNavigationArtifact,
  PHYSICAL_NAVIGATION_ALGORITHM_VERSION,
  passageWitnessKey,
  type ValidatedNavigationArtifact,
} from "../navigation/physicalNavigation";
import { FINITE_STATE_VERIFIER_ALGORITHM_VERSION } from "../algorithmVersions";

export interface ObjectivePlacement extends ProgressionObjective {
  regionId: string;
  anchorId?: string;
}

export interface VerificationConnection {
  id: string;
  fromRegionId: string;
  toRegionId: string;
  portal?: DoorPortal;
}

interface VerificationGraph {
  minimumPassageWidthMeters: number;
  progressionMode: ProgressionMode;
  orderedRequiredObjectiveIds?: readonly string[];
  regions: readonly string[];
  connections: readonly VerificationConnection[];
  objectives: readonly ObjectivePlacement[];
  entranceRegionId: string | null;
  exitRegionId: string | null;
  exitDependencies: readonly string[];
  secretAvailabilityPolicy:
    "configured-secrets-available" | "all-secrets-unavailable";
}

export interface ProgressionVerificationConfig {
  progressionMode: ProgressionMode;
  objectives: readonly ObjectivePlacement[];
  exitDependencies: readonly string[];
  orderedRequiredObjectiveIds?: readonly string[];
  provenance?: ProgressionAnchorProvenance;
}

export interface VerificationOptions {
  maximumStates?: number;
  isCancelled?: () => boolean;
  secretAvailabilityPolicy?:
    "configured-secrets-available" | "all-secrets-unavailable";
  availableObjectiveActionIds?: readonly string[];
  unavailablePortalIds?: readonly string[];
}

export type VerifiedRouteStep =
  | {
      kind: "movement";
      connectionId: string;
      fromRegionId: string;
      toRegionId: string;
    }
  | { kind: "objective-action"; objectiveId: string; regionId: string };

type SolvabilityOutcome =
  | {
      status: "solvable";
      regionPath: string[];
      completedObjectiveIds: string[];
      routeSteps: VerifiedRouteStep[];
      exploredStates: number;
    }
  | { status: "unsolvable"; exploredStates: number }
  | { status: "invalid-geometry"; reason: string; exploredStates: 0 }
  | {
      status: "verification-incomplete";
      reason: "cancelled" | "resource-limit";
      exploredStates: number;
    };

export type ObjectiveActionReachabilityResult =
  | {
      status: "reachable";
      completedObjectiveIds: readonly string[];
      exploredStates: number;
    }
  | { status: "unreachable"; exploredStates: number }
  | { status: "invalid"; reason: string }
  | {
      status: "incomplete";
      reason: "cancelled" | "resource-limit";
      exploredStates: number;
    };

export type SolvabilityResult = SolvabilityOutcome & {
  scope: VerificationScope;
  provenance: VerificationProvenance | null;
};

export const DEFAULT_MAX_VERIFICATION_STATES = 250_000;
export { FINITE_STATE_VERIFIER_ALGORITHM_VERSION } from "../algorithmVersions";

interface SearchNode {
  key: string;
  regionId: string;
  state: ProgressionState;
  previousKey: string | null;
  step: VerifiedRouteStep | null;
}

function invalidGeometry(reason: string): SolvabilityOutcome {
  return { status: "invalid-geometry", reason, exploredStates: 0 };
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function fingerprintProgressionAnchorMappings(
  provenance: ProgressionAnchorProvenance,
): string {
  const canonicalAnchorMappings = [...provenance.anchorMappings]
    .sort((left, right) => compareStrings(left.anchorId, right.anchorId))
    .map((mapping) =>
      mapping.kind === "objective-location"
        ? [
            mapping.anchorId,
            mapping.kind,
            mapping.regionId,
            mapping.position.x,
            mapping.position.y,
          ]
        : [
            mapping.anchorId,
            mapping.kind,
            mapping.portalId,
            mapping.passageId,
            mapping.connectionId,
            mapping.position.x,
            mapping.position.y,
          ],
    );
  return stableFingerprint(
    JSON.stringify([provenance.schemaVersion, canonicalAnchorMappings]),
  );
}

function verificationProvenance(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig | null,
  secretAvailabilityPolicy:
    | "configured-secrets-available"
    | "all-secrets-unavailable" = "configured-secrets-available",
  options: VerificationOptions = {},
): VerificationProvenance {
  const configurationFingerprint = stableFingerprint(
    JSON.stringify([
      PHYSICAL_NAVIGATION_ALGORITHM_VERSION,
      navigation.candidateId,
      navigation.minimumPassageWidthMeters,
      [...navigation.regions].sort(compareStrings),
      navigation.connections
        .map((connection) => [
          connection.id,
          connection.fromRegionId,
          connection.toRegionId,
          connection.portalId ?? null,
          passageWitnessKey(connection.witness),
        ])
        .sort((left, right) =>
          compareStrings(String(left[0]), String(right[0])),
        ),
      navigation.portals
        .map((portal) => [
          portal.id,
          portal.type,
          portal.position.x,
          portal.position.y,
          portal.widthMeters,
          [...portal.connectedRegionIds].sort(compareStrings),
          [...portal.dependencies].sort(compareStrings),
        ])
        .sort((left, right) =>
          compareStrings(String(left[0]), String(right[0])),
        ),
      navigation.entranceRegionId,
      navigation.exitRegionId,
      navigation.nodeMappings
        .map((mapping) => [
          mapping.nodeId,
          mapping.anchor.x,
          mapping.anchor.y,
          mapping.physicalComponentId,
        ])
        .sort((left, right) =>
          compareStrings(String(left[0]), String(right[0])),
        ),
      navigation.boundaryEvidence
        .map((evidence) => [
          evidence.edgeId,
          evidence.from,
          evidence.to,
          evidence.expectedTraversable,
          evidence.physicallyTraversable,
          evidence.passageWitnesses.map(passageWitnessKey),
          evidence.barrierWitness
            ? passageWitnessKey(evidence.barrierWitness)
            : null,
        ])
        .sort((left, right) =>
          compareStrings(String(left[0]), String(right[0])),
        ),
      navigation.routeMetricStatus,
      navigation.routeLocations
        .map((location) => [
          location.id,
          location.regionId,
          location.position.x,
          location.position.y,
          location.kind,
          location.connectionId ?? null,
        ])
        .sort((left, right) =>
          compareStrings(String(left[0]), String(right[0])),
        ),
      navigation.routeTravel
        .map((travel) => [
          travel.fromLocationId,
          travel.toLocationId,
          travel.distanceMeters,
          travel.waypoints.map(({ x, y }) => [x, y]),
        ])
        .sort(
          (left, right) =>
            compareStrings(String(left[0]), String(right[0])) ||
            compareStrings(String(left[1]), String(right[1])),
        ),
      navigation.routePassages
        .map((passage) => [
          passage.connectionId,
          passage.fromLocationId,
          passage.toLocationId,
          passage.distanceMeters,
          passage.encounterOffsetMeters,
          passage.portalId ?? null,
        ])
        .sort(
          (left, right) =>
            compareStrings(String(left[0]), String(right[0])) ||
            compareStrings(String(left[1]), String(right[1])),
        ),
    ]),
  );
  const anchorMappingFingerprint = progression?.provenance
    ? fingerprintProgressionAnchorMappings(progression.provenance)
    : null;
  const progressionFingerprint =
    progression === null
      ? null
      : (() => {
          const objectives = progression.objectives.map((objective) => [
            objective.id,
            objective.anchorId ?? null,
            objective.regionId,
            objective.required,
            [...objective.dependencies].sort(compareStrings),
          ]);
          if (
            progression.progressionMode === "unordered" ||
            progression.orderedRequiredObjectiveIds !== undefined
          ) {
            objectives.sort((left, right) =>
              compareStrings(String(left[0]), String(right[0])),
            );
          }
          return stableFingerprint(
            JSON.stringify([
              progression.progressionMode,
              objectives,
              progression.orderedRequiredObjectiveIds
                ? [...progression.orderedRequiredObjectiveIds]
                : null,
              [...progression.exitDependencies].sort(compareStrings),
              progression.provenance?.schemaVersion ?? null,
              anchorMappingFingerprint,
            ]),
          );
        })();
  const verificationConstraintsFingerprint =
    options.availableObjectiveActionIds === undefined &&
    options.unavailablePortalIds === undefined
      ? null
      : stableFingerprint(
          JSON.stringify([
            options.availableObjectiveActionIds === undefined
              ? null
              : [...options.availableObjectiveActionIds].sort(compareStrings),
            options.unavailablePortalIds === undefined
              ? null
              : [...options.unavailablePortalIds].sort(compareStrings),
          ]),
        );
  return {
    candidateId: navigation.candidateId,
    algorithmVersion: FINITE_STATE_VERIFIER_ALGORITHM_VERSION,
    configurationFingerprint,
    progressionFingerprint,
    progressionSchemaVersion: progression?.provenance?.schemaVersion ?? null,
    anchorMappingFingerprint,
    verificationConstraintsFingerprint,
    secretAvailabilityPolicy,
  };
}

function resultWithScope(
  outcome: SolvabilityOutcome,
  scope: VerificationScope,
  provenance: VerificationProvenance | null,
): SolvabilityResult {
  return { ...outcome, scope, provenance };
}

export function unverifiedSolvabilityResult(reason: string): SolvabilityResult {
  return resultWithScope(invalidGeometry(reason), "none", null);
}

export function isFullProgressionRankingEligible(
  result: SolvabilityResult,
  expectedProvenance: VerificationProvenance,
): boolean {
  const actual = result.provenance;
  return (
    result.status === "solvable" &&
    result.scope === "full-progression" &&
    actual !== null &&
    actual.algorithmVersion === FINITE_STATE_VERIFIER_ALGORITHM_VERSION &&
    actual.candidateId === expectedProvenance.candidateId &&
    actual.algorithmVersion === expectedProvenance.algorithmVersion &&
    actual.configurationFingerprint ===
      expectedProvenance.configurationFingerprint &&
    actual.progressionFingerprint !== null &&
    actual.progressionFingerprint ===
      expectedProvenance.progressionFingerprint &&
    actual.progressionSchemaVersion === 1 &&
    actual.progressionSchemaVersion ===
      expectedProvenance.progressionSchemaVersion &&
    actual.anchorMappingFingerprint !== null &&
    actual.anchorMappingFingerprint ===
      expectedProvenance.anchorMappingFingerprint &&
    (actual.verificationConstraintsFingerprint ?? null) ===
      (expectedProvenance.verificationConstraintsFingerprint ?? null) &&
    actual.secretAvailabilityPolicy ===
      expectedProvenance.secretAvailabilityPolicy &&
    actual.secretAvailabilityPolicy === "configured-secrets-available"
  );
}

export function hasMatchingFullProgressionProvenance(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig,
  result: SolvabilityResult,
  options: VerificationOptions = {},
): boolean {
  return isFullProgressionRankingEligible(
    result,
    verificationProvenance(
      navigation,
      progression,
      options.secretAvailabilityPolicy,
      options,
    ),
  );
}

export function authoredMandatoryObjectiveClosure(
  configuration: ProgressionVerificationConfig,
): ReadonlySet<string> {
  const objectives = new Map(
    configuration.objectives.map((objective) => [objective.id, objective]),
  );
  const closure = new Set<string>();
  const pending = [
    ...configuration.objectives
      .filter((objective) => objective.required)
      .map((objective) => objective.id),
    ...configuration.exitDependencies,
  ];
  while (pending.length > 0) {
    const id = pending.shift()!;
    if (closure.has(id)) continue;
    closure.add(id);
    const objective = objectives.get(id);
    if (objective) pending.push(...objective.dependencies);
  }
  return closure;
}

function validateGraph(graph: VerificationGraph): string | null {
  if (
    !Number.isFinite(graph.minimumPassageWidthMeters) ||
    graph.minimumPassageWidthMeters <= 0
  ) {
    return "Minimum passage width must be a positive finite value.";
  }
  const regionIds = new Set(graph.regions);
  if (regionIds.size !== graph.regions.length || regionIds.size === 0) {
    return "Navigation regions must have unique identifiers.";
  }
  if (
    !graph.entranceRegionId ||
    !graph.exitRegionId ||
    !regionIds.has(graph.entranceRegionId) ||
    !regionIds.has(graph.exitRegionId)
  ) {
    return "Entrance and exit must each reference a validated navigation region.";
  }

  const objectiveIds = new Set(graph.objectives.map(({ id }) => id));
  if (objectiveIds.size !== graph.objectives.length) {
    return "Progression objective IDs must be unique.";
  }
  for (const objective of graph.objectives) {
    if (!regionIds.has(objective.regionId)) {
      return `Objective ${objective.id} references an unknown navigation region.`;
    }
    if (
      objective.dependencies.some(
        (id) => !objectiveIds.has(id) || id === objective.id,
      )
    ) {
      return `Objective ${objective.id} has an invalid dependency.`;
    }
  }
  if (
    graph.progressionMode === "unordered" &&
    graph.orderedRequiredObjectiveIds !== undefined
  ) {
    return "Unordered progression must not specify a required-objective sequence.";
  }
  if (graph.orderedRequiredObjectiveIds !== undefined) {
    const requiredIds = new Set(
      graph.objectives.filter(({ required }) => required).map(({ id }) => id),
    );
    const sequenceIds = new Set(graph.orderedRequiredObjectiveIds);
    if (
      sequenceIds.size !== graph.orderedRequiredObjectiveIds.length ||
      sequenceIds.size !== requiredIds.size ||
      [...sequenceIds].some((id) => !requiredIds.has(id))
    ) {
      return "Ordered progression must list every required objective exactly once.";
    }
    const sequenceIndex = new Map(
      graph.orderedRequiredObjectiveIds.map((id, index) => [id, index]),
    );
    for (const objective of graph.objectives) {
      const objectiveIndex = sequenceIndex.get(objective.id);
      for (const dependencyId of objective.dependencies) {
        const dependencyIndex = sequenceIndex.get(dependencyId);
        if (
          objectiveIndex !== undefined &&
          dependencyIndex !== undefined &&
          dependencyIndex >= objectiveIndex
        ) {
          return `Ordered objective ${objective.id} must follow required prerequisite ${dependencyId}.`;
        }
      }
    }
  }
  if (graph.exitDependencies.some((id) => !objectiveIds.has(id))) {
    return "Exit dependencies must reference configured objectives.";
  }

  const connectionIds = new Set<string>();
  for (const connection of graph.connections) {
    if (
      connectionIds.has(connection.id) ||
      !regionIds.has(connection.fromRegionId) ||
      !regionIds.has(connection.toRegionId) ||
      connection.fromRegionId === connection.toRegionId
    ) {
      return `Connection ${connection.id} has invalid or duplicate region references.`;
    }
    connectionIds.add(connection.id);
    if (connection.portal) {
      const portalRegions = [...connection.portal.connectedRegionIds].sort();
      const connectionRegions = [
        connection.fromRegionId,
        connection.toRegionId,
      ].sort();
      if (
        portalRegions[0] !== connectionRegions[0] ||
        portalRegions[1] !== connectionRegions[1]
      ) {
        return `Portal ${connection.portal.id} does not match its navigation connection.`;
      }
      if (
        !Number.isFinite(connection.portal.widthMeters) ||
        connection.portal.widthMeters + GEOMETRY_EPSILON_METERS <
          graph.minimumPassageWidthMeters
      ) {
        return `Portal ${connection.portal.id} does not meet minimum physical clearance.`;
      }
      if (
        connection.portal.type === "subgoal-dependent" &&
        connection.portal.dependencies.some((id) => !objectiveIds.has(id))
      ) {
        return `Portal ${connection.portal.id} has an invalid objective dependency.`;
      }
    }
  }
  return null;
}

function completionKey(
  objectives: readonly ObjectivePlacement[],
  state: ProgressionState,
): string {
  return objectives
    .map(({ id }) => (state.completionFlags[id] ? "1" : "0"))
    .join("");
}

function regionPath(
  nodes: ReadonlyMap<string, SearchNode>,
  key: string,
): string[] {
  const path: string[] = [];
  let current: SearchNode | undefined = nodes.get(key);
  while (current) {
    if (path[path.length - 1] !== current.regionId) path.push(current.regionId);
    current = current.previousKey ? nodes.get(current.previousKey) : undefined;
  }
  return path.reverse();
}

function routeSteps(
  nodes: ReadonlyMap<string, SearchNode>,
  key: string,
): VerifiedRouteStep[] {
  const steps: VerifiedRouteStep[] = [];
  let current = nodes.get(key);
  while (current) {
    if (current.step) steps.push(current.step);
    current = current.previousKey ? nodes.get(current.previousKey) : undefined;
  }
  return steps.reverse();
}

function validateAnchorProvenance(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig,
): string | null {
  const provenance = progression.provenance;
  if (!provenance) return null;
  if (provenance.schemaVersion !== 1) {
    return "Progression anchor provenance uses an unsupported schema version.";
  }
  const mappingsById = new Map(
    provenance.anchorMappings.map((mapping) => [mapping.anchorId, mapping]),
  );
  if (mappingsById.size !== provenance.anchorMappings.length) {
    return "Progression anchor provenance contains duplicate logical IDs.";
  }
  for (const objective of progression.objectives) {
    if (!objective.anchorId) continue;
    const mapping = mappingsById.get(objective.anchorId);
    if (
      !mapping ||
      mapping.kind !== "objective-location" ||
      mapping.regionId !== objective.regionId
    ) {
      return `Objective ${objective.id} does not match its resolved anchor provenance.`;
    }
  }
  for (const mapping of provenance.anchorMappings) {
    if (mapping.kind === "objective-location") {
      const nodeMapping = navigation.nodeMappings.find(
        ({ nodeId }) => nodeId === mapping.regionId,
      );
      if (
        !nodeMapping ||
        nodeMapping.physicalComponentId === null ||
        !navigation.regions.includes(mapping.regionId) ||
        !Number.isFinite(mapping.position.x) ||
        !Number.isFinite(mapping.position.y) ||
        Math.abs(nodeMapping.anchor.x - mapping.position.x) >
          GEOMETRY_EPSILON_METERS ||
        Math.abs(nodeMapping.anchor.y - mapping.position.y) >
          GEOMETRY_EPSILON_METERS
      ) {
        return `Objective anchor ${mapping.anchorId} does not match validated navigation.`;
      }
      continue;
    }
    const portal = navigation.portals.find(({ id }) => id === mapping.portalId);
    const connection = navigation.connections.find(
      ({ id, portalId }) =>
        id === mapping.connectionId && portalId === mapping.portalId,
    );
    // Typed physical shortcuts are not intended topology passages; their
    // evidence is the physical boundary between the connection endpoints.
    const typedShortcut = mapping.passageId.startsWith("typed-");
    const evidence = typedShortcut
      ? connection &&
        navigation.boundaryEvidence.find(
          ({ from, to }) =>
            (from === connection.fromRegionId &&
              to === connection.toRegionId) ||
            (from === connection.toRegionId && to === connection.fromRegionId),
        )
      : navigation.boundaryEvidence.find(
          ({ edgeId }) => edgeId === mapping.passageId,
        );
    if (
      !portal ||
      !connection ||
      !evidence ||
      (!typedShortcut && !evidence.expectedTraversable) ||
      !evidence.physicallyTraversable ||
      !Number.isFinite(mapping.position.x) ||
      !Number.isFinite(mapping.position.y) ||
      Math.abs(portal.position.x - mapping.position.x) >
        GEOMETRY_EPSILON_METERS ||
      Math.abs(portal.position.y - mapping.position.y) > GEOMETRY_EPSILON_METERS
    ) {
      return `Portal anchor ${mapping.anchorId} does not match validated navigation.`;
    }
  }
  return null;
}

export function verifySolvability(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig | null,
  options: VerificationOptions = {},
): SolvabilityResult {
  return verifySolvabilityForObjectiveGoal(
    navigation,
    progression,
    options,
    null,
  );
}

export function verifyObjectiveActionReachability(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig,
  objectiveIds: readonly string[],
  options: VerificationOptions = {},
): ObjectiveActionReachabilityResult {
  const uniqueObjectiveIds = new Set(objectiveIds);
  if (
    uniqueObjectiveIds.size !== objectiveIds.length ||
    uniqueObjectiveIds.size === 0
  ) {
    return {
      status: "invalid",
      reason: "Objective-action reachability requires unique objective IDs.",
    };
  }
  const knownObjectiveIds = new Set(
    progression.objectives.map((objective) => objective.id),
  );
  if ([...uniqueObjectiveIds].some((id) => !knownObjectiveIds.has(id))) {
    return {
      status: "invalid",
      reason: "Objective-action reachability references an unknown objective.",
    };
  }

  const result = verifySolvabilityForObjectiveGoal(
    navigation,
    progression,
    options,
    uniqueObjectiveIds,
  );
  if (result.status === "solvable") {
    return {
      status: "reachable",
      completedObjectiveIds: result.completedObjectiveIds,
      exploredStates: result.exploredStates,
    };
  }
  if (result.status === "unsolvable") {
    return { status: "unreachable", exploredStates: result.exploredStates };
  }
  if (result.status === "verification-incomplete") {
    return {
      status: "incomplete",
      reason: result.reason,
      exploredStates: result.exploredStates,
    };
  }
  return { status: "invalid", reason: result.reason };
}

function verifySolvabilityForObjectiveGoal(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig | null,
  options: VerificationOptions,
  objectiveGoal: ReadonlySet<string> | null,
): SolvabilityResult {
  if (!isValidatedNavigationArtifact(navigation)) {
    return unverifiedSolvabilityResult(
      "Physical navigation was not validated from candidate geometry.",
    );
  }
  const scope =
    progression === null ? "navigation-reachability" : "full-progression";
  const secretAvailabilityPolicy =
    options.secretAvailabilityPolicy ?? "configured-secrets-available";
  const provenance = verificationProvenance(
    navigation,
    progression,
    secretAvailabilityPolicy,
    options,
  );
  if (progression) {
    const anchorError = validateAnchorProvenance(navigation, progression);
    if (anchorError) {
      return resultWithScope(invalidGeometry(anchorError), scope, provenance);
    }
  }
  const progressionInput = progression ?? {
    progressionMode: "unordered",
    objectives: [],
    exitDependencies: [],
  };
  const portalsById = new Map(
    navigation.portals.map((portal) => [portal.id, portal]),
  );
  const objectiveIds = new Set(
    progressionInput.objectives.map((objective) => objective.id),
  );
  if (
    options.availableObjectiveActionIds &&
    (new Set(options.availableObjectiveActionIds).size !==
      options.availableObjectiveActionIds.length ||
      options.availableObjectiveActionIds.some((id) => !objectiveIds.has(id)))
  ) {
    return resultWithScope(
      invalidGeometry(
        "Objective-action availability references duplicate or unknown objectives.",
      ),
      scope,
      provenance,
    );
  }
  if (
    options.unavailablePortalIds &&
    (new Set(options.unavailablePortalIds).size !==
      options.unavailablePortalIds.length ||
      options.unavailablePortalIds.some((id) => !portalsById.has(id)))
  ) {
    return resultWithScope(
      invalidGeometry(
        "Portal availability references duplicate or unknown portals.",
      ),
      scope,
      provenance,
    );
  }
  if (objectiveGoal && [...objectiveGoal].some((id) => !objectiveIds.has(id))) {
    return resultWithScope(
      invalidGeometry(
        "Objective-action reachability references an unknown objective.",
      ),
      scope,
      provenance,
    );
  }
  const connections: VerificationConnection[] = [];
  for (const connection of navigation.connections) {
    if (connection.portalId && !portalsById.has(connection.portalId)) {
      return resultWithScope(
        invalidGeometry(
          `Physical connection ${connection.id} has no validated portal.`,
        ),
        scope,
        provenance,
      );
    }
    const portal = connection.portalId
      ? portalsById.get(connection.portalId)
      : undefined;
    connections.push({
      id: connection.id,
      fromRegionId: connection.fromRegionId,
      toRegionId: connection.toRegionId,
      ...(portal
        ? {
            portal: {
              id: portal.id,
              kind: portal.kind,
              type:
                progression === null && portal.type === "subgoal-dependent"
                  ? "ordinary"
                  : portal.type,
              position: { x: portal.position.x, y: portal.position.y },
              widthMeters: portal.widthMeters,
              connectedRegionIds: [
                portal.connectedRegionIds[0],
                portal.connectedRegionIds[1],
              ],
              dependencies:
                progression === null ? [] : [...portal.dependencies],
            },
          }
        : {}),
    });
  }
  const graph: VerificationGraph = {
    minimumPassageWidthMeters: navigation.minimumPassageWidthMeters,
    progressionMode: progressionInput.progressionMode,
    ...(progressionInput.orderedRequiredObjectiveIds
      ? {
          orderedRequiredObjectiveIds:
            progressionInput.orderedRequiredObjectiveIds,
        }
      : {}),
    regions: navigation.regions,
    connections,
    objectives: progressionInput.objectives,
    entranceRegionId: navigation.entranceRegionId,
    exitRegionId: navigation.exitRegionId,
    exitDependencies: progressionInput.exitDependencies,
    secretAvailabilityPolicy,
  };
  return resultWithScope(
    verifyValidatedGraph(graph, options, objectiveGoal),
    scope,
    provenance,
  );
}

function verifyValidatedGraph(
  graph: VerificationGraph,
  options: VerificationOptions = {},
  objectiveGoal: ReadonlySet<string> | null = null,
): SolvabilityOutcome {
  const invalidReason = validateGraph(graph);
  if (invalidReason) return invalidGeometry(invalidReason);

  const maximumStates =
    options.maximumStates ?? DEFAULT_MAX_VERIFICATION_STATES;
  if (!Number.isSafeInteger(maximumStates) || maximumStates < 1) {
    throw new RangeError(
      "Maximum verification state count must be a positive integer.",
    );
  }

  const controller = new ProgressionController(
    graph.progressionMode,
    graph.objectives,
    graph.orderedRequiredObjectiveIds,
  );
  const objectivesById = new Map(
    graph.objectives.map((objective) => [objective.id, objective]),
  );
  const actionAvailability =
    options.availableObjectiveActionIds === undefined
      ? null
      : new Set(options.availableObjectiveActionIds);
  const unavailablePortalIds = new Set(options.unavailablePortalIds ?? []);
  const adjacency = new Map<string, VerificationConnection[]>();
  for (const regionId of graph.regions) adjacency.set(regionId, []);
  for (const connection of graph.connections) {
    adjacency.get(connection.fromRegionId)?.push(connection);
    adjacency.get(connection.toRegionId)?.push(connection);
  }

  const initialState = controller.createInitialState();
  const initialKey = `${graph.entranceRegionId}|${completionKey(graph.objectives, initialState)}`;
  const initialNode: SearchNode = {
    key: initialKey,
    regionId: graph.entranceRegionId!,
    state: initialState,
    previousKey: null,
    step: null,
  };
  const nodes = new Map([[initialKey, initialNode]]);
  const queue = [initialNode];
  let queueIndex = 0;
  let exploredStates = 0;

  while (queueIndex < queue.length) {
    if (options.isCancelled?.()) {
      return {
        status: "verification-incomplete",
        reason: "cancelled",
        exploredStates,
      };
    }
    const node = queue[queueIndex];
    queueIndex += 1;
    exploredStates += 1;
    const completedObjectiveIds = Object.keys(
      node.state.completionFlags,
    ).filter((id) => node.state.completionFlags[id]);
    const completionReached = objectiveGoal
      ? [...objectiveGoal].every((id) => node.state.completionFlags[id])
      : node.regionId === graph.exitRegionId &&
        controller.requiredObjectivesComplete(node.state) &&
        graph.exitDependencies.every((id) => node.state.completionFlags[id]);
    if (completionReached) {
      return {
        status: "solvable",
        regionPath: regionPath(nodes, node.key),
        completedObjectiveIds,
        routeSteps: routeSteps(nodes, node.key),
        exploredStates,
      };
    }

    for (const connection of adjacency.get(node.regionId) ?? []) {
      const neighborRegionId =
        connection.fromRegionId === node.regionId
          ? connection.toRegionId
          : connection.fromRegionId;
      const completedSet = new Set(completedObjectiveIds);
      if (
        connection.portal &&
        (unavailablePortalIds.has(connection.portal.id) ||
          !evaluateDoorAccess(
            connection.portal,
            completedSet,
            graph.minimumPassageWidthMeters,
            graph.secretAvailabilityPolicy,
          ).traversable)
      ) {
        continue;
      }
      const key = `${neighborRegionId}|${completionKey(graph.objectives, node.state)}`;
      if (nodes.has(key)) continue;
      if (nodes.size >= maximumStates) {
        return {
          status: "verification-incomplete",
          reason: "resource-limit",
          exploredStates,
        };
      }
      const nextNode: SearchNode = {
        key,
        regionId: neighborRegionId,
        state: node.state,
        previousKey: node.key,
        step: {
          kind: "movement",
          connectionId: connection.id,
          fromRegionId: node.regionId,
          toRegionId: neighborRegionId,
        },
      };
      nodes.set(key, nextNode);
      queue.push(nextNode);
    }

    for (const objectiveId of controller.availableObjectiveIds(node.state)) {
      if (actionAvailability && !actionAvailability.has(objectiveId)) continue;
      const objective = objectivesById.get(objectiveId);
      if (objective?.regionId !== node.regionId) continue;
      const nextState = controller.completeObjective(node.state, objectiveId);
      const key = `${node.regionId}|${completionKey(graph.objectives, nextState)}`;
      if (nodes.has(key)) continue;
      if (nodes.size >= maximumStates) {
        return {
          status: "verification-incomplete",
          reason: "resource-limit",
          exploredStates,
        };
      }
      const nextNode: SearchNode = {
        key,
        regionId: node.regionId,
        state: nextState,
        previousKey: node.key,
        step: {
          kind: "objective-action",
          objectiveId,
          regionId: node.regionId,
        },
      };
      nodes.set(key, nextNode);
      queue.push(nextNode);
    }
  }

  return { status: "unsolvable", exploredStates };
}
