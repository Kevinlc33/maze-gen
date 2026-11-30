import type { MazeConfig } from '../domain/types'
import type { IntendedTopology } from '../topology/generator'
import type { ChamberAssignment } from './orthogonalConstruction'
import { GEOMETRY_EPSILON_METERS } from './precision'

export interface PhysicalAllocation {
  corridorWidthMeters: number
  wallThicknessMeters: number
  widthMeters: number
  depthMeters: number
  columnCenters: number[]
  rowCenters: number[]
  columnBoundaries: number[]
  rowBoundaries: number[]
  chambers: Array<{
    id: string
    nodeId: string
    minX: number
    maxX: number
    minY: number
    maxY: number
    areaMetersSquared: number
  }>
}

function onIncrement(value: number, increment: number | null): boolean {
  if (increment === null) return true
  const scaled = value / increment
  return Number.isFinite(scaled)
    && Math.abs(scaled - Math.round(scaled)) <= 1e-7 * Math.max(1, Math.abs(scaled))
}

function chamberDimensions(
  area: number,
  minimumWidth: number,
  increment: number | null,
): { values: Array<{ width: number; depth: number }>; complete: boolean } {
  if (!Number.isFinite(area) || area <= 0) return { values: [], complete: false }
  const root = Math.sqrt(area)
  if (increment === null) {
    return { values: root >= minimumWidth ? [{ width: root, depth: root }] : [], complete: false }
  }
  const firstStep = Math.floor((root + GEOMETRY_EPSILON_METERS) / increment)
  const lastStep = Math.max(1, Math.ceil((minimumWidth - GEOMETRY_EPSILON_METERS) / increment))
  if (!Number.isSafeInteger(firstStep) || !Number.isSafeInteger(lastStep)) return { values: [], complete: false }
  const dimensions: Array<{ width: number; depth: number }> = []
  for (let step = firstStep; step >= lastStep && firstStep - step < 10_000; step -= 1) {
    const width = step * increment
    const depth = area / width
    if (depth >= minimumWidth - GEOMETRY_EPSILON_METERS && onIncrement(depth, increment)) {
      dimensions.push({ width, depth })
      if (Math.abs(width - depth) > GEOMETRY_EPSILON_METERS) dimensions.push({ width: depth, depth: width })
    }
  }
  return { values: dimensions, complete: firstStep - lastStep < 10_000 }
}

function axis(halfWidths: number[], wallThickness: number) {
  const centers = [wallThickness + halfWidths[0]]
  const boundaries = [0]
  for (let index = 1; index < halfWidths.length; index += 1) {
    boundaries.push(centers[index - 1] + halfWidths[index - 1] + wallThickness / 2)
    centers.push(
      centers[index - 1] + halfWidths[index - 1] + wallThickness + halfWidths[index],
    )
  }
  const size = centers[centers.length - 1] + halfWidths[halfWidths.length - 1] + wallThickness
  boundaries.push(size)
  return { centers, boundaries, size }
}

export function allocatePhysicalGrid(
  topology: IntendedTopology,
  config: MazeConfig,
  assignments: readonly ChamberAssignment[],
): PhysicalAllocation | null {
  const first = enumeratePhysicalGridAllocations(topology, config, assignments).next()
  return first.done ? null : first.value
}

export function* enumeratePhysicalGridAllocations(
  topology: IntendedTopology,
  config: MazeConfig,
  assignments: readonly ChamberAssignment[],
): Generator<PhysicalAllocation, boolean> {
  const rows = topology.nodes.reduce((maximum, node) => Math.max(maximum, node.row), -1) + 1
  const columns = topology.nodes.reduce((maximum, node) => Math.max(maximum, node.column), -1) + 1
  if (rows < 1 || columns < 1 || topology.nodes.length !== rows * columns) return false
  const increment = config.constructionIncrementMeters
  if (increment !== null && (!Number.isFinite(increment) || increment <= 0)) return false
  const wallThickness = config.wallThicknessMeters
  const minimumWidth = config.minimumPassageWidthMeters
  const requestedWidth = config.uniformCorridorWidthMeters
  const corridorWidth = requestedWidth ?? (
    increment === null ? minimumWidth : Math.ceil((minimumWidth - GEOMETRY_EPSILON_METERS) / increment) * increment
  )
  if (
    !Number.isFinite(wallThickness)
    || !Number.isFinite(minimumWidth)
    || minimumWidth <= 0
    || !Number.isFinite(config.widthMeters)
    || config.widthMeters <= 0
    || !Number.isFinite(config.depthMeters)
    || config.depthMeters <= 0
    || !Number.isFinite(corridorWidth)
    || wallThickness <= 0
    || corridorWidth < minimumWidth - GEOMETRY_EPSILON_METERS
    || !onIncrement(wallThickness, increment)
    || !onIncrement(corridorWidth, increment)
  ) return false

  const nodes = new Map(topology.nodes.map((node) => [node.id, node]))
  const usedNodes = new Set<string>()
  let exhaustive = true
  const rooms: Array<{
    assignment: ChamberAssignment
    row: number
    column: number
    dimensions: Array<{ width: number; depth: number }>
  }> = []
  for (const assignment of assignments) {
    const node = nodes.get(assignment.nodeId)
    const chamber = assignment.config
    const dimensions = chamberDimensions(chamber.areaMetersSquared, corridorWidth, increment)
    if (
      !node
      || usedNodes.has(node.id)
      || !chamber.enabled
      || dimensions.values.length === 0
      || chamber.areaMetersSquared < chamber.minimumAreaMetersSquared
      || chamber.areaMetersSquared > chamber.maximumAreaMetersSquared
    ) return false
    usedNodes.add(node.id)
    exhaustive &&= dimensions.complete
    rooms.push({ assignment, row: node.row, column: node.column, dimensions: dimensions.values })
  }
  if (increment === null && rooms.length === 1) {
    const room = rooms[0]
    const targetAspect = config.widthMeters / config.depthMeters
    const widthOffset = (columns - 1) * corridorWidth + (columns + 1) * wallThickness
    const depthOffset = (rows - 1) * corridorWidth + (rows + 1) * wallThickness
    const linear = widthOffset - targetAspect * depthOffset
    const width = (Math.sqrt(linear * linear + 4 * targetAspect * room.assignment.config.areaMetersSquared) - linear) / 2
    const depth = room.assignment.config.areaMetersSquared / width
    if (
      Number.isFinite(width)
      && Number.isFinite(depth)
      && width >= corridorWidth - GEOMETRY_EPSILON_METERS
      && depth >= corridorWidth - GEOMETRY_EPSILON_METERS
    ) room.dimensions.push({ width, depth })
  }
  let combinations = 1
  for (const room of rooms) {
    if (combinations > 4096 / room.dimensions.length) {
      exhaustive = false
      combinations = 4096
      break
    }
    combinations *= room.dimensions.length
  }
  for (let combination = 0; combination < combinations; combination += 1) {
    let remaining = combination
    const orientedRooms = rooms.map((room) => {
      const dimensions = room.dimensions[remaining % room.dimensions.length]
      remaining = Math.floor(remaining / room.dimensions.length)
      return { ...room, ...dimensions }
    })
    const columnHalves = Array.from({ length: columns }, () => corridorWidth / 2)
    const rowHalves = Array.from({ length: rows }, () => corridorWidth / 2)
    for (const room of orientedRooms) {
      columnHalves[room.column] = Math.max(columnHalves[room.column], room.width / 2)
      rowHalves[room.row] = Math.max(rowHalves[room.row], room.depth / 2)
    }
    const x = axis(columnHalves, wallThickness)
    const y = axis(rowHalves, wallThickness)
    if (
      x.size > config.widthMeters + GEOMETRY_EPSILON_METERS
      || y.size > config.depthMeters + GEOMETRY_EPSILON_METERS
    ) continue
    const chambers = orientedRooms.map(({ assignment, row, column, width, depth }) => ({
      id: assignment.config.id,
      nodeId: assignment.nodeId,
      minX: x.centers[column] - width / 2,
      maxX: x.centers[column] + width / 2,
      minY: y.centers[row] - depth / 2,
      maxY: y.centers[row] + depth / 2,
      areaMetersSquared: assignment.config.areaMetersSquared,
    }))
    if (
      !onIncrement(x.size, increment)
      || !onIncrement(y.size, increment)
      || chambers.some((room) =>
        !onIncrement(room.minX, increment) || !onIncrement(room.maxX, increment)
        || !onIncrement(room.minY, increment) || !onIncrement(room.maxY, increment),
      )
    ) continue
    yield {
      corridorWidthMeters: corridorWidth,
      wallThicknessMeters: wallThickness,
      widthMeters: x.size,
      depthMeters: y.size,
      columnCenters: x.centers,
      rowCenters: y.centers,
      columnBoundaries: x.boundaries,
      rowBoundaries: y.boundaries,
      chambers,
    }
  }
  return exhaustive
}
