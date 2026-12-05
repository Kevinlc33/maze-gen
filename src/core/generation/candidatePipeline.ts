import type { CandidateMetadata, MazeConfig } from "../domain/types";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import {
  cloneProgressionConfigurationInput,
  progressionResourceLimitIssues,
  validateProgressionConfiguration,
} from "../config/progressionConfiguration";
import { deriveCandidateId, deriveCandidateSeed } from "../config/seed";
import { validateChambers, validateMazeConfig } from "../config/validation";
import { cloneGeometry } from "../geometry/clone";
import type { MazeGeometry } from "../geometry/models";
import {
  validatePhysicalCandidate,
  type ValidatedNavigationArtifact,
} from "../navigation/physicalNavigation";
import type { IntendedTopology } from "../topology/generator";
import { deriveTopologyDimensions } from "../topology/topologySizing";
import {
  finalizeOrdinaryPortalMappings,
  resolveCandidateAnchorMappings,
} from "./progressionAnchors";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { assessCounterfactualPortalBenefit } from "./typedPortalSemantics";
import {
  authoredMandatoryObjectiveClosure,
  hasMatchingFullProgressionProvenance,
  isFullProgressionRankingEligible,
  verifySolvability,
  type ProgressionVerificationConfig,
  type SolvabilityResult,
} from "../verification/finiteStateVerifier";
export { authoredMandatoryObjectiveClosure } from "../verification/finiteStateVerifier";
import { analyzeDifficultyMetrics } from "../optimization/difficultyMetrics";
import {
  compareDifficultyRankEntries,
  scoreDifficulty,
  type DifficultyScoreResult,
} from "../optimization/difficultyScoring";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import {
  analyzeStructuralComplexity,
  createStructuralComplexityCacheKey,
  StructuralComplexityCache,
  type StructuralComplexityResult,
} from "../optimization/structuralComplexity";
import {
  StaleWorkerJobError,
  WorkerExecutionError,
  WorkerJobScheduler,
  type WorkerPort,
  type WorkerProgress,
} from "../workers/jobScheduler";
import {
  type CandidateBuildPayload,
  type CandidateBuildResult,
} from "./candidateWorker";
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import {
  selectProductionWallToggle,
  type VerifiedTogglePair,
} from "./productionWallToggle";
import {
  buildProductionModificationCandidates,
  type ModificationCandidates,
} from "./productionModificationCandidates";
import {
  buildLegalCompletionRouteWitness,
  buildVerifiedCompletionRoute,
  type CompletionRouteResult,
} from "../verification/verifiedCompletionRoute";

export interface VerifiedCandidate {
  metadata: CandidateMetadata;
  geometry: MazeGeometry;
  topology: IntendedTopology;
  navigation: ValidatedNavigationArtifact;
  verification: Extract<
    SolvabilityResult,
    { status: "solvable" | "unsolvable" }
  >;
  structuralComplexity: StructuralComplexityResult;
  togglePair: VerifiedTogglePair | null;
  difficulty: {
    scope: "selected" | "wall-removed";
    score: Extract<DifficultyScoreResult, { status: "scored" }>;
  } | null;
  secretFreeVerification?: SolvabilityResult | null;
  progression: ProgressionVerificationConfig | null;
  objectiveLocations: Array<{
    id: string;
    required: boolean;
    position: { x: number; y: number };
  }>;
  completionRoute: CompletionRouteResult | null;
  modificationCandidates: ModificationCandidates;
}

export type CandidatePipelineOutcome =
  | {
      status: "complete";
      candidate: VerifiedCandidate;
      configuration: ConfigurationSnapshot;
      jobRevision: number;
    }
  | {
      status: "no-qualifying-candidate";
      message: string;
      jobRevision: number;
    }
  | {
      status: "incomplete";
      reason: "cancelled" | "superseded" | "resource-exhausted";
      message?: string;
      bestCandidate?: VerifiedCandidate;
      jobRevision: number;
    }
  | {
      status: "failed";
      message: string;
      jobRevision: number;
    };

export interface CandidatePipelineOptions {
  createWorker: () => WorkerPort<CandidateBuildPayload, CandidateBuildResult>;
  maximumWorkers: number;
  candidateCount?: number;
  onStart?: () => void;
  onProgress?: (progress: CandidatePipelineProgress) => void;
  onPublish: (
    candidate: VerifiedCandidate,
    configuration: ConfigurationSnapshot,
  ) => void;
  onIncomplete: (message: string) => void;
  onCancel?: () => void;
  onFailure?: (message: string) => void;
}

export interface CandidatePipelineProgress extends WorkerProgress {
  jobRevision: number;
  candidateStatus: NonNullable<WorkerProgress["candidateStatus"]>;
  candidateCounts: NonNullable<WorkerProgress["candidateCounts"]>;
}

interface ActiveRun {
  revision: number;
  terminalReason: "cancelled" | "superseded" | "failed" | null;
  candidateStatus: NonNullable<WorkerProgress["candidateStatus"]>;
  candidateCounts: {
    screened: number;
    scopeProvenanceVerified: number;
    selected: number;
  };
  latestProgress: WorkerProgress | null;
}

type IncompleteReason = Extract<
  CandidatePipelineOutcome,
  { status: "incomplete" }
>["reason"];

function candidateCountFor(config: MazeConfig): number {
  if (config.strategy === "generate-once") return 1;
  if (config.effort === "fast") return 10;
  if (config.effort === "thorough") return 200;
  return 50;
}

export function verifyMandatoryClosureCompletionWitness(
  navigation: ValidatedNavigationArtifact,
  progression: ProgressionVerificationConfig,
  isCancelled: () => boolean = () => false,
  knownFullProgressionWitness?: SolvabilityResult,
): SolvabilityResult {
  const closure = authoredMandatoryObjectiveClosure(progression);
  if (
    closure.size === progression.objectives.length &&
    knownFullProgressionWitness &&
    hasMatchingFullProgressionProvenance(
      navigation,
      progression,
      knownFullProgressionWitness,
    )
  ) {
    // When every configured action is in the closure, this witness is already closure-only.
    return knownFullProgressionWitness;
  }
  return verifySolvability(navigation, progression, {
    secretAvailabilityPolicy: "configured-secrets-available",
    isCancelled,
    availableObjectiveActionIds: [...closure],
  });
}

function snapshotConfiguration(
  snapshot: ConfigurationSnapshot,
): ConfigurationSnapshot {
  return Object.freeze({
    config: Object.freeze({ ...snapshot.config }),
    chambers: Object.freeze(
      snapshot.chambers.map((chamber) => Object.freeze({ ...chamber })),
    ),
    difficultyWeights: Object.freeze({ ...snapshot.difficultyWeights }),
    wallPlacementPreference: snapshot.wallPlacementPreference,
    progressionInput: cloneProgressionConfigurationInput(
      snapshot.progressionInput,
    ),
    editRevision: snapshot.editRevision,
  });
}

function normalizeAbsentProgressionForOptimization(
  snapshot: ConfigurationSnapshot,
): ConfigurationSnapshot {
  if (
    snapshot.config.strategy !== "optimize-preferences" ||
    snapshot.progressionInput.status !== "absent"
  ) {
    return snapshot;
  }
  return snapshotConfiguration({
    ...snapshot,
    progressionInput: {
      status: "configured",
      configuration: {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [],
        objectives: [],
        portals: [],
        exitDependencies: [],
      },
    },
  });
}

function invalidConfigurationMessage(
  snapshot: ConfigurationSnapshot,
): string | null {
  const issues = [
    ...validateMazeConfig(snapshot.config),
    ...validateChambers(snapshot.chambers.map((chamber) => ({ ...chamber }))),
  ];
  const weightValidation = scoreDifficulty(
    {
      distanceMeters: 0,
      decisionComplexityBits: 0,
      requiredBacktrackingMeters: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    },
    snapshot.difficultyWeights,
  );
  if (weightValidation.status === "invalid") {
    issues.push({
      field: "difficulty-weights",
      message: `Invalid difficulty weights: ${weightValidation.reason}.`,
    });
  }
  if (snapshot.progressionInput.status === "invalid") {
    issues.push({
      field: "progression",
      message: snapshot.progressionInput.message,
    });
  } else if (snapshot.progressionInput.status === "configured") {
    issues.push(
      ...validateProgressionConfiguration(
        snapshot.progressionInput.configuration,
      ),
    );
  } else if (snapshot.progressionInput.status !== "absent") {
    issues.push({
      field: "progression",
      message:
        "Progression input must be absent, configured, or explicitly invalid.",
    });
  }
  if (
    snapshot.config.topology !== "maze" &&
    snapshot.config.topology !== "labyrinth" &&
    snapshot.config.topology !== "hybrid"
  ) {
    issues.push({
      field: "topology",
      message: "A supported topology mode is required.",
    });
  }
  if (
    !["mm", "cm", "m", "km", "in", "ft", "yd", "mi"].includes(
      snapshot.config.units,
    )
  ) {
    issues.push({
      field: "units",
      message: "A supported unit system is required.",
    });
  }
  if (
    snapshot.config.strategy !== "generate-once" &&
    snapshot.config.strategy !== "optimize-preferences"
  ) {
    issues.push({
      field: "strategy",
      message: "A supported generation strategy is required.",
    });
  }
  if (
    snapshot.config.effort !== "fast" &&
    snapshot.config.effort !== "balanced" &&
    snapshot.config.effort !== "thorough"
  ) {
    issues.push({
      field: "effort",
      message: "A supported optimization effort is required.",
    });
  }
  if (
    ![
      "standard-solvable",
      "single-wall-addition",
      "single-wall-removal",
    ].includes(snapshot.config.solvabilityMode)
  ) {
    issues.push({
      field: "solvability-mode",
      message: "A supported solvability mode is required.",
    });
  }
  if (
    snapshot.config.solvabilityMode !== "standard-solvable" &&
    snapshot.progressionInput.status === "absent"
  ) {
    issues.push({
      field: "progression",
      message:
        "Single-wall toggle modes require explicit progression configuration.",
    });
  }
  if (
    snapshot.wallPlacementPreference !== "automatic" &&
    snapshot.wallPlacementPreference !== "early" &&
    snapshot.wallPlacementPreference !== "middle" &&
    snapshot.wallPlacementPreference !== "late"
  ) {
    issues.push({
      field: "wall-placement-preference",
      message: "A supported wall placement preference is required.",
    });
  }
  if (
    !Number.isSafeInteger(snapshot.editRevision) ||
    snapshot.editRevision < 0
  ) {
    issues.push({
      field: "configuration-revision",
      message:
        "Configuration edit revision must be a non-negative safe integer.",
    });
  }
  const chamberIds = new Set<string>();
  for (const chamber of snapshot.chambers) {
    if (!chamber.id.trim() || chamberIds.has(chamber.id)) {
      issues.push({
        field: "chambers",
        message:
          "Enabled and disabled chamber identifiers must be non-empty and unique.",
      });
      break;
    }
    chamberIds.add(chamber.id);
  }
  return issues.length > 0
    ? issues.map(({ message }) => message).join(" ")
    : null;
}

function incompleteOutcome(
  reason: IncompleteReason,
  jobRevision: number,
  message?: string,
  bestCandidate?: VerifiedCandidate,
): CandidatePipelineOutcome {
  return {
    status: "incomplete",
    reason,
    ...(message ? { message } : {}),
    ...(bestCandidate ? { bestCandidate } : {}),
    jobRevision,
  };
}

function cancellationReason(run: ActiveRun): "cancelled" | "superseded" | null {
  return run.terminalReason === "cancelled" ||
    run.terminalReason === "superseded"
    ? run.terminalReason
    : null;
}

export function createCandidatePipeline(options: CandidatePipelineOptions) {
  const scheduler = new WorkerJobScheduler(
    options.createWorker,
    options.maximumWorkers,
  );
  const configuredCandidateCount = options.candidateCount;
  if (
    configuredCandidateCount !== undefined &&
    (!Number.isSafeInteger(configuredCandidateCount) ||
      configuredCandidateCount < 1)
  ) {
    throw new RangeError("Candidate count must be a positive safe integer.");
  }
  let activeRun: ActiveRun | null = null;
  let hasSubmitted = false;
  let disposed = false;
  const structuralComplexityCache = new StructuralComplexityCache();

  const resourceExhausted = (
    run: ActiveRun,
    message: string,
    bestCandidate?: VerifiedCandidate,
  ): CandidatePipelineOutcome => {
    reportStatus(run, "exhausted");
    options.onIncomplete(message);
    return incompleteOutcome(
      "resource-exhausted",
      run.revision,
      message,
      bestCandidate,
    );
  };

  const report = (progress: WorkerProgress, jobRevision: number) => {
    const run = activeRun?.revision === jobRevision ? activeRun : null;
    if (run) run.latestProgress = progress;
    options.onProgress?.({
      ...progress,
      jobRevision,
      candidateStatus: run?.candidateStatus ?? "evaluating",
      candidateCounts: run?.candidateCounts ?? {
        screened: 0,
        scopeProvenanceVerified: 0,
        selected: 0,
      },
    });
  };

  const reportStatus = (
    run: ActiveRun,
    status: NonNullable<WorkerProgress["candidateStatus"]>,
  ) => {
    run.candidateStatus = status;
    if (run.latestProgress) {
      options.onProgress?.({
        ...run.latestProgress,
        jobRevision: run.revision,
        candidateStatus: run.candidateStatus,
        candidateCounts: { ...run.candidateCounts },
      });
    }
  };

  async function execute(
    configuration: ConfigurationSnapshot,
    run: ActiveRun,
    totalCandidates: number,
    reconstructionCandidateIndex: number | null = null,
  ): Promise<CandidatePipelineOutcome> {
    let bestCandidate: VerifiedCandidate | undefined;
    try {
      report(
        {
          stage: "candidate-generation",
          completedCandidates: 0,
          totalCandidates,
          completedWork: null,
          totalWork: null,
        },
        run.revision,
      );
      const dimensions = deriveTopologyDimensions(configuration);
      if (dimensions.status === "resource-limit") {
        return resourceExhausted(run, dimensions.message);
      }
      if (dimensions.status === "infeasible") {
        options.onFailure?.(dimensions.message);
        reportStatus(run, "failed");
        return {
          status: "failed",
          message: dimensions.message,
          jobRevision: run.revision,
        };
      }
      const completedBuilds = { count: 0 };
      const evaluatedCandidates = { count: 0 };
      const rejectionReasons: string[] = [];
      const optimizing =
        configuration.config.strategy === "optimize-preferences";
      const rankedCandidates: Array<{
        candidate: VerifiedCandidate;
        score: number;
      }> = [];
      let bestRankedCandidate: {
        candidate: VerifiedCandidate;
        score: number;
      } | null = null;
      let nextCandidateIndex = reconstructionCandidateIndex ?? 0;
      let resourceLimitMessage: string | null = null;
      let generatedCandidate: VerifiedCandidate | null = null;

      const evaluateBuiltCandidate = (
        index: number,
        outcome: Awaited<ReturnType<typeof scheduler.submit>>,
      ): void => {
        if (outcome.status === "incomplete") {
          resourceLimitMessage =
            outcome.message ??
            "Candidate construction exhausted its available resources.";
          return;
        }
        const result = outcome.result;
        if (result.portalPlacementFailure === "resource-limit") {
          resourceLimitMessage =
            result.issues[0] ??
            "Typed portal placement exhausted its resource budget.";
          return;
        }
        run.candidateCounts.screened += 1;
        run.candidateStatus = "screened";
        report(
          {
            stage: "geometry-validation",
            completedCandidates: evaluatedCandidates.count,
            totalCandidates,
            completedWork: null,
            totalWork: null,
          },
          run.revision,
        );
        if (
          result.candidateIndex !== index ||
          result.seed !==
            deriveCandidateSeed(configuration.config.seed, index) ||
          result.algorithmVersion !== CANDIDATE_GENERATOR_ALGORITHM_VERSION ||
          result.topology.seed !== result.seed ||
          !result.geometry ||
          result.geometry.levelId !==
            deriveCandidateId(
              configuration,
              index,
              CANDIDATE_GENERATOR_ALGORITHM_VERSION,
              result.anchorMappings,
              result.geometry.solidRegions,
              result.geometry.endpointPlacement,
            )
        ) {
          rejectionReasons.push(
            result.issues[0] ??
              `Candidate ${index} returned inconsistent identity or geometry data.`,
          );
          return;
        }

        let geometry = cloneGeometry(result.geometry);
        let physical = validatePhysicalCandidate(
          result.topology,
          geometry,
          configuration.config.minimumPassageWidthMeters,
        );
        if (physical.status === "incomplete") {
          resourceLimitMessage =
            "Physical navigation reconstruction exhausted its resource limit.";
          return;
        }
        if (physical.status !== "valid" || !physical.validatedNavigation) {
          rejectionReasons.push(
            physical.connectivityMismatches[0]?.message ??
              physical.navigation.issues[0]?.message ??
              `Candidate ${index} failed physical navigation validation.`,
          );
          return;
        }

        let progression: ProgressionVerificationConfig | null = null;
        if (configuration.progressionInput.status === "configured") {
          const resolution = resolveCandidateAnchorMappings(
            configuration.progressionInput.configuration,
            result.anchorMappings,
            physical.validatedNavigation,
          );
          if (resolution.status !== "resolved") {
            rejectionReasons.push(
              `Candidate ${index} anchor ${resolution.anchorId ?? "(unknown)"} could not be resolved: ${resolution.reason}.`,
            );
            return;
          }
          progression = resolution.progression;
        }

        report(
          {
            stage: "solvability-verification",
            completedCandidates: index,
            totalCandidates,
            completedWork: null,
            totalWork: null,
          },
          run.revision,
        );
        let verification = verifySolvability(
          physical.validatedNavigation,
          progression,
          {
            isCancelled: () =>
              run.terminalReason === "cancelled" ||
              run.terminalReason === "superseded",
          },
        );
        if (verification.status === "verification-incomplete") {
          resourceLimitMessage =
            "Formal solvability verification did not complete.";
          return;
        }
        if (verification.status !== "solvable") {
          rejectionReasons.push(
            verification.status === "unsolvable"
              ? `Candidate ${index} was exhaustively verified as unsolvable.`
              : `Candidate ${index} could not be formally verified.`,
          );
          return;
        }
        if (
          verification.provenance &&
          isFullProgressionRankingEligible(
            verification,
            verification.provenance,
          )
        ) {
          run.candidateCounts.scopeProvenanceVerified += 1;
          reportStatus(run, "scope-provenance-verified");
        }

        let togglePair: VerifiedTogglePair | null = null;
        if (configuration.config.solvabilityMode !== "standard-solvable") {
          if (!progression) {
            rejectionReasons.push(
              `Candidate ${index} has no progression for wall-toggle verification.`,
            );
            return;
          }
          const toggle = selectProductionWallToggle(
            geometry,
            result.topology,
            progression,
            configuration.config,
            configuration.wallPlacementPreference,
            () =>
              run.terminalReason === "cancelled" ||
              run.terminalReason === "superseded",
          );
          if (toggle.status === "incomplete") {
            if (toggle.reason === "resource-limit") {
              resourceLimitMessage =
                "Wall-toggle candidate analysis exhausted its resource limit.";
            }
            return;
          }
          if (toggle.status === "no-match") {
            rejectionReasons.push(
              `Candidate ${index} has no qualifying designated wall.`,
            );
            return;
          }
          togglePair = toggle.pair;
        }
        const selectedState = togglePair?.withoutWall ?? null;
        const selectedNavigation =
          selectedState?.navigation ?? physical.validatedNavigation;
        if (!selectedNavigation) {
          rejectionReasons.push(
            `Candidate ${index} lacks selected-state navigation for semantic portal placement.`,
          );
          return;
        }
        const selectedVerification =
          selectedState?.verification ?? verification;
        if (selectedVerification.status !== "solvable") {
          rejectionReasons.push(
            `Candidate ${index} lacks conclusive matching-provenance solvability in its selected toggle state.`,
          );
          return;
        }
        if (progression) {
          const closureWitness = verifyMandatoryClosureCompletionWitness(
            selectedNavigation,
            progression,
            () =>
              run.terminalReason === "cancelled" ||
              run.terminalReason === "superseded",
            selectedVerification,
          );
          if (closureWitness.status === "verification-incomplete") {
            if (
              closureWitness.reason === "cancelled" &&
              cancellationReason(run)
            ) {
              return;
            }
            resourceLimitMessage =
              "Mandatory-closure solvability verification did not complete.";
            return;
          }
          if (closureWitness.status !== "solvable") {
            rejectionReasons.push(
              `Candidate ${index} has no valid completion witness restricted to the authored mandatory objective closure.`,
            );
            return;
          }
        }
        const configuredProgression =
          configuration.progressionInput.status === "configured"
            ? configuration.progressionInput.configuration
            : null;
        if (
          progression &&
          configuredProgression?.portals.some(
            (portal) => portal.type === "ordinary",
          )
        ) {
          const completionRoute = buildVerifiedCompletionRoute(
            selectedNavigation,
            progression,
            {
              isCancelled: () =>
                run.terminalReason === "cancelled" ||
                run.terminalReason === "superseded",
            },
          );
          if (completionRoute.status !== "complete") {
            if (
              completionRoute.reason === "cancelled" ||
              completionRoute.reason === "resource-limit"
            ) {
              resourceLimitMessage =
                completionRoute.reason === "cancelled"
                  ? "Generation was cancelled."
                  : "Canonical completion-route analysis reached its resource limit.";
              return;
            }
            rejectionReasons.push(
              `Candidate ${index} has no complete canonical completion route for portal placement.`,
            );
            return;
          }
          const canonicalConnectionIds = new Set(
            completionRoute.steps
              .filter((step) => step.kind === "passage")
              .map((step) => step.connectionId),
          );
          if (configuredProgression) {
            const finalized = finalizeOrdinaryPortalMappings(
              configuredProgression,
              result.anchorMappings,
              result.topology,
              canonicalConnectionIds,
              selectedNavigation,
            );
            if (finalized.status !== "resolved") {
              rejectionReasons.push(
                `Candidate ${index} ordinary portal ${finalized.portalId} is absent from the final canonical completion route.`,
              );
              return;
            }
            if (result.allocation) {
              const reconstruction = constructAllocatedGeometry(
                result.topology,
                configuration.config,
                result.allocation,
                [...finalized.portalAssignments],
              );
              if (!reconstruction.geometry) {
                rejectionReasons.push(
                  reconstruction.issues[0]?.message ??
                    `Candidate ${index} failed final physical portal construction.`,
                );
                return;
              }
              geometry = cloneGeometry({
                ...reconstruction.geometry,
                levelId: deriveCandidateId(
                  configuration,
                  index,
                  CANDIDATE_GENERATOR_ALGORITHM_VERSION,
                  finalized.mappings,
                  reconstruction.geometry.solidRegions,
                  reconstruction.geometry.endpointPlacement,
                ),
              });
              physical = validatePhysicalCandidate(
                result.topology,
                geometry,
                configuration.config.minimumPassageWidthMeters,
              );
              if (
                physical.status !== "valid" ||
                !physical.validatedNavigation
              ) {
                rejectionReasons.push(
                  `Candidate ${index} failed independently reconstructed navigation after final ordinary-portal placement.`,
                );
                return;
              }
              const reconstructedResolution = resolveCandidateAnchorMappings(
                configuredProgression,
                finalized.mappings,
                physical.validatedNavigation,
              );
              if (reconstructedResolution.status !== "resolved") {
                rejectionReasons.push(
                  `Candidate ${index} portal placement could not be resolved against reconstructed navigation.`,
                );
                return;
              }
              progression = reconstructedResolution.progression;
              verification = verifySolvability(
                physical.validatedNavigation,
                progression,
                {
                  isCancelled: () =>
                    run.terminalReason === "cancelled" ||
                    run.terminalReason === "superseded",
                },
              );
              if (verification.status === "verification-incomplete") {
                if (
                  verification.reason === "cancelled" &&
                  cancellationReason(run)
                ) {
                  return;
                }
                resourceLimitMessage =
                  "Finalized solvability verification did not complete.";
                return;
              }
              if (verification.status !== "solvable") {
                rejectionReasons.push(
                  `Candidate ${index} has no valid finalized matching-provenance completion witness.`,
                );
                return;
              }
              const closureWitness = verifyMandatoryClosureCompletionWitness(
                physical.validatedNavigation,
                progression,
                () =>
                  run.terminalReason === "cancelled" ||
                  run.terminalReason === "superseded",
                verification,
              );
              if (closureWitness.status === "verification-incomplete") {
                if (
                  closureWitness.reason === "cancelled" &&
                  cancellationReason(run)
                ) {
                  return;
                }
                resourceLimitMessage =
                  "Finalized mandatory-closure verification did not complete.";
                return;
              }
              if (closureWitness.status !== "solvable") {
                rejectionReasons.push(
                  `Candidate ${index} has no valid finalized matching-provenance completion witness.`,
                );
                return;
              }
              if (
                configuration.config.solvabilityMode !== "standard-solvable"
              ) {
                const finalizedToggle = selectProductionWallToggle(
                  geometry,
                  result.topology,
                  progression,
                  configuration.config,
                  configuration.wallPlacementPreference,
                  () =>
                    run.terminalReason === "cancelled" ||
                    run.terminalReason === "superseded",
                );
                if (finalizedToggle.status !== "complete") {
                  if (finalizedToggle.status === "incomplete") {
                    resourceLimitMessage =
                      finalizedToggle.reason === "resource-limit"
                        ? "Wall-toggle candidate analysis exhausted its resource limit."
                        : "Generation was cancelled.";
                    return;
                  }
                  rejectionReasons.push(
                    `Candidate ${index} lost its qualifying designated wall after final portal placement.`,
                  );
                  return;
                }
                togglePair = finalizedToggle.pair;
              }
            }
          }
        }

        let secretFreeVerification: SolvabilityResult | null = null;
        const secretFreeNavigation =
          togglePair?.withoutWall?.navigation ??
          togglePair?.withWall?.navigation ??
          physical.validatedNavigation;
        if (
          progression &&
          secretFreeNavigation &&
          secretFreeNavigation.portals.some(
            (portal) => portal.type === "secret",
          )
        ) {
          secretFreeVerification = verifySolvability(
            secretFreeNavigation,
            progression,
            {
              secretAvailabilityPolicy: "all-secrets-unavailable",
              isCancelled: () =>
                run.terminalReason === "cancelled" ||
                run.terminalReason === "superseded",
            },
          );
          if (
            secretFreeVerification.status !== "solvable" ||
            secretFreeVerification.provenance === null
          ) {
            if (secretFreeVerification.status === "verification-incomplete") {
              resourceLimitMessage =
                secretFreeVerification.reason === "cancelled"
                  ? "Generation was cancelled."
                  : "Secret-free solvability verification reached its resource limit.";
              return;
            }
            rejectionReasons.push(
              `Candidate ${index} is not solvable with all secret portals unavailable.`,
            );
            return;
          }
        }

        if (secretFreeNavigation) {
          for (const portal of secretFreeNavigation.portals) {
            if (
              portal.type !== "secret" &&
              portal.type !== "permanently-inaccessible" &&
              portal.type !== "subgoal-dependent"
            )
              continue;
            if (
              portal.type === "subgoal-dependent" &&
              portal.dependencies.length === 0
            ) {
              rejectionReasons.push(
                `Candidate ${index} dependent portal ${portal.id} has no explicit prerequisite.`,
              );
              return;
            }
            const benefit = assessCounterfactualPortalBenefit(
              secretFreeNavigation,
              portal,
              progression,
              {
                isCancelled: () =>
                  run.terminalReason === "cancelled" ||
                  run.terminalReason === "superseded",
              },
            );
            if (benefit.status === "incomplete") {
              if (benefit.reason === "cancelled") {
                const terminalReason = cancellationReason(run);
                if (terminalReason) return;
                resourceLimitMessage = "Typed portal assessment was cancelled.";
              } else {
                resourceLimitMessage =
                  benefit.reason === "resource-limit"
                    ? "Typed portal physical route assessment reached its resource limit."
                    : "Typed portal physical route evidence is incomplete.";
              }
              return;
            }
            if (benefit.status !== "eligible") {
              rejectionReasons.push(
                `Candidate ${index} typed portal ${portal.id} has no meaningful measured benefit (${benefit.reason}).`,
              );
              return;
            }
          }
        }
        const semanticBoundaryRegionIds = [
          ...new Set(
            progression?.objectives.map(({ regionId }) => regionId) ?? [],
          ),
        ];
        const publishedState =
          configuration.config.solvabilityMode === "single-wall-removal"
            ? (togglePair?.withWall ?? selectedState)
            : (togglePair?.withoutWall ?? selectedState);
        const publishedNavigation =
          publishedState?.navigation ?? physical.validatedNavigation;
        const cacheKey = createStructuralComplexityCacheKey(
          publishedNavigation,
          semanticBoundaryRegionIds,
        );
        const cachedStructuralMetrics = cacheKey
          ? structuralComplexityCache.get(cacheKey)
          : undefined;
        const structuralComplexity: StructuralComplexityResult =
          cachedStructuralMetrics
            ? { status: "complete", metrics: cachedStructuralMetrics }
            : analyzeStructuralComplexity(
                publishedNavigation,
                semanticBoundaryRegionIds,
              );
        if (cacheKey)
          structuralComplexityCache.set(cacheKey, structuralComplexity);
        const publishedVerification =
          publishedState?.verification ?? verification;
        if (
          publishedVerification.status !== "solvable" &&
          publishedVerification.status !== "unsolvable"
        ) {
          rejectionReasons.push(
            `Candidate ${index} has no conclusive published-state verification.`,
          );
          return;
        }
        const candidate: VerifiedCandidate = {
          metadata: {
            id: geometry.levelId,
            algorithmVersion: result.algorithmVersion,
            candidateIndex: index,
            seed: result.seed,
            verificationStatus: publishedVerification.status,
            verificationScope: publishedVerification.scope,
            verificationProvenance: publishedVerification.provenance,
            fullyVerified:
              publishedVerification.provenance !== null &&
              isFullProgressionRankingEligible(
                publishedVerification,
                publishedVerification.provenance,
              ),
            allocationOptimality: dimensions.allocationOptimality,
          },
          geometry: publishedState?.geometry ?? geometry,
          topology: publishedState?.topology ?? result.topology,
          navigation: publishedNavigation,
          verification: publishedVerification,
          structuralComplexity,
          togglePair,
          difficulty: null,
          secretFreeVerification,
          progression,
          objectiveLocations:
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
            }) ?? [],
          completionRoute: null,
          modificationCandidates: {
            status: "unavailable",
            entries: [],
            reason: "Analysis has not run.",
          },
        };
        if (optimizing) {
          if (!progression) {
            rejectionReasons.push(
              `Candidate ${index} has no configured progression for preference optimization.`,
            );
            return;
          }
          report(
            {
              stage: "difficulty-optimization",
              completedCandidates: evaluatedCandidates.count,
              totalCandidates,
              completedWork: null,
              totalWork: null,
            },
            run.revision,
          );
          const evidence = buildValidatedDifficultyEvidence(
            togglePair?.withoutWall.navigation ?? physical.validatedNavigation,
            progression,
            togglePair?.withoutWall.verification ?? verification,
            {
              isCancelled: () =>
                run.terminalReason === "cancelled" ||
                run.terminalReason === "superseded",
            },
          );
          if (evidence.status === "incomplete") {
            if (evidence.reason === "cancelled") {
              const terminalReason = cancellationReason(run);
              if (terminalReason) {
                return;
              }
            }
            resourceLimitMessage =
              "Validated difficulty evidence did not complete.";
            return;
          }
          if (evidence.status !== "complete") {
            rejectionReasons.push(
              `Candidate ${index} could not produce validated difficulty evidence: ${evidence.reason}.`,
            );
            return;
          }
          const closureWitness = verifyMandatoryClosureCompletionWitness(
            togglePair?.withoutWall.navigation ?? physical.validatedNavigation,
            progression,
            () =>
              run.terminalReason === "cancelled" ||
              run.terminalReason === "superseded",
            verification,
          );
          if (closureWitness.status === "verification-incomplete") {
            if (
              closureWitness.reason === "cancelled" &&
              cancellationReason(run)
            ) {
              return;
            }
            resourceLimitMessage =
              "Mandatory-closure solvability verification did not complete.";
            return;
          }
          if (closureWitness.status !== "solvable") {
            rejectionReasons.push(
              `Candidate ${index} has no valid completion witness restricted to the authored mandatory objective closure.`,
            );
            return;
          }
          const metrics = analyzeDifficultyMetrics(evidence.evidence, {
            isCancelled: () =>
              run.terminalReason === "cancelled" ||
              run.terminalReason === "superseded",
          });
          if (metrics.status === "incomplete") {
            if (metrics.reason === "cancelled") {
              const terminalReason = cancellationReason(run);
              if (terminalReason) {
                return;
              }
            }
            resourceLimitMessage = "Difficulty analysis did not complete.";
            return;
          }
          if (metrics.status !== "complete") {
            rejectionReasons.push(
              `Candidate ${index} difficulty analysis was ${metrics.status}.`,
            );
            return;
          }
          const score = scoreDifficulty(
            metrics.raw,
            configuration.difficultyWeights,
          );
          if (score.status !== "scored") {
            rejectionReasons.push(
              `Candidate ${index} produced invalid difficulty scores: ${score.field}/${score.reason}.`,
            );
            return;
          }
          candidate.difficulty = {
            scope: togglePair ? "wall-removed" : "selected",
            score,
          };
          const rankedCandidate = { candidate, score: score.score };
          rankedCandidates.push(rankedCandidate);
          if (
            !bestRankedCandidate ||
            compareDifficultyRankEntries(
              { candidateId: candidate.metadata.id, score: score.score },
              {
                candidateId: bestRankedCandidate.candidate.metadata.id,
                score: bestRankedCandidate.score,
              },
            ) < 0
          ) {
            bestRankedCandidate = rankedCandidate;
            bestCandidate = candidate;
          }
          return;
        }
        generatedCandidate = candidate;
      };

      const runWorkerSlot = async (): Promise<void> => {
        while (
          nextCandidateIndex <
            (reconstructionCandidateIndex !== null
              ? reconstructionCandidateIndex + 1
              : totalCandidates) &&
          resourceLimitMessage === null &&
          generatedCandidate === null &&
          cancellationReason(run) === null
        ) {
          const index = nextCandidateIndex;
          nextCandidateIndex += 1;
          const payload: CandidateBuildPayload = {
            configuration,
            candidateIndex: index,
            rows: dimensions.rows,
            columns: dimensions.columns,
            allocation: dimensions.allocation,
            totalCandidates,
          };
          const outcome = await scheduler.submit(payload, (progress) => {
            report(
              {
                ...progress,
                completedCandidates: completedBuilds.count,
                totalCandidates,
              },
              run.revision,
            );
          });
          completedBuilds.count += 1;
          report(
            {
              stage: "topology-screening",
              completedCandidates: completedBuilds.count,
              totalCandidates,
              completedWork: null,
              totalWork: null,
            },
            run.revision,
          );
          evaluatedCandidates.count += 1;
          evaluateBuiltCandidate(index, outcome);
        }
      };

      const activeSlots = Math.min(
        reconstructionCandidateIndex !== null ? 1 : totalCandidates,
        options.maximumWorkers,
      );
      await Promise.all(
        Array.from({ length: activeSlots }, () => runWorkerSlot()),
      );

      const terminalReason = cancellationReason(run);
      if (terminalReason) {
        reportStatus(
          run,
          terminalReason === "cancelled" ? "cancelled" : "incomplete",
        );
        return incompleteOutcome(
          terminalReason,
          run.revision,
          undefined,
          bestCandidate,
        );
      }
      if (resourceLimitMessage) {
        return resourceExhausted(run, resourceLimitMessage, bestCandidate);
      }
      const publishSelected = async (
        candidate: VerifiedCandidate,
      ): Promise<CandidatePipelineOutcome> => {
        report(
          {
            stage: "final-rendering",
            completedCandidates: evaluatedCandidates.count,
            totalCandidates,
            completedWork: null,
            totalWork: null,
          },
          run.revision,
        );
        const isCancelled = () => cancellationReason(run) !== null;
        candidate.completionRoute = buildLegalCompletionRouteWitness(
          candidate.navigation,
          candidate.progression,
          { isCancelled },
        );
        if (candidate.progression) {
          candidate.modificationCandidates =
            await buildProductionModificationCandidates(
              candidate.geometry,
              candidate.topology,
              candidate.navigation,
              candidate.progression,
              configuration.config,
              isCancelled,
              candidate.togglePair,
            );
        } else {
          candidate.modificationCandidates = {
            status: "unavailable",
            entries: [],
            reason: "Explicit progression configuration is required.",
          };
        }
        const reason = cancellationReason(run);
        if (reason) {
          reportStatus(
            run,
            reason === "cancelled" ? "cancelled" : "incomplete",
          );
          return incompleteOutcome(
            reason,
            run.revision,
            undefined,
            bestCandidate,
          );
        }
        run.candidateCounts.selected = 1;
        reportStatus(run, "selected");
        report(
          {
            stage: "final-rendering",
            completedCandidates: evaluatedCandidates.count,
            totalCandidates,
            completedWork: 1,
            totalWork: 1,
          },
          run.revision,
        );
        options.onPublish(candidate, configuration);
        return {
          status: "complete",
          candidate,
          configuration,
          jobRevision: run.revision,
        };
      };

      if (generatedCandidate) {
        return await publishSelected(generatedCandidate);
      }

      if (optimizing) {
        rankedCandidates.sort((left, right) =>
          compareDifficultyRankEntries(
            { candidateId: left.candidate.metadata.id, score: left.score },
            { candidateId: right.candidate.metadata.id, score: right.score },
          ),
        );
        const selected = rankedCandidates[0]?.candidate;
        if (selected) {
          return await publishSelected(selected);
        }
        const reason = rejectionReasons.find((entry) => entry.length > 0);
        const message = reason
          ? `No candidate qualified for preference optimization. ${reason}`
          : "No candidate qualified for preference optimization.";
        options.onFailure?.(message);
        reportStatus(run, "no-qualifying-candidate");
        return {
          status: "no-qualifying-candidate",
          message,
          jobRevision: run.revision,
        };
      }

      const reason = rejectionReasons.find((entry) => entry.length > 0);
      const message = reason
        ? `No candidate passed physical navigation validation and formal solvability verification. ${reason}`
        : "No candidate passed physical navigation validation and formal solvability verification.";
      options.onFailure?.(message);
      reportStatus(run, "failed");
      return { status: "failed", message, jobRevision: run.revision };
    } catch (error) {
      if (
        run.terminalReason === "cancelled" ||
        run.terminalReason === "superseded"
      ) {
        reportStatus(
          run,
          run.terminalReason === "cancelled" ? "cancelled" : "incomplete",
        );
        return incompleteOutcome(
          run.terminalReason,
          run.revision,
          undefined,
          bestCandidate,
        );
      }
      run.terminalReason = "failed";
      reportStatus(run, "failed");
      if (!disposed) scheduler.advanceRevision();
      const message =
        error instanceof Error ? error.message : "Candidate generation failed.";
      options.onFailure?.(message);
      if (
        !(error instanceof WorkerExecutionError) &&
        !(error instanceof StaleWorkerJobError)
      ) {
        throw error;
      }
      return { status: "failed", message, jobRevision: run.revision };
    } finally {
      if (activeRun === run) activeRun = null;
    }
  }

  return {
    generate(
      submittedConfiguration: ConfigurationSnapshot,
      reconstructionCandidateIndex: number | null = null,
    ): Promise<CandidatePipelineOutcome> {
      if (disposed) throw new Error("Candidate pipeline has been disposed.");
      if (activeRun) {
        activeRun.terminalReason = "superseded";
        scheduler.advanceRevision();
        activeRun = null;
      } else if (hasSubmitted) {
        scheduler.advanceRevision();
      }
      hasSubmitted = true;
      const progressionInput = submittedConfiguration.progressionInput;
      const progressionResourceIssue =
        progressionInput.status === "configured"
          ? progressionResourceLimitIssues(progressionInput.configuration)[0]
              ?.message
          : progressionInput.status === "invalid" &&
              progressionInput.message.startsWith(
                "Progression resource limit exceeded:",
              )
            ? progressionInput.message
            : null;
      if (progressionResourceIssue) {
        options.onIncomplete(progressionResourceIssue);
        return Promise.resolve(
          incompleteOutcome(
            "resource-exhausted",
            scheduler.currentRevision,
            progressionResourceIssue,
          ),
        );
      }
      const configuration = normalizeAbsentProgressionForOptimization(
        snapshotConfiguration(submittedConfiguration),
      );
      const validationMessage = invalidConfigurationMessage(configuration);
      if (validationMessage) {
        options.onFailure?.(validationMessage);
        return Promise.resolve({
          status: "failed",
          message: validationMessage,
          jobRevision: scheduler.currentRevision,
        });
      }

      const run: ActiveRun = {
        revision: scheduler.currentRevision,
        terminalReason: null,
        candidateStatus: "evaluating",
        candidateCounts: {
          screened: 0,
          scopeProvenanceVerified: 0,
          selected: 0,
        },
        latestProgress: null,
      };
      activeRun = run;
      const totalCandidates =
        reconstructionCandidateIndex !== null
          ? reconstructionCandidateIndex + 1
          : configuration.config.strategy === "generate-once"
            ? 1
            : (configuredCandidateCount ??
              candidateCountFor(configuration.config));
      options.onStart?.();
      return execute(
        configuration,
        run,
        reconstructionCandidateIndex !== null ? 1 : totalCandidates,
        reconstructionCandidateIndex,
      );
    },
    cancel(): boolean {
      if (!activeRun || disposed) return false;
      activeRun.terminalReason = "cancelled";
      activeRun = null;
      scheduler.advanceRevision();
      options.onCancel?.();
      return true;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (activeRun) activeRun.terminalReason = "cancelled";
      activeRun = null;
      scheduler.dispose();
    },
  };
}
