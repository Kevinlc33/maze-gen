import type { ConfigurationSnapshot } from "./configurationStore";
import type {
  CandidateAnchorMapping,
  MazeConfig,
  ProgressionConfigurationInput,
} from "../domain/types";
import type { MazeGeometry, SolidRegion } from "../geometry/models";

export function deriveCandidateSeed(
  baseSeed: string,
  candidateIndex: number,
): string {
  return `${baseSeed}:candidate:${candidateIndex.toString(36)}`;
}

export function generateRandomBaseSeed(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new Error(
      "Random seed generation is unavailable in this browser context.",
    );
  }
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function resolveGenerationSeed(
  config: Pick<MazeConfig, "seedMode" | "seed">,
  randomSeedFactory: () => string = generateRandomBaseSeed,
): string {
  const seed = config.seedMode === "random" ? randomSeedFactory() : config.seed;
  if (!seed.trim()) throw new Error("Generation seed must not be empty.");
  return seed;
}

export function deriveCandidateId(
  configuration: ConfigurationSnapshot,
  candidateIndex: number,
  algorithmVersion: string,
  anchorMappings: readonly CandidateAnchorMapping[] = [],
  solidRegions: readonly SolidRegion[] = [],
  endpointPlacement?: MazeGeometry["endpointPlacement"],
): string {
  if (!Number.isSafeInteger(candidateIndex) || candidateIndex < 0) {
    throw new RangeError(
      "Candidate index must be a non-negative safe integer.",
    );
  }
  if (!algorithmVersion)
    throw new RangeError("Candidate algorithm version is required.");
  const config = configuration.config;
  const chambers = configuration.chambers
    .map((chamber) => ({
      id: chamber.id,
      type: chamber.type,
      enabled: chamber.enabled,
      areaMetersSquared: chamber.areaMetersSquared,
      minimumAreaMetersSquared: chamber.minimumAreaMetersSquared,
      maximumAreaMetersSquared: chamber.maximumAreaMetersSquared,
    }))
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
  const progression = canonicalProgressionInput(configuration.progressionInput);
  const mappings = [...anchorMappings]
    .sort((left, right) =>
      left.anchorId < right.anchorId
        ? -1
        : left.anchorId > right.anchorId
          ? 1
          : left.kind < right.kind
            ? -1
            : left.kind > right.kind
              ? 1
              : 0,
    )
    .map((mapping) =>
      mapping.kind === "objective-location"
        ? [mapping.anchorId, mapping.kind, mapping.regionId]
        : [
            mapping.anchorId,
            mapping.kind,
            mapping.portalId,
            mapping.passageId,
            mapping.fromRegionId,
            mapping.toRegionId,
          ],
    );
  const solids = [...solidRegions]
    .map((region) => [
      region.id,
      region.kind,
      region.bounds.minX,
      region.bounds.maxX,
      region.bounds.minY,
      region.bounds.maxY,
    ])
    .sort((left, right) =>
      left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0,
    );
  const canonicalInput = JSON.stringify([
    algorithmVersion,
    candidateIndex,
    [
      config.widthMeters,
      config.depthMeters,
      config.units,
      config.topology,
      config.geometry,
      config.solvabilityMode,
      config.wallThicknessMeters,
      config.minimumPassageWidthMeters,
      config.constructionIncrementMeters,
      config.uniformCorridorWidthMeters,
      config.targetTopologyNodes,
      config.seed,
      config.entrancePlacement,
      config.exitPlacement,
      config.strategy,
      config.effort,
    ],
    chambers.map((chamber) => [
      chamber.id,
      chamber.type,
      chamber.enabled,
      chamber.areaMetersSquared,
      chamber.minimumAreaMetersSquared,
      chamber.maximumAreaMetersSquared,
    ]),
    configuration.wallPlacementPreference,
    progression,
    mappings,
    solids,
    endpointPlacement
      ? [
          endpointPlacement.resolved.entrance.wall,
          endpointPlacement.resolved.entrance.position.x,
          endpointPlacement.resolved.entrance.position.y,
          endpointPlacement.resolved.entrance.nodeId,
          endpointPlacement.resolved.exit.wall,
          endpointPlacement.resolved.exit.position.x,
          endpointPlacement.resolved.exit.position.y,
          endpointPlacement.resolved.exit.nodeId,
        ]
      : null,
  ]);
  return `candidate-${candidateIndex.toString(36)}-${stableFingerprint(canonicalInput)}`;
}

function canonicalProgressionInput(
  input: ProgressionConfigurationInput,
): unknown[] {
  if (input.status === "absent") return ["absent"];
  if (input.status === "invalid") return ["invalid", input.raw];
  const configuration = input.configuration;
  const anchors = [...configuration.anchors]
    .sort((left, right) =>
      left.id < right.id
        ? -1
        : left.id > right.id
          ? 1
          : left.kind < right.kind
            ? -1
            : left.kind > right.kind
              ? 1
              : 0,
    )
    .map(({ id, kind }) => [id, kind]);
  const objectives = [...configuration.objectives]
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    )
    .map((objective) => [
      objective.id,
      objective.anchorId,
      objective.required,
      [...objective.dependencies].sort(),
    ]);
  const portals = [...configuration.portals]
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    )
    .map((portal) => [
      portal.id,
      portal.anchorId,
      portal.type,
      [...portal.dependencies].sort(),
    ]);
  return [
    "configured",
    configuration.schemaVersion,
    configuration.mode,
    anchors,
    objectives,
    portals,
    [...configuration.exitDependencies].sort(),
    configuration.orderedRequiredObjectiveIds
      ? [...configuration.orderedRequiredObjectiveIds]
      : null,
  ];
}

export function stableFingerprint(canonicalInput: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < canonicalInput.length; index += 1) {
    hash ^= BigInt(canonicalInput.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}
