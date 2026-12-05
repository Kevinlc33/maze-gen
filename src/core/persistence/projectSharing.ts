import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { deriveCandidateId, deriveCandidateSeed } from "../config/seed";
import type {
  AllocationOptimality,
  CandidateAnchorMapping,
} from "../domain/types";
import {
  type VerifiedCandidate,
  verifyMandatoryClosureCompletionWitness,
} from "../generation/candidatePipeline";
import { buildProductionModificationCandidates } from "../generation/productionModificationCandidates";
import { assessCounterfactualPortalBenefit } from "../generation/typedPortalSemantics";
import {
  planCandidateAnchorMappings,
  resolveCandidateAnchorMappings,
} from "../generation/progressionAnchors";
import { selectProductionWallToggle } from "../generation/productionWallToggle";
import {
  analyzeStructuralComplexity,
  type StructuralComplexityResult,
} from "../optimization/structuralComplexity";
import { analyzeDifficultyMetrics } from "../optimization/difficultyMetrics";
import { scoreDifficulty } from "../optimization/difficultyScoring";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import { validateMazeConfig, validateChambers } from "../config/validation";
import {
  preflightProgressionResourceLimitJson,
  progressionResourceLimitIssues,
  validateProgressionConfiguration,
} from "../config/progressionConfiguration";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import {
  isFullProgressionRankingEligible,
  verifySolvability,
  type ProgressionVerificationConfig,
} from "../verification/finiteStateVerifier";
import {
  buildLegalCompletionRouteWitness,
  buildVerifiedCompletionRoute,
} from "../verification/verifiedCompletionRoute";
import type { RenderedCandidate } from "../generation/browserPipelineProtocol";
import { metersToLength, unitLabel } from "../geometry/units";
import { deriveTopologyDimensions } from "../topology/topologySizing";

export const PROJECT_SCHEMA_VERSION = 3;
export const SHARE_SCHEMA_VERSION = 3;
export const MAX_SHARE_ENCODED_LENGTH = 12000;
export const MAX_SHARE_DECODED_LENGTH = 16000;

export interface PersistencePayload {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  generatorAlgorithmVersion: string;
  snapshot: ConfigurationSnapshot;
  candidate: RenderedCandidate;
}

function assertProgressionResourceBudget(
  input: ConfigurationSnapshot["progressionInput"],
): void {
  if (input.status !== "configured") return;
  const issues = progressionResourceLimitIssues(input.configuration);
  if (issues.length > 0) {
    throw new Error(issues.map(({ message }) => message).join(" "));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textEncoder(): TextEncoder {
  return new TextEncoder();
}

function encodeBase64Url(value: string): string {
  const bytes = textEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("The share payload is malformed.");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function createProjectPayload(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): PersistencePayload {
  assertProgressionResourceBudget(snapshot.progressionInput);
  // Modification impact evidence embeds full analysis states per entry and is
  // always regenerated after import, so it is not persisted.
  const persistedCandidate: RenderedCandidate = {
    ...candidate,
    modificationCandidates: {
      status: "unavailable",
      entries: [],
      reason: candidate.progression
        ? "Modification evidence must be regenerated after import."
        : "Explicit progression configuration is required.",
    },
  };
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    snapshot,
    candidate: persistedCandidate,
  };
}

export function serializeProjectJson(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): string {
  return JSON.stringify(createProjectPayload(candidate, snapshot), null, 2);
}

export interface DecodedPersistenceResult {
  snapshot: ConfigurationSnapshot;
  candidate: RenderedCandidate | null;
  candidateIndex?: number;
  candidateId?: string;
}

type PersistedCandidate = Omit<VerifiedCandidate, "navigation"> & {
  navigation: unknown;
};

function canonicalEvidence(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalEvidence);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonicalEvidence(value[key])]),
  );
}

function assertEvidenceMatches(
  label: string,
  imported: unknown,
  reconstructed: unknown,
): void {
  if (
    JSON.stringify(canonicalEvidence(imported)) !==
    JSON.stringify(canonicalEvidence(reconstructed))
  ) {
    throw new Error(`The project ${label} evidence is stale or inconsistent.`);
  }
}

function validatedCandidate(candidate: RenderedCandidate): PersistedCandidate {
  validatePersistenceCandidate(candidate);
  return candidate as unknown as PersistedCandidate;
}

export async function revalidateProjectCandidate(
  importedCandidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): Promise<RenderedCandidate> {
  const candidate = validatedCandidate(importedCandidate);
  const { metadata } = candidate;
  if (
    !Number.isSafeInteger(metadata.candidateIndex) ||
    metadata.candidateIndex < 0 ||
    metadata.id !== candidate.geometry.levelId ||
    metadata.seed !==
      deriveCandidateSeed(snapshot.config.seed, metadata.candidateIndex) ||
    candidate.topology.seed !== metadata.seed
  ) {
    throw new Error("The project candidate identity or seed is inconsistent.");
  }
  const dimensions = deriveTopologyDimensions(snapshot);
  if (
    dimensions.status !== "selected" ||
    metadata.allocationOptimality !== dimensions.allocationOptimality
  ) {
    throw new Error(
      "The project allocation optimality evidence is stale or inconsistent.",
    );
  }

  const isToggleMode = snapshot.config.solvabilityMode !== "standard-solvable";
  let baseGeometry = candidate.geometry;
  let baseTopology = candidate.topology;
  if (snapshot.config.solvabilityMode === "single-wall-removal") {
    if (!candidate.togglePair) {
      throw new Error("The project is missing its wall-toggle evidence.");
    }
    baseGeometry = candidate.togglePair.withoutWall.geometry;
    baseTopology = candidate.togglePair.withoutWall.topology;
  }

  if (
    baseGeometry.levelId !== metadata.id ||
    baseTopology.seed !== metadata.seed
  ) {
    throw new Error("The project base geometry has inconsistent provenance.");
  }

  const basePhysical = validatePhysicalCandidate(
    baseTopology,
    baseGeometry,
    snapshot.config.minimumPassageWidthMeters,
  );
  if (basePhysical.status === "incomplete") {
    throw new Error(
      "Physical navigation reconstruction reached its resource limit.",
    );
  }
  if (!basePhysical.validatedNavigation) {
    throw new Error(
      basePhysical.connectivityMismatches[0]?.message ??
        basePhysical.navigation.issues[0]?.message ??
        "The persisted physical geometry failed independent validation.",
    );
  }
  const baseNavigation = basePhysical.validatedNavigation;

  let mappings: readonly CandidateAnchorMapping[] = [];
  let progression: ProgressionVerificationConfig | null = null;
  if (snapshot.progressionInput.status === "configured") {
    const configuration = snapshot.progressionInput.configuration;
    const planning = planCandidateAnchorMappings(
      configuration,
      baseTopology,
      metadata.seed,
      baseGeometry.endpointPlacement?.resolved.entrance.nodeId ?? null,
      baseGeometry.endpointPlacement?.resolved.exit.nodeId ?? null,
    );
    if (planning.status !== "resolved") {
      throw new Error(
        `Project progression anchor ${planning.anchorId} could not be reconstructed: ${planning.reason}.`,
      );
    }
    if (baseNavigation.portals.length !== configuration.portals.length) {
      throw new Error(
        "The project portal configuration does not match its physical geometry.",
      );
    }
    const portalMappings: CandidateAnchorMapping[] = configuration.portals.map(
      (portal) => {
        const connections = baseNavigation.connections.filter(
          (connection) => connection.portalId === portal.id,
        );
        if (connections.length !== 1) {
          throw new Error(
            `Project portal ${portal.id} has no unique physical connection.`,
          );
        }
        const connection = connections[0];
        const edge = baseTopology.edges.find(
          ({ from, to }) =>
            (from === connection.fromRegionId &&
              to === connection.toRegionId) ||
            (to === connection.fromRegionId && from === connection.toRegionId),
        );
        const pair = [connection.fromRegionId, connection.toRegionId].sort();
        return {
          anchorId: portal.anchorId,
          kind: "portal-location",
          portalId: portal.id,
          passageId: edge?.id ?? `typed-${portal.id}`,
          fromRegionId: edge?.from ?? pair[0],
          toRegionId: edge?.to ?? pair[1],
        };
      },
    );
    mappings = [
      ...planning.mappings.filter(
        (mapping) => mapping.kind === "objective-location",
      ),
      ...portalMappings,
    ];
    const resolution = resolveCandidateAnchorMappings(
      configuration,
      mappings,
      baseNavigation,
    );
    if (resolution.status !== "resolved") {
      throw new Error(
        `Project progression anchor ${resolution.anchorId ?? "(unknown)"} could not be resolved: ${resolution.reason}.`,
      );
    }
    progression = resolution.progression;
  } else if (snapshot.progressionInput.status === "invalid") {
    throw new Error("The project progression configuration is invalid.");
  } else if (baseNavigation.portals.length > 0) {
    throw new Error(
      "The project has physical portals without configured progression.",
    );
  }
  assertEvidenceMatches("progression", candidate.progression, progression);

  if (
    deriveCandidateId(
      snapshot,
      metadata.candidateIndex,
      CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      mappings,
      baseGeometry.solidRegions,
      baseGeometry.endpointPlacement,
    ) !== metadata.id
  ) {
    throw new Error(
      "The project candidate identity does not match its inputs.",
    );
  }

  const baseVerification = verifySolvability(
    basePhysical.validatedNavigation,
    progression,
  );
  if (
    baseVerification.status === "verification-incomplete" ||
    baseVerification.status === "invalid-geometry"
  ) {
    throw new Error(
      `The persisted project could not be conclusively verified: ${
        "reason" in baseVerification
          ? baseVerification.reason
          : "invalid physical geometry"
      }.`,
    );
  }

  let togglePair: VerifiedCandidate["togglePair"] = null;
  if (isToggleMode) {
    if (!progression) {
      throw new Error(
        "Wall-toggle project imports require explicit progression configuration.",
      );
    }
    const toggle = selectProductionWallToggle(
      baseGeometry,
      baseTopology,
      progression,
      snapshot.config,
      snapshot.wallPlacementPreference,
      () => false,
    );
    if (toggle.status !== "complete") {
      throw new Error(
        toggle.status === "no-match"
          ? "The persisted wall-toggle state could not be independently reproduced."
          : "Wall-toggle verification reached its resource limit.",
      );
    }
    togglePair = toggle.pair;
  } else if (candidate.togglePair !== null) {
    throw new Error("The project contains unsupported wall-toggle evidence.");
  }

  const selectedState =
    snapshot.config.solvabilityMode === "single-wall-removal"
      ? togglePair!.withWall
      : snapshot.config.solvabilityMode === "single-wall-addition"
        ? togglePair?.withoutWall
        : null;
  const selectedGeometry = selectedState?.geometry ?? baseGeometry;
  const selectedTopology = selectedState?.topology ?? baseTopology;
  const selectedNavigation =
    selectedState?.navigation ?? basePhysical.validatedNavigation;
  const verification = selectedState?.verification ?? baseVerification;

  let secretFreeVerification: VerifiedCandidate["secretFreeVerification"] =
    null;
  if (progression) {
    const solvableNavigation =
      togglePair?.withoutWall.navigation ?? basePhysical.validatedNavigation;
    const solvableVerification =
      togglePair?.withoutWall.verification ?? baseVerification;
    const closure = verifyMandatoryClosureCompletionWitness(
      solvableNavigation,
      progression,
      () => false,
      solvableVerification,
    );
    if (closure.status === "verification-incomplete") {
      throw new Error(
        `Project mandatory-closure verification is incomplete: ${closure.reason}.`,
      );
    }
    if (closure.status !== "solvable") {
      throw new Error(
        "The project has no mandatory-closure completion witness.",
      );
    }
    if (
      solvableNavigation.portals.some((portal) => portal.type === "ordinary")
    ) {
      const route = buildVerifiedCompletionRoute(
        solvableNavigation,
        progression,
      );
      if (route.status !== "complete") {
        throw new Error(
          `The project canonical completion route is ${route.reason}.`,
        );
      }
      const routeConnections = new Set(
        route.steps.flatMap((step) =>
          step.kind === "passage" ? [step.connectionId] : [],
        ),
      );
      for (const portal of solvableNavigation.portals) {
        if (
          portal.type === "ordinary" &&
          !solvableNavigation.connections.some(
            (connection) =>
              connection.portalId === portal.id &&
              routeConnections.has(connection.id),
          )
        ) {
          throw new Error(
            `Project ordinary portal ${portal.id} is not on the canonical completion route.`,
          );
        }
      }
    }
    if (solvableNavigation.portals.some((portal) => portal.type === "secret")) {
      secretFreeVerification = verifySolvability(
        solvableNavigation,
        progression,
        {
          secretAvailabilityPolicy: "all-secrets-unavailable",
        },
      );
      if (secretFreeVerification.status === "verification-incomplete") {
        throw new Error(
          `Project secret-free verification is incomplete: ${secretFreeVerification.reason}.`,
        );
      }
      if (
        secretFreeVerification.status !== "solvable" ||
        !secretFreeVerification.provenance
      ) {
        throw new Error(
          "The project is not conclusively solvable with secrets unavailable.",
        );
      }
    }
    for (const portal of solvableNavigation.portals) {
      if (portal.type === "ordinary") continue;
      const benefit = assessCounterfactualPortalBenefit(
        solvableNavigation,
        portal,
        progression,
      );
      if (benefit.status === "incomplete") {
        throw new Error(
          `Project portal ${portal.id} semantic assessment is incomplete: ${benefit.reason}.`,
        );
      }
      if (benefit.status !== "eligible") {
        throw new Error(
          `Project portal ${portal.id} has no validated semantic benefit: ${benefit.reason}.`,
        );
      }
    }
  }

  if (
    selectedGeometry !== candidate.geometry &&
    JSON.stringify(canonicalEvidence(selectedGeometry)) !==
      JSON.stringify(canonicalEvidence(candidate.geometry))
  ) {
    throw new Error(
      "The persisted candidate geometry does not match its verified state.",
    );
  }
  assertEvidenceMatches("topology", candidate.topology, selectedTopology);

  if (
    verification.status !== "solvable" &&
    !(
      snapshot.config.solvabilityMode === "single-wall-removal" &&
      verification.status === "unsolvable"
    )
  ) {
    throw new Error("The persisted candidate has no publishable verification.");
  }

  const semanticBoundaryRegionIds = [
    ...new Set(progression?.objectives.map(({ regionId }) => regionId) ?? []),
  ];
  const structuralComplexity: StructuralComplexityResult =
    analyzeStructuralComplexity(selectedNavigation, semanticBoundaryRegionIds);

  let difficulty: VerifiedCandidate["difficulty"] = null;
  if (snapshot.config.strategy === "optimize-preferences") {
    if (!progression) {
      throw new Error(
        "Preference-optimized project imports require configured progression.",
      );
    }
    const evidence = buildValidatedDifficultyEvidence(
      basePhysical.validatedNavigation,
      progression,
      baseVerification,
    );
    if (evidence.status !== "complete") {
      throw new Error(
        `The project difficulty evidence is ${evidence.status}: ${evidence.reason}.`,
      );
    }
    const metrics = analyzeDifficultyMetrics(evidence.evidence);
    if (metrics.status !== "complete") {
      throw new Error(
        `The project difficulty analysis is ${metrics.status}: ${
          "reason" in metrics ? metrics.reason : "no qualifying completion"
        }.`,
      );
    }
    const score = scoreDifficulty(metrics.raw, snapshot.difficultyWeights);
    if (score.status !== "scored") {
      throw new Error(
        `The project difficulty score is invalid: ${score.field}/${score.reason}.`,
      );
    }
    difficulty = {
      scope: togglePair ? "wall-removed" : "selected",
      score,
    };
  }

  const objectiveLocations =
    progression?.objectives.flatMap((objective) => {
      const mapping = progression.provenance?.anchorMappings.find(
        (entry) =>
          entry.kind === "objective-location" &&
          entry.anchorId === objective.anchorId,
      );
      return mapping?.kind === "objective-location"
        ? [
            {
              id: objective.id,
              required: objective.required,
              position: { ...mapping.position },
            },
          ]
        : [];
    }) ?? [];
  const completionRoute = buildLegalCompletionRouteWitness(
    selectedNavigation,
    progression,
  );
  const modificationCandidates: VerifiedCandidate["modificationCandidates"] =
    progression
      ? await buildProductionModificationCandidates(
          selectedGeometry,
          selectedTopology,
          selectedNavigation,
          progression,
          snapshot.config,
          () => false,
          togglePair,
        )
      : {
          status: "unavailable",
          entries: [],
          reason: "Explicit progression configuration is required.",
        };

  const reconstructed: VerifiedCandidate = {
    metadata: {
      id: metadata.id,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      candidateIndex: metadata.candidateIndex,
      seed: metadata.seed,
      verificationStatus: verification.status,
      verificationScope: verification.scope,
      verificationProvenance: verification.provenance,
      fullyVerified:
        verification.provenance !== null &&
        isFullProgressionRankingEligible(verification, verification.provenance),
      allocationOptimality: dimensions.allocationOptimality,
    },
    geometry: selectedGeometry,
    topology: selectedTopology,
    navigation: selectedNavigation,
    verification,
    structuralComplexity,
    togglePair,
    difficulty,
    secretFreeVerification,
    progression,
    objectiveLocations,
    completionRoute,
    modificationCandidates,
  };

  assertEvidenceMatches("metadata", candidate.metadata, reconstructed.metadata);
  assertEvidenceMatches("geometry", candidate.geometry, reconstructed.geometry);
  assertEvidenceMatches(
    "navigation",
    candidate.navigation,
    reconstructed.navigation,
  );
  assertEvidenceMatches(
    "verification",
    candidate.verification,
    reconstructed.verification,
  );
  if (candidate.secretFreeVerification !== undefined) {
    assertEvidenceMatches(
      "secret-free verification",
      candidate.secretFreeVerification,
      reconstructed.secretFreeVerification,
    );
  }
  assertEvidenceMatches(
    "structural",
    candidate.structuralComplexity,
    reconstructed.structuralComplexity,
  );
  assertEvidenceMatches(
    "wall-toggle",
    candidate.togglePair,
    reconstructed.togglePair,
  );
  assertEvidenceMatches(
    "difficulty",
    candidate.difficulty,
    reconstructed.difficulty,
  );
  assertEvidenceMatches(
    "objective-location",
    candidate.objectiveLocations,
    reconstructed.objectiveLocations,
  );
  const legacyNavigationOnlyRoute =
    snapshot.progressionInput.status === "absent" &&
    candidate.completionRoute === null;
  const importedCompletionRoute: unknown = candidate.completionRoute;
  const legacyRouteAlgorithm =
    isRecord(importedCompletionRoute) &&
    (importedCompletionRoute.algorithmVersion === "completion-route-v2" ||
      importedCompletionRoute.algorithmVersion === "completion-route-v3");
  if (!legacyNavigationOnlyRoute && !legacyRouteAlgorithm) {
    assertEvidenceMatches(
      "completion-route",
      candidate.completionRoute,
      reconstructed.completionRoute,
    );
  }
  return reconstructed;
}

export function parseProjectJson(text: string): DecodedPersistenceResult {
  const resourceIssue = preflightProgressionResourceLimitJson(text, "project");
  if (resourceIssue) throw new Error(resourceIssue.message);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The project file is not valid JSON.");
  }
  if (!isRecord(value))
    throw new Error("The project file has an invalid shape.");
  if (value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported project schema version: ${String(value.schemaVersion)}.`,
    );
  }
  if (
    typeof value.generatorAlgorithmVersion !== "string" ||
    value.generatorAlgorithmVersion !== CANDIDATE_GENERATOR_ALGORITHM_VERSION
  ) {
    throw new Error("The project uses an incompatible generator version.");
  }
  if (!isRecord(value.snapshot) || !isRecord(value.candidate)) {
    throw new Error("The project file is missing configuration or geometry.");
  }

  const snapshot = value.snapshot as unknown as ConfigurationSnapshot;
  const candidate = value.candidate as unknown as RenderedCandidate;
  validatePersistenceSnapshot(snapshot);
  validatePersistenceCandidate(candidate);
  return { snapshot, candidate };
}

function validatePersistenceSnapshot(snapshot: ConfigurationSnapshot): void {
  if (
    !isRecord(snapshot.config) ||
    !Array.isArray(snapshot.chambers) ||
    !isRecord(snapshot.difficultyWeights) ||
    !isRecord(snapshot.progressionInput)
  ) {
    throw new Error("The project configuration is invalid.");
  }
  assertProgressionResourceBudget(snapshot.progressionInput);
  if (
    !["automatic", "early", "middle", "late"].includes(
      snapshot.wallPlacementPreference,
    ) ||
    !Number.isSafeInteger(snapshot.editRevision) ||
    snapshot.editRevision < 0
  ) {
    throw new Error("The project configuration metadata is invalid.");
  }
  if (
    snapshot.progressionInput.status !== "absent" &&
    snapshot.progressionInput.status !== "configured"
  ) {
    throw new Error("The project progression configuration is invalid.");
  }
  const issues = [
    ...validateMazeConfig(snapshot.config),
    ...validateChambers(snapshot.chambers.map((chamber) => ({ ...chamber }))),
  ];
  if (
    snapshot.progressionInput.status === "configured" &&
    validateProgressionConfiguration(snapshot.progressionInput.configuration)
      .length > 0
  ) {
    issues.push({
      field: "progression",
      message: "The persisted progression configuration is invalid.",
    });
  }
  if (issues.length > 0) {
    throw new Error(
      `The project configuration is invalid: ${issues
        .map((issue) => issue.message)
        .join(" ")}`,
    );
  }
}

function validatePersistenceCandidate(candidate: RenderedCandidate): void {
  if (
    !isRecord(candidate as unknown) ||
    !isRecord(candidate.metadata) ||
    !isRecord(candidate.geometry) ||
    !isRecord(candidate.topology)
  ) {
    throw new Error("The project candidate has an invalid shape.");
  }
  const geometry = candidate.geometry as unknown as {
    schemaVersion?: unknown;
    boundsWidthMeters?: unknown;
    boundsDepthMeters?: unknown;
  };
  if (geometry.schemaVersion !== "2" && geometry.schemaVersion !== "3") {
    throw new Error("The project geometry schema is unsupported.");
  }
  if (
    typeof geometry.boundsWidthMeters !== "number" ||
    !Number.isFinite(geometry.boundsWidthMeters) ||
    geometry.boundsWidthMeters <= 0 ||
    typeof geometry.boundsDepthMeters !== "number" ||
    !Number.isFinite(geometry.boundsDepthMeters) ||
    geometry.boundsDepthMeters <= 0
  ) {
    throw new Error("The project geometry contains invalid dimensions.");
  }
  if (
    candidate.metadata.algorithmVersion !==
    CANDIDATE_GENERATOR_ALGORITHM_VERSION
  ) {
    throw new Error(
      "The project candidate uses incompatible algorithm versions.",
    );
  }
  if (
    candidate.metadata.allocationOptimality !== "proven-optimal" &&
    candidate.metadata.allocationOptimality !== "best-known"
  ) {
    throw new Error("The project allocation optimality evidence is invalid.");
  }
  const geometryRecord = candidate.geometry as unknown as {
    walls?: unknown[];
    solidRegions?: unknown[];
    chambers?: unknown[];
    portals?: unknown[];
  };
  if (
    !Array.isArray(geometryRecord.walls) ||
    !Array.isArray(geometryRecord.solidRegions) ||
    !Array.isArray(geometryRecord.chambers) ||
    !Array.isArray(geometryRecord.portals) ||
    !Array.isArray(candidate.topology.nodes) ||
    !Array.isArray(candidate.topology.edges)
  ) {
    throw new Error("The project candidate is missing physical geometry data.");
  }
  if (
    geometryRecord.walls.some(
      (wall) => isRecord(wall) && wall.kind !== "straight",
    )
  ) {
    throw new Error(
      "The project contains unsupported curved or mixed geometry.",
    );
  }
}

export function encodeSharePayload(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): string {
  assertProgressionResourceBudget(snapshot.progressionInput);
  const candidateIndex =
    typeof candidate.metadata.candidateIndex === "number"
      ? candidate.metadata.candidateIndex
      : null;
  if (
    candidateIndex === null ||
    !Number.isSafeInteger(candidateIndex) ||
    candidateIndex < 0
  ) {
    throw new Error(
      "The completed design has no reproducible candidate index.",
    );
  }
  const payload = JSON.stringify({
    schemaVersion: SHARE_SCHEMA_VERSION,
    generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    snapshot,
    candidateIndex,
    candidateId: candidate.metadata.id,
  });
  if (
    payload.length > MAX_SHARE_DECODED_LENGTH ||
    encodeBase64Url(payload).length > MAX_SHARE_ENCODED_LENGTH
  ) {
    throw new Error("The completed design exceeds the share payload limits.");
  }
  return encodeBase64Url(payload);
}

export function decodeSharePayload(encoded: string): DecodedPersistenceResult {
  if (encoded.length > MAX_SHARE_ENCODED_LENGTH) {
    throw new Error("The share payload exceeds the encoded size limit.");
  }
  const decoded = decodeBase64Url(encoded);
  if (decoded.length > MAX_SHARE_DECODED_LENGTH) {
    throw new Error("The share payload exceeds the decoded size limit.");
  }
  const resourceIssue = preflightProgressionResourceLimitJson(
    decoded,
    "project",
  );
  if (resourceIssue) throw new Error(resourceIssue.message);
  let value: unknown;
  try {
    value = JSON.parse(decoded);
  } catch {
    throw new Error("The share payload is not valid JSON.");
  }
  if (!isRecord(value))
    throw new Error("The share payload has an invalid shape.");
  if (value.schemaVersion !== SHARE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported share schema version: ${String(value.schemaVersion)}.`,
    );
  }
  if (
    typeof value.generatorAlgorithmVersion !== "string" ||
    value.generatorAlgorithmVersion !== CANDIDATE_GENERATOR_ALGORITHM_VERSION
  ) {
    throw new Error("The share link uses an incompatible generator version.");
  }
  if (!isRecord(value.snapshot)) {
    throw new Error("The share payload is missing configuration.");
  }
  if (
    !Number.isSafeInteger(value.candidateIndex) ||
    (value.candidateIndex as number) < 0 ||
    typeof value.candidateId !== "string"
  ) {
    throw new Error(
      "The share payload has invalid candidate reconstruction values.",
    );
  }
  const snapshot = value.snapshot as unknown as ConfigurationSnapshot;
  validatePersistenceSnapshot(snapshot);
  return {
    snapshot,
    candidate: null as unknown as RenderedCandidate,
    candidateIndex: value.candidateIndex as number,
    candidateId: value.candidateId,
  };
}

export function createShareUrl(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
  baseUrl: string = window.location.href,
): string {
  const url = new URL(baseUrl);
  url.hash = `maze=${encodeSharePayload(candidate, snapshot)}`;
  return url.toString();
}

export function readSharePayloadFromUrl(
  url: string = window.location.href,
): DecodedPersistenceResult | null {
  const parsed = new URL(url);
  const payload = parsed.hash.startsWith("#maze=")
    ? parsed.hash.slice("#maze=".length)
    : "";
  return payload ? decodeSharePayload(payload) : null;
}

export function createShareText(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
  shareUrl: string,
): string {
  const unit = snapshot.config.units;
  const width = metersToLength(candidate.geometry.boundsWidthMeters, unit);
  const depth = metersToLength(candidate.geometry.boundsDepthMeters, unit);
  const topology = snapshot.config.topology;
  const verified = candidate.metadata.verificationStatus;
  const verificationScope = candidate.metadata.verificationScope;
  const allocationOptimality: AllocationOptimality =
    candidate.metadata.allocationOptimality;
  const strategy = snapshot.config.strategy;
  const progression =
    snapshot.progressionInput.status === "configured"
      ? snapshot.progressionInput.configuration
      : null;
  const requiredObjectives = progression
    ? progression.objectives.filter((objective) => objective.required).length
    : 0;
  const optionalObjectives = progression
    ? progression.objectives.filter((objective) => !objective.required).length
    : 0;
  const progressionSummary =
    snapshot.progressionInput.status === "absent"
      ? "progression absent"
      : snapshot.progressionInput.status === "invalid"
        ? "progression invalid"
        : `${requiredObjectives} required / ${optionalObjectives} optional objectives`;
  const portalCount = progression?.portals.length ?? 0;
  const challengeSummary =
    snapshot.progressionInput.status === "configured"
      ? `${progressionSummary}; ${portalCount} portals`
      : `${progressionSummary}; no portal configuration`;

  let optimizationSummary =
    strategy === "optimize-preferences"
      ? `strategy: optimize-preferences; effort: ${snapshot.config.effort}`
      : "strategy: generate-once";
  if (candidate.difficulty) {
    optimizationSummary += `; verified difficulty: ${candidate.difficulty.score.score.toPrecision(
      7,
    )} (${candidate.difficulty.scope === "wall-removed" ? "wall-removed evaluated state" : "selected state"})`;
  } else {
    optimizationSummary += "; verified difficulty: unavailable";
  }

  let wallToggleSummary = "wall-toggle: none";
  if (candidate.togglePair) {
    if (snapshot.config.solvabilityMode === "single-wall-addition") {
      wallToggleSummary = `wall-toggle: evaluated wall-absent state (${candidate.togglePair.withoutWall.verification.status}); wall-present counterpart (${candidate.togglePair.withWall.verification.status})`;
    } else if (snapshot.config.solvabilityMode === "single-wall-removal") {
      wallToggleSummary = `wall-toggle: evaluated wall-present state (${candidate.togglePair.withWall.verification.status}); wall-removed counterpart (${candidate.togglePair.withoutWall.verification.status})`;
    } else {
      wallToggleSummary = "wall-toggle: verified pair available";
    }
  }

  return `Maze and Labyrinth Studio - ${width.toPrecision(7)} ${unitLabel(unit)} x ${depth.toPrecision(7)} ${unitLabel(unit)}; ${topology} / orthogonal; ${challengeSummary}; ${candidate.topology.nodes.length} topology nodes; physical allocation: ${allocationOptimality}; verification: ${verified} (${verificationScope}); ${optimizationSummary}; ${wallToggleSummary}. ${shareUrl}`;
}

export function downloadTextFile(
  text: string,
  fileName: string,
  mimeType: string,
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
