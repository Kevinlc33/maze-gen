import "./App.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { GenerationProgress } from "./components/GenerationProgress";
import {
  DifficultyScorePanel,
  SubmittedDifficultySummary,
} from "./components/DifficultyScorePanel";
import { MazeViewport } from "./components/MazeViewport";
import { createBrowserPipeline } from "./core/generation/browserPipeline";
import { useConfigurationStore } from "./core/config/configurationStore";
import { resolveGenerationSeed } from "./core/config/seed";
import {
  effectiveMaximumOrdinaryCorridorWidthMeters,
  validateChambers,
  validateMazeConfig,
} from "./core/config/validation";
import {
  MAX_RENDERED_DEPENDENCY_TARGET_OPTIONS,
  MAX_RENDERED_OBJECTIVE_DEPENDENCY_OPTIONS,
  parseProgressionConfigurationJson,
  PROGRESSION_RESOURCE_BUDGETS,
  validateProgressionConfiguration,
} from "./core/config/progressionConfiguration";
import { useApplicationStore } from "./core/state/applicationStore";
import type {
  DoorType,
  PerimeterPositionPreference,
  PerimeterWallPreference,
  ProgressionConfigurationInput,
  ProgressionConfigurationV1,
  UnitSystem,
} from "./core/domain/types";
import {
  areaToSquareMeters,
  lengthToMeters,
  metersToLength,
  squareMetersToArea,
  unitLabel,
} from "./core/geometry/units";
import {
  createShareText,
  createShareUrl,
  downloadTextFile,
  parseProjectJson,
  readSharePayloadFromUrl,
  revalidateProjectCandidate,
  serializeProjectJson,
} from "./core/persistence/projectSharing";
import { exportPngFile, exportSvgFile } from "./core/persistence/svgExport";
import type { ExportSceneOptions } from "./core/persistence/svgExport";
import { completionRouteUnavailableMessage } from "./core/verification/verifiedCompletionRoute";

type ApplicationPipeline = ReturnType<typeof createBrowserPipeline>;

let applicationPipeline: ApplicationPipeline | null = null;
let expectedShareCandidateId: string | null = null;

function getApplicationPipeline(): ApplicationPipeline {
  if (applicationPipeline) return applicationPipeline;
  applicationPipeline = createBrowserPipeline({
    onStart: () => useApplicationStore.getState().startGeneration(),
    onProgress: (progress) =>
      useApplicationStore.getState().reportProgress(progress),
    onPublish: (candidate, configuration) => {
      if (
        expectedShareCandidateId !== null &&
        candidate.metadata.id !== expectedShareCandidateId
      ) {
        useApplicationStore
          .getState()
          .failGeneration(
            "The reconstructed candidate does not match the share link identity.",
          );
        expectedShareCandidateId = null;
        return;
      }
      expectedShareCandidateId = null;
      useConfigurationStore.getState().setRenderedSnapshot(configuration);
      useApplicationStore.getState().completeGeneration(candidate);
    },
    onIncomplete: (message) =>
      useApplicationStore.getState().incompleteGeneration(message),
    onCancel: () => useApplicationStore.getState().cancelGeneration(),
    onFailure: (message) =>
      useApplicationStore.getState().failGeneration(message),
  });
  return applicationPipeline;
}

function startGeneration(): void {
  try {
    const configurationStore = useConfigurationStore.getState();
    const seed = resolveGenerationSeed(configurationStore.pending);
    const snapshot = configurationStore.snapshotPending(seed);
    void getApplicationPipeline()
      .generate(snapshot)
      .catch((error: unknown) => {
        useApplicationStore
          .getState()
          .failGeneration(
            error instanceof Error
              ? error.message
              : "Candidate generation failed unexpectedly.",
          );
      });
  } catch (error) {
    useApplicationStore
      .getState()
      .failGeneration(
        error instanceof Error
          ? error.message
          : "Unable to start candidate generation.",
      );
  }
}

async function copyRenderedSeed(
  seed: string,
  reportSuccess: (message: string) => void,
  reportFailure: (message: string) => void,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(seed);
    reportSuccess("Rendered generation seed copied.");
  } catch (error) {
    reportFailure(
      error instanceof Error
        ? `Unable to copy rendered generation seed: ${error.message}`
        : "Unable to copy rendered generation seed.",
    );
  }
}

function positionLabel(
  position: PerimeterPositionPreference,
  wall: PerimeterWallPreference,
): string {
  if (position === "random") return "Random";
  if (position === "middle") return "Middle";
  if (wall === "random") return position === "start" ? "Start" : "End";
  const horizontal = wall === "north" || wall === "south";
  if (position === "start") return horizontal ? "Left" : "Top";
  return horizontal ? "Right" : "Bottom";
}

function cancelGeneration(): void {
  applicationPipeline?.cancel();
}

function progressionEditorValue(input: ProgressionConfigurationInput): string {
  if (input.status === "invalid") return input.raw;
  if (input.status === "absent") return "";
  return JSON.stringify(input.configuration, null, 2);
}

const PORTAL_TYPES: readonly DoorType[] = [
  "ordinary",
  "secret",
  "permanently-inaccessible",
  "subgoal-dependent",
];

function emptyProgression(): ProgressionConfigurationV1 {
  return {
    schemaVersion: 1,
    mode: "unordered",
    anchors: [],
    objectives: [],
    portals: [],
    exitDependencies: [],
  };
}

function configuredProgression(
  input: ProgressionConfigurationInput,
): ProgressionConfigurationV1 {
  return input.status === "configured"
    ? input.configuration
    : emptyProgression();
}

function displayNumber(value: number): string {
  return String(Number(value.toPrecision(7)));
}

function nextUnusedId(prefix: string, usedIds: Set<string>): string {
  let suffix = 1;
  while (usedIds.has(`${prefix}-${suffix}`)) suffix += 1;
  const id = `${prefix}-${suffix}`;
  usedIds.add(id);
  return id;
}

function nextUnusedAnchorId(id: string, usedIds: Set<string>): string {
  const prefix = `anchor-${id}`;
  let candidate = prefix;
  let suffix = 1;
  while (usedIds.has(candidate)) {
    suffix += 1;
    candidate = `${prefix}-${suffix}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function progressionDependencyCount(
  configuration: ProgressionConfigurationV1,
): number {
  return (
    configuration.exitDependencies.length +
    configuration.objectives.reduce(
      (count, objective) => count + objective.dependencies.length,
      0,
    ) +
    configuration.portals.reduce(
      (count, portal) => count + portal.dependencies.length,
      0,
    )
  );
}

function resizeProgressionObjectives(
  current: ProgressionConfigurationV1,
  requiredCount: number,
  optionalCount: number,
): ProgressionConfigurationV1 {
  const objectiveIds = new Set(current.objectives.map(({ id }) => id));
  const anchorIds = new Set(current.anchors.map(({ id }) => id));
  const resizeGroup = (required: boolean, count: number) => {
    const retained = current.objectives
      .filter((objective) => objective.required === required)
      .slice(0, count);
    while (retained.length < count) {
      const id = nextUnusedId(
        required ? "objective-required" : "objective-optional",
        objectiveIds,
      );
      retained.push({
        id,
        anchorId: nextUnusedAnchorId(id, anchorIds),
        required,
        dependencies: [],
      });
    }
    return retained;
  };
  const objectives = [
    ...resizeGroup(true, requiredCount),
    ...resizeGroup(false, optionalCount),
  ];
  const retainedObjectiveIds = new Set(objectives.map(({ id }) => id));
  const existingEntityAnchorIds = new Set([
    ...current.objectives.map(({ anchorId }) => anchorId),
    ...current.portals.map(({ anchorId }) => anchorId),
  ]);
  const preservedObjectiveAnchors = current.anchors.filter(
    (anchor) =>
      anchor.kind === "objective-location" &&
      !existingEntityAnchorIds.has(anchor.id),
  );
  const anchors = [
    ...preservedObjectiveAnchors,
    ...objectives.map((objective) => ({
      id: objective.anchorId,
      kind: "objective-location" as const,
    })),
    ...current.portals.map((portal) => ({
      id: portal.anchorId,
      kind: "portal-location" as const,
    })),
  ];
  const orderedRequiredObjectiveIds = [
    ...(current.orderedRequiredObjectiveIds ?? []),
  ].filter((id) =>
    objectives.some((objective) => objective.required && objective.id === id),
  );
  for (const objective of objectives) {
    if (
      objective.required &&
      !orderedRequiredObjectiveIds.includes(objective.id)
    ) {
      orderedRequiredObjectiveIds.push(objective.id);
    }
  }
  return {
    ...current,
    anchors,
    objectives: objectives.map((objective) => ({
      ...objective,
      dependencies: objective.dependencies.filter((id) =>
        retainedObjectiveIds.has(id),
      ),
    })),
    portals: current.portals.map((portal) => ({
      ...portal,
      dependencies: portal.dependencies.filter((id) =>
        retainedObjectiveIds.has(id),
      ),
    })),
    exitDependencies: current.exitDependencies.filter((id) =>
      retainedObjectiveIds.has(id),
    ),
    ...(current.mode === "ordered" ? { orderedRequiredObjectiveIds } : {}),
  };
}

function resizeProgressionPortals(
  current: ProgressionConfigurationV1,
  counts: Record<DoorType, number>,
): ProgressionConfigurationV1 {
  const portalIds = new Set(current.portals.map(({ id }) => id));
  const anchorIds = new Set(current.anchors.map(({ id }) => id));
  const portals = PORTAL_TYPES.flatMap((type) => {
    const retained = current.portals
      .filter((portal) => portal.type === type)
      .slice(0, counts[type]);
    while (retained.length < counts[type]) {
      const id = nextUnusedId(`portal-${type}`, portalIds);
      retained.push({
        id,
        anchorId: nextUnusedAnchorId(id, anchorIds),
        type,
        dependencies: [],
      });
    }
    return retained;
  });
  const existingEntityAnchorIds = new Set([
    ...current.objectives.map(({ anchorId }) => anchorId),
    ...current.portals.map(({ anchorId }) => anchorId),
  ]);
  const preservedObjectiveAnchors = current.anchors.filter(
    (anchor) =>
      anchor.kind === "objective-location" &&
      !existingEntityAnchorIds.has(anchor.id),
  );
  const anchors = [
    ...preservedObjectiveAnchors,
    ...current.objectives.map((objective) => ({
      id: objective.anchorId,
      kind: "objective-location" as const,
    })),
    ...portals.map((portal) => ({
      id: portal.anchorId,
      kind: "portal-location" as const,
    })),
  ];
  const objectiveIds = new Set(current.objectives.map(({ id }) => id));
  return {
    ...current,
    anchors,
    portals: portals.map((portal) => ({
      ...portal,
      dependencies: portal.dependencies.filter((id) => objectiveIds.has(id)),
    })),
  };
}

const DISPLAY_UNITS: readonly UnitSystem[] = [
  "mm",
  "cm",
  "m",
  "km",
  "in",
  "ft",
  "yd",
  "mi",
];

function App() {
  const [pngResolution, setPngResolution] = useState(50);
  const [progressionControlError, setProgressionControlError] = useState<
    string | null
  >(null);
  const [dependencyTarget, setDependencyTarget] = useState("");
  const [dependencyTargetFilter, setDependencyTargetFilter] = useState("");
  const [exportPresentation, setExportPresentation] =
    useState<ExportSceneOptions>({});
  const [importingProject, setImportingProject] = useState(false);
  const importingProjectRef = useRef(false);
  const loadInputRef = useRef<HTMLInputElement>(null);
  const {
    jobStatus,
    renderedDesignId,
    renderedCandidate,
    feedback,
    progress,
    reportFailure,
  } = useApplicationStore();
  const pending = useConfigurationStore((state) => state.pending);
  const setPending = useConfigurationStore((state) => state.setPending);
  const chambers = useConfigurationStore((state) => state.chambers);
  const setChamber = useConfigurationStore((state) => state.setChamber);
  const addChamber = useConfigurationStore((state) => state.addChamber);
  const removeChamber = useConfigurationStore((state) => state.removeChamber);
  const renderedSnapshot = useConfigurationStore(
    (state) => state.renderedSnapshot,
  );
  const wallPlacementPreference = useConfigurationStore(
    (state) => state.wallPlacementPreference,
  );
  const setWallPlacementPreference = useConfigurationStore(
    (state) => state.setWallPlacementPreference,
  );
  const difficultyWeights = useConfigurationStore(
    (state) => state.difficultyWeights,
  );
  const setDifficultyWeights = useConfigurationStore(
    (state) => state.setDifficultyWeights,
  );
  const progressionInput = useConfigurationStore(
    (state) => state.progressionInput,
  );
  const progressionValue = progressionEditorValue(progressionInput);
  const setProgressionInput = useConfigurationStore(
    (state) => state.setProgressionInput,
  );
  const progressionIssues =
    progressionInput.status === "invalid"
      ? [{ field: "progression", message: progressionInput.message }]
      : progressionInput.status === "configured"
        ? validateProgressionConfiguration(progressionInput.configuration)
        : [];
  if (progressionControlError) {
    progressionIssues.push({
      field: "progression.resource-limit",
      message: progressionControlError,
    });
  }
  const typedProgression = configuredProgression(progressionInput);
  const requiredObjectiveCount = typedProgression.objectives.filter(
    (objective) => objective.required,
  ).length;
  const optionalObjectiveCount = typedProgression.objectives.filter(
    (objective) => !objective.required,
  ).length;
  const portalCountByType = Object.fromEntries(
    PORTAL_TYPES.map((type) => [
      type,
      typedProgression.portals.filter((portal) => portal.type === type).length,
    ]),
  ) as Record<DoorType, number>;
  const dependencyTargets = [
    ...typedProgression.objectives.map((objective) => ({
      key: `objective:${objective.id}`,
      label: `Objective: ${objective.id}`,
    })),
    ...typedProgression.portals.map((portal) => ({
      key: `portal:${portal.id}`,
      label: `Portal: ${portal.id}`,
    })),
  ];
  const selectedDependencyTarget =
    dependencyTargets.find(({ key }) => key === dependencyTarget) ??
    dependencyTargets[0];
  const matchedDependencyTargets = dependencyTargets.filter(({ label }) =>
    label.toLowerCase().includes(dependencyTargetFilter.toLowerCase()),
  );
  const visibleDependencyTargets = matchedDependencyTargets.slice(
    0,
    MAX_RENDERED_DEPENDENCY_TARGET_OPTIONS,
  );
  if (
    selectedDependencyTarget &&
    !visibleDependencyTargets.some(
      ({ key }) => key === selectedDependencyTarget.key,
    )
  ) {
    visibleDependencyTargets.splice(
      MAX_RENDERED_DEPENDENCY_TARGET_OPTIONS - 1,
      1,
      selectedDependencyTarget,
    );
  }
  const configurationIssues = [
    ...validateMazeConfig(pending),
    ...validateChambers(chambers),
  ];
  const hasRenderedDesign = renderedDesignId !== null;
  const candidateOverlays = useMemo(
    () =>
      renderedCandidate?.modificationCandidates.entries.flatMap(
        (entry, index) =>
          entry.impact.status === "complete" &&
          entry.impact.modified.physicalValidation.status === "valid"
            ? [
                {
                  id: `${index + 1}: ${entry.modification.kind} ${entry.modification.action}`,
                  geometry: entry.impact.candidateOverlay.geometry,
                },
              ]
            : [],
      ) ?? [],
    [renderedCandidate],
  );
  const viewportObjectives = useMemo(
    () =>
      renderedCandidate?.objectiveLocations.map((objective) => {
        const configured =
          renderedSnapshot?.progressionInput.status === "configured"
            ? renderedSnapshot.progressionInput.configuration.objectives.find(
                ({ id }) => id === objective.id,
              )
            : undefined;
        const orderedSequence =
          renderedSnapshot?.progressionInput.status === "configured" &&
          renderedSnapshot.progressionInput.configuration.mode === "ordered"
            ? (renderedSnapshot.progressionInput.configuration
                .orderedRequiredObjectiveIds ??
              renderedSnapshot.progressionInput.configuration.objectives
                .filter(({ required }) => required)
                .map(({ id }) => id))
            : null;
        const sequenceIndex = orderedSequence?.indexOf(objective.id) ?? -1;
        return {
          ...objective,
          dependencies: configured?.dependencies ?? [],
          orderedLabel:
            sequenceIndex >= 0
              ? `Ordered step ${sequenceIndex + 1} of ${orderedSequence?.length ?? 0}`
              : undefined,
        };
      }) ?? [],
    [renderedCandidate, renderedSnapshot],
  );

  useEffect(() => {
    try {
      const reconstructed = readSharePayloadFromUrl();
      if (!reconstructed) return;
      useConfigurationStore.setState({
        pending: { ...reconstructed.snapshot.config },
        rendered: { ...reconstructed.snapshot.config },
        renderedSnapshot: reconstructed.snapshot,
        chambers: reconstructed.snapshot.chambers.map((chamber) => ({
          ...chamber,
        })),
        difficultyWeights: { ...reconstructed.snapshot.difficultyWeights },
        wallPlacementPreference: reconstructed.snapshot.wallPlacementPreference,
        progressionInput: reconstructed.snapshot.progressionInput,
      });
      if (
        reconstructed.candidateIndex === undefined ||
        reconstructed.candidateId === undefined
      ) {
        throw new Error(
          "The share payload is missing reconstruction metadata.",
        );
      }
      expectedShareCandidateId = reconstructed.candidateId;
      useApplicationStore
        .getState()
        .reportSuccess("Share payload decoding and compatibility validated.");
      void getApplicationPipeline()
        .generate(reconstructed.snapshot, reconstructed.candidateIndex)
        .catch((error: unknown) => {
          useApplicationStore
            .getState()
            .failGeneration(
              error instanceof Error
                ? error.message
                : "Unable to reconstruct the share payload.",
            );
        });
    } catch (error) {
      useApplicationStore
        .getState()
        .failGeneration(
          error instanceof Error
            ? error.message
            : "Unable to reconstruct the share payload.",
        );
    }
  }, []);

  const exportRenderedSvg = async (): Promise<void> => {
    if (!renderedCandidate) {
      reportFailure("SVG export requires a completed design.");
      return;
    }
    try {
      await exportSvgFile(
        renderedCandidate.geometry,
        `${renderedCandidate.metadata.id}.svg`,
        {
          ...exportPresentation,
          objectives:
            exportPresentation.objectives ??
            renderedCandidate.objectiveLocations.map((objective) => {
              const configured =
                renderedSnapshot?.progressionInput.status === "configured"
                  ? renderedSnapshot.progressionInput.configuration.objectives.find(
                      ({ id }) => id === objective.id,
                    )
                  : undefined;
              const orderedSequence =
                renderedSnapshot?.progressionInput.status === "configured" &&
                renderedSnapshot.progressionInput.configuration.mode ===
                  "ordered"
                  ? (renderedSnapshot.progressionInput.configuration
                      .orderedRequiredObjectiveIds ??
                    renderedSnapshot.progressionInput.configuration.objectives
                      .filter(({ required }) => required)
                      .map(({ id }) => id))
                  : null;
              const sequenceIndex =
                orderedSequence?.indexOf(objective.id) ?? -1;
              return {
                ...objective,
                dependencies: configured?.dependencies ?? [],
                orderedLabel:
                  sequenceIndex >= 0
                    ? `Ordered step ${sequenceIndex + 1} of ${orderedSequence?.length ?? 0}`
                    : undefined,
              };
            }),
          constructionIncrementMeters:
            renderedSnapshot?.config.constructionIncrementMeters ?? null,
          displayUnit: renderedSnapshot?.config.units ?? "m",
        },
      );
      useApplicationStore.getState().reportSuccess("SVG export completed.");
    } catch (error) {
      reportFailure(
        error instanceof Error ? error.message : "Unable to export the SVG.",
      );
    }
  };

  const exportRenderedPng = async (): Promise<void> => {
    if (!renderedCandidate) {
      reportFailure("PNG export requires a completed design.");
      return;
    }
    try {
      await exportPngFile(
        renderedCandidate.geometry,
        `${renderedCandidate.metadata.id}.png`,
        pngResolution,
        {
          ...exportPresentation,
          objectives:
            exportPresentation.objectives ??
            renderedCandidate.objectiveLocations.map((objective) => {
              const configured =
                renderedSnapshot?.progressionInput.status === "configured"
                  ? renderedSnapshot.progressionInput.configuration.objectives.find(
                      ({ id }) => id === objective.id,
                    )
                  : undefined;
              const orderedSequence =
                renderedSnapshot?.progressionInput.status === "configured" &&
                renderedSnapshot.progressionInput.configuration.mode ===
                  "ordered"
                  ? (renderedSnapshot.progressionInput.configuration
                      .orderedRequiredObjectiveIds ??
                    renderedSnapshot.progressionInput.configuration.objectives
                      .filter(({ required }) => required)
                      .map(({ id }) => id))
                  : null;
              const sequenceIndex =
                orderedSequence?.indexOf(objective.id) ?? -1;
              return {
                ...objective,
                dependencies: configured?.dependencies ?? [],
                orderedLabel:
                  sequenceIndex >= 0
                    ? `Ordered step ${sequenceIndex + 1} of ${orderedSequence?.length ?? 0}`
                    : undefined,
              };
            }),
          constructionIncrementMeters:
            renderedSnapshot?.config.constructionIncrementMeters ?? null,
          displayUnit: renderedSnapshot?.config.units ?? "m",
        },
      );
      useApplicationStore.getState().reportSuccess("PNG export completed.");
    } catch (error) {
      reportFailure(
        error instanceof Error ? error.message : "Unable to export the PNG.",
      );
    }
  };

  const saveProject = (): void => {
    if (!renderedCandidate || !renderedSnapshot) {
      reportFailure("Save Project requires a completed design.");
      return;
    }
    try {
      downloadTextFile(
        serializeProjectJson(renderedCandidate, renderedSnapshot),
        `${renderedCandidate.metadata.id}.maze.json`,
        "application/json",
      );
      useApplicationStore
        .getState()
        .reportSuccess("Project saved successfully.");
    } catch (error) {
      reportFailure(
        error instanceof Error ? error.message : "Unable to save the project.",
      );
    }
  };

  const loadProject = async (file: File): Promise<void> => {
    if (
      importingProjectRef.current ||
      useApplicationStore.getState().jobStatus === "running"
    )
      return;
    importingProjectRef.current = true;
    try {
      flushSync(() => setImportingProject(true));
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      const decoded = parseProjectJson(await file.text());
      if (!decoded.candidate) {
        throw new Error("The project file does not contain geometry.");
      }
      const validatedCandidate = await revalidateProjectCandidate(
        decoded.candidate,
        decoded.snapshot,
      );
      useConfigurationStore.setState({
        pending: { ...decoded.snapshot.config },
        rendered: { ...decoded.snapshot.config },
        renderedSnapshot: decoded.snapshot,
        chambers: decoded.snapshot.chambers.map((chamber) => ({
          ...chamber,
        })),
        difficultyWeights: { ...decoded.snapshot.difficultyWeights },
        wallPlacementPreference: decoded.snapshot.wallPlacementPreference,
        progressionInput: decoded.snapshot.progressionInput,
      });
      useApplicationStore.getState().completeGeneration(validatedCandidate);
      useApplicationStore
        .getState()
        .reportSuccess("Project loaded successfully.");
    } catch (error) {
      reportFailure(
        error instanceof Error
          ? `Project load failed: ${error.message}`
          : "Project load failed.",
      );
    } finally {
      importingProjectRef.current = false;
      setImportingProject(false);
    }
  };

  const copyShareLink = async (): Promise<void> => {
    if (!renderedCandidate || !renderedSnapshot) {
      reportFailure("Copy Share Link requires a completed design.");
      return;
    }
    try {
      const url = createShareUrl(
        renderedCandidate,
        renderedSnapshot,
        window.location.href,
      );
      await navigator.clipboard.writeText(url);
      useApplicationStore.getState().reportSuccess("Share link copied.");
    } catch (error) {
      reportFailure(
        error instanceof Error
          ? `Unable to copy share link: ${error.message}`
          : "Unable to copy share link.",
      );
    }
  };

  const copyShareText = async (): Promise<void> => {
    if (!renderedCandidate || !renderedSnapshot) {
      reportFailure("Copy Share Text requires a completed design.");
      return;
    }
    try {
      const url = createShareUrl(
        renderedCandidate,
        renderedSnapshot,
        window.location.href,
      );
      await navigator.clipboard.writeText(
        createShareText(renderedCandidate, renderedSnapshot, url),
      );
      useApplicationStore.getState().reportSuccess("Share text copied.");
    } catch (error) {
      reportFailure(
        error instanceof Error
          ? `Unable to copy share text: ${error.message}`
          : "Unable to copy share text.",
      );
    }
  };

  const updateTypedProgression = (
    update: (
      configuration: ProgressionConfigurationV1,
    ) => ProgressionConfigurationV1,
  ): void => {
    setProgressionControlError(null);
    setProgressionInput({
      status: "configured",
      configuration: update(configuredProgression(progressionInput)),
    });
  };

  const setObjectiveCounts = (
    nextRequiredCount: number,
    nextOptionalCount: number,
  ): void => {
    if (
      !Number.isSafeInteger(nextRequiredCount) ||
      nextRequiredCount < 0 ||
      !Number.isSafeInteger(nextOptionalCount) ||
      nextOptionalCount < 0
    ) {
      setProgressionControlError(
        "Objective counts must be non-negative safe integers.",
      );
      return;
    }
    if (
      nextRequiredCount + nextOptionalCount >
      PROGRESSION_RESOURCE_BUDGETS.objectives
    ) {
      setProgressionControlError(
        `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.objectives} total objectives are supported.`,
      );
      return;
    }
    updateTypedProgression((current) =>
      resizeProgressionObjectives(
        current,
        nextRequiredCount,
        nextOptionalCount,
      ),
    );
  };

  const setPortalCounts = (nextCounts: Record<DoorType, number>): void => {
    if (
      PORTAL_TYPES.some(
        (type) =>
          !Number.isSafeInteger(nextCounts[type]) || nextCounts[type] < 0,
      )
    ) {
      setProgressionControlError(
        "Portal counts must be non-negative safe integers.",
      );
      return;
    }
    const total = PORTAL_TYPES.reduce(
      (count, type) => count + nextCounts[type],
      0,
    );
    if (total > PROGRESSION_RESOURCE_BUDGETS.portals) {
      setProgressionControlError(
        `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.portals} total portals are supported.`,
      );
      return;
    }
    updateTypedProgression((current) =>
      resizeProgressionPortals(current, nextCounts),
    );
  };

  const setObjectiveDependency = (
    target: (typeof dependencyTargets)[number] | undefined,
    objectiveId: string,
    checked: boolean,
  ): void => {
    if (!target) return;
    const current = configuredProgression(progressionInput);
    const entity = target.key.startsWith("objective:")
      ? current.objectives.find(({ id }) => target.key === `objective:${id}`)
      : current.portals.find(({ id }) => target.key === `portal:${id}`);
    if (!entity) return;
    if (
      checked &&
      !entity.dependencies.includes(objectiveId) &&
      progressionDependencyCount(current) >=
        PROGRESSION_RESOURCE_BUDGETS.dependencies
    ) {
      setProgressionControlError(
        `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.dependencies} explicit dependency relationships are supported.`,
      );
      return;
    }
    updateTypedProgression((configuration) => {
      if (target.key.startsWith("objective:")) {
        return {
          ...configuration,
          objectives: configuration.objectives.map((objective) =>
            target.key !== `objective:${objective.id}`
              ? objective
              : {
                  ...objective,
                  dependencies: checked
                    ? [...objective.dependencies, objectiveId]
                    : objective.dependencies.filter((id) => id !== objectiveId),
                },
          ),
        };
      }
      return {
        ...configuration,
        portals: configuration.portals.map((portal) =>
          target.key !== `portal:${portal.id}`
            ? portal
            : {
                ...portal,
                dependencies: checked
                  ? [...portal.dependencies, objectiveId]
                  : portal.dependencies.filter((id) => id !== objectiveId),
              },
        ),
      };
    });
  };

  const setExitDependency = (objectiveId: string, checked: boolean): void => {
    const current = configuredProgression(progressionInput);
    if (
      checked &&
      !current.exitDependencies.includes(objectiveId) &&
      progressionDependencyCount(current) >=
        PROGRESSION_RESOURCE_BUDGETS.dependencies
    ) {
      setProgressionControlError(
        `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.dependencies} explicit dependency relationships are supported.`,
      );
      return;
    }
    updateTypedProgression((configuration) => ({
      ...configuration,
      exitDependencies: checked
        ? [...configuration.exitDependencies, objectiveId]
        : configuration.exitDependencies.filter((id) => id !== objectiveId),
    }));
  };

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Labyrinth Software</p>
          <h1>Maze Studio</h1>
        </div>
        <div className="toolbar" aria-label="Project controls">
          <button
            type="button"
            disabled={importingProject}
            onClick={() => {
              if (!importingProjectRef.current) startGeneration();
            }}
          >
            Generate
          </button>
          <button
            type="button"
            onClick={() => {
              if (!importingProjectRef.current) startGeneration();
            }}
            disabled={
              !hasRenderedDesign || jobStatus === "running" || importingProject
            }
          >
            Regenerate
          </button>
          <button
            type="button"
            onClick={cancelGeneration}
            disabled={jobStatus !== "running"}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!hasRenderedDesign}
            onClick={() => void exportRenderedPng()}
          >
            Export PNG
          </button>
          <label>
            PNG resolution
            <select
              aria-label="PNG resolution"
              value={pngResolution}
              onChange={(event) =>
                setPngResolution(Number(event.currentTarget.value))
              }
            >
              <option value="25">25 px/m</option>
              <option value="50">50 px/m (default)</option>
              <option value="100">100 px/m</option>
            </select>
          </label>
          <button
            type="button"
            disabled={!hasRenderedDesign}
            onClick={() => void exportRenderedSvg()}
          >
            Export SVG
          </button>
          <button
            type="button"
            disabled={!hasRenderedDesign}
            onClick={saveProject}
          >
            Save Project
          </button>
          <button
            type="button"
            disabled={importingProject || jobStatus === "running"}
            onClick={() => loadInputRef.current?.click()}
          >
            Load Project
          </button>
          <input
            ref={loadInputRef}
            type="file"
            accept=".json,application/json"
            aria-label="Load project file"
            hidden
            disabled={importingProject || jobStatus === "running"}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void loadProject(file);
            }}
          />
          <button
            type="button"
            disabled={!hasRenderedDesign}
            onClick={() => void copyShareLink()}
          >
            Copy Share Link
          </button>
          <button
            type="button"
            disabled={!hasRenderedDesign}
            onClick={() => void copyShareText()}
          >
            Copy Share Text
          </button>
        </div>
      </header>

      <aside className="configuration-sidebar" aria-label="Maze configuration">
        <h2>Configuration</h2>
        <fieldset>
          <legend>Design Area</legend>
          <label>
            Display units
            <select
              aria-label="Display units"
              value={pending.units}
              onChange={(event) =>
                setPending({ units: event.currentTarget.value as UnitSystem })
              }
            >
              {DISPLAY_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </label>
          <label>
            Width ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              value={
                Number.isFinite(pending.widthMeters)
                  ? displayNumber(
                      metersToLength(pending.widthMeters, pending.units),
                    )
                  : ""
              }
              onChange={(event) => {
                const widthMeters = lengthToMeters(
                  event.currentTarget.valueAsNumber,
                  pending.units,
                );
                setPending({ widthMeters });
              }}
              aria-label="Design width"
            />
          </label>
          <label>
            Depth ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              value={
                Number.isFinite(pending.depthMeters)
                  ? displayNumber(
                      metersToLength(pending.depthMeters, pending.units),
                    )
                  : ""
              }
              onChange={(event) =>
                setPending({
                  depthMeters: lengthToMeters(
                    event.currentTarget.valueAsNumber,
                    pending.units,
                  ),
                })
              }
              aria-label="Design depth"
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Physical Construction</legend>
          <label>
            Wall thickness ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              value={
                Number.isFinite(pending.wallThicknessMeters)
                  ? displayNumber(
                      metersToLength(
                        pending.wallThicknessMeters,
                        pending.units,
                      ),
                    )
                  : ""
              }
              onChange={(event) =>
                setPending({
                  wallThicknessMeters: lengthToMeters(
                    event.currentTarget.valueAsNumber,
                    pending.units,
                  ),
                })
              }
              aria-label="Wall thickness"
            />
          </label>
          <label>
            Minimum passage width ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              value={
                Number.isFinite(pending.minimumPassageWidthMeters)
                  ? displayNumber(
                      metersToLength(
                        pending.minimumPassageWidthMeters,
                        pending.units,
                      ),
                    )
                  : ""
              }
              onChange={(event) =>
                setPending({
                  minimumPassageWidthMeters: lengthToMeters(
                    event.currentTarget.valueAsNumber,
                    pending.units,
                  ),
                })
              }
              aria-label="Minimum passage width"
            />
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="Override maximum ordinary corridor width"
              checked={pending.maximumOrdinaryCorridorWidthMeters !== null}
              onChange={(event) =>
                setPending({
                  maximumOrdinaryCorridorWidthMeters: event.currentTarget
                    .checked
                    ? effectiveMaximumOrdinaryCorridorWidthMeters(pending)
                    : null,
                })
              }
            />
            Override maximum ordinary corridor width
          </label>
          <label>
            Maximum ordinary corridor width ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              disabled={pending.maximumOrdinaryCorridorWidthMeters === null}
              value={displayNumber(
                metersToLength(
                  effectiveMaximumOrdinaryCorridorWidthMeters(pending),
                  pending.units,
                ),
              )}
              onChange={(event) =>
                setPending({
                  maximumOrdinaryCorridorWidthMeters: lengthToMeters(
                    event.currentTarget.valueAsNumber,
                    pending.units,
                  ),
                })
              }
              aria-label="Maximum ordinary corridor width"
            />
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="Use uniform corridor width"
              checked={pending.uniformCorridorWidthMeters !== null}
              onChange={(event) =>
                setPending({
                  uniformCorridorWidthMeters: event.currentTarget.checked
                    ? pending.minimumPassageWidthMeters
                    : null,
                })
              }
            />
            Use uniform corridor width
          </label>
          <label>
            Uniform corridor width ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              disabled={pending.uniformCorridorWidthMeters === null}
              value={
                pending.uniformCorridorWidthMeters === null
                  ? ""
                  : displayNumber(
                      metersToLength(
                        pending.uniformCorridorWidthMeters,
                        pending.units,
                      ),
                    )
              }
              onChange={(event) =>
                setPending({
                  uniformCorridorWidthMeters: lengthToMeters(
                    event.currentTarget.valueAsNumber,
                    pending.units,
                  ),
                })
              }
              aria-label="Uniform corridor width"
            />
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="Use construction increment"
              checked={pending.constructionIncrementMeters !== null}
              onChange={(event) =>
                setPending({
                  constructionIncrementMeters: event.currentTarget.checked
                    ? 0.5
                    : null,
                })
              }
            />
            Use construction increment
          </label>
          <label>
            Construction increment ({unitLabel(pending.units)})
            <input
              type="number"
              min="0"
              step="any"
              disabled={pending.constructionIncrementMeters === null}
              value={
                pending.constructionIncrementMeters === null
                  ? ""
                  : displayNumber(
                      metersToLength(
                        pending.constructionIncrementMeters,
                        pending.units,
                      ),
                    )
              }
              onChange={(event) =>
                setPending({
                  constructionIncrementMeters: lengthToMeters(
                    event.currentTarget.valueAsNumber,
                    pending.units,
                  ),
                })
              }
              aria-label="Construction increment"
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Chambers</legend>
          {chambers.map((chamber) => (
            <div key={chamber.id}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Enable chamber ${chamber.id}`}
                  checked={chamber.enabled}
                  onChange={(event) =>
                    setChamber(chamber.id, {
                      enabled: event.currentTarget.checked,
                    })
                  }
                />
                Enable chamber {chamber.id}
              </label>
              <label>
                Chamber {chamber.id} usable area (
                {unitLabel(pending.units, true)})
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={!chamber.enabled}
                  value={displayNumber(
                    squareMetersToArea(
                      chamber.areaMetersSquared,
                      pending.units,
                    ),
                  )}
                  onChange={(event) =>
                    setChamber(chamber.id, {
                      areaMetersSquared: areaToSquareMeters(
                        event.currentTarget.valueAsNumber,
                        pending.units,
                      ),
                    })
                  }
                  aria-label={`Chamber ${chamber.id} usable area`}
                />
              </label>
              <button
                type="button"
                aria-label={`Remove chamber ${chamber.id}`}
                onClick={() => removeChamber(chamber.id)}
              >
                Remove chamber
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={chambers.length >= 3}
            onClick={addChamber}
          >
            Add chamber
          </button>
        </fieldset>
        <fieldset>
          <legend>Topology</legend>
          <label>
            Mode
            <select
              value={pending.topology}
              onChange={(event) =>
                setPending({
                  topology: event.currentTarget
                    .value as typeof pending.topology,
                })
              }
              aria-label="Topology mode"
            >
              <option value="maze">Maze</option>
              <option value="labyrinth">Labyrinth</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </label>
          <label>
            Minimum topology nodes
            <input
              type="number"
              min="4"
              step="1"
              value={
                Number.isSafeInteger(pending.targetTopologyNodes)
                  ? pending.targetTopologyNodes
                  : ""
              }
              onChange={(event) =>
                setPending({
                  targetTopologyNodes: event.currentTarget.valueAsNumber,
                })
              }
              aria-label="Minimum topology nodes"
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Progression</legend>
          <label>
            Solvability mode
            <select
              aria-label="Solvability mode"
              value={pending.solvabilityMode}
              onChange={(event) =>
                setPending({
                  solvabilityMode: event.currentTarget
                    .value as typeof pending.solvabilityMode,
                })
              }
            >
              <option value="standard-solvable">Standard solvable</option>
              <option value="single-wall-addition">Single-wall addition</option>
              <option value="single-wall-removal">Single-wall removal</option>
            </select>
          </label>
          <label>
            Designated-wall placement
            <select
              aria-label="Designated-wall placement"
              value={wallPlacementPreference}
              onChange={(event) =>
                setWallPlacementPreference(
                  event.currentTarget.value as typeof wallPlacementPreference,
                )
              }
            >
              <option value="automatic">Automatic</option>
              <option value="early">Early</option>
              <option value="middle">Middle</option>
              <option value="late">Late</option>
            </select>
          </label>
          {progressionInput.status === "absent" ? (
            <button
              type="button"
              onClick={() => {
                setProgressionControlError(null);
                setProgressionInput({
                  status: "configured",
                  configuration: emptyProgression(),
                });
              }}
            >
              Configure progression
            </button>
          ) : (
            <>
              <p>
                Logical anchors are resolved to physical locations for each
                candidate.
              </p>
              <p>
                Progression resource budgets:{" "}
                {PROGRESSION_RESOURCE_BUDGETS.objectives} total objectives,{" "}
                {PROGRESSION_RESOURCE_BUDGETS.portals} total portals, and{" "}
                {PROGRESSION_RESOURCE_BUDGETS.dependencies} explicit dependency
                relationships.
              </p>
              <label>
                Required objectives
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label="Required objective count"
                  aria-invalid={Boolean(progressionControlError)}
                  value={requiredObjectiveCount}
                  onChange={(event) =>
                    setObjectiveCounts(
                      event.currentTarget.valueAsNumber,
                      optionalObjectiveCount,
                    )
                  }
                />
              </label>
              <label>
                Optional objectives
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label="Optional objective count"
                  aria-invalid={Boolean(progressionControlError)}
                  value={optionalObjectiveCount}
                  onChange={(event) =>
                    setObjectiveCounts(
                      requiredObjectiveCount,
                      event.currentTarget.valueAsNumber,
                    )
                  }
                />
              </label>
              <label>
                Progression mode
                <select
                  aria-label="Progression mode"
                  value={typedProgression.mode}
                  onChange={(event) =>
                    updateTypedProgression((current) =>
                      event.currentTarget.value === "ordered"
                        ? {
                            ...current,
                            mode: "ordered",
                            orderedRequiredObjectiveIds: current.objectives
                              .filter(({ required }) => required)
                              .map(({ id }) => id),
                          }
                        : ((configuration) => {
                            const unordered = {
                              ...configuration,
                              mode: "unordered" as const,
                            } as {
                              schemaVersion: 1;
                              mode: "unordered";
                              anchors: typeof configuration.anchors;
                              objectives: typeof configuration.objectives;
                              portals: typeof configuration.portals;
                              exitDependencies: typeof configuration.exitDependencies;
                              orderedRequiredObjectiveIds?: readonly string[];
                            };
                            delete unordered.orderedRequiredObjectiveIds;
                            return unordered;
                          })(current),
                    )
                  }
                >
                  <option value="unordered">Unordered</option>
                  <option value="ordered">Ordered</option>
                </select>
              </label>
              {typedProgression.mode === "ordered" && (
                <fieldset>
                  <legend>Required objective sequence</legend>
                  {typedProgression.objectives
                    .filter(({ required }) => required)
                    .map((objective, positionIndex) => (
                      <label key={objective.id}>
                        Position {positionIndex + 1}
                        <select
                          aria-label={`Required objective at position ${positionIndex + 1}`}
                          value={
                            typedProgression.orderedRequiredObjectiveIds?.[
                              positionIndex
                            ] ?? objective.id
                          }
                          onChange={(event) =>
                            updateTypedProgression((current) => {
                              const requiredIds = current.objectives
                                .filter(({ required }) => required)
                                .map(({ id }) => id);
                              const sequence = [
                                ...(current.orderedRequiredObjectiveIds ??
                                  requiredIds),
                              ];
                              const displacedObjectiveId =
                                sequence[positionIndex];
                              const selectedIndex = sequence.indexOf(
                                event.currentTarget.value,
                              );
                              sequence[positionIndex] =
                                event.currentTarget.value;
                              if (
                                selectedIndex >= 0 &&
                                selectedIndex !== positionIndex
                              ) {
                                sequence[selectedIndex] = displacedObjectiveId;
                              }
                              return {
                                ...current,
                                orderedRequiredObjectiveIds: Array.from(
                                  new Set(sequence),
                                ).concat(
                                  requiredIds.filter(
                                    (id) => !sequence.includes(id),
                                  ),
                                ),
                              };
                            })
                          }
                        >
                          {typedProgression.objectives
                            .filter(({ required }) => required)
                            .map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.id}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                </fieldset>
              )}
              <fieldset>
                <legend>Exit dependencies</legend>
                {typedProgression.objectives
                  .slice(0, MAX_RENDERED_OBJECTIVE_DEPENDENCY_OPTIONS)
                  .map((objective) => (
                    <label key={objective.id}>
                      <input
                        type="checkbox"
                        aria-label={`Exit depends on ${objective.id}`}
                        aria-invalid={Boolean(progressionControlError)}
                        checked={typedProgression.exitDependencies.includes(
                          objective.id,
                        )}
                        onChange={(event) =>
                          setExitDependency(
                            objective.id,
                            event.currentTarget.checked,
                          )
                        }
                      />
                      {objective.id}
                    </label>
                  ))}
              </fieldset>
              {PORTAL_TYPES.map((type) => (
                <label key={type}>
                  {type} portal count
                  <input
                    type="number"
                    min="0"
                    step="1"
                    aria-label={`${type} portal count`}
                    aria-invalid={Boolean(progressionControlError)}
                    value={portalCountByType[type]}
                    onChange={(event) =>
                      setPortalCounts({
                        ...portalCountByType,
                        [type]: event.currentTarget.valueAsNumber,
                      })
                    }
                  />
                </label>
              ))}
              {dependencyTargets.length > 0 && (
                <>
                  <label>
                    Find dependency target
                    <input
                      type="search"
                      aria-label="Find dependency target"
                      value={dependencyTargetFilter}
                      onChange={(event) =>
                        setDependencyTargetFilter(event.currentTarget.value)
                      }
                    />
                  </label>
                  <label>
                    Dependency target
                    <select
                      aria-label="Dependency target"
                      value={selectedDependencyTarget?.key ?? ""}
                      onChange={(event) =>
                        setDependencyTarget(event.currentTarget.value)
                      }
                    >
                      {visibleDependencyTargets.map(({ key, label }) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <fieldset>
                    <legend>
                      {selectedDependencyTarget?.label} dependencies
                    </legend>
                    {typedProgression.objectives
                      .slice(0, MAX_RENDERED_OBJECTIVE_DEPENDENCY_OPTIONS)
                      .filter(
                        (objective) =>
                          selectedDependencyTarget?.key !==
                          `objective:${objective.id}`,
                      )
                      .map((objective) => {
                        const isObjective =
                          selectedDependencyTarget?.key.startsWith(
                            "objective:",
                          ) ?? false;
                        const selectedEntity = isObjective
                          ? typedProgression.objectives.find(
                              ({ id }) =>
                                selectedDependencyTarget?.key ===
                                `objective:${id}`,
                            )
                          : typedProgression.portals.find(
                              ({ id }) =>
                                selectedDependencyTarget?.key ===
                                `portal:${id}`,
                            );
                        return (
                          <label key={objective.id}>
                            <input
                              type="checkbox"
                              aria-label={`${selectedDependencyTarget?.label} depends on ${objective.id}`}
                              aria-invalid={Boolean(progressionControlError)}
                              checked={
                                selectedEntity?.dependencies.includes(
                                  objective.id,
                                ) ?? false
                              }
                              onChange={(event) =>
                                setObjectiveDependency(
                                  selectedDependencyTarget,
                                  objective.id,
                                  event.currentTarget.checked,
                                )
                              }
                            />
                            {objective.id}
                          </label>
                        );
                      })}
                  </fieldset>
                </>
              )}
              <details>
                <summary>Advanced JSON compatibility</summary>
                <label>
                  Progression configuration (JSON)
                  <textarea
                    aria-label="Progression configuration JSON"
                    aria-invalid={progressionIssues.length > 0}
                    value={progressionValue}
                    onChange={(event) => {
                      setProgressionControlError(null);
                      setProgressionInput(
                        parseProgressionConfigurationJson(
                          event.currentTarget.value,
                        ),
                      );
                    }}
                    rows={12}
                    spellCheck={false}
                  />
                </label>
              </details>
              {progressionIssues.length > 0 && (
                <ul role="alert">
                  {progressionIssues.map((issue, index) => (
                    <li key={`${issue.field}-${index}`}>{issue.message}</li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                onClick={() => setProgressionInput({ status: "absent" })}
              >
                Remove progression configuration
              </button>
            </>
          )}
        </fieldset>
        <fieldset>
          <legend>Seed</legend>
          <label>
            Seed mode
            <select
              aria-label="Seed mode"
              value={pending.seedMode}
              onChange={(event) =>
                setPending({
                  seedMode: event.currentTarget
                    .value as typeof pending.seedMode,
                })
              }
            >
              <option value="random">Random</option>
              <option value="fixed">Fixed</option>
            </select>
          </label>
          <label>
            Fixed seed
            <input
              type="text"
              aria-label="Fixed seed"
              disabled={pending.seedMode !== "fixed"}
              value={pending.seed}
              onChange={(event) =>
                setPending({ seed: event.currentTarget.value })
              }
            />
          </label>
          <p>Random mode creates a fresh seed for every generation job.</p>
        </fieldset>
        <fieldset>
          <legend>Entrance placement</legend>
          <label>
            Wall
            <select
              aria-label="Entrance wall"
              value={pending.entrancePlacement.wall}
              onChange={(event) =>
                setPending({
                  entrancePlacement: {
                    ...pending.entrancePlacement,
                    wall: event.currentTarget.value as PerimeterWallPreference,
                  },
                })
              }
            >
              <option value="north">North</option>
              <option value="south">South</option>
              <option value="east">East</option>
              <option value="west">West</option>
              <option value="random">Random</option>
            </select>
          </label>
          <label>
            Position
            <select
              aria-label="Entrance position"
              value={pending.entrancePlacement.position}
              onChange={(event) =>
                setPending({
                  entrancePlacement: {
                    ...pending.entrancePlacement,
                    position: event.currentTarget
                      .value as PerimeterPositionPreference,
                  },
                })
              }
            >
              {(["start", "middle", "end", "random"] as const).map(
                (position) => (
                  <option key={position} value={position}>
                    {positionLabel(position, pending.entrancePlacement.wall)}
                  </option>
                ),
              )}
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Exit placement</legend>
          <label>
            Wall
            <select
              aria-label="Exit wall"
              value={pending.exitPlacement.wall}
              onChange={(event) =>
                setPending({
                  exitPlacement: {
                    ...pending.exitPlacement,
                    wall: event.currentTarget.value as PerimeterWallPreference,
                  },
                })
              }
            >
              <option value="north">North</option>
              <option value="south">South</option>
              <option value="east">East</option>
              <option value="west">West</option>
              <option value="random">Random</option>
            </select>
          </label>
          <label>
            Position
            <select
              aria-label="Exit position"
              value={pending.exitPlacement.position}
              onChange={(event) =>
                setPending({
                  exitPlacement: {
                    ...pending.exitPlacement,
                    position: event.currentTarget
                      .value as PerimeterPositionPreference,
                  },
                })
              }
            >
              {(["start", "middle", "end", "random"] as const).map(
                (position) => (
                  <option key={position} value={position}>
                    {positionLabel(position, pending.exitPlacement.wall)}
                  </option>
                ),
              )}
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Generation</legend>
          <label>
            Generation strategy
            <select
              value={pending.strategy}
              onChange={(event) =>
                setPending({
                  strategy: event.currentTarget
                    .value as typeof pending.strategy,
                })
              }
            >
              <option value="generate-once">Generate Once</option>
              <option value="optimize-preferences">
                Optimize for Preferences
              </option>
            </select>
          </label>
          <label>
            Optimization effort
            <select
              value={pending.effort}
              onChange={(event) =>
                setPending({
                  effort: event.currentTarget.value as typeof pending.effort,
                })
              }
            >
              <option value="fast">Fast</option>
              <option value="balanced">Balanced</option>
              <option value="thorough">Thorough</option>
            </select>
          </label>
        </fieldset>
        <DifficultyScorePanel
          rawMetrics={null}
          weights={difficultyWeights}
          onWeightsChange={setDifficultyWeights}
        />
        {configurationIssues.length > 0 && (
          <ul role="alert" aria-label="Physical configuration errors">
            {configurationIssues.map((issue, index) => (
              <li key={`${issue.field}-${index}`}>{issue.message}</li>
            ))}
          </ul>
        )}
      </aside>

      <section className="viewport-panel" aria-label="Maze viewport">
        <div className="viewport-empty">
          <p className="job-status" role="status">
            Status: {importingProject ? "Project import in progress" : feedback}
          </p>
          {importingProject && (
            <section aria-label="Project import progress" role="status">
              <h2>Loading project…</h2>
              <p>Validating project and its evidence.</p>
              <progress aria-label="Project import progress" />
              <p>Progress is indeterminate</p>
            </section>
          )}
          {progress && <GenerationProgress progress={progress} />}
          {renderedCandidate ? (
            <>
              <p>Rendered maze: {renderedCandidate.metadata.id}</p>
              <dl aria-label="Generated geometry metrics">
                <dt>Actual generated dimensions</dt>
                <dd>
                  {displayNumber(
                    metersToLength(
                      renderedCandidate.geometry.boundsWidthMeters,
                      renderedSnapshot?.config.units ?? pending.units,
                    ),
                  )}{" "}
                  {unitLabel(renderedSnapshot?.config.units ?? pending.units)} ×{" "}
                  {displayNumber(
                    metersToLength(
                      renderedCandidate.geometry.boundsDepthMeters,
                      renderedSnapshot?.config.units ?? pending.units,
                    ),
                  )}{" "}
                  {unitLabel(renderedSnapshot?.config.units ?? pending.units)}
                </dd>
                <dt>Actual corridor width</dt>
                <dd>
                  {renderedCandidate.geometry.gridAllocation
                    ?.corridorWidthRangeMeters
                    ? `${displayNumber(
                        metersToLength(
                          renderedCandidate.geometry.gridAllocation
                            .corridorWidthRangeMeters[0],
                          renderedSnapshot?.config.units ?? pending.units,
                        ),
                      )}–${displayNumber(
                        metersToLength(
                          renderedCandidate.geometry.gridAllocation
                            .corridorWidthRangeMeters[1],
                          renderedSnapshot?.config.units ?? pending.units,
                        ),
                      )}`
                    : renderedCandidate.geometry.gridAllocation
                          ?.corridorWidthMeters !== undefined
                      ? displayNumber(
                          metersToLength(
                            renderedCandidate.geometry.gridAllocation
                              .corridorWidthMeters,
                            renderedSnapshot?.config.units ?? pending.units,
                          ),
                        )
                      : "Unavailable"}{" "}
                  {unitLabel(renderedSnapshot?.config.units ?? pending.units)}
                </dd>
                <dt>Achieved topology-node count</dt>
                <dd>{renderedCandidate.topology.nodes.length}</dd>
                <dt>Physical allocation</dt>
                <dd>
                  {renderedCandidate.metadata.allocationOptimality ===
                  "proven-optimal"
                    ? "Proven optimal"
                    : "Best known; higher-ranked allocations remain unresolved"}
                </dd>
              </dl>
              {renderedCandidate.structuralComplexity.status === "complete" ? (
                <>
                  <p>
                    Achieved structural metrics from the selected
                    candidate&apos;s validated navigation. These differ from the
                    configured topology target and weighted difficulty.
                  </p>
                  <dl aria-label="Achieved structural metrics">
                    <dt>Junction density</dt>
                    <dd>
                      {displayNumber(
                        renderedCandidate.structuralComplexity.metrics
                          .junctionDensity,
                      )}
                    </dd>
                    <dt>Branching degree</dt>
                    <dd>
                      {displayNumber(
                        renderedCandidate.structuralComplexity.metrics
                          .branchingDegree,
                      )}
                    </dd>
                    <dt>Dead-end density</dt>
                    <dd>
                      {displayNumber(
                        renderedCandidate.structuralComplexity.metrics
                          .deadEndDensity,
                      )}
                    </dd>
                    <dt>Total corridor length</dt>
                    <dd>
                      {displayNumber(
                        metersToLength(
                          renderedCandidate.structuralComplexity.metrics
                            .totalCorridorLengthMeters,
                          renderedSnapshot?.config.units ?? pending.units,
                        ),
                      )}{" "}
                      {unitLabel(
                        renderedSnapshot?.config.units ?? pending.units,
                      )}
                    </dd>
                    <dt>Loop structure</dt>
                    <dd>
                      {displayNumber(
                        renderedCandidate.structuralComplexity.metrics
                          .loopStructure,
                      )}
                    </dd>
                    <dt>Alternative-route availability</dt>
                    <dd>
                      {displayNumber(
                        renderedCandidate.structuralComplexity.metrics
                          .alternativeRouteAvailability,
                      )}
                    </dd>
                    <dt>Structural evidence provenance</dt>
                    <dd>
                      Candidate {renderedCandidate.metadata.id}; algorithm{" "}
                      {renderedCandidate.metadata.algorithmVersion}
                    </dd>
                  </dl>
                </>
              ) : (
                <p
                  role="status"
                  aria-label="Achieved structural metrics unavailable"
                >
                  Achieved structural metrics unavailable:{" "}
                  {renderedCandidate.structuralComplexity.status ===
                  "incomplete"
                    ? `incomplete (${renderedCandidate.structuralComplexity.reason})`
                    : `invalid (${renderedCandidate.structuralComplexity.reason})`}
                  . Configured topology target and weighted difficulty are not
                  structural measurements.
                </p>
              )}
              <p>
                Rendered generation seed:{" "}
                <code aria-label="Rendered generation seed">
                  {renderedSnapshot?.config.seed ?? "Unavailable"}
                </code>
              </p>
              <button
                type="button"
                disabled={!renderedSnapshot}
                onClick={() =>
                  renderedSnapshot &&
                  void copyRenderedSeed(
                    renderedSnapshot.config.seed,
                    useApplicationStore.getState().reportSuccess,
                    useApplicationStore.getState().reportFailure,
                  )
                }
              >
                Copy rendered seed
              </button>
              <p>
                Rendered candidate seed:{" "}
                <code>{renderedCandidate.metadata.seed}</code>
              </p>
              <p>
                Verification: {renderedCandidate.metadata.verificationStatus} (
                {renderedCandidate.metadata.verificationScope})
              </p>
              {renderedCandidate.togglePair && (
                <p>
                  Toggle pair verified: wall present unsolvable; wall removed
                  solvable.
                </p>
              )}
              {renderedCandidate.difficulty && (
                <SubmittedDifficultySummary
                  result={renderedCandidate.difficulty.score}
                  scope={renderedCandidate.difficulty.scope}
                />
              )}
              {renderedCandidate.completionRoute?.status === "unavailable" && (
                <p>
                  Completion route unavailable:{" "}
                  {completionRouteUnavailableMessage(
                    renderedCandidate.completionRoute.reason,
                  )}{" "}
                  ({renderedCandidate.completionRoute.reason}).
                </p>
              )}
              {renderedCandidate.modificationCandidates.status !==
                "complete" && (
                <p>
                  Candidate analysis{" "}
                  {renderedCandidate.modificationCandidates.status}:{" "}
                  {renderedCandidate.modificationCandidates.reason}.
                </p>
              )}
              <MazeViewport
                key={renderedCandidate.metadata.id}
                geometry={renderedCandidate.geometry}
                displayUnit={renderedSnapshot?.config.units ?? pending.units}
                constructionIncrementMeters={
                  renderedSnapshot?.config.constructionIncrementMeters ?? null
                }
                objectives={viewportObjectives}
                designatedWall={renderedCandidate.togglePair?.wall}
                completionRoute={renderedCandidate.completionRoute}
                candidateOverlays={candidateOverlays}
                onPresentationChange={setExportPresentation}
              />
            </>
          ) : (
            <svg
              viewBox="0 0 800 500"
              role="img"
              aria-label="Read-only maze viewport"
            >
              <text x="400" y="250" textAnchor="middle" fill="currentColor">
                No rendered maze
              </text>
            </svg>
          )}
        </div>
      </section>
    </main>
  );
}

export default App;
