import type { ConfigurationSnapshot } from '../config/configurationStore'
import { GEOMETRY_EPSILON_METERS } from '../geometry/precision'
import { constructAllocatedGeometry } from '../geometry/allocatedConstruction'
import { enumeratePhysicalGridAllocations, type PhysicalAllocation } from '../geometry/physicalAllocation'
import { assignChambersToTopology } from '../generation/candidateWorker'
import { validatePhysicalCandidate } from '../navigation/physicalNavigation'
import { generateIntendedTopology, type IntendedTopology, type TopologyEdge, type TopologyNode } from './generator'

const MAX_GRID_COMBINATIONS = 100_000
const MAX_GRID_CELL_EVALUATIONS = 100_000
const MAX_ALLOCATION_EVALUATIONS = 100_000
const MAX_RESERVATIONS_PER_GRID = 10_000
const MAX_PHYSICAL_CHECKS = 64

export type TopologyDimensionsResult =
  | {
    status: 'selected'
    rows: number
    columns: number
    nodeCount: number
    allocation: PhysicalAllocation
  }
  | { status: 'infeasible'; message: string }
  | { status: 'resource-limit'; message: string }

function compareDimensions(
  left: { rows: number; columns: number; nodeCount: number; aspectDifference: number },
  right: { rows: number; columns: number; nodeCount: number; aspectDifference: number },
): number {
  return left.nodeCount - right.nodeCount
    || (Math.abs(left.aspectDifference - right.aspectDifference) <= 8 * Number.EPSILON
      * Math.max(1, left.aspectDifference, right.aspectDifference)
      ? 0
      : left.aspectDifference - right.aspectDifference)
    || left.rows - right.rows
}

function gridTopology(
  mode: IntendedTopology['mode'],
  rows: number,
  columns: number,
  edges: TopologyEdge[],
): IntendedTopology {
  const nodes: TopologyNode[] = []
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      nodes.push({
        id: `node-${row}-${column}`,
        row,
        column,
        kind: 'corridor',
        region: mode === 'labyrinth' || (mode === 'hybrid' && row === 0)
          ? 'unicursal'
          : 'branching',
      })
    }
  }
  return { mode, seed: 'topology-sizing-feasibility', nodes, edges }
}

function allGridEdges(rows: number, columns: number): TopologyEdge[] {
  const edges: TopologyEdge[] = []
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const from = `node-${row}-${column}`
      if (column + 1 < columns) {
        edges.push({
          id: `sizing-horizontal-${row}-${column}`,
          from,
          to: `node-${row}-${column + 1}`,
          kind: 'corridor',
        })
      }
      if (row + 1 < rows) {
        edges.push({
          id: `sizing-vertical-${row}-${column}`,
          from,
          to: `node-${row + 1}-${column}`,
          kind: 'corridor',
        })
        }
      }
    }
  return edges
}

function* gridAllocations(
  configuration: ConfigurationSnapshot,
  rows: number,
  columns: number,
): Generator<PhysicalAllocation, boolean> {
  const config = configuration.config
  const nodeCount = rows * columns
  const enabledChambers = configuration.chambers.filter((chamber) => chamber.enabled)
  if (enabledChambers.length > nodeCount) return false

  const edges = allGridEdges(rows, columns)
  const allOpenTopology = gridTopology(config.topology, rows, columns, edges)
  const chamberAssignments = assignChambersToTopology(configuration, allOpenTopology)
  if (!chamberAssignments) return false
  const preferredAssignments = chamberAssignments
  let reservations = 0
  let exhaustive = true
  const usedNodes = new Set<string>()
  const current: typeof preferredAssignments = []
  function* visit(index: number): Generator<PhysicalAllocation> {
    if (reservations >= MAX_RESERVATIONS_PER_GRID) {
      exhaustive = false
      return
    }
    if (index === preferredAssignments.length) {
      reservations += 1
      const allocations = enumeratePhysicalGridAllocations(allOpenTopology, config, current)
      let next = allocations.next()
      while (!next.done) {
        yield next.value
        next = allocations.next()
      }
      if (!next.value) exhaustive = false
      return
    }
    const assignment = preferredAssignments[index]
    const preferred = allOpenTopology.nodes.find((node) => node.id === assignment.nodeId)
    if (!preferred) {
      exhaustive = false
      return
    }
    for (const node of [preferred, ...allOpenTopology.nodes.filter((item) => item.id !== preferred.id)]) {
      if (usedNodes.has(node.id)) continue
      usedNodes.add(node.id)
      current.push({ ...assignment, nodeId: node.id })
      yield* visit(index + 1)
      current.pop()
      usedNodes.delete(node.id)
      if (reservations >= MAX_RESERVATIONS_PER_GRID) {
        exhaustive = false
        break
      }
    }
  }
  yield* visit(0)
  return exhaustive
}

function gridCannotImproveExactAspect(
  configuration: ConfigurationSnapshot,
  rows: number,
  columns: number,
  bestRows: number,
): boolean {
  if (rows >= bestRows) return true
  const topology = gridTopology(configuration.config.topology, rows, columns, [])
  const assignments = assignChambersToTopology(configuration, topology)
  if (!assignments || assignments.length > 2) return false
  // With at most two chambers, occupied dimensions depend only on whether
  // their reservations share a row, a column, or neither.
  const placements = assignments.length < 2
    ? [[{ row: 0, column: 0 }]]
    : [
        [{ row: 0, column: 0 }, { row: 0, column: 1 }],
        [{ row: 0, column: 0 }, { row: 1, column: 0 }],
        [{ row: 0, column: 0 }, { row: 1, column: 1 }],
      ]
  for (const placement of placements) {
    const reservations = assignments.map((assignment, index) => ({
      ...assignment,
      nodeId: `node-${placement[index].row}-${placement[index].column}`,
    }))
    const allocations = enumeratePhysicalGridAllocations(topology, configuration.config, reservations)
    let next = allocations.next()
    while (!next.done) {
      const ratio = (next.value.widthMeters / next.value.depthMeters)
        / (configuration.config.widthMeters / configuration.config.depthMeters)
      if (Math.abs(Math.log(ratio)) <= 8 * Number.EPSILON) return false
      next = allocations.next()
    }
    if (!next.value) return false
  }
  return true
}

export function deriveTopologyDimensions(
  configuration: ConfigurationSnapshot,
): TopologyDimensionsResult {
  const { config } = configuration
  const infeasible = (message: string): TopologyDimensionsResult => ({
    status: 'infeasible',
    message,
  })
  if (!Number.isSafeInteger(config.targetTopologyNodes) || config.targetTopologyNodes < 4) {
    return infeasible('The minimum topology-node target must be an integer of at least 4.')
  }

  const clearWidth = config.uniformCorridorWidthMeters ?? config.minimumPassageWidthMeters
  const requiredCellSpan = clearWidth + config.wallThicknessMeters
  if (!Number.isFinite(requiredCellSpan) || requiredCellSpan <= GEOMETRY_EPSILON_METERS) {
    return infeasible('Physical passage and wall dimensions do not permit a feasible topology grid.')
  }

  const maxRows = Math.floor(
    (config.depthMeters - config.wallThicknessMeters + GEOMETRY_EPSILON_METERS)
      / requiredCellSpan,
  )
  const maxColumns = Math.floor(
    (config.widthMeters - config.wallThicknessMeters + GEOMETRY_EPSILON_METERS)
      / requiredCellSpan,
  )
  if (maxRows < 2 || maxColumns < 2) {
    return infeasible('No rectangular topology with at least two rows and columns fits the physical dimensions.')
  }
  const requestedChamberArea = configuration.chambers.reduce(
    (total, chamber) => total + (chamber.enabled ? chamber.areaMetersSquared : 0),
    0,
  )
  if (requestedChamberArea > config.widthMeters * config.depthMeters + GEOMETRY_EPSILON_METERS) {
    return infeasible('The requested nonoverlapping chamber areas exceed the available design area.')
  }
  if (!Number.isSafeInteger(maxRows) || !Number.isSafeInteger(maxColumns)) {
    return {
      status: 'resource-limit',
      message: 'Topology sizing exceeded its safe physical-dimension enumeration limit.',
    }
  }

  const gridCombinationCount = (maxRows - 1) * (maxColumns - 1)
  if (
    !Number.isSafeInteger(gridCombinationCount)
    || gridCombinationCount > MAX_GRID_COMBINATIONS
  ) {
    return {
      status: 'resource-limit',
      message: 'Topology sizing exceeded its bounded grid-enumeration resource limit.',
    }
  }
  if (config.targetTopologyNodes > maxRows * maxColumns) {
    return infeasible('No physically bounded grid can meet the requested topology-node target.')
  }

  let best: {
    rows: number
    columns: number
    nodeCount: number
    aspectDifference: number
    allocation: PhysicalAllocation
  } | null = null
  let evaluatedCells = 0
  let evaluatedAllocations = 0
  let physicalChecks = 0
  const unproven: Array<{ rows: number; columns: number; nodeCount: number; aspectDifference: number | null }> = []
  const grids: Array<{ rows: number; columns: number; nodeCount: number }> = []
  for (let rows = 2; rows <= maxRows; rows += 1) {
    for (let columns = 2; columns <= maxColumns; columns += 1) {
      const nodeCount = rows * columns
      if (nodeCount >= config.targetTopologyNodes) grids.push({ rows, columns, nodeCount })
    }
  }
  const approximateAspectDifference = ({ rows, columns }: { rows: number; columns: number }) =>
    Math.abs(Math.log(
      ((columns * requiredCellSpan + config.wallThicknessMeters)
        / (rows * requiredCellSpan + config.wallThicknessMeters))
      / (config.widthMeters / config.depthMeters),
    ))
  grids.sort((left, right) => left.nodeCount - right.nodeCount
    || approximateAspectDifference(left) - approximateAspectDifference(right)
    || left.rows - right.rows)
  for (const { rows, columns, nodeCount } of grids) {
    if (best && nodeCount > best.nodeCount) break
    if (
      best && best.aspectDifference <= 8 * Number.EPSILON
      && gridCannotImproveExactAspect(configuration, rows, columns, best.rows)
    ) continue
    evaluatedCells += nodeCount
    if (evaluatedCells > MAX_GRID_CELL_EVALUATIONS) {
      return {
        status: 'resource-limit',
        message: 'Topology sizing exceeded its bounded physical-feasibility evaluation limit.',
      }
    }
    const topology = generateIntendedTopology({
      rows, columns, mode: config.topology, seed: config.seed, candidateIndex: 0,
    })
    let foundValid = false
    const allocations = gridAllocations(configuration, rows, columns)
    let next = allocations.next()
    let optimalAspect = false
    while (!next.done) {
      const allocation = next.value
      evaluatedAllocations += 1
      if (evaluatedAllocations > MAX_ALLOCATION_EVALUATIONS) {
        return {
          status: 'resource-limit',
          message: 'Topology sizing exceeded its bounded physical-allocation evaluation limit.',
        }
      }
      const candidate = {
        rows,
        columns,
        nodeCount,
        aspectDifference: Math.abs(Math.log(
          (allocation.widthMeters / allocation.depthMeters) / (config.widthMeters / config.depthMeters),
        )),
        allocation,
      }
      if (best && compareDimensions(candidate, best) >= 0) {
        foundValid = true
        next = allocations.next()
        continue
      }
      physicalChecks += 1
      if (physicalChecks > MAX_PHYSICAL_CHECKS) {
        return {
          status: 'resource-limit',
          message: 'Topology sizing exceeded its bounded physical-allocation verification limit.',
        }
      }
      const construction = constructAllocatedGeometry(topology, config, allocation, [])
      if (construction.geometry) {
        const physical = validatePhysicalCandidate(topology, construction.geometry, config.minimumPassageWidthMeters)
        if (physical.status === 'valid') {
          foundValid = true
          best = candidate
          if (candidate.aspectDifference <= 8 * Number.EPSILON) {
            optimalAspect = true
            break
          }
        } else if (
          physical.status === 'incomplete'
          && !physical.navigation.issues.some((issue) => issue.code === 'invalid-endpoint')
        ) {
          unproven.push(candidate)
        }
      } else if (construction.issues.some((issue) => issue.code === 'invalid-grid')) {
        unproven.push(candidate)
      }
      next = allocations.next()
    }
    if (!foundValid || (!optimalAspect && !next.value)) {
      unproven.push({ rows, columns, nodeCount, aspectDifference: null })
    }
  }

  if (!best) {
    return {
      status: 'resource-limit',
      message: 'The current bounded physical-allocation search cannot establish whether a layout meets the requested target.',
    }
  }
  if (unproven.some((candidate) =>
    candidate.nodeCount < best.nodeCount
    || (candidate.nodeCount === best.nodeCount && (
      candidate.aspectDifference === null
      || compareDimensions({ ...candidate, aspectDifference: candidate.aspectDifference }, best) <= 0
    )),
  )) {
    return {
      status: 'resource-limit',
      message: 'The current bounded physical-allocation search cannot establish an optimal layout.',
    }
  }
  return {
    status: 'selected',
    rows: best.rows,
    columns: best.columns,
    nodeCount: best.nodeCount,
    allocation: best.allocation,
  }
}
