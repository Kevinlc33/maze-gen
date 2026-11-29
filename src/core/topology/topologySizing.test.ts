import { describe, expect, it } from 'vitest'
import { DEFAULT_CHAMBERS, DEFAULT_DIFFICULTY_WEIGHTS, DEFAULT_MAZE_CONFIG } from '../config/defaults'
import type { ConfigurationSnapshot } from '../config/configurationStore'
import { deriveTopologyDimensions } from './topologySizing'

function configurationSnapshot(
  config: Partial<typeof DEFAULT_MAZE_CONFIG> = {},
  chambers = DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
): ConfigurationSnapshot {
  return {
    config: { ...DEFAULT_MAZE_CONFIG, ...config },
    chambers,
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: 'automatic',
    progressionInput: { status: 'absent' },
    editRevision: 0,
  }
}

function noChambers() {
  return DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber, enabled: false }))
}

describe('deterministic topology sizing', () => {
  it('provides at least 100 active topology nodes with both default chambers enabled', () => {
    expect(DEFAULT_MAZE_CONFIG.targetTopologyNodes).toBe(100)
    const result = deriveTopologyDimensions(configurationSnapshot())

    expect(result.status).toBe('selected')
    if (result.status !== 'selected') throw new Error(result.message)
    expect(result.nodeCount).toBeGreaterThanOrEqual(100)
  })

  it('finds a 100-node allocation with the unchanged default physical and chamber settings', () => {
    const result = deriveTopologyDimensions(configurationSnapshot({ targetTopologyNodes: 100 }))

    expect(result.status).toBe('selected')
    if (result.status !== 'selected') throw new Error(result.message)
    expect(result.nodeCount).toBeGreaterThanOrEqual(100)
  })

  it('preserves the default 16-node target as a feasible 4-by-4 grid', () => {
    expect(deriveTopologyDimensions(configurationSnapshot())).toMatchObject({
      status: 'selected',
      rows: 4,
      columns: 4,
      nodeCount: 16,
    })
  })

  it('selects the smallest feasible grid at or above target and resolves ties deterministically', () => {
    const snapshot = configurationSnapshot(
      { targetTopologyNodes: 17 },
    )
    const first = deriveTopologyDimensions(snapshot)

    expect(first).toMatchObject({
      status: 'selected',
      rows: 4,
      columns: 5,
      nodeCount: 20,
    })
    expect(deriveTopologyDimensions(snapshot)).toEqual(first)
  })

  it('uses the approved aspect-ratio tie-break before rows and columns', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      { widthMeters: 80, depthMeters: 40 },
      noChambers(),
    ))).toMatchObject({
      status: 'selected',
      rows: 2,
      columns: 8,
      nodeCount: 16,
    })
  })

  it('resolves equal-node and equal-aspect candidates by ascending rows', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      { targetTopologyNodes: 20 },
      noChambers(),
    ))).toMatchObject({
      status: 'selected',
      rows: 4,
      columns: 5,
      nodeCount: 20,
    })
  })

  it('applies the same physical sizing constraints to each supported topology mode', () => {
    for (const topology of ['maze', 'labyrinth', 'hybrid'] as const) {
      expect(deriveTopologyDimensions(configurationSnapshot({ topology }))).toMatchObject({
        status: 'selected',
        rows: 4,
        columns: 4,
      })
    }
  })

  it('skips smaller grids whose construction coordinates cannot honor the increment', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        widthMeters: 10,
        depthMeters: 10,
        targetTopologyNodes: 9,
      },
      noChambers(),
    ))).toMatchObject({
      status: 'selected',
      rows: 2,
      columns: 5,
      nodeCount: 10,
    })
  })

  it('reports infeasibility instead of relaxing bounds, chamber fit, or target', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      { widthMeters: 3, depthMeters: 3, targetTopologyNodes: 4 },
      noChambers(),
    )).status).toBe('infeasible')
    expect(deriveTopologyDimensions(configurationSnapshot(
      { widthMeters: 20, depthMeters: 20, targetTopologyNodes: 16 },
    )).status).toBe('infeasible')
    expect(deriveTopologyDimensions(configurationSnapshot(
      { targetTopologyNodes: 1_000 },
      noChambers(),
    )).status).toBe('infeasible')

    const repeatedFinalGoals = Array.from({ length: 5 }, (_, index) => ({
      id: `final-goal-${index}`,
      type: 'final-goal' as const,
      enabled: true,
      areaMetersSquared: 16,
      minimumAreaMetersSquared: 16,
      maximumAreaMetersSquared: 64,
    }))
    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        widthMeters: 8,
        depthMeters: 8,
        targetTopologyNodes: 4,
      },
      repeatedFinalGoals,
    )).status).toBe('infeasible')
  })

  it('rejects invalid targets and physical spans at the sizing boundary', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      { targetTopologyNodes: 3 },
      noChambers(),
    )).status).toBe('infeasible')
    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        wallThicknessMeters: 0,
        minimumPassageWidthMeters: 0,
      },
      noChambers(),
    )).status).toBe('infeasible')
  })

  it('returns a resource-limit outcome for excessive physically feasible grid enumeration', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        widthMeters: 160,
        depthMeters: 80,
        wallThicknessMeters: 0.0001,
        minimumPassageWidthMeters: 0.0001,
        constructionIncrementMeters: null,
        targetTopologyNodes: 4,
      },
      noChambers(),
    )).status).toBe('resource-limit')

    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        wallThicknessMeters: 0.00000085,
        minimumPassageWidthMeters: 0.00000085,
        constructionIncrementMeters: null,
        targetTopologyNodes: 4,
      },
      noChambers(),
    )).status).toBe('resource-limit')

    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        wallThicknessMeters: 0.00000005,
        minimumPassageWidthMeters: 0.0000000500000002,
        constructionIncrementMeters: null,
        targetTopologyNodes: 4,
      },
      noChambers(),
    )).status).toBe('resource-limit')
  })

  it('bounds physical feasibility evaluation when quantization rejects many grids', () => {
    expect(deriveTopologyDimensions(configurationSnapshot(
      {
        widthMeters: 160,
        depthMeters: 80,
        constructionIncrementMeters: 0.7,
        targetTopologyNodes: 4,
      },
      noChambers(),
    )).status).toBe('resource-limit')
  })
})
