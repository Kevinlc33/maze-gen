import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "./core/config/defaults";
import { useConfigurationStore } from "./core/config/configurationStore";
import { validatePhysicalCandidate } from "./core/navigation/physicalNavigation";
import { constructAllocatedGeometry } from "./core/geometry/allocatedConstruction";
import { generateIntendedTopology } from "./core/topology/generator";
import { deriveTopologyDimensions } from "./core/topology/topologySizing";
import { verifySolvability } from "./core/verification/finiteStateVerifier";
import { analyzeStructuralComplexity } from "./core/optimization/structuralComplexity";
import { scoreDifficulty } from "./core/optimization/difficultyScoring";
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "./core/algorithmVersions";
import {
  createShareUrl,
  downloadTextFile,
  parseProjectJson,
  readSharePayloadFromUrl,
  revalidateProjectCandidate,
  serializeProjectJson,
} from "./core/persistence/projectSharing";
import { exportPngFile, exportSvgFile } from "./core/persistence/svgExport";
import { useApplicationStore } from "./core/state/applicationStore";
import type { BrowserPipelineOptions } from "./core/generation/browserPipeline";
import type { ConfigurationSnapshot } from "./core/config/configurationStore";
import {
  createCandidatePipeline,
  type VerifiedCandidate,
} from "./core/generation/candidatePipeline";
import {
  buildCandidate,
  type CandidateBuildPayload,
  type CandidateBuildResult,
} from "./core/generation/candidateWorker";
import type { WorkerPort } from "./core/workers/jobScheduler";
import type { RenderedCandidate } from "./core/generation/browserPipelineProtocol";
import type { PhysicalModificationImpactResult } from "./core/verification/modificationImpact";
import type { ModificationCandidateEntry } from "./core/generation/productionModificationCandidates";

const pipelineTestHooks = vi.hoisted(() => ({
  options: undefined as unknown,
  instance: undefined as unknown,
  candidate: undefined as unknown,
  requests: [] as unknown[],
  holdResponses: false,
  completePending: undefined as (() => void) | undefined,
  reset: undefined as (() => void) | undefined,
}));

const viewportTestHooks = vi.hoisted(() => ({
  omitExportOptions: false,
}));

vi.mock("./core/generation/browserPipeline", () => {
  return {
    createBrowserPipeline: (options: BrowserPipelineOptions) => {
      pipelineTestHooks.options = options;
      let active: {
        resolve: () => void;
        configuration: ConfigurationSnapshot;
      } | null = null;
      const pipeline = {
        generate: vi.fn(
          (configuration: ConfigurationSnapshot, candidateIndex?: number) => {
            if (configuration.progressionInput.status === "invalid") {
              options.onFailure(configuration.progressionInput.message);
              return Promise.resolve();
            }
            const submittedConfiguration =
              configuration.config.strategy === "optimize-preferences" &&
              configuration.progressionInput.status === "absent"
                ? {
                    ...configuration,
                    progressionInput: {
                      status: "configured" as const,
                      configuration: {
                        schemaVersion: 1 as const,
                        mode: "unordered" as const,
                        anchors: [],
                        objectives: [],
                        portals: [],
                        exitDependencies: [],
                      },
                    },
                  }
                : configuration;
            pipelineTestHooks.requests.push({
              configuration: submittedConfiguration,
              candidateIndex,
            });
            active?.resolve();
            active = null;
            options.onStart();
            return new Promise<void>((resolve) => {
              const run = {
                resolve,
                configuration: submittedConfiguration,
              };
              active = run;
              const publish = () => {
                if (active !== run) return;
                const candidate = pipelineTestHooks.candidate as
                  RenderedCandidate | undefined;
                if (!candidate)
                  throw new Error("Expected the App candidate fixture.");
                options.onPublish(
                  {
                    ...candidate,
                    metadata: {
                      ...candidate.metadata,
                      candidateIndex: candidateIndex ?? 0,
                    },
                  },
                  run.configuration,
                );
                active = null;
                resolve();
              };
              pipelineTestHooks.completePending = publish;
              if (!pipelineTestHooks.holdResponses) queueMicrotask(publish);
            });
          },
        ),
        cancel: vi.fn(() => {
          if (!active) return false;
          const cancelled = active;
          active = null;
          options.onCancel();
          cancelled.resolve();
          return true;
        }),
        dispose: vi.fn(() => {
          active?.resolve();
          active = null;
        }),
      };
      pipelineTestHooks.reset = () => {
        active?.resolve();
        active = null;
        pipelineTestHooks.completePending = undefined;
      };
      pipelineTestHooks.instance = pipeline;
      return pipeline;
    },
  };
});

vi.mock("./components/MazeViewport", async (importOriginal) => {
  const React = await import("react");
  const actual =
    await importOriginal<typeof import("./components/MazeViewport")>();
  const MazeViewportWithOptionalExportOptions = (
    props: Parameters<typeof actual.MazeViewport>[0],
  ) => {
    const { onPresentationChange } = props;
    React.useEffect(() => {
      if (viewportTestHooks.omitExportOptions) {
        onPresentationChange?.({});
      }
    }, [onPresentationChange]);
    return React.createElement(actual.MazeViewport, {
      ...props,
      onPresentationChange: viewportTestHooks.omitExportOptions
        ? undefined
        : props.onPresentationChange,
    });
  };
  return {
    ...actual,
    MazeViewport: MazeViewportWithOptionalExportOptions,
  };
});

vi.mock("./core/persistence/projectSharing", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./core/persistence/projectSharing")>();
  return {
    ...actual,
    downloadTextFile: vi.fn(),
    parseProjectJson: vi.fn(),
    readSharePayloadFromUrl: vi.fn(actual.readSharePayloadFromUrl),
    revalidateProjectCandidate: vi.fn(),
  };
});

vi.mock("./core/persistence/svgExport", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./core/persistence/svgExport")>();
  return {
    ...actual,
    exportPngFile: vi.fn(),
    exportSvgFile: vi.fn(),
  };
});

let originalClipboard: PropertyDescriptor | undefined;

function createAppCandidateFixture(): VerifiedCandidate {
  const snapshot = useConfigurationStore.getState().snapshotPending();
  const configuration: ConfigurationSnapshot = {
    ...snapshot,
    config: {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 10,
      depthMeters: 10,
      constructionIncrementMeters: null,
      targetTopologyNodes: 4,
      seed: "app-component-fixture",
    },
    chambers: snapshot.chambers.map((chamber) => ({
      ...chamber,
      enabled: false,
    })),
  };
  const config = configuration.config;
  const dimensions = deriveTopologyDimensions(configuration);
  if (dimensions.status !== "selected")
    throw new Error("Expected the small App fixture to have grid dimensions.");
  const topology = generateIntendedTopology({
    rows: dimensions.rows,
    columns: dimensions.columns,
    mode: config.topology,
    seed: config.seed,
  });
  const construction = constructAllocatedGeometry(
    topology,
    config,
    dimensions.allocation,
    [],
  );
  if (!construction.geometry)
    throw new Error("Expected the small App fixture to construct.");
  construction.geometry.levelId = "app-component-candidate";
  const physical = validatePhysicalCandidate(
    topology,
    construction.geometry,
    config.minimumPassageWidthMeters,
  );
  if (!physical.validatedNavigation)
    throw new Error("Expected the small App fixture to validate.");
  const progression = {
    progressionMode: "unordered" as const,
    objectives: [],
    exitDependencies: [],
    provenance: { schemaVersion: 1 as const, anchorMappings: [] },
  };
  const verification = verifySolvability(
    physical.validatedNavigation,
    progression,
  );
  if (verification.status !== "solvable")
    throw new Error("Expected the small App fixture to be solvable.");
  const difficulty = scoreDifficulty(
    {
      distanceMeters: 10,
      decisionComplexityBits: 2,
      requiredBacktrackingMeters: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    },
    DEFAULT_DIFFICULTY_WEIGHTS,
  );
  if (difficulty.status !== "scored")
    throw new Error("Expected a scored App fixture.");
  return {
    metadata: {
      id: construction.geometry.levelId,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      candidateIndex: 0,
      seed: config.seed,
      verificationStatus: verification.status,
      verificationScope: verification.scope,
      verificationProvenance: verification.provenance,
      fullyVerified: false,
      allocationOptimality: "proven-optimal",
    },
    geometry: construction.geometry,
    topology,
    navigation: physical.validatedNavigation,
    verification,
    structuralComplexity: analyzeStructuralComplexity(
      physical.validatedNavigation,
    ),
    togglePair: null,
    difficulty: { scope: "selected", score: difficulty },
    secretFreeVerification: null,
    progression: null,
    objectiveLocations: [],
    completionRoute: null,
    modificationCandidates: {
      status: "unavailable",
      entries: [],
      reason: "The App component fixture has no progression.",
    },
  };
}

const appCandidateFixture = createAppCandidateFixture();

function generationStatus() {
  return screen.getByText(/^Status:/);
}

function pipelineRequests(): Array<{
  configuration: ConfigurationSnapshot;
  candidateIndex?: number;
}> {
  return pipelineTestHooks.requests as Array<{
    configuration: ConfigurationSnapshot;
    candidateIndex?: number;
  }>;
}

async function generateRenderedDesign() {
  fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
  await waitFor(
    () => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    },
    { timeout: 5_000 },
  );
  const candidate = useApplicationStore.getState().renderedCandidate;
  const snapshot = useConfigurationStore.getState().renderedSnapshot;
  if (!candidate || !snapshot) {
    throw new Error("Expected generation to publish a candidate and snapshot");
  }
  return { candidate, snapshot };
}

describe("Maze application shell", { timeout: 10_000 }, () => {
  beforeEach(() => {
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    window.history.replaceState(null, "", "/");
    viewportTestHooks.omitExportOptions = false;
    pipelineTestHooks.candidate = appCandidateFixture;
    pipelineTestHooks.requests.length = 0;
    pipelineTestHooks.holdResponses = false;
    pipelineTestHooks.reset?.();
    vi.mocked(downloadTextFile).mockReset();
    vi.mocked(parseProjectJson).mockReset();
    vi.mocked(readSharePayloadFromUrl).mockClear();
    vi.mocked(revalidateProjectCandidate).mockReset();
    vi.mocked(exportPngFile).mockReset();
    vi.mocked(exportSvgFile).mockReset();
    useConfigurationStore.setState({
      pending: { ...DEFAULT_MAZE_CONFIG },
      rendered: null,
      renderedSnapshot: null,
      editRevision: 0,
      chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
      difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
      wallPlacementPreference: "automatic",
      progressionInput: { status: "absent" },
    });
    useApplicationStore.setState({
      jobStatus: "idle",
      renderedDesignId: null,
      renderedCandidate: null,
      feedback: "Ready",
      progress: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalClipboard) {
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("renders configuration and a read-only viewport", () => {
    render(<App />);

    expect(screen.getByLabelText("Maze configuration")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Read-only maze viewport" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Minimum topology nodes")).toHaveValue(100);
  });

  it("keeps the structural-complexity target as pending configuration", () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("Minimum topology nodes"), {
      target: { value: "20" },
    });

    expect(useConfigurationStore.getState().pending.targetTopologyNodes).toBe(
      20,
    );
    expect(useConfigurationStore.getState().renderedSnapshot).toBeNull();
  });

  it("snapshots seed and endpoint preferences without changing rendered configuration", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Seed mode"), {
      target: { value: "fixed" },
    });
    fireEvent.change(screen.getByLabelText("Fixed seed"), {
      target: { value: "reproducible" },
    });
    fireEvent.change(screen.getByLabelText("Entrance wall"), {
      target: { value: "east" },
    });
    fireEvent.change(screen.getByLabelText("Entrance position"), {
      target: { value: "end" },
    });
    fireEvent.change(screen.getByLabelText("Exit wall"), {
      target: { value: "east" },
    });
    fireEvent.change(screen.getByLabelText("Exit position"), {
      target: { value: "start" },
    });

    const snapshot = useConfigurationStore.getState().snapshotPending();
    fireEvent.change(screen.getByLabelText("Fixed seed"), {
      target: { value: "later-edit" },
    });

    expect(snapshot.config).toMatchObject({
      seedMode: "fixed",
      seed: "reproducible",
      entrancePlacement: { wall: "east", position: "end" },
      exitPlacement: { wall: "east", position: "start" },
    });
    expect(snapshot.config.seed).not.toBe(
      useConfigurationStore.getState().pending.seed,
    );
    expect(useConfigurationStore.getState().renderedSnapshot).toBeNull();
  });

  it("Regenerate resolves a fresh seed from unchanged pending settings", async () => {
    render(<App />);
    const pendingBefore = { ...useConfigurationStore.getState().pending };

    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });
    const firstSeed =
      useConfigurationStore.getState().renderedSnapshot?.config.seed;

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });
    const secondSeed =
      useConfigurationStore.getState().renderedSnapshot?.config.seed;

    expect(firstSeed).toBeTruthy();
    expect(secondSeed).toBeTruthy();
    expect(secondSeed).not.toBe(firstSeed);
    expect(useConfigurationStore.getState().pending).toEqual(pendingBefore);
    expect(useConfigurationStore.getState().pending.seed).toBe(
      DEFAULT_MAZE_CONFIG.seed,
    );
  });

  it("snapshots physical controls and chamber enablement as pending values", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Wall thickness"), {
      target: { value: "1.2" },
    });
    fireEvent.change(screen.getByLabelText("Minimum passage width"), {
      target: { value: "2" },
    });
    fireEvent.click(
      screen.getByLabelText("Override maximum ordinary corridor width"),
    );
    fireEvent.change(screen.getByLabelText("Maximum ordinary corridor width"), {
      target: { value: "3.5" },
    });
    fireEvent.click(screen.getByLabelText("Use uniform corridor width"));
    fireEvent.change(screen.getByLabelText("Uniform corridor width"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByLabelText("Use construction increment"));
    fireEvent.change(screen.getByLabelText("Construction increment"), {
      target: { value: "0.25" },
    });
    fireEvent.change(screen.getByLabelText("Chamber chamber-1 usable area"), {
      target: { value: "25" },
    });
    fireEvent.click(screen.getByLabelText("Enable chamber chamber-1"));

    const snapshot = useConfigurationStore.getState().snapshotPending();
    const chamber = snapshot.chambers.find(({ id }) => id === "chamber-1");

    expect(snapshot.config).toMatchObject({
      wallThicknessMeters: 1.2,
      minimumPassageWidthMeters: 2,
      maximumOrdinaryCorridorWidthMeters: 3.5,
      uniformCorridorWidthMeters: 2,
      constructionIncrementMeters: 0.25,
    });
    expect(chamber?.enabled).toBe(false);
    expect(chamber?.areaMetersSquared).toBe(25);
    expect(snapshot.config).not.toBe(useConfigurationStore.getState().pending);
    expect(useConfigurationStore.getState().renderedSnapshot).toBeNull();
  });

  it("changes display units without changing canonical dimensions or chamber areas", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Display units"), {
      target: { value: "km" },
    });

    expect(useConfigurationStore.getState().pending).toMatchObject({
      units: "km",
      widthMeters: 40,
      depthMeters: 40,
    });
    expect(screen.getByLabelText("Design width")).toHaveValue(0.04);
    expect(screen.getByLabelText("Chamber chamber-1 usable area")).toHaveValue(
      0.000016,
    );

    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "0.05" },
    });
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(50);
  });

  it("submits the selected optimization effort and preserves submitted score details after weight edits", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Minimum topology nodes"), {
      target: { value: "16" },
    });
    fireEvent.change(screen.getByLabelText("Generation strategy"), {
      target: { value: "optimize-preferences" },
    });
    fireEvent.change(screen.getByLabelText("Optimization effort"), {
      target: { value: "fast" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Configure progression" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });
    const candidate = useApplicationStore.getState().renderedCandidate;
    if (!candidate?.difficulty) throw new Error("Expected scored candidate");
    expect(
      useConfigurationStore.getState().renderedSnapshot?.config,
    ).toMatchObject({
      strategy: "optimize-preferences",
      effort: "fast",
      targetTopologyNodes: 16,
    });
    expect(
      screen.getByLabelText(
        "Submitted Minimum completion distance (m) raw value",
      ),
    ).toHaveTextContent(
      String(candidate.difficulty.score.rawMetrics.distanceMeters),
    );
    const score = screen.getByLabelText(
      "Submitted composite difficulty score",
    ).textContent;
    fireEvent.change(
      screen.getByLabelText("Minimum completion distance (m) input weight"),
      {
        target: { value: "90" },
      },
    );
    expect(
      screen.getByLabelText("Submitted composite difficulty score"),
    ).toHaveTextContent(score!);
  });

  it("snapshots solvability mode and designated-wall preference from the sidebar", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Solvability mode"), {
      target: { value: "single-wall-removal" },
    });
    fireEvent.change(screen.getByLabelText("Designated-wall placement"), {
      target: { value: "late" },
    });
    const snapshot = useConfigurationStore.getState().snapshotPending();
    fireEvent.change(screen.getByLabelText("Solvability mode"), {
      target: { value: "standard-solvable" },
    });
    expect(snapshot.config.solvabilityMode).toBe("single-wall-removal");
    expect(snapshot.wallPlacementPreference).toBe("late");
  });

  it("normalizes absent progression and schedules preference optimization", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Generation strategy"), {
      target: { value: "optimize-preferences" },
    });
    fireEvent.change(screen.getByLabelText("Optimization effort"), {
      target: { value: "fast" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await Promise.resolve();
    await Promise.resolve();
    await waitFor(() => expect(pipelineRequests()).toHaveLength(1));
    expect(pipelineRequests()[0]?.configuration).toMatchObject({
      config: { strategy: "optimize-preferences", effort: "fast" },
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
  });

  it("edits complete progression JSON while keeping invalid input distinct from absence", () => {
    render(<App />);

    expect(useConfigurationStore.getState().progressionInput).toEqual({
      status: "absent",
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Configure progression" }),
    );
    const editor = screen.getByLabelText("Progression configuration JSON");
    expect(editor).toHaveValue(
      JSON.stringify(
        {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [],
          objectives: [],
          portals: [],
          exitDependencies: [],
        },
        null,
        2,
      ),
    );

    fireEvent.change(editor, { target: { value: "{" } });
    expect(useConfigurationStore.getState().progressionInput.status).toBe(
      "invalid",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("valid JSON");

    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(pipelineRequests()).toHaveLength(0);

    const validConfiguration = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [{ id: "goal-location", kind: "objective-location" }],
      objectives: [
        {
          id: "goal",
          anchorId: "goal-location",
          required: true,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: ["goal"],
    };
    fireEvent.change(editor, {
      target: { value: JSON.stringify(validConfiguration) },
    });
    expect(useConfigurationStore.getState().progressionInput).toMatchObject({
      status: "configured",
      configuration: validConfiguration,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Remove progression configuration" }),
    );
    expect(useConfigurationStore.getState().progressionInput).toEqual({
      status: "absent",
    });
  });

  it("creates typed progression and portal snapshots from sidebar controls", () => {
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", { name: "Configure progression" }),
    );
    fireEvent.change(screen.getByLabelText("Required objective count"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("Optional objective count"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Progression mode"), {
      target: { value: "ordered" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "Objective: objective-required-1 depends on objective-required-2",
      ),
    );
    fireEvent.click(
      screen.getByLabelText("Exit depends on objective-required-1"),
    );
    fireEvent.change(screen.getByLabelText("secret portal count"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Dependency target"), {
      target: { value: "portal:portal-secret-1" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "Portal: portal-secret-1 depends on objective-required-1",
      ),
    );

    const snapshot = useConfigurationStore.getState().snapshotPending();
    expect(snapshot.progressionInput).toMatchObject({
      status: "configured",
      configuration: {
        schemaVersion: 1,
        mode: "ordered",
        objectives: [
          {
            id: "objective-required-1",
            required: true,
            dependencies: ["objective-required-2"],
          },
          {
            id: "objective-required-2",
            required: true,
            dependencies: [],
          },
          {
            id: "objective-optional-1",
            required: false,
            dependencies: [],
          },
        ],
        portals: [
          {
            id: "portal-secret-1",
            type: "secret",
            dependencies: ["objective-required-1"],
          },
        ],
        exitDependencies: ["objective-required-1"],
        orderedRequiredObjectiveIds: [
          "objective-required-1",
          "objective-required-2",
        ],
      },
    });
  });

  it("preserves the current ordered objectives across repeated reordering", () => {
    render(<App />);
    fireEvent.click(
      screen.getByRole("button", { name: "Configure progression" }),
    );
    fireEvent.change(screen.getByLabelText("Required objective count"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText("Progression mode"), {
      target: { value: "ordered" },
    });

    fireEvent.change(
      screen.getByLabelText("Required objective at position 1"),
      { target: { value: "objective-required-2" } },
    );
    fireEvent.change(
      screen.getByLabelText("Required objective at position 2"),
      { target: { value: "objective-required-2" } },
    );

    expect(
      screen.getByLabelText("Required objective at position 1"),
    ).toHaveValue("objective-required-1");
    expect(
      screen.getByLabelText("Required objective at position 2"),
    ).toHaveValue("objective-required-2");
    expect(
      screen.getByLabelText("Required objective at position 3"),
    ).toHaveValue("objective-required-3");
  });

  it("preserves imported objective IDs and dependencies when reducing counts", () => {
    render(<App />);
    fireEvent.click(
      screen.getByRole("button", { name: "Configure progression" }),
    );
    const configuration = {
      schemaVersion: 1,
      mode: "ordered",
      anchors: [
        { id: "goal-anchor", kind: "objective-location" },
        { id: "return-anchor", kind: "objective-location" },
        { id: "optional-anchor", kind: "objective-location" },
        { id: "gate-anchor", kind: "portal-location" },
      ],
      objectives: [
        {
          id: "imported-goal",
          anchorId: "goal-anchor",
          required: true,
          dependencies: [],
        },
        {
          id: "imported-return",
          anchorId: "return-anchor",
          required: true,
          dependencies: ["imported-goal"],
        },
        {
          id: "imported-optional",
          anchorId: "optional-anchor",
          required: false,
          dependencies: ["imported-return"],
        },
      ],
      portals: [
        {
          id: "imported-gate",
          anchorId: "gate-anchor",
          type: "subgoal-dependent",
          dependencies: ["imported-goal", "imported-return"],
        },
      ],
      exitDependencies: ["imported-return"],
      orderedRequiredObjectiveIds: ["imported-goal", "imported-return"],
    };
    fireEvent.change(screen.getByLabelText("Progression configuration JSON"), {
      target: { value: JSON.stringify(configuration) },
    });

    fireEvent.change(screen.getByLabelText("Required objective count"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Optional objective count"), {
      target: { value: "0" },
    });

    const updatedInput = useConfigurationStore.getState().progressionInput;
    const updated =
      updatedInput.status === "configured" ? updatedInput.configuration : null;
    expect(updated).toMatchObject({
      objectives: [
        {
          id: "imported-goal",
          anchorId: "goal-anchor",
          dependencies: [],
        },
      ],
      portals: [
        {
          id: "imported-gate",
          anchorId: "gate-anchor",
          dependencies: ["imported-goal"],
        },
      ],
      exitDependencies: [],
      orderedRequiredObjectiveIds: ["imported-goal"],
    });
    expect(updated?.anchors.map(({ id }) => id)).toEqual([
      "goal-anchor",
      "gate-anchor",
    ]);
  });

  it("enforces aggregate progression budgets without clamping or excessive dependency options", () => {
    render(<App />);
    fireEvent.click(
      screen.getByRole("button", { name: "Configure progression" }),
    );
    fireEvent.change(screen.getByLabelText("Required objective count"), {
      target: { value: "16" },
    });
    fireEvent.change(screen.getByLabelText("Optional objective count"), {
      target: { value: "16" },
    });
    const objectiveInput = useConfigurationStore.getState().progressionInput;
    expect(objectiveInput.status).toBe("configured");
    if (objectiveInput.status === "configured") {
      expect(objectiveInput.configuration.objectives).toHaveLength(32);
    }
    expect(
      screen.getByLabelText("Dependency target").querySelectorAll("option")
        .length,
    ).toBeLessThanOrEqual(32);

    fireEvent.change(screen.getByLabelText("Required objective count"), {
      target: { value: "17" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "at most 32 total objectives",
    );
    expect(screen.getByLabelText("Required objective count")).toHaveValue(16);

    fireEvent.change(screen.getByLabelText("ordinary portal count"), {
      target: { value: "64" },
    });
    fireEvent.change(screen.getByLabelText("secret portal count"), {
      target: { value: "64" },
    });
    fireEvent.change(
      screen.getByLabelText("permanently-inaccessible portal count"),
      { target: { value: "1" } },
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "at most 128 total portals",
    );
    const portalInput = useConfigurationStore.getState().progressionInput;
    expect(portalInput.status).toBe("configured");
    if (portalInput.status === "configured") {
      expect(portalInput.configuration.portals).toHaveLength(128);
    }

    fireEvent.change(screen.getByLabelText("Required objective count"), {
      target: { value: "16.5" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "non-negative safe integers",
    );
  });

  it("tracks generation, cancellation, and rendered export availability", () => {
    render(<App />);

    const generate = screen.getByRole("button", { name: "Generate" });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();

    fireEvent.click(generate);
    expect(generationStatus()).toHaveTextContent("Generation in progress");
    expect(cancel).not.toBeDisabled();

    fireEvent.click(cancel);
    expect(generationStatus()).toHaveTextContent("Generation cancelled");
  });

  it("lets a newer Generate submission supersede the active UI job", async () => {
    pipelineTestHooks.holdResponses = true;
    render(<App />);

    const generate = screen.getByRole("button", { name: "Generate" });
    fireEvent.click(generate);
    expect(generate).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "60" },
    });
    fireEvent.click(generate);

    expect(pipelineRequests()).toHaveLength(2);
    pipelineTestHooks.holdResponses = false;
    pipelineTestHooks.completePending?.();

    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });
    const submittedSeeds = pipelineRequests().map(
      ({ configuration }) => configuration.config.seed,
    );
    expect(new Set(submittedSeeds).size).toBe(2);
    expect(
      useConfigurationStore.getState().renderedSnapshot?.config.widthMeters,
    ).toBe(60);
  });

  it("submits a sidebar snapshot and keeps later edits pending after publication", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "60" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "80" },
    });

    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });

    const submittedWidths = pipelineRequests().map(
      ({ configuration }) => configuration.config.widthMeters,
    );
    expect(submittedWidths.length).toBeGreaterThan(0);
    expect(submittedWidths.every((width) => width === 60)).toBe(true);
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(80);
    expect(
      useConfigurationStore.getState().renderedSnapshot?.config.widthMeters,
    ).toBe(60);
  });

  it("displays achieved structural metrics from the selected validated candidate", async () => {
    render(<App />);

    await generateRenderedDesign();

    const metrics = screen.getByLabelText("Achieved structural metrics");
    expect(metrics).toHaveTextContent("Junction density");
    expect(metrics).toHaveTextContent("Branching degree");
    expect(metrics).toHaveTextContent("Dead-end density");
    expect(metrics).toHaveTextContent("Total corridor length");
    expect(metrics).toHaveTextContent("Loop structure");
    expect(metrics).toHaveTextContent("Alternative-route availability");
    expect(metrics).toHaveTextContent("Structural evidence provenance");
    expect(screen.getByText("Proven optimal")).toBeVisible();
    expect(
      screen.getByText(/differ from the configured\s+topology target/i),
    ).toBeInTheDocument();
  });

  it("keeps destructive and sharing actions unavailable until a design completes", () => {
    render(<App />);

    expect(screen.getByRole("button", { name: "Save Project" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Load Project" })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Copy Share Link" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Copy Share Text" }),
    ).toBeDisabled();
    expect(generationStatus()).toHaveTextContent("Ready");
  });

  it("distinguishes determinate and indeterminate generation progress", () => {
    useApplicationStore.getState().startGeneration();
    useApplicationStore.getState().reportProgress({
      stage: "topology-screening",
      completedCandidates: 3,
      totalCandidates: null,
      completedWork: null,
      totalWork: null,
    });
    const { rerender } = render(<App />);

    expect(
      screen.getByRole("heading", { name: "Screening topology" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Candidates: 3 completed")).toBeInTheDocument();
    expect(screen.getByText("Progress is indeterminate")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).not.toHaveAttribute("value");

    useApplicationStore.getState().reportProgress({
      stage: "final-rendering",
      completedCandidates: 5,
      totalCandidates: 5,
      completedWork: 1,
      totalWork: 4,
    });
    rerender(<App />);

    expect(
      screen.getByRole("heading", { name: "Rendering selected design" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Candidates: 5 of 5")).toBeInTheDocument();
    expect(screen.getByText("25% complete")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "25");
  });

  it("keeps the previous rendered design until its replacement completes", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });

    const previousCandidate = useApplicationStore.getState().renderedCandidate;
    const previousDesignId = previousCandidate?.metadata.id;
    expect(previousDesignId).toBeTruthy();
    expect(
      screen.getByText(`Rendered maze: ${previousDesignId}`),
    ).toBeInTheDocument();
    const firstWall = previousCandidate?.geometry.walls[0];
    expect(firstWall).toBeDefined();
    expect(screen.getByTestId(`wall-${firstWall!.id}`)).toHaveAttribute(
      "stroke-width",
      String(firstWall!.thicknessMeters),
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy rendered seed" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        useConfigurationStore.getState().renderedSnapshot?.config.seed,
      );
      expect(generationStatus()).toHaveTextContent("seed copied");
    });
    expect(screen.getByRole("button", { name: "Export SVG" })).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "80" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    expect(screen.getByTestId(`wall-${firstWall!.id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.getByText(`Rendered maze: ${previousDesignId}`),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export SVG" })).toBeEnabled();
    expect(useApplicationStore.getState().renderedCandidate).toBe(
      previousCandidate,
    );
  });

  it("labels endpoint positions for random, horizontal, and vertical walls", () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("Entrance wall"), {
      target: { value: "random" },
    });
    expect(screen.getAllByRole("option", { name: "Start" })).not.toHaveLength(
      0,
    );
    expect(screen.getAllByRole("option", { name: "End" })).not.toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Entrance position"), {
      target: { value: "random" },
    });
    expect(screen.getByLabelText("Entrance position")).toHaveDisplayValue(
      "Random",
    );

    fireEvent.change(screen.getByLabelText("Entrance wall"), {
      target: { value: "west" },
    });
    expect(screen.getAllByRole("option", { name: "Top" })).not.toHaveLength(0);
    expect(screen.getAllByRole("option", { name: "Bottom" })).not.toHaveLength(
      0,
    );
    fireEvent.change(screen.getByLabelText("Entrance position"), {
      target: { value: "middle" },
    });
    expect(screen.getByLabelText("Entrance position")).toHaveDisplayValue(
      "Middle",
    );

    fireEvent.change(screen.getByLabelText("Exit wall"), {
      target: { value: "north" },
    });
    expect(screen.getAllByRole("option", { name: "Left" })).not.toHaveLength(0);
    expect(screen.getAllByRole("option", { name: "Right" })).not.toHaveLength(
      0,
    );
    fireEvent.change(screen.getByLabelText("Exit position"), {
      target: { value: "end" },
    });
    expect(screen.getByLabelText("Exit position")).toHaveDisplayValue("Right");
  });

  it("updates physical, chamber, and topology controls without changing rendered state", () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("Design depth"), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByLabelText("Use uniform corridor width"));
    fireEvent.change(screen.getByLabelText("Uniform corridor width"), {
      target: { value: "2.5" },
    });
    fireEvent.change(screen.getByLabelText("Topology mode"), {
      target: { value: "labyrinth" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add chamber" }));
    fireEvent.change(screen.getByLabelText("Chamber chamber-2 usable area"), {
      target: { value: "9" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add chamber" }));

    expect(screen.getByRole("button", { name: "Add chamber" })).toBeDisabled();
    expect(useConfigurationStore.getState().pending).toMatchObject({
      depthMeters: 30,
      uniformCorridorWidthMeters: 2.5,
      topology: "labyrinth",
    });
    expect(useConfigurationStore.getState().chambers).toContainEqual(
      expect.objectContaining({
        id: "chamber-2",
        areaMetersSquared: 9,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Remove chamber chamber-2" }),
    );
    expect(
      useConfigurationStore
        .getState()
        .chambers.some(({ id }) => id === "chamber-2"),
    ).toBe(false);
    expect(useConfigurationStore.getState().renderedSnapshot).toBeNull();

    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "0" },
    });
    expect(
      screen.getByRole("alert", { name: "Physical configuration errors" }),
    ).toBeInTheDocument();
  });

  it("renders invalid numeric configuration as blank and toggles optional physical constraints", () => {
    useConfigurationStore.setState({
      pending: {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: Number.NaN,
        depthMeters: Number.NaN,
        wallThicknessMeters: Number.NaN,
        minimumPassageWidthMeters: Number.NaN,
        targetTopologyNodes: 4.5,
      },
    });
    render(<App />);

    for (const label of [
      "Design width",
      "Design depth",
      "Wall thickness",
      "Minimum passage width",
      "Minimum topology nodes",
    ]) {
      expect(screen.getByLabelText(label)).toHaveValue(null);
    }

    const uniformWidth = screen.getByLabelText("Use uniform corridor width");
    fireEvent.click(uniformWidth);
    fireEvent.click(uniformWidth);
    const increment = screen.getByLabelText("Use construction increment");
    fireEvent.click(increment);
    fireEvent.click(increment);

    expect(
      useConfigurationStore.getState().pending.uniformCorridorWidthMeters,
    ).toBeNull();
    expect(
      useConfigurationStore.getState().pending.constructionIncrementMeters,
    ).toBe(0.5);
  });

  it("reports unavailable operations when a design identity has no candidate", async () => {
    useApplicationStore.setState({ renderedDesignId: "orphaned-design" });
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    expect(generationStatus()).toHaveTextContent(
      "SVG export requires a completed design.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    expect(generationStatus()).toHaveTextContent(
      "PNG export requires a completed design.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Save Project" }));
    expect(generationStatus()).toHaveTextContent(
      "Save Project requires a completed design.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy Share Link" }));
    expect(generationStatus()).toHaveTextContent(
      "Copy Share Link requires a completed design.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy Share Text" }));
    expect(generationStatus()).toHaveTextContent(
      "Copy Share Text requires a completed design.",
    );
    expect(downloadTextFile).not.toHaveBeenCalled();
    expect(exportSvgFile).not.toHaveBeenCalled();
    expect(exportPngFile).not.toHaveBeenCalled();
    await Promise.resolve();
  });

  it("reports generation failures for invalid seeds and rejected worker submissions", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Seed mode"), {
      target: { value: "fixed" },
    });
    fireEvent.change(screen.getByLabelText("Fixed seed"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    expect(generationStatus()).toHaveTextContent(
      "Generation seed must not be empty.",
    );

    fireEvent.change(screen.getByLabelText("Fixed seed"), {
      target: { value: "valid-seed" },
    });
    await generateRenderedDesign();
    const configurationStore = useConfigurationStore.getState();
    vi.spyOn(configurationStore, "snapshotPending").mockImplementationOnce(
      () => {
        throw "snapshot failure";
      },
    );
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    expect(generationStatus()).toHaveTextContent(
      "Unable to start candidate generation.",
    );

    const { instance } = pipelineTestHooks;
    if (!instance) throw new Error("Expected the pipeline to be initialized");
    const pipeline = instance as ReturnType<
      typeof import("./core/generation/browserPipeline").createBrowserPipeline
    >;
    vi.spyOn(pipeline, "generate")
      .mockRejectedValueOnce(new Error("worker unavailable"))
      .mockRejectedValueOnce("worker submission");
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("worker unavailable"),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Candidate generation failed unexpectedly.",
      ),
    );
  });

  it("exports, saves, and shares a completed design and reports operation failures", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();

    fireEvent.change(screen.getByLabelText("PNG resolution"), {
      target: { value: "100" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("SVG export completed."),
    );
    expect(exportSvgFile).toHaveBeenCalledWith(
      candidate.geometry,
      `${candidate.metadata.id}.svg`,
      expect.objectContaining({ displayUnit: snapshot.config.units }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("PNG export completed."),
    );
    expect(exportPngFile).toHaveBeenCalledWith(
      candidate.geometry,
      `${candidate.metadata.id}.png`,
      100,
      expect.objectContaining({ displayUnit: snapshot.config.units }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Save Project" }));
    expect(generationStatus()).toHaveTextContent("Project saved successfully.");
    expect(downloadTextFile).toHaveBeenCalledWith(
      serializeProjectJson(candidate, snapshot),
      `${candidate.metadata.id}.maze.json`,
      "application/json",
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy Share Link" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("Share link copied."),
    );
    expect(writeText).toHaveBeenLastCalledWith(
      expect.stringContaining("#maze="),
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy Share Text" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("Share text copied."),
    );
    expect(writeText).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Copy rendered seed" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Rendered generation seed copied.",
      ),
    );

    vi.mocked(exportSvgFile).mockRejectedValueOnce(
      new Error("SVG device unavailable"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("SVG device unavailable"),
    );
    vi.mocked(exportSvgFile).mockRejectedValueOnce("unknown SVG failure");
    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("Unable to export the SVG."),
    );

    vi.mocked(exportPngFile).mockRejectedValueOnce("unknown PNG failure");
    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("Unable to export the PNG."),
    );
    vi.mocked(exportPngFile).mockRejectedValueOnce(
      new Error("PNG device unavailable"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("PNG device unavailable"),
    );

    vi.mocked(downloadTextFile).mockImplementationOnce(() => {
      throw new Error("Storage unavailable");
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Project" }));
    expect(generationStatus()).toHaveTextContent("Storage unavailable");
    vi.mocked(downloadTextFile).mockImplementationOnce(() => {
      throw "unknown storage failure";
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Project" }));
    expect(generationStatus()).toHaveTextContent("Unable to save the project.");

    writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Copy rendered seed" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to copy rendered generation seed: Clipboard unavailable",
      ),
    );
    writeText.mockRejectedValueOnce("unknown seed-copy failure");
    fireEvent.click(screen.getByRole("button", { name: "Copy rendered seed" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to copy rendered generation seed.",
      ),
    );

    writeText.mockRejectedValueOnce("clipboard failure");
    fireEvent.click(screen.getByRole("button", { name: "Copy Share Link" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to copy share link.",
      ),
    );
    writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Copy Share Link" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to copy share link: Clipboard unavailable",
      ),
    );

    writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
    fireEvent.click(screen.getByRole("button", { name: "Copy Share Text" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to copy share text: Clipboard denied",
      ),
    );
    writeText.mockRejectedValueOnce("unknown share-text failure");
    fireEvent.click(screen.getByRole("button", { name: "Copy Share Text" }));
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to copy share text.",
      ),
    );
  });

  it("uses candidate defaults when the viewport omits optional export overlays", async () => {
    viewportTestHooks.omitExportOptions = true;
    render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();

    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    await waitFor(() =>
      expect(exportSvgFile).toHaveBeenCalledWith(
        candidate.geometry,
        `${candidate.metadata.id}.svg`,
        expect.objectContaining({
          objectives: candidate.objectiveLocations,
          constructionIncrementMeters:
            snapshot.config.constructionIncrementMeters,
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    await waitFor(() =>
      expect(exportPngFile).toHaveBeenCalledWith(
        candidate.geometry,
        `${candidate.metadata.id}.png`,
        50,
        expect.objectContaining({
          objectives: candidate.objectiveLocations,
          constructionIncrementMeters:
            snapshot.config.constructionIncrementMeters,
        }),
      ),
    );
  });

  it("exports the selected completion route to SVG and PNG", async () => {
    render(<App />);
    const { candidate } = await generateRenderedDesign();
    const completionRoute = {
      status: "complete" as const,
      algorithmVersion: "completion-route-v3" as const,
      provenance: candidate.verification.provenance!,
      steps: [
        {
          kind: "travel" as const,
          waypoints: [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ],
          distanceMeters: Math.sqrt(8),
        },
      ],
      distanceMeters: Math.sqrt(8),
    };
    useApplicationStore.setState({
      renderedCandidate: { ...candidate, completionRoute },
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Completion route")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByLabelText("Completion route"));

    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    await waitFor(() =>
      expect(exportSvgFile).toHaveBeenCalledWith(
        candidate.geometry,
        `${candidate.metadata.id}.svg`,
        expect.objectContaining({
          completionRoute: [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ],
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    await waitFor(() =>
      expect(exportPngFile).toHaveBeenCalledWith(
        candidate.geometry,
        `${candidate.metadata.id}.png`,
        50,
        expect.objectContaining({
          completionRoute: [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ],
        }),
      ),
    );
  });

  it("renders unavailable candidate details and fallbacks without inventing evidence", async () => {
    const initialView = render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();
    const gridAllocation = candidate.geometry.gridAllocation;
    if (!gridAllocation) {
      throw new Error(
        "Expected the reference design to include grid allocation",
      );
    }
    const baselineValidation = validatePhysicalCandidate(
      candidate.topology,
      candidate.geometry,
      snapshot.config.minimumPassageWidthMeters,
    );
    const invalidValidation = {
      ...baselineValidation,
      status: "invalid" as const,
    };
    const completeInvalidImpact: PhysicalModificationImpactResult = {
      status: "complete",
      baseline: {
        physicalValidation: baselineValidation,
        verification: null,
        verificationUnavailableReason: null,
        routeTiming: null,
        routeTimingUnavailableReason: null,
        metrics: {
          status: "unavailable",
          reason: "physical-validation-invalid",
        },
      },
      modified: {
        physicalValidation: invalidValidation,
        verification: null,
        verificationUnavailableReason: null,
        routeTiming: null,
        routeTimingUnavailableReason: null,
        metrics: {
          status: "unavailable",
          reason: "physical-validation-invalid",
        },
      },
      metricDeltas: {
        status: "unavailable",
        reason: "modified-metrics-unavailable",
      },
      modifiedGeometry: candidate.geometry,
      candidateOverlay: {
        role: "informational",
        geometry: candidate.geometry,
      },
    };
    const invalidEntry: ModificationCandidateEntry = {
      modification: {
        kind: "door",
        action: "modify",
        portalId: "fixture-door",
        type: "permanently-inaccessible",
        dependencies: [],
      },
      impact: { status: "invalid", reason: "independent fixture" },
    };
    const invalidPhysicalEntry: ModificationCandidateEntry = {
      modification: {
        kind: "door",
        action: "modify",
        portalId: "fixture-door",
        type: "subgoal-dependent",
        dependencies: [],
      },
      impact: completeInvalidImpact,
    };
    const fallbackCandidate = {
      ...candidate,
      geometry: {
        ...candidate.geometry,
        gridAllocation: {
          ...gridAllocation,
          corridorWidthMeters: undefined,
          corridorWidthRangeMeters: undefined,
        },
      },
      togglePair: null,
      difficulty: null,
      completionRoute: null,
      modificationCandidates: {
        status: "incomplete" as const,
        entries: [invalidEntry, invalidPhysicalEntry],
        reason: "candidate analysis is incomplete",
      },
    };
    initialView.unmount();
    useConfigurationStore.setState({ renderedSnapshot: null });
    useApplicationStore.setState({
      renderedDesignId: candidate.metadata.id,
      renderedCandidate: fallbackCandidate,
    });
    render(<App />);

    expect(screen.getByText(/Unavailable m/, { selector: "dd" })).toBeVisible();
    expect(screen.getByLabelText("Rendered generation seed")).toHaveTextContent(
      "Unavailable",
    );
    expect(
      screen.getByText(
        /Candidate analysis incomplete: candidate analysis is incomplete/,
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("Difficulty candidates")).toBeDisabled();
    expect(
      screen.queryByLabelText("Submitted difficulty"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Toggle pair verified:/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Completion route unavailable:/),
    ).not.toBeInTheDocument();

    const wall = candidate.geometry.walls[0];
    if (!wall)
      throw new Error("Expected the reference design to contain a wall");
    const toggleState = {
      geometry: candidate.geometry,
      topology: candidate.topology,
      navigation: candidate.navigation,
      verification: candidate.verification,
    };
    const reportedCandidate = {
      ...fallbackCandidate,
      geometry: {
        ...candidate.geometry,
        gridAllocation: {
          ...gridAllocation,
          corridorWidthMeters: undefined,
          corridorWidthRangeMeters: [2, 3] as [number, number],
        },
      },
      togglePair: {
        wall,
        connectionId: "fixture-connection",
        withWall: toggleState,
        withoutWall: toggleState,
      },
      completionRoute: {
        status: "unavailable" as const,
        reason: "route-evidence-incomplete" as const,
      },
    };
    useApplicationStore.setState({ renderedCandidate: reportedCandidate });
    await waitFor(() => {
      expect(screen.getByText(/Toggle pair verified:/)).toBeInTheDocument();
      expect(
        screen.getByText(
          /Completion route unavailable: route-evidence-incomplete/,
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Actual corridor width").nextElementSibling,
      ).toHaveTextContent(/2.*3/);
    });

    fireEvent.click(screen.getByRole("button", { name: "Export SVG" }));
    await waitFor(() => expect(exportSvgFile).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
    await waitFor(() => expect(exportPngFile).toHaveBeenCalled());

    useApplicationStore.setState({
      renderedCandidate: {
        ...reportedCandidate,
        geometry: {
          ...candidate.geometry,
          gridAllocation: {
            ...gridAllocation,
            corridorWidthMeters: 2,
            corridorWidthRangeMeters: undefined,
          },
        },
      },
    });
    await waitFor(() => {
      expect(
        screen.getByText("Actual corridor width").nextElementSibling,
      ).toHaveTextContent(/^2/);
    });
  });

  it.each([
    "standard-solvable",
    "single-wall-addition",
    "single-wall-removal",
  ] as const)(
    "restores a production portal project after generating another design and rejects tampering atomically in %s",
    async (mode) => {
      const persistence = await vi.importActual<
        typeof import("./core/persistence/projectSharing")
      >("./core/persistence/projectSharing");
      vi.mocked(parseProjectJson).mockImplementation(
        persistence.parseProjectJson,
      );
      vi.mocked(revalidateProjectCandidate).mockImplementation(
        persistence.revalidateProjectCandidate,
      );
      const generateProduction = async (snapshot: ConfigurationSnapshot) => {
        const pipeline = createCandidatePipeline({
          createWorker: () => {
            const worker: WorkerPort<
              CandidateBuildPayload,
              CandidateBuildResult
            > = {
              onmessage: null,
              onerror: null,
              terminate: () => undefined,
              postMessage: (request) => {
                queueMicrotask(() =>
                  worker.onmessage?.({
                    data: {
                      type: "complete",
                      jobId: request.jobId,
                      revision: request.revision,
                      result: buildCandidate(request.payload, () => undefined),
                    },
                  }),
                );
              },
            };
            return worker;
          },
          maximumWorkers: 1,
          candidateCount: 1,
          onPublish: () => undefined,
          onIncomplete: () => undefined,
        });
        const outcome = await pipeline.generate(snapshot);
        if (outcome.status !== "complete")
          throw new Error(JSON.stringify(outcome));
        return outcome.candidate;
      };
      useConfigurationStore.setState({
        pending: {
          ...DEFAULT_MAZE_CONFIG,
          widthMeters: 8,
          depthMeters: 8,
          wallThicknessMeters: 0.5,
          uniformCorridorWidthMeters: 1,
          constructionIncrementMeters: 0.5,
          targetTopologyNodes: 4,
          seedMode: "fixed",
          seed: "placement-savings-ranking",
          solvabilityMode: mode,
        },
        chambers: [],
        progressionInput: {
          status: "configured",
          configuration: {
            schemaVersion: 1,
            mode: "unordered",
            anchors: [
              { id: "door-anchor", kind: "portal-location" },
              { id: "secret-anchor", kind: "portal-location" },
            ],
            objectives: [],
            portals: [
              {
                id: "door",
                anchorId: "door-anchor",
                type: "ordinary",
                dependencies: [],
              },
              {
                id: "secret-shortcut",
                anchorId: "secret-anchor",
                type: "secret",
                dependencies: [],
              },
            ],
            exitDependencies: [],
          },
        },
      });
      const snapshotA = useConfigurationStore.getState().snapshotPending();
      const candidateA = await generateProduction(snapshotA);
      pipelineTestHooks.candidate = candidateA;
      render(<App />);
      await generateRenderedDesign();
      useConfigurationStore.getState().setPending({ widthMeters: 11 });
      fireEvent.click(screen.getByRole("button", { name: "Save Project" }));
      const saved = vi.mocked(downloadTextFile).mock.calls[0]?.[0];
      if (!saved) throw new Error("Expected saved project");
      expect(persistence.parseProjectJson(saved).snapshot).toEqual(snapshotA);

      useConfigurationStore.getState().setPending({
        widthMeters: 12,
        seed: "project-b",
        solvabilityMode: "standard-solvable",
      });
      useConfigurationStore
        .getState()
        .setProgressionInput({ status: "absent" });
      const snapshotB = useConfigurationStore.getState().snapshotPending();
      const candidateB = await generateProduction(snapshotB);
      pipelineTestHooks.candidate = candidateB;
      await generateRenderedDesign();
      const retainedSnapshot =
        useConfigurationStore.getState().renderedSnapshot;
      const retainedPending = useConfigurationStore.getState().pending;
      expect(useApplicationStore.getState().renderedDesignId).toBe(
        candidateB.metadata.id,
      );

      const input = screen.getByLabelText("Load project file");
      const upload = (text: string) => {
        const file = new File([text], "project.maze.json");
        Object.defineProperty(file, "text", {
          value: vi.fn().mockResolvedValue(text),
        });
        fireEvent.change(input, { target: { files: [file] } });
      };
      const invalidIdentity = JSON.parse(saved);
      invalidIdentity.candidate.metadata.id = "tampered";
      const invalidMapping = JSON.parse(saved);
      invalidMapping.candidate.progression.provenance.anchorMappings[0].passageId =
        "tampered";
      for (const [invalid, reason] of [
        [invalidIdentity, "candidate identity or seed is inconsistent"],
        [invalidMapping, "progression evidence is stale or inconsistent"],
      ]) {
        upload(JSON.stringify(invalid));
        await waitFor(
          () => expect(generationStatus()).toHaveTextContent(reason),
          { timeout: 5_000 },
        );
        expect(
          useApplicationStore.getState().renderedCandidate?.metadata.id,
        ).toBe(candidateB.metadata.id);
        expect(useConfigurationStore.getState().renderedSnapshot).toBe(
          retainedSnapshot,
        );
        expect(useConfigurationStore.getState().pending).toBe(retainedPending);
      }

      upload(saved);
      await waitFor(
        () =>
          expect(generationStatus()).toHaveTextContent(
            "Project loaded successfully.",
          ),
        { timeout: 5_000 },
      );
      expect(
        useApplicationStore.getState().renderedCandidate?.metadata.id,
      ).toBe(candidateA.metadata.id);
      expect(
        useApplicationStore.getState().renderedCandidate?.geometry,
      ).toEqual(candidateA.geometry);
      expect(useConfigurationStore.getState().renderedSnapshot).toEqual(
        snapshotA,
      );
    },
  );

  it("loads project files and preserves transactional state on invalid imports", async () => {
    render(<App />);
    useConfigurationStore.getState().setPending({ targetTopologyNodes: 16 });
    useConfigurationStore.getState().setProgressionInput({
      status: "configured",
      configuration: {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [{ id: "goal-location", kind: "objective-location" }],
        objectives: [
          {
            id: "goal",
            anchorId: "goal-location",
            required: true,
            dependencies: [],
          },
        ],
        portals: [],
        exitDependencies: [],
      },
    });
    const { candidate, snapshot } = await generateRenderedDesign();
    const input = screen.getByLabelText("Load project file");
    const projectText = serializeProjectJson(candidate, snapshot);
    vi.mocked(parseProjectJson).mockReturnValueOnce({ snapshot, candidate });
    vi.mocked(revalidateProjectCandidate).mockResolvedValueOnce(candidate);

    const projectFile = new File([projectText], "saved.maze.json");
    Object.defineProperty(projectFile, "text", {
      value: vi.fn().mockResolvedValue(projectText),
    });
    useConfigurationStore.getState().setPending({ widthMeters: 88 });
    fireEvent.change(input, { target: { files: [projectFile] } });
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Project loaded successfully.",
      ),
    );
    expect(useApplicationStore.getState().renderedCandidate?.metadata).toEqual(
      candidate.metadata,
    );
    expect(useApplicationStore.getState().renderedCandidate?.geometry).toEqual(
      candidate.geometry,
    );
    expect(
      useConfigurationStore.getState().renderedSnapshot?.progressionInput,
    ).toEqual(snapshot.progressionInput);
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(
      snapshot.config.widthMeters,
    );

    useConfigurationStore.getState().setPending({ widthMeters: 88 });
    const retainedCandidate = useApplicationStore.getState().renderedCandidate;
    const retainedPending = useConfigurationStore.getState().pending;
    const retainedRendered = useConfigurationStore.getState().rendered;
    const retainedSnapshot = useConfigurationStore.getState().renderedSnapshot;
    const importAndExpectFailure = async (
      fileName: string,
      projectText: string,
      expectedMessage: string,
    ): Promise<void> => {
      const file = new File([projectText], fileName);
      Object.defineProperty(file, "text", {
        value: vi.fn().mockResolvedValue(projectText),
      });
      const errorMessage = expectedMessage.startsWith("Project load failed: ")
        ? expectedMessage.slice("Project load failed: ".length)
        : "Fixture import rejection";
      vi.mocked(parseProjectJson).mockImplementationOnce(() => {
        throw new Error(errorMessage);
      });
      fireEvent.change(input, { target: { files: [file] } });
      await waitFor(() => {
        expect(screen.queryByText("Loading project…")).not.toBeInTheDocument();
        expect(generationStatus()).toHaveTextContent(expectedMessage);
      });
      expect(useApplicationStore.getState().renderedCandidate).toBe(
        retainedCandidate,
      );
      expect(useConfigurationStore.getState().pending).toBe(retainedPending);
      expect(useConfigurationStore.getState().rendered).toBe(retainedRendered);
      expect(useConfigurationStore.getState().renderedSnapshot).toBe(
        retainedSnapshot,
      );
    };

    const tampered = structuredClone(candidate);
    if (tampered.verification.status !== "solvable") {
      throw new Error("Expected a solvable production candidate.");
    }
    tampered.verification.regionPath[0] = "fabricated-region";
    await importAndExpectFailure(
      "tampered.maze.json",
      serializeProjectJson(tampered, snapshot),
      "Project load failed: The project verification evidence is stale or inconsistent.",
    );

    const stale = structuredClone(candidate);
    stale.metadata.verificationStatus = "unsolvable";
    if (stale.metadata.verificationProvenance) {
      stale.metadata.verificationProvenance.algorithmVersion = "stale-verifier";
    }
    await importAndExpectFailure(
      "stale.maze.json",
      serializeProjectJson(stale, snapshot),
      "Project load failed: The project metadata evidence is stale or inconsistent.",
    );

    const unsupported = JSON.parse(projectText);
    unsupported.schemaVersion = 999;
    await importAndExpectFailure(
      "unsupported.maze.json",
      JSON.stringify(unsupported),
      "Project load failed: Unsupported project schema version: 999.",
    );

    const physicallyInconsistent = structuredClone(candidate);
    physicallyInconsistent.geometry.walls[0].thicknessMeters = 0;
    await importAndExpectFailure(
      "inconsistent.maze.json",
      serializeProjectJson(physicallyInconsistent, snapshot),
      "Project load failed:",
    );

    vi.mocked(parseProjectJson).mockReturnValueOnce({
      snapshot,
      candidate: null,
    });
    const emptyProjectFile = new File(["{}"], "empty.maze.json");
    Object.defineProperty(emptyProjectFile, "text", {
      value: vi.fn().mockResolvedValue("{}"),
    });
    fireEvent.change(input, { target: { files: [emptyProjectFile] } });
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Project load failed: The project file does not contain geometry.",
      ),
    );

    const invalidFile = new File(["{"], "invalid.maze.json");
    Object.defineProperty(invalidFile, "text", {
      value: vi.fn().mockResolvedValue("{"),
    });
    vi.mocked(parseProjectJson).mockImplementationOnce(() => {
      throw new Error("The project file is not valid JSON.");
    });
    fireEvent.change(input, { target: { files: [invalidFile] } });
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Project load failed: The project file is not valid JSON.",
      ),
    );

    vi.mocked(parseProjectJson).mockImplementationOnce(() => {
      throw "unknown project-load failure";
    });
    const unreadableFile = new File(["{}"], "unreadable.maze.json");
    Object.defineProperty(unreadableFile, "text", {
      value: vi.fn().mockResolvedValue("{}"),
    });
    fireEvent.change(input, { target: { files: [unreadableFile] } });
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("Project load failed."),
    );

    fireEvent.change(input, { target: { files: [] } });
    expect(input).toHaveValue("");
    const click = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "Load Project" }));
    expect(click).toHaveBeenCalledOnce();
  });

  it("paints indeterminate import status before validation and publishes only after success", async () => {
    render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();
    useConfigurationStore.getState().setPending({ widthMeters: 88 });
    const retainedPending = useConfigurationStore.getState().pending;
    const imported = {
      ...candidate,
      metadata: { ...candidate.metadata, id: "imported-project" },
    };
    vi.mocked(parseProjectJson).mockReturnValue({
      snapshot,
      candidate: imported,
    });
    let finishValidation!: (candidate: RenderedCandidate) => void;
    vi.mocked(revalidateProjectCandidate).mockReturnValue(
      new Promise((resolve) => {
        finishValidation = resolve;
      }),
    );
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    const file = new File(["{}"], "project.maze.json");
    const readFile = vi.fn().mockResolvedValue("{}");
    Object.defineProperty(file, "text", { value: readFile });
    const input = screen.getByLabelText("Load project file");
    fireEvent.change(input, { target: { files: [file] } });

    expect(screen.getByText("Loading project…")).toBeVisible();
    expect(generationStatus()).toHaveTextContent("Project import in progress");
    expect(
      screen.getByText("Validating project and its evidence."),
    ).toBeVisible();
    expect(
      screen.getByRole("progressbar", { name: "Project import progress" }),
    ).not.toHaveAttribute("value");
    expect(screen.getByRole("button", { name: "Generate" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Load Project" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(
      screen.getByText(`Rendered maze: ${candidate.metadata.id}`),
    ).toBeVisible();
    expect(screen.getByText("Proven optimal")).toBeVisible();
    expect(useConfigurationStore.getState().pending).toBe(retainedPending);
    expect(readFile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    fireEvent.change(input, { target: { files: [file] } });
    expect(pipelineRequests()).toHaveLength(1);
    expect(frames).toHaveLength(1);
    act(() => frames.shift()?.(0));
    expect(readFile).not.toHaveBeenCalled();
    await act(async () => frames.shift()?.(16));
    expect(readFile).toHaveBeenCalledOnce();
    expect(revalidateProjectCandidate).toHaveBeenCalledOnce();
    expect(useApplicationStore.getState().renderedCandidate).toBe(candidate);
    expect(useConfigurationStore.getState().renderedSnapshot).toBe(snapshot);

    await act(async () => finishValidation(imported));
    expect(screen.queryByText("Loading project…")).not.toBeInTheDocument();
    expect(generationStatus()).toHaveTextContent(
      "Project loaded successfully.",
    );
    expect(useApplicationStore.getState().renderedCandidate).toBe(imported);
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(
      snapshot.config.widthMeters,
    );
    expect(screen.getByRole("button", { name: "Load Project" })).toBeEnabled();
  });

  it("clears import status after validation or file reading fails and retains the project", async () => {
    render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();
    useConfigurationStore.getState().setPending({ widthMeters: 88 });
    const pending = useConfigurationStore.getState().pending;
    vi.mocked(parseProjectJson).mockReturnValue({ snapshot, candidate });
    vi.mocked(revalidateProjectCandidate).mockRejectedValueOnce(
      new Error("Validation rejected the project."),
    );
    const input = screen.getByLabelText("Load project file");
    const file = new File(["{}"], "project.maze.json");
    Object.defineProperty(file, "text", {
      value: vi.fn().mockResolvedValue("{}"),
    });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText("Loading project…")).toBeVisible();
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Project load failed: Validation rejected the project.",
      ),
    );
    expect(screen.queryByText("Loading project…")).not.toBeInTheDocument();
    expect(useApplicationStore.getState().renderedCandidate).toBe(candidate);
    expect(useConfigurationStore.getState().renderedSnapshot).toBe(snapshot);
    expect(useConfigurationStore.getState().pending).toBe(pending);
    expect(screen.getByRole("button", { name: "Generate" })).toBeEnabled();

    const unreadable = new File([""], "unreadable.maze.json");
    Object.defineProperty(unreadable, "text", {
      value: vi.fn().mockRejectedValue(new Error("Cannot read file.")),
    });
    fireEvent.change(input, { target: { files: [unreadable] } });
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Project load failed: Cannot read file.",
      ),
    );
    expect(screen.queryByText("Loading project…")).not.toBeInTheDocument();
    expect(useApplicationStore.getState().renderedCandidate).toBe(candidate);
    expect(useConfigurationStore.getState().pending).toBe(pending);
  });

  it("blocks project selection while generation can still publish", async () => {
    pipelineTestHooks.holdResponses = true;
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(screen.getByRole("button", { name: "Load Project" })).toBeDisabled();
    const input = screen.getByLabelText("Load project file");
    expect(input).toBeDisabled();
    const file = new File(["{}"], "project.maze.json");
    const readFile = vi.fn().mockResolvedValue("{}");
    Object.defineProperty(file, "text", { value: readFile });
    fireEvent.change(input, { target: { files: [file] } });
    expect(readFile).not.toHaveBeenCalled();
    expect(screen.queryByText("Loading project…")).not.toBeInTheDocument();
    await act(async () => pipelineTestHooks.completePending?.());
    expect(screen.getByRole("button", { name: "Load Project" })).toBeEnabled();
  });

  it("reconstructs shared designs and rejects a candidate with a different identity", async () => {
    const firstView = render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();
    const validUrl = createShareUrl(candidate, snapshot, window.location.href);
    firstView.unmount();

    useApplicationStore.setState({
      jobStatus: "idle",
      renderedDesignId: null,
      renderedCandidate: null,
      feedback: "Ready",
      progress: null,
    });
    window.history.replaceState(null, "", validUrl);
    const sharedView = render(<App />);
    await waitFor(() =>
      expect(useApplicationStore.getState().jobStatus).toBe("complete"),
    );
    expect(useApplicationStore.getState().renderedDesignId).toBe(
      candidate.metadata.id,
    );
    sharedView.unmount();

    useApplicationStore.setState({
      jobStatus: "idle",
      renderedDesignId: null,
      renderedCandidate: null,
      feedback: "Ready",
      progress: null,
    });
    window.history.replaceState(
      null,
      "",
      createShareUrl(
        {
          ...candidate,
          metadata: { ...candidate.metadata, id: "different-identity" },
        },
        snapshot,
        window.location.href,
      ),
    );
    render(<App />);
    await waitFor(() =>
      expect(useApplicationStore.getState().jobStatus).toBe("failed"),
    );
    expect(generationStatus()).toHaveTextContent(
      "The reconstructed candidate does not match the share link identity.",
    );
  });

  it("reports malformed share payloads instead of starting generation", () => {
    window.history.replaceState(null, "", "/#maze=%%%");

    render(<App />);

    expect(useApplicationStore.getState().jobStatus).toBe("failed");
    expect(generationStatus()).toHaveTextContent(
      "The share payload is malformed.",
    );
    expect(pipelineRequests()).toHaveLength(0);
  });

  it("reports missing share metadata and both reconstruction failure forms", async () => {
    const initialView = render(<App />);
    const { candidate, snapshot } = await generateRenderedDesign();
    initialView.unmount();

    vi.mocked(readSharePayloadFromUrl).mockReturnValueOnce({
      snapshot,
      candidate: null,
    });
    const missingMetadataView = render(<App />);
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "failed",
      feedback: "The share payload is missing reconstruction metadata.",
    });
    missingMetadataView.unmount();

    const pipeline = pipelineTestHooks.instance as ReturnType<
      typeof import("./core/generation/browserPipeline").createBrowserPipeline
    >;
    vi.spyOn(pipeline, "generate")
      .mockRejectedValueOnce(new Error("reconstruction rejected"))
      .mockRejectedValueOnce("unknown reconstruction failure");

    vi.mocked(readSharePayloadFromUrl).mockReturnValueOnce({
      snapshot,
      candidate: null,
      candidateIndex: 0,
      candidateId: "expected-candidate",
    });
    useApplicationStore.setState({
      jobStatus: "idle",
      renderedDesignId: null,
      renderedCandidate: null,
      feedback: "Ready",
      progress: null,
    });
    const errorView = render(<App />);
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent("reconstruction rejected"),
    );
    errorView.unmount();

    vi.mocked(readSharePayloadFromUrl).mockReturnValueOnce({
      snapshot,
      candidate: null,
      candidateIndex: 0,
      candidateId: "expected-candidate",
    });
    useApplicationStore.setState({
      jobStatus: "idle",
      renderedDesignId: null,
      renderedCandidate: null,
      feedback: "Ready",
      progress: null,
    });
    const unknownErrorView = render(<App />);
    await waitFor(() =>
      expect(generationStatus()).toHaveTextContent(
        "Unable to reconstruct the share payload.",
      ),
    );
    unknownErrorView.unmount();

    vi.mocked(readSharePayloadFromUrl).mockImplementationOnce(() => {
      throw "unknown payload failure";
    });
    useApplicationStore.setState({
      jobStatus: "idle",
      renderedDesignId: null,
      renderedCandidate: null,
      feedback: "Ready",
      progress: null,
    });
    render(<App />);
    expect(generationStatus()).toHaveTextContent(
      "Unable to reconstruct the share payload.",
    );
    const callbacks = pipelineTestHooks.options as BrowserPipelineOptions;
    callbacks.onPublish(candidate, snapshot);
  });

  it("routes pipeline incomplete, cancelled, and failed outcomes to application feedback", async () => {
    render(<App />);
    await generateRenderedDesign();
    const options = pipelineTestHooks.options;
    if (!options) throw new Error("Expected pipeline callbacks");
    const callbacks = options as BrowserPipelineOptions;

    callbacks.onStart();
    expect(useApplicationStore.getState().jobStatus).toBe("running");
    callbacks.onIncomplete("resource limit");
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "incomplete",
      feedback: "Generation incomplete: resource limit",
      progress: null,
    });
    callbacks.onCancel();
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "cancelled",
      feedback: "Generation cancelled",
    });
    callbacks.onFailure("worker crashed");
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "failed",
      feedback: "worker crashed",
    });
  });
});
