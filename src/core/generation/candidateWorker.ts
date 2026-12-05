import type { ConfigurationSnapshot } from "../config/configurationStore";
import { effectiveMaximumOrdinaryCorridorWidthMeters } from "../config/validation";
import type {
  CandidateAnchorMapping,
  ProgressionConfigurationV1,
} from "../domain/types";
import { deriveCandidateId, deriveCandidateSeed } from "../config/seed";
import type {
  ChamberAssignment,
  OrthogonalPortalAssignment,
} from "../geometry/orthogonalConstruction";
import {
  constructAllocatedGeometry,
  findAllocatedPortalInterface,
} from "../geometry/allocatedConstruction";
import {
  allocatePhysicalGrid,
  type PhysicalAllocation,
} from "../geometry/physicalAllocation";
import type { MazeGeometry } from "../geometry/models";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";
import type { WorkerProgress } from "../workers/jobScheduler";
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import {
  enumerateTypedPortalPlacementAlternatives,
  planCandidateAnchorMappings,
  type TypedPortalPlacementAlternative,
  type AnchorPlanningFailureReason,
} from "./progressionAnchors";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import {
  assessCounterfactualPortalBenefit,
  compareTypedPortalSavings,
  type TypedPortalAssessment,
} from "./typedPortalSemantics";
import type { ProgressionVerificationConfig } from "../verification/finiteStateVerifier";

export interface CandidateBuildPayload {
  configuration: ConfigurationSnapshot;
  candidateIndex: number;
  rows: number;
  columns: number;
  totalCandidates: number;
  allocation?: PhysicalAllocation;
}

export interface CandidateBuildResult {
  candidateIndex: number;
  seed: string;
  algorithmVersion: string;
  topology: IntendedTopology;
  geometry: MazeGeometry | null;
  allocation?: PhysicalAllocation | null;
  issues: readonly string[];
  anchorMappings: readonly CandidateAnchorMapping[];
  anchorResolutionFailure: {
    anchorId: string | null;
    reason: AnchorPlanningFailureReason | "invalid-progression-input";
  } | null;
  portalPlacementFailure?: "resource-limit" | "no-eligible-placement";
  portalPlacementDiagnostics?: readonly PortalPlacementDiagnostic[];
}

export interface PortalPlacementDiagnostic {
  portalId: string;
  alternativesEnumerated: number;
  trials: number;
  rejections: {
    invalidGeometry: number;
    physicalNavigation: number;
    semantic: number;
    resourceLimit: number;
  };
  outcome:
    "selected" | "no-alternatives" | "search-exhausted" | "resource-limit";
}

export type CandidateProgressReporter = (progress: WorkerProgress) => void;

const MAX_PORTAL_PLACEMENT_ALTERNATIVES = 8;

interface PortalPlacementTrial {
  mappings: readonly CandidateAnchorMapping[];
  assignments: readonly OrthogonalPortalAssignment[];
  assessment: TypedPortalAssessment;
  geometry: MazeGeometry;
}

function passagePair(from: string, to: string): string {
  return [from, to].sort().join("|");
}

function progressionForPlacement(
  configuration: ProgressionConfigurationV1,
  mappings: readonly CandidateAnchorMapping[],
): ProgressionVerificationConfig | null {
  const objectiveMappingByAnchor = new Map(
    mappings.flatMap((mapping) =>
      mapping.kind === "objective-location"
        ? [[mapping.anchorId, mapping.regionId] as const]
        : [],
    ),
  );
  const objectives = configuration.objectives.map((objective) => {
    const regionId = objectiveMappingByAnchor.get(objective.anchorId);
    return regionId
      ? {
          id: objective.id,
          regionId,
          required: objective.required,
          dependencies: [...objective.dependencies],
        }
      : null;
  });
  if (objectives.some((objective) => objective === null)) return null;
  return {
    progressionMode: configuration.mode,
    ...(configuration.orderedRequiredObjectiveIds
      ? {
          orderedRequiredObjectiveIds: [
            ...configuration.orderedRequiredObjectiveIds,
          ],
        }
      : {}),
    objectives: objectives.filter(
      (objective): objective is NonNullable<typeof objective> =>
        objective !== null,
    ),
    exitDependencies: [...configuration.exitDependencies],
  };
}

function replacePortalPlacement(
  mappings: readonly CandidateAnchorMapping[],
  assignments: readonly OrthogonalPortalAssignment[],
  alternative: TypedPortalPlacementAlternative,
): {
  mappings: CandidateAnchorMapping[];
  assignments: OrthogonalPortalAssignment[];
} {
  const isDifferentPortal = (mapping: CandidateAnchorMapping): boolean => {
    if (!("portalId" in mapping)) return true;
    const mappedPortalId: string = mapping.portalId;
    const replacedPortalId = alternative.assignment.id;
    return mappedPortalId !== replacedPortalId;
  };
  return {
    mappings: [...mappings.filter(isDifferentPortal), alternative.mapping],
    assignments: [
      ...assignments.filter(
        (assignment) => assignment.id !== alternative.assignment.id,
      ),
      alternative.assignment,
    ],
  };
}

function mappingTieBreakKey(mapping: CandidateAnchorMapping): string {
  return mapping.kind === "portal-location"
    ? `${mapping.passageId}|${mapping.fromRegionId}|${mapping.toRegionId}`
    : mapping.regionId;
}

function betterPortalPlacement(
  candidate: PortalPlacementTrial,
  current: PortalPlacementTrial | null,
  candidateMapping: CandidateAnchorMapping,
  currentMapping: CandidateAnchorMapping | null,
): boolean {
  if (!current || !currentMapping) return true;
  const savingsOrder = compareTypedPortalSavings(
    candidate.assessment,
    current.assessment,
  );
  return (
    savingsOrder < 0 ||
    (savingsOrder === 0 &&
      mappingTieBreakKey(candidateMapping) < mappingTieBreakKey(currentMapping))
  );
}

function excludedPortalPairs(
  topology: IntendedTopology,
  assignments: readonly OrthogonalPortalAssignment[],
  excludedPortalId: string,
): ReadonlySet<string> {
  return new Set(
    assignments.flatMap((assignment) => {
      if (assignment.id === excludedPortalId) return [];
      if (assignment.fromRegionId && assignment.toRegionId) {
        return [passagePair(assignment.fromRegionId, assignment.toRegionId)];
      }
      const edge = topology.edges.find(
        (candidate) => candidate.id === assignment.topologyEdgeId,
      );
      return edge ? [passagePair(edge.from, edge.to)] : [];
    }),
  );
}

function chooseTypedPortalPlacements(
  configuration: ConfigurationSnapshot,
  candidateIndex: number,
  seed: string,
  topology: IntendedTopology,
  allocation: PhysicalAllocation,
  initialMappings: readonly CandidateAnchorMapping[],
  initialAssignments: readonly OrthogonalPortalAssignment[],
):
  | {
      status: "resolved";
      mappings: CandidateAnchorMapping[];
      assignments: OrthogonalPortalAssignment[];
      diagnostics: PortalPlacementDiagnostic[];
    }
  | {
      status: "incomplete";
      diagnostics: PortalPlacementDiagnostic[];
    }
  | {
      status: "unresolved";
      portalId: string;
      reason: string;
      diagnostics: PortalPlacementDiagnostic[];
    } {
  if (configuration.progressionInput.status !== "configured") {
    return {
      status: "resolved",
      mappings: [...initialMappings],
      assignments: [...initialAssignments],
      diagnostics: [],
    };
  }
  const progressionConfiguration = configuration.progressionInput.configuration;
  let mappings = [...initialMappings];
  let assignments = [...initialAssignments];
  const diagnostics: PortalPlacementDiagnostic[] = [];
  const isPlaceableShortcut = (fromRegionId: string, toRegionId: string) =>
    findAllocatedPortalInterface(allocation, fromRegionId, toRegionId) !== null;
  const typedPortals = [...progressionConfiguration.portals]
    .filter((candidate) => candidate.type !== "ordinary")
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
  // Planner pairs are topology-adjacent; a pair without a placeable physical
  // interface is replaced provisionally so it cannot poison other trials.
  for (const portal of typedPortals) {
    const planned = assignments.find(
      (assignment) => assignment.id === portal.id,
    );
    if (
      !planned?.fromRegionId ||
      !planned.toRegionId ||
      isPlaceableShortcut(planned.fromRegionId, planned.toRegionId)
    )
      continue;
    const [provisional] = enumerateTypedPortalPlacementAlternatives(
      progressionConfiguration,
      topology,
      portal.id,
      seed,
      excludedPortalPairs(topology, assignments, portal.id),
      MAX_PORTAL_PLACEMENT_ALTERNATIVES,
      isPlaceableShortcut,
    );
    if (!provisional) continue;
    const replaced = replacePortalPlacement(mappings, assignments, provisional);
    mappings = replaced.mappings;
    assignments = replaced.assignments;
  }
  for (const portal of typedPortals) {
    const alternatives = enumerateTypedPortalPlacementAlternatives(
      progressionConfiguration,
      topology,
      portal.id,
      seed,
      excludedPortalPairs(topology, assignments, portal.id),
      MAX_PORTAL_PLACEMENT_ALTERNATIVES,
      isPlaceableShortcut,
    );
    const diagnostic: PortalPlacementDiagnostic = {
      portalId: portal.id,
      alternativesEnumerated: alternatives.length,
      trials: 0,
      rejections: {
        invalidGeometry: 0,
        physicalNavigation: 0,
        semantic: 0,
        resourceLimit: 0,
      },
      outcome: "search-exhausted",
    };
    diagnostics.push(diagnostic);
    if (alternatives.length === 0) {
      diagnostic.outcome = "no-alternatives";
      return {
        status: "unresolved",
        portalId: portal.id,
        reason: "no distinct physical placement alternatives remain",
        diagnostics,
      };
    }
    let best: PortalPlacementTrial | null = null;
    let bestMapping: CandidateAnchorMapping | null = null;
    const rejectionReasons: string[] = [];
    for (const alternative of alternatives) {
      diagnostic.trials += 1;
      const replaced = replacePortalPlacement(
        mappings,
        assignments,
        alternative,
      );
      const construction = constructAllocatedGeometry(
        topology,
        configuration.config,
        allocation,
        replaced.assignments,
      );
      if (!construction.geometry) {
        diagnostic.rejections.invalidGeometry += 1;
        rejectionReasons.push(
          `${alternative.mapping.fromRegionId}|${alternative.mapping.toRegionId}: ${construction.issues[0]?.message ?? "physical construction failed"}`,
        );
        continue;
      }
      const candidateId = deriveCandidateId(
        configuration,
        candidateIndex,
        CANDIDATE_GENERATOR_ALGORITHM_VERSION,
        replaced.mappings,
        construction.geometry.solidRegions,
        construction.geometry.endpointPlacement,
      );
      const geometry = {
        ...construction.geometry,
        levelId: candidateId,
      };
      const physical = validatePhysicalCandidate(
        topology,
        geometry,
        configuration.config.minimumPassageWidthMeters,
      );
      if (physical.status === "incomplete") {
        diagnostic.rejections.resourceLimit += 1;
        diagnostic.outcome = "resource-limit";
        return { status: "incomplete", diagnostics };
      }
      if (!physical.validatedNavigation) {
        diagnostic.rejections.physicalNavigation += 1;
        rejectionReasons.push(
          physical.connectivityMismatches[0]?.message ??
            physical.navigation.issues[0]?.message ??
            "independent physical navigation validation failed",
        );
        continue;
      }
      const progression = progressionForPlacement(
        progressionConfiguration,
        replaced.mappings,
      );
      const assessment = assessCounterfactualPortalBenefit(
        physical.validatedNavigation,
        { id: portal.id },
        progression,
      );
      if (assessment.status === "incomplete") {
        diagnostic.rejections.resourceLimit += 1;
        diagnostic.outcome = "resource-limit";
        return { status: "incomplete", diagnostics };
      }
      if (assessment.status !== "eligible") {
        diagnostic.rejections.semantic += 1;
        rejectionReasons.push(
          `${alternative.mapping.fromRegionId}|${alternative.mapping.toRegionId}: ${assessment.reason}`,
        );
        continue;
      }
      const trial: PortalPlacementTrial = {
        ...replaced,
        assessment,
        geometry,
      };
      if (
        betterPortalPlacement(trial, best, alternative.mapping, bestMapping)
      ) {
        best = trial;
        bestMapping = alternative.mapping;
      }
    }
    if (!best) {
      return {
        status: "unresolved",
        portalId: portal.id,
        reason: [...new Set(rejectionReasons)].join("; "),
        diagnostics,
      };
    }
    diagnostic.outcome = "selected";
    mappings = [...best.mappings];
    assignments = [...best.assignments];
  }
  return { status: "resolved", mappings, assignments, diagnostics };
}

export { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";

export function assignChambersToTopology(
  configuration: ConfigurationSnapshot,
  topology: IntendedTopology,
): ChamberAssignment[] | null {
  const enabled = configuration.chambers.filter((chamber) => chamber.enabled);
  if (enabled.length > topology.nodes.length) return null;
  const assignments: ChamberAssignment[] = [];
  const usedNodes = new Set<string>();
  const rows =
    topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) +
    1;
  const columns =
    topology.nodes.reduce(
      (maximum, node) => Math.max(maximum, node.column),
      -1,
    ) + 1;
  const candidates = topology.nodes
    .filter(
      (node) =>
        node.row > 0 &&
        node.row < rows - 1 &&
        node.column > 0 &&
        node.column < columns - 1 &&
        (node.footprintCells ?? [{ row: node.row, column: node.column }]).every(
          (cell) =>
            cell.row > 0 &&
            cell.row < rows - 1 &&
            cell.column > 0 &&
            cell.column < columns - 1,
        ),
    )
    .sort(
      (left, right) =>
        left.row - right.row ||
        left.column - right.column ||
        left.id.localeCompare(right.id),
    );
  const increment = configuration.config.constructionIncrementMeters;
  const minimumWidth =
    increment === null
      ? configuration.config.minimumPassageWidthMeters
      : Math.ceil(
          (configuration.config.minimumPassageWidthMeters - 1e-7) / increment,
        ) * increment;
  const maximumGridWidth = Math.min(
    (configuration.config.widthMeters -
      configuration.config.wallThicknessMeters) /
      columns -
      configuration.config.wallThicknessMeters,
    (configuration.config.depthMeters -
      configuration.config.wallThicknessMeters) /
      rows -
      configuration.config.wallThicknessMeters,
    configuration.config.uniformCorridorWidthMeters === null
      ? effectiveMaximumOrdinaryCorridorWidthMeters(configuration.config)
      : Number.POSITIVE_INFINITY,
    ...enabled.map((chamber) => Math.sqrt(chamber.areaMetersSquared)),
  );
  const corridorWidth =
    configuration.config.uniformCorridorWidthMeters ??
    (increment === null
      ? maximumGridWidth
      : Math.floor((maximumGridWidth + 1e-7) / increment) * increment);
  const cellPitch =
    Math.max(minimumWidth, corridorWidth) +
    configuration.config.wallThicknessMeters;
  for (let index = 0; index < enabled.length; index += 1) {
    const chamber = enabled[index];
    const footprintHalfSpan =
      (Math.sqrt(2 * chamber.areaMetersSquared) +
        configuration.config.wallThicknessMeters) /
      2;
    const perimeterMargin = Math.max(
      1,
      Math.floor(0.5 + footprintHalfSpan / cellPitch) + 1,
    );
    const chamberCandidates = candidates.filter(
      (node) =>
        node.row >= perimeterMargin &&
        node.row < rows - perimeterMargin &&
        node.column >= perimeterMargin &&
        node.column < columns - perimeterMargin,
    );
    if (chamberCandidates.length <= index) return null;
    const centerRow = (rows - 1) / 2;
    const centerColumn = (columns - 1) / 2;
    const node = chamberCandidates
      .filter((candidate) => !usedNodes.has(candidate.id))
      .sort((left, right) => {
        const distance = (node: IntendedTopology["nodes"][number]) =>
          Math.abs(node.row - centerRow) + Math.abs(node.column - centerColumn);
        if (index === 0) return distance(left) - distance(right);
        const separation = (node: IntendedTopology["nodes"][number]) =>
          Math.min(
            ...assignments.map((assignment) => {
              const placed = topology.nodes.find(
                (item) => item.id === assignment.nodeId,
              );
              return placed
                ? Math.abs(node.row - placed.row) +
                    Math.abs(node.column - placed.column)
                : 0;
            }),
          );
        return (
          separation(right) - separation(left) ||
          distance(left) - distance(right) ||
          left.row - right.row ||
          left.column - right.column
        );
      })[0];
    if (!node) return null;
    usedNodes.add(node.id);
    assignments.push({
      config: { ...chamber },
      nodeId: node.id,
    });
  }
  return assignments;
}

export function buildCandidate(
  payload: CandidateBuildPayload,
  reportProgress: CandidateProgressReporter,
): CandidateBuildResult {
  const { config } = payload.configuration;
  reportProgress({
    stage: "candidate-generation",
    completedCandidates: 0,
    totalCandidates: payload.totalCandidates,
    completedWork: null,
    totalWork: null,
  });
  const seed = deriveCandidateSeed(config.seed, payload.candidateIndex);
  const allocationTopology = generateIntendedTopology({
    rows: payload.rows,
    columns: payload.columns,
    mode: config.topology,
    seed: config.seed,
    candidateIndex: payload.candidateIndex,
  });
  let allocation = payload.allocation;
  let anchorMappings: readonly CandidateAnchorMapping[] = [];
  let portalAssignments: OrthogonalPortalAssignment[] = [];
  if (payload.configuration.progressionInput.status === "invalid") {
    return {
      candidateIndex: payload.candidateIndex,
      seed,
      allocation: allocation ?? null,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology: allocationTopology,
      geometry: null,
      issues: [payload.configuration.progressionInput.message],
      anchorMappings,
      anchorResolutionFailure: {
        anchorId: null,
        reason: "invalid-progression-input",
      },
    };
  }
  if (!allocation) {
    const assignments = assignChambersToTopology(
      payload.configuration,
      allocationTopology,
    );
    if (assignments)
      allocation =
        allocatePhysicalGrid(allocationTopology, config, assignments) ??
        undefined;
  }
  if (!allocation) {
    return {
      candidateIndex: payload.candidateIndex,
      seed,
      allocation: null,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology: allocationTopology,
      geometry: null,
      issues: [
        "Enabled chamber reservations cannot be allocated inside the physical design bounds.",
      ],
      anchorMappings,
      anchorResolutionFailure: null,
    };
  }
  const topology = generateIntendedTopology({
    rows: allocation.rows,
    columns: allocation.columns,
    mode: config.topology,
    seed: config.seed,
    candidateIndex: payload.candidateIndex,
    gridNodeIds: allocation.gridNodeIds,
    chamberNodeIds: allocation.chambers.map((chamber) => chamber.nodeId),
    nodeCentersById: allocation.nodeCentersById,
    nodeBoundsById: allocation.nodeBoundsById,
    corridorWidthMeters: allocation.corridorWidthMeters,
    entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
    exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
  });
  if (topology.generationIssue) {
    return {
      candidateIndex: payload.candidateIndex,
      seed,
      allocation,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology,
      geometry: null,
      issues: [topology.generationIssue],
      anchorMappings,
      anchorResolutionFailure: null,
    };
  }
  if (payload.configuration.progressionInput.status === "configured") {
    const plan = planCandidateAnchorMappings(
      payload.configuration.progressionInput.configuration,
      topology,
      seed,
      allocation.endpointPlacement.resolved.entrance.nodeId,
      allocation.endpointPlacement.resolved.exit.nodeId,
    );
    if (plan.status === "unresolved") {
      return {
        candidateIndex: payload.candidateIndex,
        seed,
        allocation,
        algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
        topology,
        geometry: null,
        issues: [
          `Anchor ${plan.anchorId} could not be resolved: ${plan.reason}.`,
        ],
        anchorMappings,
        anchorResolutionFailure: {
          anchorId: plan.anchorId,
          reason: plan.reason,
        },
      };
    }
    anchorMappings = plan.mappings;
    portalAssignments = [...plan.portalAssignments];
  }
  const placement = chooseTypedPortalPlacements(
    payload.configuration,
    payload.candidateIndex,
    seed,
    topology,
    allocation,
    anchorMappings,
    portalAssignments,
  );
  if (placement.status !== "resolved") {
    const incomplete = placement.status === "incomplete";
    return {
      candidateIndex: payload.candidateIndex,
      seed,
      allocation,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology,
      geometry: null,
      issues: [
        incomplete
          ? "Typed portal placement exhausted physical validation or route-measurement resources."
          : `No semantically eligible placement was found for typed portal ${placement.portalId}: ${placement.reason}.`,
      ],
      anchorMappings,
      anchorResolutionFailure: null,
      portalPlacementFailure: incomplete
        ? "resource-limit"
        : "no-eligible-placement",
      portalPlacementDiagnostics: placement.diagnostics,
    };
  }
  anchorMappings = placement.mappings;
  portalAssignments = placement.assignments;
  reportProgress({
    stage: "physical-construction",
    completedCandidates: 0,
    totalCandidates: payload.totalCandidates,
    completedWork: null,
    totalWork: null,
  });
  const construction = constructAllocatedGeometry(
    topology,
    config,
    allocation,
    portalAssignments,
  );
  const candidateId = deriveCandidateId(
    payload.configuration,
    payload.candidateIndex,
    CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    anchorMappings,
    construction.geometry?.solidRegions,
    construction.geometry?.endpointPlacement,
  );
  const geometry = construction.geometry
    ? { ...construction.geometry, levelId: candidateId }
    : null;
  return {
    candidateIndex: payload.candidateIndex,
    seed,
    allocation,
    algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    topology,
    geometry,
    issues: construction.issues.map(({ message }) => message),
    anchorMappings,
    anchorResolutionFailure: null,
    portalPlacementDiagnostics: placement.diagnostics,
  };
}
