import type {
  ChamberConfig,
  DifficultyWeights,
  MazeConfig,
} from "../domain/types";

export const DEFAULT_MAZE_CONFIG: MazeConfig = {
  widthMeters: 40,
  depthMeters: 40,
  units: "m",
  topology: "maze",
  solvabilityMode: "standard-solvable",
  wallThicknessMeters: 1,
  minimumPassageWidthMeters: 1,
  maximumOrdinaryCorridorWidthMeters: null,
  constructionIncrementMeters: 0.5,
  uniformCorridorWidthMeters: null,
  targetTopologyNodes: 100,
  seedMode: "random",
  seed: "maze-default",
  entrancePlacement: { wall: "south", position: "middle" },
  exitPlacement: { wall: "north", position: "middle" },
  strategy: "generate-once",
  effort: "balanced",
};

export const DEFAULT_DIFFICULTY_WEIGHTS: DifficultyWeights = {
  minimumCompletionDistance: 20,
  decisionComplexity: 25,
  requiredBacktracking: 20,
  misleadingBranches: 25,
  progressionComplexity: 10,
};

export const DEFAULT_CHAMBERS: ChamberConfig[] = [
  {
    id: "chamber-1",
    enabled: true,
    areaMetersSquared: 16,
  },
  {
    id: "chamber-2",
    enabled: false,
    areaMetersSquared: 24,
  },
  {
    id: "chamber-3",
    enabled: true,
    areaMetersSquared: 36,
  },
];
