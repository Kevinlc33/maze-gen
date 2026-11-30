import type { MazeGeometry, Wall } from './models'

export function cloneWall(wall: Wall): Wall {
  return wall.kind === 'straight'
    ? { ...wall, start: { ...wall.start }, end: { ...wall.end } }
    : { ...wall, center: { ...wall.center } }
}

export function cloneGeometry(geometry: MazeGeometry): MazeGeometry {
  return {
    ...geometry,
    ...(geometry.gridAllocation ? {
      gridAllocation: {
        ...geometry.gridAllocation,
        columnCenters: [...geometry.gridAllocation.columnCenters],
        rowCenters: [...geometry.gridAllocation.rowCenters],
        columnBoundaries: [...geometry.gridAllocation.columnBoundaries],
        rowBoundaries: [...geometry.gridAllocation.rowBoundaries],
      },
    } : {}),
    walls: geometry.walls.map(cloneWall),
    chambers: geometry.chambers.map((chamber) => ({
      ...chamber,
      points: chamber.points.map((point) => ({ ...point })),
    })),
    portals: geometry.portals.map((portal) => ({
      ...portal,
      position: { ...portal.position },
      connectedRegionIds: [portal.connectedRegionIds[0], portal.connectedRegionIds[1]],
      dependencies: [...portal.dependencies],
    })),
    entrance: { ...geometry.entrance, position: { ...geometry.entrance.position } },
    exit: { ...geometry.exit, position: { ...geometry.exit.position } },
  }
}
