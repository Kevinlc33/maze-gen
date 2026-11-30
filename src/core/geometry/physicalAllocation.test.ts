import { describe, expect, it } from 'vitest'
import { DEFAULT_CHAMBERS, DEFAULT_MAZE_CONFIG } from '../config/defaults'
import { validatePhysicalCandidate } from '../navigation/physicalNavigation'
import { generateIntendedTopology } from '../topology/generator'
import { verifySolvability } from '../verification/finiteStateVerifier'
import { constructAllocatedGeometry } from './allocatedConstruction'
import { allocatePhysicalGrid, enumeratePhysicalGridAllocations } from './physicalAllocation'
import type { MazeGeometry } from './models'

function wallContains(geometry: MazeGeometry, point: { x: number; y: number }): boolean {
  return geometry.walls.some((wall) =>
    wall.kind === 'straight'
    && point.x > Math.min(wall.start.x, wall.end.x) - wall.thicknessMeters / 2
    && point.x < Math.max(wall.start.x, wall.end.x) + wall.thicknessMeters / 2
    && point.y > Math.min(wall.start.y, wall.end.y) - wall.thicknessMeters / 2
    && point.y < Math.max(wall.start.y, wall.end.y) + wall.thicknessMeters / 2,
  )
}

function expectWallCoverage(
  geometry: MazeGeometry, minX: number, maxX: number, minY: number, maxY: number,
) {
  const xs = [minX, maxX]
  const ys = [minY, maxY]
  for (const wall of geometry.walls) {
    if (wall.kind !== 'straight') throw new Error('Expected straight walls')
    const half = wall.thicknessMeters / 2
    for (const x of [Math.min(wall.start.x, wall.end.x) - half, Math.max(wall.start.x, wall.end.x) + half]) {
      if (x > minX && x < maxX) xs.push(x)
    }
    for (const y of [Math.min(wall.start.y, wall.end.y) - half, Math.max(wall.start.y, wall.end.y) + half]) {
      if (y > minY && y < maxY) ys.push(y)
    }
  }
  xs.sort((a, b) => a - b)
  ys.sort((a, b) => a - b)
  for (let i = 1; i < xs.length; i += 1) {
    for (let j = 1; j < ys.length; j += 1) {
      if (xs[i] - xs[i - 1] > 1e-7 && ys[j] - ys[j - 1] > 1e-7) {
        expect(wallContains(geometry, { x: (xs[i] + xs[i - 1]) / 2, y: (ys[j] + ys[j - 1]) / 2 })).toBe(true)
      }
    }
  }
}

describe('physical grid allocation', () => {
  it('fills all four physical corner squares around an isolated interior corridor', () => {
    const topology = {
      ...generateIntendedTopology({ rows: 3, columns: 3, mode: 'maze', seed: 'physical-corners' }),
      edges: [],
    }
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const geometry = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, []).geometry
    if (!geometry) throw new Error('Expected physical construction')
    const x = allocation.columnCenters[1]
    const y = allocation.rowCenters[1]
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const cornerX = x + dx * (allocation.corridorWidthMeters + allocation.wallThicknessMeters) / 2
        const cornerY = y + dy * (allocation.corridorWidthMeters + allocation.wallThicknessMeters) / 2
        const half = allocation.wallThicknessMeters / 2
        expectWallCoverage(geometry, cornerX - half, cornerX + half, cornerY - half, cornerY + half)
      }
    }
    expect(wallContains(geometry, { x, y })).toBe(false)
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe('valid')
  })

  it('removes a single allocated divider without leaving a coincident wall behind', () => {
    const topology = {
      ...generateIntendedTopology({ rows: 1, columns: 2, mode: 'maze', seed: 'independent-divider' }),
      edges: [],
    }
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const geometry = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, []).geometry
    if (!geometry) throw new Error('Expected physical construction')
    const x = allocation.columnBoundaries[1]
    const y = allocation.rowCenters[0]
    const dividers = geometry.walls.filter((wall) =>
      wall.kind === 'straight'
      && Math.abs(wall.start.x - x) < 1e-7 && Math.abs(wall.end.x - x) < 1e-7
      && Math.abs(wall.start.y - y) < 1e-7 && Math.abs(wall.end.y - y) < 1e-7,
    )
    expect(dividers).toHaveLength(1)
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe('valid')
    const modified = { ...geometry, walls: geometry.walls.filter((wall) => wall.id !== dividers[0].id) }
    const connected = {
      ...topology,
      edges: [{ id: 'opened-divider', from: 'node-0-0', to: 'node-0-1', kind: 'corridor' as const }],
    }
    const physical = validatePhysicalCandidate(connected, modified, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
    expect(physical.navigation.connections).toHaveLength(1)
  })

  it('joins a perimeter opening near a corner without an undersized wall segment', () => {
    const config = { ...DEFAULT_MAZE_CONFIG, uniformCorridorWidthMeters: 3 }
    const topology = generateIntendedTopology({ rows: 1, columns: 1, mode: 'maze', seed: 'near-corner-opening' })
    const allocation = allocatePhysicalGrid(topology, config, [
      { nodeId: 'node-0-0', config: DEFAULT_CHAMBERS[0] },
    ])
    if (!allocation) throw new Error('Expected physical allocation')
    const construction = constructAllocatedGeometry(topology, config, allocation, [])
    const geometry = construction.geometry
    if (!geometry) throw new Error(JSON.stringify(construction.issues))
    expectWallCoverage(geometry, 0, 1, 0, 1.5)
    expect(wallContains(geometry, { x: 0.5, y: 1.75 })).toBe(false)
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe('valid')
  })

  it('covers the rectangular perimeter with physical wall footprints except at the two openings', () => {
    const topology = generateIntendedTopology({ rows: 4, columns: 4, mode: 'maze', seed: 'rectangular-perimeter' })
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-0-0', config: DEFAULT_CHAMBERS[0] },
      { nodeId: 'node-3-3', config: DEFAULT_CHAMBERS[2] },
    ])
    if (!allocation) throw new Error('Expected physical allocation')
    const geometry = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, []).geometry
    if (!geometry) throw new Error('Expected physical construction')
    const intervalsAt = (axis: 'x' | 'y', coordinate: number) => {
      const intervals: Array<[number, number]> = []
      for (const wall of geometry.walls) {
        if (wall.kind !== 'straight') throw new Error('Expected straight walls')
        const half = wall.thicknessMeters / 2
        const minX = Math.min(wall.start.x, wall.end.x) - half
        const maxX = Math.max(wall.start.x, wall.end.x) + half
        const minY = Math.min(wall.start.y, wall.end.y) - half
        const maxY = Math.max(wall.start.y, wall.end.y) + half
        if (axis === 'x' ? minX < coordinate && coordinate < maxX : minY < coordinate && coordinate < maxY) {
          intervals.push(axis === 'x' ? [minY, maxY] : [minX, maxX])
        }
      }
      intervals.sort((a, b) => a[0] - b[0])
      const union: Array<[number, number]> = []
      for (const [start, end] of intervals) {
        const previous = union[union.length - 1]
        if (previous && start <= previous[1] + 1e-7) previous[1] = Math.max(previous[1], end)
        else union.push([start, end])
      }
      return union
    }
    const half = allocation.wallThicknessMeters / 2
    const openingHalf = allocation.corridorWidthMeters / 2
    expect(intervalsAt('y', half)).toEqual([[0, allocation.widthMeters]])
    expect(intervalsAt('y', allocation.depthMeters - half)).toEqual([[0, allocation.widthMeters]])
    expect(intervalsAt('x', half)).toEqual([
      [0, allocation.rowCenters[0] - openingHalf],
      [allocation.rowCenters[0] + openingHalf, allocation.depthMeters],
    ])
    expect(intervalsAt('x', allocation.widthMeters - half)).toEqual([
      [0, allocation.rowCenters[3] - openingHalf],
      [allocation.rowCenters[3] + openingHalf, allocation.depthMeters],
    ])
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe('valid')
  })

  it.each([
    { minimumPassageWidthMeters: Number.NaN, uniformCorridorWidthMeters: 1 },
    { minimumPassageWidthMeters: 0, uniformCorridorWidthMeters: 1 },
    { widthMeters: Number.NaN },
    { depthMeters: Number.POSITIVE_INFINITY },
    { widthMeters: 0 },
    { depthMeters: 0 },
  ])('rejects invalid physical dimensions: %o', (changes) => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'invalid-dimensions' })
    expect(allocatePhysicalGrid(topology, { ...DEFAULT_MAZE_CONFIG, ...changes }, [])).toBeNull()
  })

  it('reports an incomplete chamber search when increment enumeration exceeds safe integers', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'unsafe-increment' })
    const search = enumeratePhysicalGridAllocations(topology, {
      ...DEFAULT_MAZE_CONFIG,
      constructionIncrementMeters: 1e-20,
    }, [{ nodeId: 'node-0-0', config: DEFAULT_CHAMBERS[0] }])
    expect(search.next()).toEqual({ done: true, value: false })
  })

  it('rejects invalid topology, construction increments, and chamber areas', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'invalid-allocation' })
    expect(allocatePhysicalGrid({ ...topology, nodes: [] }, DEFAULT_MAZE_CONFIG, [])).toBeNull()
    for (const constructionIncrementMeters of [0, Number.NaN]) {
      expect(allocatePhysicalGrid(topology, { ...DEFAULT_MAZE_CONFIG, constructionIncrementMeters }, [])).toBeNull()
    }
    for (const areaMetersSquared of [0, Number.NaN]) {
      const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared }
      expect(allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [{ nodeId: 'node-0-0', config: chamber }])).toBeNull()
    }
    const tooSmall = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 1 }
    expect(allocatePhysicalGrid(topology, {
      ...DEFAULT_MAZE_CONFIG,
      minimumPassageWidthMeters: 2,
      constructionIncrementMeters: null,
    }, [{ nodeId: 'node-0-0', config: tooSmall }])).toBeNull()
  })

  it('rejects inconsistent topology and portal assignments before constructing geometry', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'invalid-construction' })
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const outside = { ...allocation, widthMeters: DEFAULT_MAZE_CONFIG.widthMeters + 1 }
    expect(constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, outside, []).issues[0]?.code).toBe('invalid-topology')
    expect(constructAllocatedGeometry({ ...topology, nodes: topology.nodes.slice(1) }, DEFAULT_MAZE_CONFIG, allocation, [])
      .issues[0]?.code).toBe('invalid-topology')
    const nodes = topology.nodes.map((node, index) => index === 0 ? { ...node, row: 1 } : node)
    expect(constructAllocatedGeometry({ ...topology, nodes }, DEFAULT_MAZE_CONFIG, allocation, [])
      .issues[0]?.code).toBe('invalid-topology')
    const edge = topology.edges[0]
    expect(constructAllocatedGeometry({ ...topology, edges: [...topology.edges, edge] }, DEFAULT_MAZE_CONFIG, allocation, [])
      .issues[0]?.code).toBe('invalid-topology')
    expect(constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [{
      id: 'invalid', topologyEdgeId: 'missing', type: 'ordinary', dependencies: [],
    }]).issues[0]?.code).toBe('invalid-portal')
  })

  it('reports the construction decomposition limit without attempting the oversized grid', () => {
    const side = 251
    const topology = {
      mode: 'maze' as const,
      seed: 'decomposition-limit',
      nodes: Array.from({ length: side * side }, (_, index) => {
        const row = Math.floor(index / side)
        const column = index % side
        return { id: `node-${row}-${column}`, row, column, kind: 'corridor' as const, region: 'branching' as const }
      }),
      edges: [],
    }
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 1000, depthMeters: 1000 }
    const allocation = allocatePhysicalGrid(topology, config, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const result = constructAllocatedGeometry(topology, config, allocation, [])
    expect(result.geometry).toBeNull()
    expect(result.issues).toEqual([
      expect.objectContaining({ code: 'invalid-grid', message: expect.stringContaining('decomposition limit') }),
    ])
  })

  it('does not propose an exact-aspect chamber narrower than the corridor', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'narrow-aspect' })
    const search = enumeratePhysicalGridAllocations(topology, {
      ...DEFAULT_MAZE_CONFIG, widthMeters: 10, depthMeters: 1000, constructionIncrementMeters: null,
    }, [{ nodeId: 'node-0-0', config: DEFAULT_CHAMBERS[0] }])
    const first = search.next()
    expect(first.done).toBe(false)
    if (first.done) throw new Error('Expected square chamber allocation')
    const room = first.value.chambers[0]
    expect(room.maxX - room.minX).toBe(4)
    expect(room.maxY - room.minY).toBe(4)
    expect(search.next()).toEqual({ done: true, value: false })
  })

  it('places a portal on a vertical allocated passage', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'vertical-portal' })
    const edge = topology.edges.find(({ from, to }) => {
      const first = topology.nodes.find((node) => node.id === from)
      const second = topology.nodes.find((node) => node.id === to)
      return first && second && first.row !== second.row
    })
    if (!edge) throw new Error('Expected vertical topology passage')
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const result = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [{
      id: 'vertical-door', topologyEdgeId: edge.id, type: 'ordinary', dependencies: [],
    }])
    if (!result.geometry) throw new Error('Expected constructed geometry')
    const from = topology.nodes.find((node) => node.id === edge.from)
    const to = topology.nodes.find((node) => node.id === edge.to)
    if (!from || !to) throw new Error('Expected portal endpoint nodes')
    expect(result.geometry.portals[0].position).toEqual({
      x: allocation.columnCenters[from.column],
      y: allocation.rowBoundaries[Math.max(from.row, to.row)],
    })
    expect(validatePhysicalCandidate(topology, result.geometry, 1).status).toBe('valid')
  })

  it.each(['maze', 'labyrinth', 'hybrid'] as const)(
    'constructs and independently validates deterministic %s corridor geometry',
    (mode) => {
      for (const seed of ['corridor-a', 'corridor-b', 'corridor-c']) {
        const topology = generateIntendedTopology({ rows: 4, columns: 4, mode, seed })
        const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [])
        if (!allocation) throw new Error('Expected physical allocation')
        const first = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
        const second = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
        expect(first).toEqual(second)
        if (!first.geometry) throw new Error('Expected physical construction')
        const physical = validatePhysicalCandidate(topology, first.geometry, 1)
        expect(physical.status, JSON.stringify({
          mode, seed, issues: physical.navigation.issues, mismatches: physical.connectivityMismatches,
        })).toBe('valid')
      }
    },
  )

  it('constructs a nine-node corridor grid inside unused design space', () => {
    const topology = generateIntendedTopology({ rows: 3, columns: 3, mode: 'maze', seed: 'compact' })
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 10, depthMeters: 10 }
    const allocation = allocatePhysicalGrid(topology, config, [])
    expect(allocation).not.toBeNull()
    if (!allocation) throw new Error('Expected compact allocation.')
    expect([allocation.widthMeters, allocation.depthMeters]).toEqual([7, 7])
    const construction = constructAllocatedGeometry(topology, config, allocation, [])
    expect(construction.issues).toEqual([])
    if (!construction.geometry) throw new Error('Expected physical construction.')
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify({
      issues: physical.navigation.issues,
      mismatches: physical.connectivityMismatches,
    })).toBe('valid')
  })

  it('reserves the complete default chamber areas without adding subdivision nodes', () => {
    const topology = generateIntendedTopology({ rows: 10, columns: 10, mode: 'maze', seed: 'default-allocation' })
    const assignments = [
      { nodeId: 'node-0-0', config: DEFAULT_CHAMBERS[0] },
      { nodeId: 'node-9-9', config: DEFAULT_CHAMBERS[2] },
    ]
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, assignments)
    expect(allocation).not.toBeNull()
    if (!allocation) throw new Error('Expected default allocation.')
    expect(topology.nodes).toHaveLength(100)
    expect(allocation.chambers.map((room) => [
      (room.maxX - room.minX) * (room.maxY - room.minY),
      room.nodeId,
    ])).toEqual([[16, 'node-0-0'], [36, 'node-9-9']])
    expect(allocation.widthMeters).toBeLessThanOrEqual(40)
    expect(allocation.depthMeters).toBeLessThanOrEqual(40)
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    expect(construction.issues).toEqual([])
    if (!construction.geometry) throw new Error('Expected physical construction.')
    for (const wall of construction.geometry.walls) {
      if (wall.kind !== 'straight') throw new Error('Expected orthogonal walls')
      const half = wall.thicknessMeters / 2
      const surfaces = [
        Math.min(wall.start.x, wall.end.x) - half,
        Math.max(wall.start.x, wall.end.x) + half,
        Math.min(wall.start.y, wall.end.y) - half,
        Math.max(wall.start.y, wall.end.y) + half,
      ]
      for (const surface of surfaces) {
        expect(surface / 0.5).toBeCloseTo(Math.round(surface / 0.5))
      }
      expect(surfaces[0]).toBeGreaterThanOrEqual(0)
      expect(surfaces[1]).toBeLessThanOrEqual(DEFAULT_MAZE_CONFIG.widthMeters)
      expect(surfaces[2]).toBeGreaterThanOrEqual(0)
      expect(surfaces[3]).toBeLessThanOrEqual(DEFAULT_MAZE_CONFIG.depthMeters)
    }
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify({
      issues: physical.navigation.issues,
      mismatches: physical.connectivityMismatches,
    })).toBe('valid')
  })

  it('extends the entrance corridor to the perimeter when another row widens its column', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'entrance-stub' })
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-1-0', config: DEFAULT_CHAMBERS[2] },
    ])
    if (!allocation) throw new Error('Expected physical allocation')
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    if (!construction.geometry) throw new Error('Expected physical construction')
    const y = allocation.rowCenters[0]
    expect(wallContains(construction.geometry, { x: 1.1, y })).toBe(false)
    expect(wallContains(construction.geometry, { x: 1.1, y: y + 0.6 })).toBe(true)
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
    if (!physical.validatedNavigation) throw new Error('Expected verified physical navigation')
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe('solvable')
  })

  it('extends the exit corridor to the perimeter when another row widens its column', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'exit-stub' })
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-0-1', config: DEFAULT_CHAMBERS[2] },
    ])
    if (!allocation) throw new Error('Expected physical allocation')
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    if (!construction.geometry) throw new Error('Expected physical construction')
    const y = allocation.rowCenters[1]
    expect(wallContains(construction.geometry, { x: allocation.widthMeters - 1.1, y })).toBe(false)
    expect(wallContains(construction.geometry, { x: allocation.widthMeters - 1.1, y: y + 0.6 })).toBe(true)
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
    if (!physical.validatedNavigation) throw new Error('Expected verified physical navigation')
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe('solvable')
  })

  it('constructs a chamber with four distinct, physically open corridor entrances', () => {
    const topology = {
      ...generateIntendedTopology({ rows: 3, columns: 3, mode: 'maze', seed: 'four-room-entrances' }),
      edges: ['node-0-1', 'node-1-0', 'node-1-2', 'node-2-1'].map((neighbor, index) => ({
        id: `room-edge-${index}`,
        from: 'node-1-1',
        to: neighbor,
        kind: 'corridor' as const,
      })),
    }
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-1-1', config: DEFAULT_CHAMBERS[0] },
    ])
    if (!allocation) throw new Error('Expected chamber allocation')
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    if (!construction.geometry) throw new Error('Expected physical construction')
    const geometry = construction.geometry
    const room = allocation.chambers[0]
    const x = (room.minX + room.maxX) / 2
    const y = (room.minY + room.maxY) / 2
    for (const point of [
      { x: room.minX - 0.25, y }, { x: room.maxX + 0.25, y },
      { x, y: room.minY - 0.25 }, { x, y: room.maxY + 0.25 },
    ]) expect(wallContains(geometry, point)).toBe(false)
    for (const point of [
      { x: room.minX - 0.25, y: y + 1 },
      { x: room.maxX + 0.25, y: y + 1 },
      { x: x + 1, y: room.minY - 0.25 },
      { x: x + 1, y: room.maxY + 0.25 },
    ]) expect(wallContains(geometry, point)).toBe(true)
    const physical = validatePhysicalCandidate(topology, geometry, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
    expect(physical.navigation.connections).toHaveLength(4)
  })

  it('proves blocked hybrid adjacencies across space reserved by distant chambers', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 8, mode: 'hybrid', seed: DEFAULT_MAZE_CONFIG.seed })
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-0-0', config: DEFAULT_CHAMBERS[0] },
      { nodeId: 'node-1-7', config: DEFAULT_CHAMBERS[2] },
    ])
    if (!allocation) throw new Error('Expected physical allocation')
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    if (!construction.geometry) throw new Error('Expected physical construction')
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
    expect(physical.connectivityMismatches).toEqual([])
    expect(physical.boundaryEvidence).toContainEqual(expect.objectContaining({
      from: 'node-0-1',
      to: 'node-1-1',
      expectedTraversable: false,
      physicallyTraversable: false,
      barrierWitness: expect.objectContaining({ axis: 'horizontal' }),
    }))
  })

  it('uses the configured width throughout ordinary corridor interiors', () => {
    const config = { ...DEFAULT_MAZE_CONFIG, uniformCorridorWidthMeters: 2 }
    const topology = {
      ...generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'wide-corridor' }),
      edges: [{
        id: 'horizontal', from: 'node-0-0', to: 'node-0-1', kind: 'corridor' as const,
      }],
    }
    const allocation = allocatePhysicalGrid(topology, config, [])
    if (!allocation) throw new Error('Expected wide-corridor allocation')
    const construction = constructAllocatedGeometry(topology, config, allocation, [])
    if (!construction.geometry) throw new Error('Expected wide-corridor construction')
    const geometry = construction.geometry
    const x = allocation.columnBoundaries[1]
    const y = allocation.rowCenters[0]
    expect(wallContains(geometry, { x, y: y - 0.99 })).toBe(false)
    expect(wallContains(geometry, { x, y: y + 0.99 })).toBe(false)
    expect(wallContains(geometry, { x, y: y - 1.01 })).toBe(true)
    expect(wallContains(geometry, { x, y: y + 1.01 })).toBe(true)
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe('valid')
  })

  it('recognizes exact-clearance endpoints with half-metre wall thickness', () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      wallThicknessMeters: 0.5,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.5,
    }
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'wall-surfaces' })
    const allocation = allocatePhysicalGrid(topology, config, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const construction = constructAllocatedGeometry(topology, config, allocation, [])
    if (!construction.geometry) throw new Error('Expected physical construction')
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
    if (!physical.validatedNavigation) throw new Error('Expected verified physical navigation')
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe('solvable')
    expect(physical.validatedNavigation.routeMetricStatus).toBe('complete')
  })

  it('reserves a non-square chamber using increment-aligned dimensions', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'rectangular-chamber' })
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24 }
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-0-0', config: chamber },
    ])
    expect(allocation).not.toBeNull()
    if (!allocation) throw new Error('Expected rectangular chamber allocation.')
    const room = allocation.chambers[0]
    expect([room.maxX - room.minX, room.maxY - room.minY]).toEqual([4, 6])
    expect((room.maxX - room.minX) * (room.maxY - room.minY)).toBe(24)
    expect(topology.nodes).toHaveLength(4)
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    expect(construction.issues).toEqual([])
    if (!construction.geometry) throw new Error('Expected physical construction.')
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify(physical.navigation.issues)).toBe('valid')
  })

  it('does not invent increment-aligned dimensions for an incompatible chamber area', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'incompatible-area' })
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24.1 }
    expect(allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [
      { nodeId: 'node-0-0', config: chamber },
    ])).toBeNull()
  })

  it('rotates a rectangular chamber when only the rotated footprint fits', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'rotated-room' })
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 10, depthMeters: 8 }
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24 }
    const allocation = allocatePhysicalGrid(topology, config, [{ nodeId: 'node-0-0', config: chamber }])
    if (!allocation) throw new Error('Expected rotated chamber to fit')
    const room = allocation.chambers[0]
    expect([room.maxX - room.minX, room.maxY - room.minY]).toEqual([6, 4])
    expect([allocation.widthMeters, allocation.depthMeters]).toEqual([10, 8])
    const construction = constructAllocatedGeometry(topology, config, allocation, [])
    if (!construction.geometry) throw new Error('Expected rotated chamber construction')
    expect(validatePhysicalCandidate(topology, construction.geometry, 1).status).toBe('valid')
    expect(allocatePhysicalGrid(topology, config, [{ nodeId: 'node-0-0', config: chamber }]))
      .toEqual(allocation)
  })

  it('finds a less square chamber when neither orientation of the closest rectangle fits', () => {
    const topology = generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'elongated-room' })
    const config = { ...DEFAULT_MAZE_CONFIG, widthMeters: 7, depthMeters: 12 }
    const chamber = { ...DEFAULT_CHAMBERS[0], areaMetersSquared: 24 }
    const allocation = allocatePhysicalGrid(topology, config, [{ nodeId: 'node-0-0', config: chamber }])
    if (!allocation) throw new Error('Expected elongated chamber to fit')
    const room = allocation.chambers[0]
    expect([room.maxX - room.minX, room.maxY - room.minY]).toEqual([3, 8])
    expect([allocation.widthMeters, allocation.depthMeters]).toEqual([7, 12])
    const construction = constructAllocatedGeometry(topology, config, allocation, [])
    if (!construction.geometry) throw new Error('Expected elongated chamber construction')
    expect(validatePhysicalCandidate(topology, construction.geometry, 1).status).toBe('valid')
  })

  it('does not route between disconnected endpoints through exterior residual space', () => {
    const topology = {
      ...generateIntendedTopology({ rows: 2, columns: 2, mode: 'maze', seed: 'exterior-bypass' }),
      edges: [],
    }
    const allocation = allocatePhysicalGrid(topology, DEFAULT_MAZE_CONFIG, [])
    if (!allocation) throw new Error('Expected physical allocation')
    const construction = constructAllocatedGeometry(topology, DEFAULT_MAZE_CONFIG, allocation, [])
    if (!construction.geometry) throw new Error('Expected enclosed geometry')
    const physical = validatePhysicalCandidate(topology, construction.geometry, 1)
    expect(physical.status, JSON.stringify({
      issues: physical.navigation.issues,
      mismatches: physical.connectivityMismatches,
    })).toBe('valid')
    if (!physical.validatedNavigation) throw new Error('Expected verified physical navigation')
    expect(verifySolvability(physical.validatedNavigation, null).status).toBe('unsolvable')
  })
})
