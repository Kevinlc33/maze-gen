import type {
  ChamberConfig,
  MazeConfig,
  PerimeterPositionPreference,
  PerimeterWallPreference,
} from "../domain/types";

export interface ValidationIssue {
  field: string;
  message: string;
}

export function validateMazeConfig(config: MazeConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (
    !Number.isFinite(config.widthMeters) ||
    !Number.isFinite(config.depthMeters) ||
    config.widthMeters <= 0 ||
    config.depthMeters <= 0
  ) {
    issues.push({
      field: "design-area",
      message: "Width and depth must be greater than zero.",
    });
  }
  if (
    Number.isFinite(config.widthMeters) &&
    Number.isFinite(config.depthMeters) &&
    (config.widthMeters > 160 || config.depthMeters > 80)
  ) {
    issues.push({
      field: "design-area",
      message: "Maximum design area is 160 m by 80 m.",
    });
  }
  if (
    !Number.isFinite(config.wallThicknessMeters) ||
    config.wallThicknessMeters <= 0
  ) {
    issues.push({
      field: "wall-thickness",
      message: "Wall thickness must be a positive finite value.",
    });
  }
  if (
    !Number.isFinite(config.minimumPassageWidthMeters) ||
    config.minimumPassageWidthMeters <= 0
  ) {
    issues.push({
      field: "minimum-passage",
      message: "Minimum passage width must be a positive finite value.",
    });
  }
  if (
    config.uniformCorridorWidthMeters !== null &&
    (!Number.isFinite(config.uniformCorridorWidthMeters) ||
      config.uniformCorridorWidthMeters < config.minimumPassageWidthMeters)
  ) {
    issues.push({
      field: "uniform-corridor",
      message:
        "Uniform corridor width must be finite and cannot be less than minimum passage width.",
    });
  }
  if (
    config.constructionIncrementMeters !== null &&
    (!Number.isFinite(config.constructionIncrementMeters) ||
      config.constructionIncrementMeters <= 0)
  ) {
    issues.push({
      field: "construction-increment",
      message: "Construction increment must be a positive finite value.",
    });
  }
  if (
    !Number.isSafeInteger(config.targetTopologyNodes) ||
    config.targetTopologyNodes < 4
  ) {
    issues.push({
      field: "target-topology-nodes",
      message:
        "The minimum topology-node target must be an integer of at least 4.",
    });
  }
  if (config.seedMode !== "random" && config.seedMode !== "fixed") {
    issues.push({
      field: "seed-mode",
      message: "Choose random or fixed seed mode.",
    });
  }
  if (config.seedMode === "fixed" && !config.seed.trim()) {
    issues.push({
      field: "seed",
      message: "A deterministic seed is required.",
    });
  }
  const validWall = (wall: PerimeterWallPreference) =>
    wall === "north" ||
    wall === "south" ||
    wall === "east" ||
    wall === "west" ||
    wall === "random";
  const validPosition = (position: PerimeterPositionPreference) =>
    position === "start" ||
    position === "middle" ||
    position === "end" ||
    position === "random";
  if (
    !validWall(config.entrancePlacement.wall) ||
    !validPosition(config.entrancePlacement.position) ||
    !validWall(config.exitPlacement.wall) ||
    !validPosition(config.exitPlacement.position)
  ) {
    issues.push({
      field: "endpoint-placement",
      message:
        "Entrance and exit require supported perimeter wall and position preferences.",
    });
  } else if (
    config.entrancePlacement.wall !== "random" &&
    config.exitPlacement.wall !== "random" &&
    config.entrancePlacement.position !== "random" &&
    config.exitPlacement.position !== "random" &&
    config.entrancePlacement.wall === config.exitPlacement.wall &&
    config.entrancePlacement.position === config.exitPlacement.position
  ) {
    issues.push({
      field: "endpoint-placement",
      message:
        "Explicit entrance and exit preferences cannot select the same perimeter opening.",
    });
  }

  return issues;
}

export function validateChambers(chambers: ChamberConfig[]): ValidationIssue[] {
  return chambers.flatMap((chamber) => {
    if (
      !Number.isFinite(chamber.areaMetersSquared) ||
      !Number.isFinite(chamber.minimumAreaMetersSquared) ||
      !Number.isFinite(chamber.maximumAreaMetersSquared) ||
      chamber.areaMetersSquared < 16 ||
      chamber.areaMetersSquared > 64 ||
      chamber.minimumAreaMetersSquared > chamber.maximumAreaMetersSquared
    ) {
      return [
        {
          field: `chamber-${chamber.id}`,
          message:
            "Chamber area and limits must be finite, ordered, and within 16 to 64 square meters.",
        },
      ];
    }
    if (
      chamber.areaMetersSquared < chamber.minimumAreaMetersSquared ||
      chamber.areaMetersSquared > chamber.maximumAreaMetersSquared
    ) {
      return [
        {
          field: `chamber-${chamber.id}`,
          message: "Chamber area is outside its permitted range.",
        },
      ];
    }
    return [];
  });
}
