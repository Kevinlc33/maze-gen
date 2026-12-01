import { stableFingerprint } from "../config/seed";
import { cloneGeometry, cloneWall } from "../geometry/clone";
import type { DoorPortal, MazeGeometry, Wall } from "../geometry/models";
import {
  analyzeDifficultyMetrics,
  type DifficultyMetricValues,
} from "../optimization/difficultyMetrics";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import {
  validatePhysicalCandidate,
  type PhysicalCandidateValidation,
  type ValidatedNavigationArtifact,
} from "../navigation/physicalNavigation";
import type { IntendedTopology, TopologyEdge } from "../topology/generator";
import {
  hasMatchingFullProgressionProvenance,
  unverifiedSolvabilityResult,
  verifySolvability,
  type ProgressionVerificationConfig,
  type SolvabilityResult,
} from "./finiteStateVerifier";
import {
  analyzeProgressionRoutes,
  type RouteAnalysisResult,
} from "./progressionRouteAnalysis";

export type PhysicalModification =
  | {
      kind: "wall";
      action: "add";
      wall: Wall;
      affectedConnectionId: string;
      modifiedTopology: IntendedTopology;
    }
  | {
      kind: "wall";
      action: "remove";
      wallId: string;
      affectedConnectionId: string;
      modifiedTopology: IntendedTopology;
    }
  | {
      kind: "door";
      action: "add";
      portalId: string;
      connectionId: string;
      type: "permanently-inaccessible" | "subgoal-dependent";
      dependencies: readonly string[];
    }
  | {
      kind: "door";
      action: "modify";
      portalId: string;
      type: "permanently-inaccessible" | "subgoal-dependent";
      dependencies: readonly string[];
    };

export interface PhysicalModificationImpactRequest {
  geometry: MazeGeometry;
  topology: IntendedTopology;
  progression: ProgressionVerificationConfig;
  minimumPassageWidthMeters: number;
  modification: PhysicalModification;
}

export interface PhysicalModificationImpactOptions {
  maximumDecompositionCells?: number;
  maximumVerificationStates?: number;
  maximumRouteAnalysisStates?: number;
  maximumEvidenceStates?: number;
  maximumMetricSearchStates?: number;
  isCancelled?: () => boolean;
}

export type MetricUnavailabilityReason =
  | "physical-validation-invalid"
  | "physical-validation-incomplete"
  | "verification-not-solvable"
  | "verification-invalid"
  | "verification-incomplete"
  | "missing-full-progression-provenance"
  | "difficulty-evidence-invalid"
  | "difficulty-evidence-incomplete"
  | "difficulty-analysis-unreachable"
  | "difficulty-analysis-invalid"
  | "difficulty-analysis-incomplete";

export type MetricImpactSnapshot =
  | {
      status: "available";
      raw: DifficultyMetricValues;
      normalized: DifficultyMetricValues;
    }
  | {
      status: "unavailable";
      reason: MetricUnavailabilityReason;
    };

export type MetricImpactDelta =
  | {
      status: "available";
      raw: DifficultyMetricValues;
      normalized: DifficultyMetricValues;
    }
  | {
      status: "unavailable";
      reason: "baseline-metrics-unavailable" | "modified-metrics-unavailable";
    };

export interface ModificationStateImpact {
  physicalValidation: PhysicalCandidateValidation;
  verification: SolvabilityResult | null;
  verificationUnavailableReason: string | null;
  routeTiming: RouteAnalysisResult | null;
  routeTimingUnavailableReason: string | null;
  metrics: MetricImpactSnapshot;
}

export type PhysicalModificationImpactResult =
  | { status: "invalid"; reason: string }
  | {
      status: "complete";
      baseline: ModificationStateImpact;
      modified: ModificationStateImpact;
      metricDeltas: MetricImpactDelta;
      modifiedGeometry: MazeGeometry;
      candidateOverlay: {
        role: "informational";
        geometry: MazeGeometry;
      };
    };

function canonicalEdge(from: string, to: string): string {
  return from < to ? `${from}\u0000${to}` : `${to}\u0000${from}`;
}

function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function topologyGridSignature(topology: IntendedTopology): string {
  return JSON.stringify([
    topology.mode,
    topology.seed,
    [...topology.nodes]
      .map((node) => [node.id, node.row, node.column, node.kind, node.region])
      .sort((left, right) => compareOrdinal(String(left[0]), String(right[0]))),
  ]);
}

function topologyEdgeMap(
  topology: IntendedTopology,
): Map<string, TopologyEdge> {
  return new Map(
    topology.edges.map((edge) => [canonicalEdge(edge.from, edge.to), edge]),
  );
}

function singleTopologyEdgeDifference(
  before: IntendedTopology,
  after: IntendedTopology,
): { added: TopologyEdge[]; removed: TopologyEdge[] } | null {
  if (topologyGridSignature(before) !== topologyGridSignature(after))
    return null;
  const beforeEdges = topologyEdgeMap(before);
  const afterEdges = topologyEdgeMap(after);
  const added = [...afterEdges.entries()]
    .filter(([key, edge]) => {
      const previous = beforeEdges.get(key);
      return !previous || JSON.stringify(previous) !== JSON.stringify(edge);
    })
    .map(([, edge]) => edge);
  const removed = [...beforeEdges.entries()]
    .filter(([key, edge]) => {
      const next = afterEdges.get(key);
      return !next || JSON.stringify(next) !== JSON.stringify(edge);
    })
    .map(([, edge]) => edge);
  return added.length + removed.length === 1 ? { added, removed } : null;
}

function deriveVariantId(
  sourceId: string,
  modification: PhysicalModification,
): string {
  const canonicalModification =
    modification.kind === "wall"
      ? modification.action === "add"
        ? [
            modification.kind,
            modification.action,
            canonicalWall(modification.wall),
            modification.affectedConnectionId,
          ]
        : [
            modification.kind,
            modification.action,
            modification.wallId,
            modification.affectedConnectionId,
          ]
      : modification.action === "add"
        ? [
            modification.kind,
            modification.action,
            modification.portalId,
            modification.connectionId,
            modification.type,
            [...modification.dependencies].sort(),
          ]
        : [
            modification.kind,
            modification.action,
            modification.portalId,
            modification.type,
            [...modification.dependencies].sort(),
          ];
  return `${sourceId}:impact:${stableFingerprint(JSON.stringify(canonicalModification))}`;
}

function canonicalWall(wall: Wall): readonly unknown[] {
  return wall.kind === "straight"
    ? [
        wall.id,
        wall.kind,
        wall.start.x,
        wall.start.y,
        wall.end.x,
        wall.end.y,
        wall.thicknessMeters,
      ]
    : [
        wall.id,
        wall.kind,
        wall.center.x,
        wall.center.y,
        wall.radiusMeters,
        wall.startAngleRadians,
        wall.endAngleRadians,
        wall.thicknessMeters,
      ];
}

function validateDependencies(
  dependencies: readonly string[],
  progression: ProgressionVerificationConfig,
): boolean {
  const objectiveIds = new Set(progression.objectives.map(({ id }) => id));
  const seen = new Set<string>();
  for (const dependency of dependencies) {
    if (!objectiveIds.has(dependency) || seen.has(dependency)) return false;
    seen.add(dependency);
  }
  return true;
}

function isMonotonePortalVariant(
  current: DoorPortal,
  nextType: "permanently-inaccessible" | "subgoal-dependent",
  nextDependencies: readonly string[],
): boolean {
  if (
    current.type === "permanently-inaccessible" ||
    (nextType === "subgoal-dependent" && nextDependencies.length === 0)
  )
    return false;
  if (nextType === "permanently-inaccessible") return true;
  const currentDependencies =
    current.type === "subgoal-dependent" ? current.dependencies : [];
  return currentDependencies.every((dependency) =>
    nextDependencies.includes(dependency),
  );
}

function applyModification(
  request: PhysicalModificationImpactRequest,
  baselineNavigation: ValidatedNavigationArtifact | null,
):
  | {
      geometry: MazeGeometry;
      topology: IntendedTopology;
      affectedConnectionId: string;
    }
  | { error: string } {
  const modifiedGeometry = cloneGeometry(request.geometry);
  const { modification } = request;

  if (modification.kind === "wall") {
    const difference = singleTopologyEdgeDifference(
      request.topology,
      modification.modifiedTopology,
    );
    if (!difference) {
      return {
        error: "Wall modification must change exactly one topology passage.",
      };
    }
    const expectedAdded = modification.action === "remove";
    if ((difference.added.length === 1) !== expectedAdded) {
      return {
        error:
          "Wall action must match the direction of its topology passage change.",
      };
    }
    if (!modification.affectedConnectionId.trim()) {
      return {
        error:
          "A wall modification requires an affected physical connection ID.",
      };
    }
    if (modification.action === "add") {
      if (
        !modification.wall.id.trim() ||
        modifiedGeometry.walls.some(({ id }) => id === modification.wall.id)
      )
        return { error: "The added wall must have a unique, non-empty ID." };
      modifiedGeometry.walls.push(cloneWall(modification.wall));
    } else {
      const matches = modifiedGeometry.walls.filter(
        ({ id }) => id === modification.wallId,
      );
      if (!modification.wallId.trim() || matches.length !== 1) {
        return {
          error: "Wall removal requires exactly one matching physical wall.",
        };
      }
      modifiedGeometry.walls = modifiedGeometry.walls.filter(
        ({ id }) => id !== modification.wallId,
      );
    }
    if (
      baselineNavigation &&
      !baselineNavigation.connections.some(
        ({ id }) => id === modification.affectedConnectionId,
      ) &&
      modification.action === "add"
    ) {
      return {
        error:
          "The affected connection is not an open validated baseline passage.",
      };
    }
    return {
      geometry: modifiedGeometry,
      topology: modification.modifiedTopology,
      affectedConnectionId: modification.affectedConnectionId,
    };
  }

  if (!validateDependencies(modification.dependencies, request.progression)) {
    return {
      error: "Door dependencies must reference configured objective IDs.",
    };
  }
  if (
    modification.type === "permanently-inaccessible" &&
    modification.dependencies.length > 0
  ) {
    return {
      error:
        "Permanently inaccessible doors cannot declare objective dependencies.",
    };
  }
  if (!baselineNavigation) {
    return {
      error:
        "Door modifications require a validated physical baseline passage.",
    };
  }

  if (modification.action === "add") {
    const connection = baselineNavigation.connections.find(
      ({ id }) => id === modification.connectionId,
    );
    if (
      !modification.portalId.trim() ||
      modifiedGeometry.portals.some(({ id }) => id === modification.portalId) ||
      !connection ||
      connection.portalId
    ) {
      return {
        error:
          "A new door must use a unique ID and an open validated physical passage.",
      };
    }
    if (
      modification.type === "subgoal-dependent" &&
      modification.dependencies.length === 0
    ) {
      return {
        error:
          "A restricted door requires at least one configured objective dependency.",
      };
    }
    modifiedGeometry.portals.push({
      id: modification.portalId,
      kind: "portal",
      type: modification.type,
      position: { ...connection.witness.position },
      widthMeters: request.minimumPassageWidthMeters,
      connectedRegionIds: [connection.fromRegionId, connection.toRegionId],
      dependencies: [...modification.dependencies],
    });
    return {
      geometry: modifiedGeometry,
      topology: request.topology,
      affectedConnectionId: connection.id,
    };
  }

  const matches = modifiedGeometry.portals.filter(
    ({ id }) => id === modification.portalId,
  );
  if (matches.length !== 1) {
    return {
      error:
        "Portal modification requires exactly one matching physical portal.",
    };
  }
  const portal = matches[0];
  const portalConnection = baselineNavigation.connections.find(
    ({ portalId }) => portalId === portal.id,
  );
  if (!portalConnection) {
    return {
      error:
        "Existing portal is not attached to an authoritative physical passage.",
    };
  }
  if (
    !isMonotonePortalVariant(
      portal,
      modification.type,
      modification.dependencies,
    )
  ) {
    return {
      error: "Portal modification would make progression non-monotone.",
    };
  }
  portal.type = modification.type;
  portal.dependencies = [...modification.dependencies];
  return {
    geometry: modifiedGeometry,
    topology: request.topology,
    affectedConnectionId: portalConnection.id,
  };
}

function unavailableMetrics(
  reason: MetricUnavailabilityReason,
): MetricImpactSnapshot {
  return { status: "unavailable", reason };
}

function analyzeState(
  geometry: MazeGeometry,
  topology: IntendedTopology,
  request: PhysicalModificationImpactRequest,
  connectionId: string,
  options: PhysicalModificationImpactOptions,
  prevalidated?: PhysicalCandidateValidation,
): ModificationStateImpact {
  const physicalValidation =
    prevalidated ??
    validatePhysicalCandidate(
      topology,
      geometry,
      request.minimumPassageWidthMeters,
      options.maximumDecompositionCells,
    );
  const navigation = physicalValidation.validatedNavigation;
  if (!navigation) {
    const incomplete = physicalValidation.status === "incomplete";
    const reason = incomplete
      ? "physical-validation-incomplete"
      : "physical-validation-invalid";
    return {
      physicalValidation,
      verification: incomplete
        ? null
        : unverifiedSolvabilityResult("Physical geometry did not validate."),
      verificationUnavailableReason: incomplete ? reason : null,
      routeTiming: null,
      routeTimingUnavailableReason: reason,
      metrics: unavailableMetrics(reason),
    };
  }

  const verification = verifySolvability(navigation, request.progression, {
    maximumStates: options.maximumVerificationStates,
    isCancelled: options.isCancelled,
  });
  const routeTiming = analyzeProgressionRoutes(
    navigation,
    request.progression,
    { kind: "physical-passage", connectionId },
    {
      maximumAnalysisStates: options.maximumRouteAnalysisStates,
      isCancelled: options.isCancelled,
    },
  );

  let metrics: MetricImpactSnapshot;
  if (verification.status === "verification-incomplete") {
    metrics = unavailableMetrics("verification-incomplete");
  } else if (verification.status === "unsolvable") {
    metrics = unavailableMetrics("verification-not-solvable");
  } else if (verification.status !== "solvable") {
    metrics = unavailableMetrics("verification-invalid");
  } else if (
    !hasMatchingFullProgressionProvenance(
      navigation,
      request.progression,
      verification,
    )
  ) {
    metrics = unavailableMetrics("missing-full-progression-provenance");
  } else {
    const evidence = buildValidatedDifficultyEvidence(
      navigation,
      request.progression,
      verification,
      {
        maximumStates: options.maximumEvidenceStates,
        isCancelled: options.isCancelled,
      },
    );
    if (evidence.status === "incomplete") {
      metrics = unavailableMetrics("difficulty-evidence-incomplete");
    } else if (evidence.status === "invalid") {
      metrics = unavailableMetrics("difficulty-evidence-invalid");
    } else {
      const analysis = analyzeDifficultyMetrics(evidence.evidence, {
        maximumSearchStates: options.maximumMetricSearchStates,
        isCancelled: options.isCancelled,
      });
      if (analysis.status === "complete") {
        metrics = {
          status: "available",
          raw: analysis.raw,
          normalized: analysis.normalized,
        };
      } else if (analysis.status === "unreachable") {
        metrics = unavailableMetrics("difficulty-analysis-unreachable");
      } else if (analysis.status === "invalid") {
        metrics = unavailableMetrics("difficulty-analysis-invalid");
      } else {
        metrics = unavailableMetrics("difficulty-analysis-incomplete");
      }
    }
  }
  return {
    physicalValidation,
    verification,
    verificationUnavailableReason: null,
    routeTiming,
    routeTimingUnavailableReason: null,
    metrics,
  };
}

function calculateMetricDeltas(
  baseline: MetricImpactSnapshot,
  modified: MetricImpactSnapshot,
): MetricImpactDelta {
  if (baseline.status !== "available") {
    return { status: "unavailable", reason: "baseline-metrics-unavailable" };
  }
  if (modified.status !== "available") {
    return { status: "unavailable", reason: "modified-metrics-unavailable" };
  }
  const subtract = (
    left: DifficultyMetricValues,
    right: DifficultyMetricValues,
  ) => ({
    distanceMeters: right.distanceMeters - left.distanceMeters,
    decisionComplexityBits:
      right.decisionComplexityBits - left.decisionComplexityBits,
    requiredBacktrackingMeters:
      right.requiredBacktrackingMeters - left.requiredBacktrackingMeters,
    misleadingBranches: right.misleadingBranches - left.misleadingBranches,
    progressionComplexity:
      right.progressionComplexity - left.progressionComplexity,
  });
  return {
    status: "available",
    raw: subtract(baseline.raw, modified.raw),
    normalized: subtract(baseline.normalized, modified.normalized),
  };
}

export function analyzePhysicalModificationImpact(
  request: PhysicalModificationImpactRequest,
  options: PhysicalModificationImpactOptions = {},
): PhysicalModificationImpactResult {
  if (
    !request.geometry.levelId.trim() ||
    !Number.isFinite(request.minimumPassageWidthMeters) ||
    request.minimumPassageWidthMeters <= 0
  )
    return {
      status: "invalid",
      reason: "A stable baseline ID and positive passage width are required.",
    };

  const baselineGeometry = cloneGeometry(request.geometry);
  const baselineValidation = validatePhysicalCandidate(
    request.topology,
    baselineGeometry,
    request.minimumPassageWidthMeters,
    options.maximumDecompositionCells,
  );
  const baselineNavigation = baselineValidation.validatedNavigation;
  const derived = applyModification(request, baselineNavigation);
  if ("error" in derived) return { status: "invalid", reason: derived.error };

  const modifiedGeometry = derived.geometry;
  modifiedGeometry.levelId = deriveVariantId(
    request.geometry.levelId,
    request.modification,
  );
  const modifiedTopology = derived.topology;
  const connectionId = derived.affectedConnectionId;

  const baseline = analyzeState(
    baselineGeometry,
    request.topology,
    request,
    connectionId,
    options,
    baselineValidation,
  );
  const modified = analyzeState(
    modifiedGeometry,
    modifiedTopology,
    request,
    connectionId,
    options,
  );

  if (
    baseline.physicalValidation.validatedNavigation &&
    modified.physicalValidation.validatedNavigation
  ) {
    const baselineArtifact = baseline.physicalValidation.validatedNavigation;
    const modifiedArtifact = modified.physicalValidation.validatedNavigation;
    if (request.modification.kind === "wall") {
      const targetPresent = baselineArtifact.connections.some(
        ({ id }) => id === connectionId,
      );
      const modifiedTargetPresent = modifiedArtifact.connections.some(
        ({ id }) => id === connectionId,
      );
      const expectedPresent =
        request.modification.action === "add"
          ? targetPresent && !modifiedTargetPresent
          : !targetPresent && modifiedTargetPresent;
      if (!expectedPresent) {
        return {
          status: "invalid",
          reason:
            "Wall modification did not change its affected physical passage.",
        };
      }
    } else {
      const modifiedConnection = modifiedArtifact.connections.find(
        ({ id }) => id === connectionId,
      );
      const expectedPortalId = request.modification.portalId;
      if (
        !modifiedConnection ||
        modifiedConnection.portalId !== expectedPortalId
      ) {
        return {
          status: "invalid",
          reason:
            "Door modification must preserve all non-target physical passages.",
        };
      }
    }
  }

  const deltas = calculateMetricDeltas(baseline.metrics, modified.metrics);
  const overlayGeometry = cloneGeometry(modifiedGeometry);
  return {
    status: "complete",
    baseline,
    modified,
    metricDeltas: deltas,
    modifiedGeometry,
    candidateOverlay: {
      role: "informational",
      geometry: overlayGeometry,
    },
  };
}
