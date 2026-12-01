export type UnitSystem = "meters" | "feet";

export type TopologyMode = "maze" | "labyrinth" | "hybrid";

export type GeometryMode = "orthogonal" | "circular" | "mixed";

export type GenerationStrategy = "generate-once" | "optimize-preferences";

export type OptimizationEffort = "fast" | "balanced" | "thorough";

export type SeedMode = "random" | "fixed";

export type PerimeterWall = "north" | "south" | "east" | "west";

export type PerimeterWallPreference = PerimeterWall | "random";

export type PerimeterPositionPreference = "start" | "middle" | "end" | "random";

export interface EndpointPlacementPreference {
  wall: PerimeterWallPreference;
  position: PerimeterPositionPreference;
}

export interface ResolvedEndpoint {
  wall: PerimeterWall;
  position: Point2D;
  nodeId: string;
}

export type VerificationStatus =
  "solvable" | "unsolvable" | "invalid-geometry" | "verification-incomplete";

export type VerificationScope =
  "none" | "navigation-reachability" | "full-progression";

export interface VerificationProvenance {
  candidateId: string;
  algorithmVersion: string;
  configurationFingerprint: string;
  progressionFingerprint: string | null;
  progressionSchemaVersion: 1 | null;
  anchorMappingFingerprint: string | null;
}

export type ProgressionMode = "ordered" | "unordered";

export type DoorType =
  "ordinary" | "secret" | "permanently-inaccessible" | "subgoal-dependent";

export type ProgressionAnchorKind = "objective-location" | "portal-location";

export interface ProgressionAnchor extends StableEntity {
  readonly id: string;
  readonly kind: ProgressionAnchorKind;
}

export interface ProgressionObjectiveConfiguration extends StableEntity {
  readonly id: string;
  readonly anchorId: string;
  readonly required: boolean;
  readonly dependencies: readonly string[];
}

export interface ProgressionPortalConfiguration extends StableEntity {
  readonly id: string;
  readonly anchorId: string;
  readonly type: DoorType;
  readonly dependencies: readonly string[];
}

export interface ProgressionConfigurationV1 {
  readonly schemaVersion: 1;
  readonly mode: ProgressionMode;
  readonly anchors: readonly ProgressionAnchor[];
  readonly objectives: readonly ProgressionObjectiveConfiguration[];
  readonly portals: readonly ProgressionPortalConfiguration[];
  readonly exitDependencies: readonly string[];
  readonly orderedRequiredObjectiveIds?: readonly string[];
}

export type CandidateAnchorMapping =
  | {
      readonly anchorId: string;
      readonly kind: "objective-location";
      readonly regionId: string;
    }
  | {
      readonly anchorId: string;
      readonly kind: "portal-location";
      readonly portalId: string;
      readonly passageId: string;
      readonly fromRegionId: string;
      readonly toRegionId: string;
    };

export type ResolvedProgressionAnchorMapping =
  | {
      readonly anchorId: string;
      readonly kind: "objective-location";
      readonly regionId: string;
      readonly position: Point2D;
    }
  | {
      readonly anchorId: string;
      readonly kind: "portal-location";
      readonly portalId: string;
      readonly passageId: string;
      readonly connectionId: string;
      readonly position: Point2D;
    };

export interface ProgressionAnchorProvenance {
  readonly schemaVersion: 1;
  readonly anchorMappings: readonly ResolvedProgressionAnchorMapping[];
}

export type ProgressionConfigurationInput =
  | { status: "absent" }
  | { status: "configured"; configuration: ProgressionConfigurationV1 }
  | { status: "invalid"; raw: string; message: string };

export type SolvabilityMode =
  "standard-solvable" | "single-wall-addition" | "single-wall-removal";

export type WallPlacementPreference = "automatic" | "early" | "middle" | "late";

export type ChamberType = "general" | "subgoal" | "final-goal";

export interface DifficultyWeights {
  minimumCompletionDistance: number;
  decisionComplexity: number;
  requiredBacktracking: number;
  misleadingBranches: number;
  progressionComplexity: number;
}

export interface ChamberConfig extends StableEntity {
  type: ChamberType;
  enabled: boolean;
  areaMetersSquared: number;
  minimumAreaMetersSquared: number;
  maximumAreaMetersSquared: number;
}

export interface Objective extends StableEntity {
  required: boolean;
  dependencies: string[];
  completionState: "incomplete" | "complete";
}

export interface Door extends StableEntity {
  type: DoorType;
  dependencies: string[];
  clearanceMeters: number;
  openingValid: boolean;
}

export interface CandidateMetadata extends StableEntity {
  algorithmVersion: string;
  seed: string;
  verificationStatus: VerificationStatus;
  verificationScope: VerificationScope;
  verificationProvenance: VerificationProvenance | null;
  fullyVerified: boolean;
}

export interface MazeConfig {
  widthMeters: number;
  depthMeters: number;
  units: UnitSystem;
  topology: TopologyMode;
  geometry: GeometryMode;
  solvabilityMode: SolvabilityMode;
  wallThicknessMeters: number;
  minimumPassageWidthMeters: number;
  constructionIncrementMeters: number | null;
  uniformCorridorWidthMeters: number | null;
  targetTopologyNodes: number;
  seedMode: SeedMode;
  seed: string;
  entrancePlacement: EndpointPlacementPreference;
  exitPlacement: EndpointPlacementPreference;
  strategy: GenerationStrategy;
  effort: OptimizationEffort;
}

export interface StableEntity {
  id: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface MazeLevel extends StableEntity {
  name: string;
  bounds: {
    widthMeters: number;
    depthMeters: number;
  };
}
