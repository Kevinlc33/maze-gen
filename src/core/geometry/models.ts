import type {
  DoorType,
  EndpointPlacementPreference,
  PerimeterWall,
  Point2D,
  ResolvedEndpoint,
  StableEntity,
} from "../domain/types";

export interface StraightWall extends StableEntity {
  kind: "straight";
  start: Point2D;
  end: Point2D;
  thicknessMeters: number;
}

export interface CircularWall extends StableEntity {
  kind: "circular";
  center: Point2D;
  radiusMeters: number;
  startAngleRadians: number;
  endAngleRadians: number;
  thicknessMeters: number;
}

export type Wall = StraightWall | CircularWall;

export interface ChamberRegion extends StableEntity {
  kind: "rectangle" | "circle" | "irregular";
  areaMetersSquared: number;
  points: Point2D[];
}

export interface SolidRegion extends StableEntity {
  kind: "rectangle";
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
}

export interface DoorPortal extends StableEntity {
  kind: "portal";
  type: DoorType;
  position: Point2D;
  widthMeters: number;
  connectedRegionIds: [string, string];
  dependencies: string[];
}

export interface EntranceExit extends StableEntity {
  kind: "entrance" | "exit";
  position: Point2D;
  connectedRegionId: string;
  wall?: PerimeterWall;
}

export interface EndpointPlacementMetadata {
  preferences: {
    entrance: EndpointPlacementPreference;
    exit: EndpointPlacementPreference;
  };
  resolved: {
    entrance: ResolvedEndpoint;
    exit: ResolvedEndpoint;
  };
}

export interface PolarGridLayout {
  center: Point2D;
  radialBoundariesMeters: number[];
  angularBoundariesRadians: number[];
  ringAngularBoundariesRadians?: number[][];
  ringSectorCounts?: number[];
  corridorWidthRangeMeters?: [number, number];
  minimumAngularClearanceMeters?: number;
  gridNodeIds: Array<Array<string | null>>;
  nodeCentersById: Record<string, Point2D>;
}

export interface MazeGeometry {
  schemaVersion: "2" | "3";
  levelId: string;
  boundsWidthMeters: number;
  boundsDepthMeters: number;
  walls: Wall[];
  solidRegions: SolidRegion[];
  chambers: ChamberRegion[];
  portals: DoorPortal[];
  entrance: EntranceExit;
  exit: EntranceExit;
  endpointPlacement?: EndpointPlacementMetadata;
  polarGrid?: PolarGridLayout;
  mixedTransition?: {
    id: string;
    polarRegionId: string;
    cartesianRegionId: string;
    position: Point2D;
    normal: Point2D;
    tangent: Point2D;
    clearWidthMeters: number;
    sourceWallIds: string[];
  };
  gridAllocation?: {
    corridorWidthMeters?: number;
    corridorWidthRangeMeters?: [number, number];
    horizontalCorridorWidthMeters?: number;
    verticalCorridorWidthMeters?: number;
    columnCenters: number[];
    rowCenters: number[];
    columnBoundaries: number[];
    rowBoundaries: number[];
    gridNodeIds?: Array<Array<string | null>>;
    nodeCentersById?: Record<string, Point2D>;
    nodeBoundsById?: Record<
      string,
      {
        minX: number;
        maxX: number;
        minY: number;
        maxY: number;
      }
    >;
  };
}
