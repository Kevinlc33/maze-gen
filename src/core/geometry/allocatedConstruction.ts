import type { MazeConfig } from '../domain/types'
import type { IntendedTopology } from '../topology/generator'
import type {
  ConstructionIssue,
  OrthogonalConstructionResult,
  OrthogonalPortalAssignment,
} from './orthogonalConstruction'
import type { MazeGeometry, StraightWall } from './models'
import type { PhysicalAllocation } from './physicalAllocation'
import { GEOMETRY_EPSILON_METERS as EPSILON } from './precision'

interface Rectangle {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

interface Boundary {
  axis: 'horizontal' | 'vertical'
  coordinate: number
  outside: -1 | 1
  intervals: Array<[number, number]>
}

export function constructAllocatedGeometry(
  topology: IntendedTopology,
  config: MazeConfig,
  allocation: PhysicalAllocation,
  portalAssignments: readonly OrthogonalPortalAssignment[],
): OrthogonalConstructionResult {
  const width = allocation.corridorWidthMeters
  const thickness = allocation.wallThicknessMeters
  const result = (geometry: MazeGeometry | null, issues: ConstructionIssue[]): OrthogonalConstructionResult => ({
    geometry,
    issues,
    cellWidthMeters: width + thickness,
    cellDepthMeters: width + thickness,
    passageClearWidthMeters: width,
  })
  const invalid = (message: string): OrthogonalConstructionResult =>
    result(null, [{ code: 'invalid-topology', message }])
  const rows = allocation.rowCenters.length
  const columns = allocation.columnCenters.length
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]))
  if (
    allocation.widthMeters > config.widthMeters + EPSILON
    || allocation.depthMeters > config.depthMeters + EPSILON
  ) return invalid('Allocated geometry extends outside the configured design area.')
  if (nodes.size !== rows * columns || topology.nodes.length !== rows * columns) {
    return invalid('Allocated topology must contain unique nodes for every grid position.')
  }
  const rooms = new Map(allocation.chambers.map((room) => [room.nodeId, room]))
  const floor: Rectangle[] = []
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const id = `node-${row}-${column}`
      const node = nodes.get(id)
      if (!node || node.row !== row || node.column !== column) {
        return invalid('Allocated topology node coordinates do not match its grid.')
      }
      const room = rooms.get(id)
      const x = allocation.columnCenters[column]
      const y = allocation.rowCenters[row]
      floor.push(room ?? {
        minX: x - width / 2,
        maxX: x + width / 2,
        minY: y - width / 2,
        maxY: y + width / 2,
      })
    }
  }
  floor.push(
    {
      minX: thickness,
      maxX: allocation.columnCenters[0],
      minY: allocation.rowCenters[0] - width / 2,
      maxY: allocation.rowCenters[0] + width / 2,
    },
    {
      minX: allocation.columnCenters[columns - 1],
      maxX: allocation.widthMeters - thickness,
      minY: allocation.rowCenters[rows - 1] - width / 2,
      maxY: allocation.rowCenters[rows - 1] + width / 2,
    },
  )
  const edgeIds = new Set<string>()
  const edgePairs = new Set<string>()
  for (const edge of topology.edges) {
    const from = nodes.get(edge.from)
    const to = nodes.get(edge.to)
    const pair = [edge.from, edge.to].sort().join('|')
    if (
      !from || !to || edgeIds.has(edge.id) || edgePairs.has(pair)
      || Math.abs(from.row - to.row) + Math.abs(from.column - to.column) !== 1
    ) return invalid('Allocated passages must uniquely connect adjacent topology nodes.')
    edgeIds.add(edge.id)
    edgePairs.add(pair)
    const x1 = allocation.columnCenters[from.column]
    const x2 = allocation.columnCenters[to.column]
    const y1 = allocation.rowCenters[from.row]
    const y2 = allocation.rowCenters[to.row]
    floor.push(from.row === to.row
      ? { minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minY: y1 - width / 2, maxY: y1 + width / 2 }
      : { minX: x1 - width / 2, maxX: x1 + width / 2, minY: Math.min(y1, y2), maxY: Math.max(y1, y2) })
  }

  const xs = [...new Set(floor.flatMap((rectangle) => [rectangle.minX, rectangle.maxX]))].sort((a, b) => a - b)
  const ys = [...new Set(floor.flatMap((rectangle) => [rectangle.minY, rectangle.maxY]))].sort((a, b) => a - b)
  if ((xs.length - 1) * (ys.length - 1) > 250_000) {
    return result(null, [{ code: 'invalid-grid', message: 'Allocated construction exceeds its decomposition limit.' }])
  }
  const cells = Array.from({ length: ys.length - 1 }, (_, row) =>
    Array.from({ length: xs.length - 1 }, (_, column) => {
      const x = (xs[column] + xs[column + 1]) / 2
      const y = (ys[row] + ys[row + 1]) / 2
      return floor.some((rectangle) =>
        x > rectangle.minX && x < rectangle.maxX && y > rectangle.minY && y < rectangle.maxY,
      )
    }),
  )
  const boundaries = new Map<string, Boundary>()
  const addBoundary = (
    axis: Boundary['axis'], coordinate: number, outside: Boundary['outside'], start: number, end: number,
  ) => {
    const key = `${axis}|${coordinate}|${outside}`
    const boundary = boundaries.get(key) ?? { axis, coordinate, outside, intervals: [] }
    boundary.intervals.push([start, end])
    boundaries.set(key, boundary)
  }
  for (let row = 0; row < cells.length; row += 1) {
    for (let column = 0; column < cells[row].length; column += 1) {
      if (!cells[row][column]) continue
      if (!cells[row][column - 1]) addBoundary('vertical', xs[column], -1, ys[row], ys[row + 1])
      if (!cells[row][column + 1]) addBoundary('vertical', xs[column + 1], 1, ys[row], ys[row + 1])
      if (!cells[row - 1]?.[column]) addBoundary('horizontal', ys[row], -1, xs[column], xs[column + 1])
      if (!cells[row + 1]?.[column]) addBoundary('horizontal', ys[row + 1], 1, xs[column], xs[column + 1])
    }
  }
  const entranceY = allocation.rowCenters[0]
  const exitY = allocation.rowCenters[rows - 1]
  const wallSegments: Array<{ axis: Boundary['axis']; fixed: number; start: number; end: number }> = []
  const addWall = (axis: Boundary['axis'], fixed: number, start: number, end: number) => {
    if (end - start > EPSILON) wallSegments.push({ axis, fixed, start, end })
  }
  const narrowPerimeter = allocation.widthMeters - 2 * thickness < thickness - EPSILON
  const horizontalStart = narrowPerimeter ? 0 : thickness
  const horizontalEnd = narrowPerimeter ? allocation.widthMeters : allocation.widthMeters - thickness
  addWall('horizontal', thickness / 2, horizontalStart, horizontalEnd)
  addWall('horizontal', allocation.depthMeters - thickness / 2, horizontalStart, horizontalEnd)
  for (const [fixed, openingY] of [
    [thickness / 2, entranceY], [allocation.widthMeters - thickness / 2, exitY],
  ]) {
    const openingStart = openingY - width / 2
    const openingEnd = openingY + width / 2
    const sideStart = narrowPerimeter ? Math.min(thickness, openingStart - thickness) : 0
    const sideEnd = narrowPerimeter
      ? Math.max(allocation.depthMeters - thickness, openingEnd + thickness)
      : allocation.depthMeters
    addWall('vertical', fixed, sideStart, openingStart)
    addWall('vertical', fixed, openingEnd, sideEnd)
  }
  for (const boundary of boundaries.values()) {
    boundary.intervals.sort((a, b) => a[0] - b[0])
    const merged: Array<[number, number]> = []
    for (const interval of boundary.intervals) {
      const previous = merged[merged.length - 1]
      if (previous && interval[0] <= previous[1] + EPSILON) previous[1] = Math.max(previous[1], interval[1])
      else merged.push([...interval])
    }
    const perimeterCoordinate = boundary.outside === -1
      ? thickness
      : (boundary.axis === 'vertical' ? allocation.widthMeters : allocation.depthMeters) - thickness
    if (Math.abs(boundary.coordinate - perimeterCoordinate) <= EPSILON) continue
    for (const [start, end] of merged) {
      let segmentStart = start
      let segmentEnd = end
      if (boundary.axis === 'horizontal') {
        const hasCorner = (x: number, outside: -1 | 1) => {
          const perpendicular = boundaries.get(`vertical|${x}|${outside}`)
          return perpendicular?.intervals.some(([low, high]) =>
            boundary.outside === -1
              ? Math.abs(low - boundary.coordinate) <= EPSILON
              : Math.abs(high - boundary.coordinate) <= EPSILON,
          ) ?? false
        }
        if (hasCorner(start, -1)) segmentStart -= thickness
        if (hasCorner(end, 1)) segmentEnd += thickness
      }
      const limit = boundary.axis === 'horizontal' ? allocation.widthMeters : allocation.depthMeters
      segmentStart = Math.max(thickness, segmentStart)
      segmentEnd = Math.min(limit - thickness, segmentEnd)
      if (segmentEnd - segmentStart <= EPSILON) continue
      addWall(boundary.axis, boundary.coordinate + boundary.outside * thickness / 2, segmentStart, segmentEnd)
    }
  }
  // Coincident floor boundaries describe one physical wall, not independently removable duplicates.
  const grouped = new Map<string, typeof wallSegments>()
  for (const segment of wallSegments) {
    const key = `${segment.axis}|${segment.fixed.toFixed(7)}`
    const group = grouped.get(key) ?? []
    group.push(segment)
    grouped.set(key, group)
  }
  const walls: StraightWall[] = []
  for (const segments of grouped.values()) {
    segments.sort((a, b) => a.start - b.start || a.end - b.end)
    const merged: typeof wallSegments = []
    for (const segment of segments) {
      const previous = merged[merged.length - 1]
      if (previous && segment.start < previous.end - EPSILON) previous.end = Math.max(previous.end, segment.end)
      else merged.push({ ...segment })
    }
    for (const segment of merged) {
      if (segment.end - segment.start < thickness - EPSILON) {
        return result(null, [{ code: 'insufficient-cell-size', message: `An allocated ${segment.axis} wall segment from ${segment.start} to ${segment.end} at ${segment.fixed} is shorter than its physical thickness.` }])
      }
      const begin = segment.start + thickness / 2
      const finish = segment.end - thickness / 2
      walls.push(segment.axis === 'vertical'
        ? { id: `allocated-wall-${walls.length}`, kind: 'straight', start: { x: segment.fixed, y: begin }, end: { x: segment.fixed, y: finish }, thicknessMeters: thickness }
        : { id: `allocated-wall-${walls.length}`, kind: 'straight', start: { x: begin, y: segment.fixed }, end: { x: finish, y: segment.fixed }, thicknessMeters: thickness })
    }
  }
  const portalIds = new Set<string>()
  const usedEdges = new Set<string>()
  const portals: MazeGeometry['portals'] = []
  for (const assignment of portalAssignments) {
    const edge = topology.edges.find((candidate) => candidate.id === assignment.topologyEdgeId)
    const from = edge && nodes.get(edge.from)
    const to = edge && nodes.get(edge.to)
    if (!assignment.id.trim() || portalIds.has(assignment.id) || !edge || !from || !to || usedEdges.has(edge.id)) {
      return result(null, [{ code: 'invalid-portal', message: 'A portal must occupy a unique allocated passage.', entityId: assignment.id }])
    }
    const position = from.row === to.row
      ? { x: allocation.columnBoundaries[Math.max(from.column, to.column)], y: allocation.rowCenters[from.row] }
      : { x: allocation.columnCenters[from.column], y: allocation.rowBoundaries[Math.max(from.row, to.row)] }
    portals.push({
      id: assignment.id, kind: 'portal', type: assignment.type, position,
      widthMeters: width, connectedRegionIds: [edge.from, edge.to], dependencies: [...assignment.dependencies],
    })
    portalIds.add(assignment.id)
    usedEdges.add(edge.id)
  }
  return result({
    schemaVersion: '1',
    levelId: 'level-1',
    boundsWidthMeters: allocation.widthMeters,
    boundsDepthMeters: allocation.depthMeters,
    walls,
    chambers: allocation.chambers.map((room) => ({
      id: room.id, kind: 'rectangle', areaMetersSquared: room.areaMetersSquared,
      points: [
        { x: room.minX, y: room.minY }, { x: room.maxX, y: room.minY },
        { x: room.maxX, y: room.maxY }, { x: room.minX, y: room.maxY },
      ],
    })),
    portals,
    entrance: { id: 'entrance', kind: 'entrance', position: { x: 0, y: entranceY }, connectedRegionId: 'node-0-0' },
    exit: {
      id: 'exit', kind: 'exit', position: { x: allocation.widthMeters, y: exitY },
      connectedRegionId: `node-${rows - 1}-${columns - 1}`,
    },
    gridAllocation: {
      corridorWidthMeters: width,
      columnCenters: [...allocation.columnCenters], rowCenters: [...allocation.rowCenters],
      columnBoundaries: [...allocation.columnBoundaries], rowBoundaries: [...allocation.rowBoundaries],
    },
  }, [])
}
