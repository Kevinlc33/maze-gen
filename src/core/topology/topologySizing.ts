import type { ConfigurationSnapshot } from '../config/configurationStore'
import { GEOMETRY_EPSILON_METERS } from '../geometry/precision'
import { constructOrthogonalGeometry } from '../geometry/orthogonalConstruction'
import { assignChambersToTopology } from '../generation/candidateWorker'
import type { IntendedTopology, TopologyEdge, TopologyNode } from './generator'

const MAX_GRID_COMBINATIONS = 100_000
const MAX_GRID_CELL_EVALUATIONS = 100_000

export type TopologyDimensionsResult =
  | {
    status: 'selected'
    rows: number
    columns: number
    nodeCount: number
  }
  | { status: 'infeasible'; message: string }
  | { status: 'resource-limit'; message: string }

function compareDimensions(
  left: { rows: number; columns: number; nodeCount: number; aspectDifference: number },
  right: { rows: number; columns: number; nodeCount: number; aspectDifference: number },
): number {
  return left.nodeCount - right.nodeCount
    || left.aspectDifference - right.aspectDifference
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

function isGridFeasible(
  configuration: ConfigurationSnapshot,
  rows: number,
  columns: number,
): boolean {
  const config = configuration.config
  const nodeCount = rows * columns
  const enabledChambers = configuration.chambers.filter((chamber) => chamber.enabled)
  if (enabledChambers.length > nodeCount) return false

  const edges = allGridEdges(rows, columns)
  const allOpenTopology = gridTopology(config.topology, rows, columns, edges)
  const chamberAssignments = assignChambersToTopology(configuration, allOpenTopology)
  if (!chamberAssignments) return false

  const topologyVariants = [
    allOpenTopology,
    gridTopology(config.topology, rows, columns, []),
  ]
  return topologyVariants.every((topology) =>
    constructOrthogonalGeometry(topology, config, {
      chambers: chamberAssignments,
    }).geometry !== null,
  )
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
    config.depthMeters / (requiredCellSpan - GEOMETRY_EPSILON_METERS),
  )
  const maxColumns = Math.floor(
    config.widthMeters / (requiredCellSpan - GEOMETRY_EPSILON_METERS),
  )
  if (maxRows < 2 || maxColumns < 2) {
    return infeasible('No rectangular topology with at least two rows and columns fits the physical dimensions.')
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
  } | null = null
  let evaluatedCells = 0
  for (let rows = 2; rows <= maxRows; rows += 1) {
    for (let columns = 2; columns <= maxColumns; columns += 1) {
      const nodeCount = rows * columns
      if (nodeCount < config.targetTopologyNodes || (best && nodeCount > best.nodeCount)) continue
      evaluatedCells += nodeCount
      if (evaluatedCells > MAX_GRID_CELL_EVALUATIONS) {
        return {
          status: 'resource-limit',
          message: 'Topology sizing exceeded its bounded physical-feasibility evaluation limit.',
        }
      }
      if (!isGridFeasible(configuration, rows, columns)) continue

      const candidate = {
        rows,
        columns,
        nodeCount,
        aspectDifference: Math.abs(
          columns * config.depthMeters - rows * config.widthMeters,
        ),
      }
      if (!best || compareDimensions(candidate, best) < 0) best = candidate
    }
  }

  if (!best) {
    return infeasible(
      `No physically feasible topology grid meets the target of ${config.targetTopologyNodes} nodes.`,
    )
  }
  return {
    status: 'selected',
    rows: best.rows,
    columns: best.columns,
    nodeCount: best.nodeCount,
  }
}
