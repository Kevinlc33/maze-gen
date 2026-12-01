import type { ConfigurationSnapshot } from "../config/configurationStore";
import type { CandidateAnchorMapping } from "../domain/types";
import { deriveCandidateId, deriveCandidateSeed } from "../config/seed";
import type {
  ChamberAssignment,
  OrthogonalPortalAssignment,
} from "../geometry/orthogonalConstruction";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { constructPolarGeometry } from "../geometry/polarConstruction";
import {
  allocatePhysicalGrid,
  type PhysicalAllocation,
} from "../geometry/physicalAllocation";
import type { MazeGeometry } from "../geometry/models";
import type { PolarGridLayout } from "../geometry/models";
import {
  generateIntendedTopology,
  type IntendedTopology,
} from "../topology/generator";
import type { WorkerProgress } from "../workers/jobScheduler";
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import {
  planCandidateAnchorMappings,
  type AnchorPlanningFailureReason,
} from "./progressionAnchors";

export interface CandidateBuildPayload {
  configuration: ConfigurationSnapshot;
  candidateIndex: number;
  rows: number;
  columns: number;
  totalCandidates: number;
  allocation?: PhysicalAllocation;
  polarLayout?: PolarGridLayout;
}

export interface CandidateBuildResult {
  candidateIndex: number;
  seed: string;
  algorithmVersion: string;
  topology: IntendedTopology;
  geometry: MazeGeometry | null;
  issues: readonly string[];
  anchorMappings: readonly CandidateAnchorMapping[];
  anchorResolutionFailure: {
    anchorId: string | null;
    reason: AnchorPlanningFailureReason | "invalid-progression-input";
  } | null;
}

export type CandidateProgressReporter = (progress: WorkerProgress) => void;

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
  if (payload.polarLayout) {
    const polarLayout = payload.polarLayout;
    const topologyRequest = {
      rows: payload.rows,
      columns: payload.columns,
      mode: config.topology,
      seed: config.seed,
      candidateIndex: payload.candidateIndex,
      gridNodeIds: polarLayout.gridNodeIds,
      nodeCentersById: polarLayout.nodeCentersById,
      polarLayout,
      wrapColumns: true,
      chamberNodeIds: payload.configuration.chambers
        .filter((chamber) => chamber.enabled)
        .map((_, index) =>
          polarLayout.gridNodeIds[1]?.[
            (index * 2) %
              (polarLayout.gridNodeIds[1]?.length ?? 1)
          ],
        )
        .filter((nodeId): nodeId is string => Boolean(nodeId)),
    } as const;
    const initialTopology = generateIntendedTopology({
      ...topologyRequest,
      mode: "maze",
    });
    const initialConstruction = constructPolarGeometry(
      initialTopology,
      config,
      payload.polarLayout,
      payload.candidateIndex,
      payload.configuration.chambers,
    );
    if (!initialConstruction.geometry) {
      return {
        candidateIndex: payload.candidateIndex,
        seed,
        algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
        topology: initialTopology,
        geometry: null,
        issues: [...initialConstruction.issues],
        anchorMappings,
        anchorResolutionFailure: null,
      };
    }
    const topology = generateIntendedTopology({
      ...topologyRequest,
      entranceNodeId:
        initialConstruction.geometry.entrance.connectedRegionId,
      exitNodeId: initialConstruction.geometry.exit.connectedRegionId,
    });
    if (topology.generationIssue) {
      return {
        candidateIndex: payload.candidateIndex,
        seed,
        algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
        topology,
        geometry: null,
        issues: [topology.generationIssue],
        anchorMappings,
        anchorResolutionFailure: null,
      };
    }
    let portalAssignments: OrthogonalPortalAssignment[] = [];
    if (payload.configuration.progressionInput.status === "configured") {
      const plan = planCandidateAnchorMappings(
        payload.configuration.progressionInput.configuration,
        topology,
        seed,
      );
      if (plan.status === "unresolved") {
        return {
          candidateIndex: payload.candidateIndex,
          seed,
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
      if (plan.portalAssignments.length > 0) {
        portalAssignments = plan.portalAssignments.map((assignment) => ({
          ...assignment,
          dependencies: [...assignment.dependencies],
        }));
      }
      anchorMappings = plan.mappings;
    }
    reportProgress({
      stage: "physical-construction",
      completedCandidates: 0,
      totalCandidates: payload.totalCandidates,
      completedWork: null,
      totalWork: null,
    });
    const construction = constructPolarGeometry(
      topology,
      config,
      payload.polarLayout,
      payload.candidateIndex,
      payload.configuration.chambers,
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
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology,
      geometry,
      issues: [...construction.issues],
      anchorMappings,
      anchorResolutionFailure: null,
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
    );
    if (plan.status === "unresolved") {
      return {
        candidateIndex: payload.candidateIndex,
        seed,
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
    algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    topology,
    geometry,
    issues: construction.issues.map(({ message }) => message),
    anchorMappings,
    anchorResolutionFailure: null,
  };
}
