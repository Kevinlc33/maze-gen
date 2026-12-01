import type { MazeGeometry, Wall } from "./models";

export function cloneWall(wall: Wall): Wall {
  return wall.kind === "straight"
    ? { ...wall, start: { ...wall.start }, end: { ...wall.end } }
    : { ...wall, center: { ...wall.center } };
}

export function cloneGeometry(geometry: MazeGeometry): MazeGeometry {
  return {
    ...geometry,
    ...(geometry.gridAllocation
      ? {
          gridAllocation: {
            ...geometry.gridAllocation,
            columnCenters: [...geometry.gridAllocation.columnCenters],
            rowCenters: [...geometry.gridAllocation.rowCenters],
            columnBoundaries: [...geometry.gridAllocation.columnBoundaries],
            rowBoundaries: [...geometry.gridAllocation.rowBoundaries],
            ...(geometry.gridAllocation.corridorWidthRangeMeters
              ? {
                  corridorWidthRangeMeters: [
                    geometry.gridAllocation.corridorWidthRangeMeters[0],
                    geometry.gridAllocation.corridorWidthRangeMeters[1],
                  ] as [number, number],
                }
              : {}),
            ...(geometry.gridAllocation.gridNodeIds
              ? {
                  gridNodeIds: geometry.gridAllocation.gridNodeIds.map(
                    (row) => [...row],
                  ),
                }
              : {}),
            ...(geometry.gridAllocation.nodeCentersById
              ? {
                  nodeCentersById: Object.fromEntries(
                    Object.entries(geometry.gridAllocation.nodeCentersById).map(
                      ([id, point]) => [id, { ...point }],
                    ),
                  ),
                }
              : {}),
            ...(geometry.gridAllocation.nodeBoundsById
              ? {
                  nodeBoundsById: Object.fromEntries(
                    Object.entries(geometry.gridAllocation.nodeBoundsById).map(
                      ([id, bounds]) => [id, { ...bounds }],
                    ),
                  ),
                }
              : {}),
          },
        }
      : {}),
    ...(geometry.polarGrid
      ? {
          polarGrid: {
            center: { ...geometry.polarGrid.center },
            radialBoundariesMeters: [
              ...geometry.polarGrid.radialBoundariesMeters,
            ],
            angularBoundariesRadians: [
              ...geometry.polarGrid.angularBoundariesRadians,
            ],
            ...(geometry.polarGrid.ringAngularBoundariesRadians
              ? {
                  ringAngularBoundariesRadians:
                    geometry.polarGrid.ringAngularBoundariesRadians.map(
                      (boundaries) => [...boundaries],
                    ),
                }
              : {}),
            ...(geometry.polarGrid.ringSectorCounts
              ? {
                  ringSectorCounts: [
                    ...geometry.polarGrid.ringSectorCounts,
                  ],
                }
              : {}),
            ...(geometry.polarGrid.corridorWidthRangeMeters
              ? {
                  corridorWidthRangeMeters: [
                    geometry.polarGrid.corridorWidthRangeMeters[0],
                    geometry.polarGrid.corridorWidthRangeMeters[1],
                  ] as [number, number],
                }
              : {}),
            gridNodeIds: geometry.polarGrid.gridNodeIds.map((row) => [...row]),
            nodeCentersById: Object.fromEntries(
              Object.entries(geometry.polarGrid.nodeCentersById).map(
                ([id, point]) => [id, { ...point }],
              ),
            ),
          },
        }
      : {}),
    walls: geometry.walls.map(cloneWall),
    solidRegions: geometry.solidRegions.map((region) => ({
      ...region,
      bounds: { ...region.bounds },
    })),
    chambers: geometry.chambers.map((chamber) => ({
      ...chamber,
      points: chamber.points.map((point) => ({ ...point })),
    })),
    ...(geometry.mixedTransition
      ? {
          mixedTransition: {
            ...geometry.mixedTransition,
            position: { ...geometry.mixedTransition.position },
            normal: { ...geometry.mixedTransition.normal },
            tangent: { ...geometry.mixedTransition.tangent },
            sourceWallIds: [...geometry.mixedTransition.sourceWallIds],
          },
        }
      : {}),
    portals: geometry.portals.map((portal) => ({
      ...portal,
      position: { ...portal.position },
      connectedRegionIds: [
        portal.connectedRegionIds[0],
        portal.connectedRegionIds[1],
      ],
      dependencies: [...portal.dependencies],
    })),
    entrance: {
      ...geometry.entrance,
      position: { ...geometry.entrance.position },
    },
    exit: { ...geometry.exit, position: { ...geometry.exit.position } },
    ...(geometry.endpointPlacement
      ? {
          endpointPlacement: {
            preferences: {
              entrance: { ...geometry.endpointPlacement.preferences.entrance },
              exit: { ...geometry.endpointPlacement.preferences.exit },
            },
            resolved: {
              entrance: {
                ...geometry.endpointPlacement.resolved.entrance,
                position: {
                  ...geometry.endpointPlacement.resolved.entrance.position,
                },
              },
              exit: {
                ...geometry.endpointPlacement.resolved.exit,
                position: {
                  ...geometry.endpointPlacement.resolved.exit.position,
                },
              },
            },
          },
        }
      : {}),
  };
}
