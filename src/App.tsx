import "./App.css";
import { useEffect, useRef, useState } from "react";
import { GenerationProgress } from "./components/GenerationProgress";
import {
  DifficultyScorePanel,
  SubmittedDifficultySummary,
} from "./components/DifficultyScorePanel";
import { MazeViewport } from "./components/MazeViewport";
import { createBrowserPipeline } from "./core/generation/browserPipeline";
import { useConfigurationStore } from "./core/config/configurationStore";
import { resolveGenerationSeed } from "./core/config/seed";
import { validateChambers, validateMazeConfig } from "./core/config/validation";
import {
  parseProgressionConfigurationJson,
  validateProgressionConfiguration,
} from "./core/config/progressionConfiguration";
import { useApplicationStore } from "./core/state/applicationStore";
import type {
  PerimeterPositionPreference,
  PerimeterWallPreference,
  ProgressionConfigurationInput,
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
  serializeProjectJson,
} from "./core/persistence/projectSharing";
import { exportPngFile, exportSvgFile } from "./core/persistence/svgExport";

type ApplicationPipeline = ReturnType<typeof createBrowserPipeline>;

let applicationPipeline: ApplicationPipeline | null = null;

function getApplicationPipeline(): ApplicationPipeline {
  if (applicationPipeline) return applicationPipeline;
  applicationPipeline = createBrowserPipeline({
    onStart: () => useApplicationStore.getState().startGeneration(),
    onProgress: (progress) =>
      useApplicationStore.getState().reportProgress(progress),
    onPublish: (candidate, configuration) => {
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

function displayNumber(value: number): string {
  return String(Number(value.toPrecision(7)));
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
  const [pngResolution, setPngResolution] = useState(2);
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
  const setProgressionInput = useConfigurationStore(
    (state) => state.setProgressionInput,
  );
  const progressionIssues =
    progressionInput.status === "invalid"
      ? [{ field: "progression", message: progressionInput.message }]
      : progressionInput.status === "configured"
        ? validateProgressionConfiguration(progressionInput.configuration)
        : [];
  const configurationIssues = [
    ...validateMazeConfig(pending),
    ...validateChambers(chambers),
  ];
  const polarCenter = renderedCandidate?.geometry.polarGrid?.center;
  const occupiedDiameter = polarCenter
    ? renderedCandidate?.geometry.walls.reduce<number | null>(
        (diameter, wall) => {
          if (
            wall.kind !== "circular" ||
            wall.center.x !== polarCenter.x ||
            wall.center.y !== polarCenter.y
          )
            return diameter;
          const wallDiameter = 2 * wall.radiusMeters + wall.thicknessMeters;
          return diameter === null
            ? wallDiameter
            : Math.max(diameter, wallDiameter);
        },
        null,
      )
    : null;
  const hasRenderedDesign = renderedDesignId !== null;
  const candidateOverlays =
    renderedCandidate?.modificationCandidates.entries.flatMap((entry, index) =>
      entry.impact.status === "complete" &&
      entry.impact.modified.physicalValidation.status === "valid"
        ? [
            {
              id: `${index + 1}: ${entry.modification.kind} ${entry.modification.action}`,
              geometry: entry.impact.candidateOverlay.geometry,
            },
          ]
        : [],
    ) ?? [];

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
      useApplicationStore
        .getState()
        .completeGeneration(reconstructed.candidate);
      useApplicationStore
        .getState()
        .reportSuccess("Share payload reconstructed successfully.");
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
    const svg = document.querySelector<SVGSVGElement>(
      'svg[aria-label="Read-only maze viewport"]',
    );
    if (!svg || !renderedCandidate) {
      reportFailure("SVG export requires a completed design.");
      return;
    }
    try {
      await exportSvgFile(svg, `${renderedCandidate.metadata.id}.svg`);
      useApplicationStore.getState().reportSuccess("SVG export completed.");
    } catch (error) {
      reportFailure(
        error instanceof Error ? error.message : "Unable to export the SVG.",
      );
    }
  };

  const exportRenderedPng = async (): Promise<void> => {
    const svg = document.querySelector<SVGSVGElement>(
      'svg[aria-label="Read-only maze viewport"]',
    );
    if (!svg || !renderedCandidate) {
      reportFailure("PNG export requires a completed design.");
      return;
    }
    try {
      await exportPngFile(
        svg,
        `${renderedCandidate.metadata.id}.png`,
        pngResolution,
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
    try {
      const decoded = parseProjectJson(await file.text());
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
      useApplicationStore.getState().completeGeneration(decoded.candidate);
      useApplicationStore
        .getState()
        .reportSuccess("Project loaded successfully.");
    } catch (error) {
      reportFailure(
        error instanceof Error
          ? `Project load failed: ${error.message}`
          : "Project load failed.",
      );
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

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Labyrinth Software</p>
          <h1>Maze Studio</h1>
        </div>
        <div className="toolbar" aria-label="Project controls">
          <button type="button" onClick={startGeneration}>
            Generate
          </button>
          <button
            type="button"
            onClick={startGeneration}
            disabled={!hasRenderedDesign || jobStatus === "running"}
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
              <option value="1">1x</option>
              <option value="2">2x</option>
              <option value="4">4x</option>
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
          <button type="button" onClick={() => loadInputRef.current?.click()}>
            Load Project
          </button>
          <input
            ref={loadInputRef}
            type="file"
            accept=".json,application/json"
            aria-label="Load project file"
            hidden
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
            {pending.geometry === "circular" ? "Diameter" : "Width"} (
            {unitLabel(pending.units)})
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
                setPending({
                  widthMeters,
                  ...(pending.geometry === "circular"
                    ? { depthMeters: widthMeters }
                    : {}),
                });
              }}
              aria-label={
                pending.geometry === "circular"
                  ? "Design diameter"
                  : "Design width"
              }
            />
          </label>
          {pending.geometry !== "circular" && (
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
          )}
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
              onClick={() =>
                setProgressionInput({
                  status: "configured",
                  configuration: {
                    schemaVersion: 1,
                    mode: "unordered",
                    anchors: [],
                    objectives: [],
                    portals: [],
                    exitDependencies: [],
                  },
                })
              }
            >
              Configure progression
            </button>
          ) : (
            <>
              <p>
                Logical anchors are resolved to physical locations for each
                candidate.
              </p>
              <label>
                Progression configuration (JSON)
                <textarea
                  aria-label="Progression configuration JSON"
                  aria-invalid={progressionIssues.length > 0}
                  value={progressionEditorValue(progressionInput)}
                  onChange={(event) =>
                    setProgressionInput(
                      parseProgressionConfigurationJson(
                        event.currentTarget.value,
                      ),
                    )
                  }
                  rows={12}
                  spellCheck={false}
                />
              </label>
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
          <legend>Geometry</legend>
          <label>
            Mode
            <select
              value={pending.geometry}
              onChange={(event) =>
                setPending({
                  geometry: event.currentTarget
                    .value as typeof pending.geometry,
                  ...(event.currentTarget.value === "circular"
                    ? {
                        widthMeters: Math.min(
                          pending.widthMeters,
                          pending.depthMeters,
                        ),
                        depthMeters: Math.min(
                          pending.widthMeters,
                          pending.depthMeters,
                        ),
                      }
                    : {}),
                })
              }
              aria-label="Geometry mode"
            >
              <option value="orthogonal">Orthogonal</option>
              <option value="circular">Circular</option>
              <option value="mixed">Mixed</option>
            </select>
          </label>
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
            Status: {feedback}
          </p>
          {progress && <GenerationProgress progress={progress} />}
          {renderedCandidate ? (
            <>
              <p>Rendered maze: {renderedCandidate.metadata.id}</p>
              <dl aria-label="Generated geometry metrics">
                <dt>
                  {renderedSnapshot?.config.geometry === "circular"
                    ? "Actual occupied diameter"
                    : "Actual generated dimensions"}
                </dt>
                <dd>
                  {renderedSnapshot?.config.geometry === "circular" ? (
                    occupiedDiameter == null ? (
                      "Unavailable"
                    ) : (
                      `${displayNumber(
                        metersToLength(
                          occupiedDiameter,
                          renderedSnapshot.config.units,
                        ),
                      )} ${unitLabel(renderedSnapshot.config.units)}`
                    )
                  ) : (
                    <>
                      {displayNumber(
                        metersToLength(
                          renderedCandidate.geometry.boundsWidthMeters,
                          renderedSnapshot?.config.units ?? pending.units,
                        ),
                      )}{" "}
                      {unitLabel(
                        renderedSnapshot?.config.units ?? pending.units,
                      )}{" "}
                      ×{" "}
                      {displayNumber(
                        metersToLength(
                          renderedCandidate.geometry.boundsDepthMeters,
                          renderedSnapshot?.config.units ?? pending.units,
                        ),
                      )}{" "}
                      {unitLabel(
                        renderedSnapshot?.config.units ?? pending.units,
                      )}
                    </>
                  )}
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
              </dl>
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
                  {renderedCandidate.completionRoute.reason}.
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
                objectives={renderedCandidate.objectiveLocations}
                designatedWall={renderedCandidate.togglePair?.wall}
                completionRoute={renderedCandidate.completionRoute}
                candidateOverlays={candidateOverlays}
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
