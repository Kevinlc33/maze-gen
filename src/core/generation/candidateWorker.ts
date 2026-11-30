import type { ConfigurationSnapshot } from '../config/configurationStore'
import type { CandidateAnchorMapping } from '../domain/types'
import { deriveCandidateId, deriveCandidateSeed } from '../config/seed'
import type {
  ChamberAssignment,
  OrthogonalPortalAssignment,
} from '../geometry/orthogonalConstruction'
import { constructOrthogonalGeometry } from '../geometry/orthogonalConstruction'
import { constructAllocatedGeometry } from '../geometry/allocatedConstruction'
import type { PhysicalAllocation } from '../geometry/physicalAllocation'
import type { MazeGeometry } from '../geometry/models'
import { generateIntendedTopology, type IntendedTopology } from '../topology/generator'
import type { WorkerProgress } from '../workers/jobScheduler'
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from '../algorithmVersions'
import {
  planCandidateAnchorMappings,
  type AnchorPlanningFailureReason,
} from './progressionAnchors'

export interface CandidateBuildPayload {
  configuration: ConfigurationSnapshot
  candidateIndex: number
  rows: number
  columns: number
  totalCandidates: number
  allocation?: PhysicalAllocation
}

export interface CandidateBuildResult {
  candidateIndex: number
  seed: string
  algorithmVersion: string
  topology: IntendedTopology
  geometry: MazeGeometry | null
  issues: readonly string[]
  anchorMappings: readonly CandidateAnchorMapping[]
  anchorResolutionFailure: {
    anchorId: string | null
    reason: AnchorPlanningFailureReason | 'invalid-progression-input'
  } | null
}

export type CandidateProgressReporter = (progress: WorkerProgress) => void

export { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from '../algorithmVersions'

export function assignChambersToTopology(
  configuration: ConfigurationSnapshot,
  topology: IntendedTopology,
): ChamberAssignment[] | null {
  const enabled = configuration.chambers.filter((chamber) => chamber.enabled)
  if (enabled.length > topology.nodes.length) return null
  const assignments: ChamberAssignment[] = []
  const usedNodes = new Set<string>()
  for (let index = 0; index < enabled.length; index += 1) {
    const chamber = enabled[index]
    const preferredIndex = chamber.type === 'final-goal'
      ? topology.nodes.length - 1
      : chamber.type === 'subgoal'
        ? Math.floor(topology.nodes.length / 2)
        : index
    let node: IntendedTopology['nodes'][number] | undefined
    for (let offset = 0; offset < topology.nodes.length; offset += 1) {
      const candidate = topology.nodes[(preferredIndex + offset) % topology.nodes.length]
      if (candidate && !usedNodes.has(candidate.id)) {
        node = candidate
        break
      }
    }
    if (!node) return null
    usedNodes.add(node.id)
    assignments.push({
      config: { ...chamber },
      nodeId: node.id,
    })
  }
  return assignments
}

export function buildCandidate(
  payload: CandidateBuildPayload,
  reportProgress: CandidateProgressReporter,
): CandidateBuildResult {
  const { config } = payload.configuration
  reportProgress({
    stage: 'candidate-generation',
    completedCandidates: 0,
    totalCandidates: payload.totalCandidates,
    completedWork: null,
    totalWork: null,
  })
  const topology = generateIntendedTopology({
    rows: payload.rows,
    columns: payload.columns,
    mode: config.topology,
    seed: config.seed,
    candidateIndex: payload.candidateIndex,
  })
  const seed = deriveCandidateSeed(config.seed, payload.candidateIndex)
  let anchorMappings: readonly CandidateAnchorMapping[] = []
  let portalAssignments: OrthogonalPortalAssignment[] = []
  if (payload.configuration.progressionInput.status === 'invalid') {
    return {
      candidateIndex: payload.candidateIndex,
      seed,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology,
      geometry: null,
      issues: [payload.configuration.progressionInput.message],
      anchorMappings,
      anchorResolutionFailure: { anchorId: null, reason: 'invalid-progression-input' },
    }
  }
  if (payload.configuration.progressionInput.status === 'configured') {
    const plan = planCandidateAnchorMappings(
      payload.configuration.progressionInput.configuration,
      topology,
      seed,
    )
    if (plan.status === 'unresolved') {
      return {
        candidateIndex: payload.candidateIndex,
        seed,
        algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
        topology,
        geometry: null,
        issues: [`Anchor ${plan.anchorId} could not be resolved: ${plan.reason}.`],
        anchorMappings,
        anchorResolutionFailure: {
          anchorId: plan.anchorId,
          reason: plan.reason,
        },
      }
    }
    anchorMappings = plan.mappings
    portalAssignments = [...plan.portalAssignments]
  }
  const candidateId = deriveCandidateId(
    payload.configuration,
    payload.candidateIndex,
    CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    anchorMappings,
  )
  reportProgress({
    stage: 'physical-construction',
    completedCandidates: 0,
    totalCandidates: payload.totalCandidates,
    completedWork: null,
    totalWork: null,
  })
  const assignments = assignChambersToTopology(payload.configuration, topology)
  if (!assignments) {
    return {
      candidateIndex: payload.candidateIndex,
      seed,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topology,
      geometry: null,
      issues: ['Enabled chambers cannot be assigned to distinct topology cells.'],
      anchorMappings,
      anchorResolutionFailure: null,
    }
  }
  const construction = payload.allocation
    ? constructAllocatedGeometry(topology, config, payload.allocation, portalAssignments)
    : constructOrthogonalGeometry(topology, config, {
      chambers: assignments,
      portals: portalAssignments,
    })
  const geometry = construction.geometry
    ? { ...construction.geometry, levelId: candidateId }
    : null
  return {
    candidateIndex: payload.candidateIndex,
    seed,
    algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    topology,
    geometry,
    issues: construction.issues.map(({ message }) => message),
    anchorMappings,
    anchorResolutionFailure: null,
  }
}
