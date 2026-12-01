import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "./core/config/defaults";
import { useConfigurationStore } from "./core/config/configurationStore";
import {
  buildCandidate,
  type CandidateBuildPayload,
  type CandidateBuildResult,
} from "./core/generation/candidateWorker";
import { useApplicationStore } from "./core/state/applicationStore";
import type {
  WorkerRequest,
  WorkerResponse,
} from "./core/workers/jobScheduler";
import type { BrowserPipelineOptions } from "./core/generation/browserPipeline";

vi.mock("./core/generation/browserPipeline", async () => {
  const { createCandidatePipeline } =
    await import("./core/generation/candidatePipeline");
  const { createBrowserCandidateWorker } =
    await import("./core/generation/browserCandidateWorker");
  return {
    createBrowserPipeline: (options: BrowserPipelineOptions) =>
      createCandidatePipeline({
        ...options,
        createWorker: createBrowserCandidateWorker,
        maximumWorkers: 2,
      }),
  };
});

let originalClipboard: PropertyDescriptor | undefined;

class TestCandidateWorker {
  static instances: TestCandidateWorker[] = [];
  static holdResponses = false;
  private readonly messageListeners: Array<
    (event: MessageEvent<WorkerResponse<CandidateBuildResult>>) => void
  > = [];
  readonly requests: WorkerRequest<CandidateBuildPayload>[] = [];
  private readonly pendingResponses: WorkerResponse<CandidateBuildResult>[] =
    [];
  private terminated = false;

  constructor() {
    TestCandidateWorker.instances.push(this);
  }

  addEventListener(
    type: string,
    listener: (
      event: MessageEvent<WorkerResponse<CandidateBuildResult>>,
    ) => void,
  ): void {
    if (type === "message") this.messageListeners.push(listener);
  }

  postMessage(request: WorkerRequest<CandidateBuildPayload>): void {
    this.requests.push(request);
    const result = buildCandidate(request.payload, (progress) => {
      this.dispatch({
        type: "progress",
        jobId: request.jobId,
        revision: request.revision,
        progress,
      });
    });
    const response: WorkerResponse<CandidateBuildResult> = {
      type: "complete",
      jobId: request.jobId,
      revision: request.revision,
      result,
    };
    if (TestCandidateWorker.holdResponses) {
      this.pendingResponses.push(response);
    } else {
      queueMicrotask(() => this.dispatch(response));
    }
  }

  terminate(): void {
    this.terminated = true;
  }

  completePending(): void {
    this.pendingResponses
      .splice(0)
      .forEach((response) => this.dispatch(response));
  }

  get isTerminated(): boolean {
    return this.terminated;
  }

  private dispatch(response: WorkerResponse<CandidateBuildResult>): void {
    if (this.terminated) return;
    const event = new MessageEvent("message", { data: response });
    this.messageListeners.forEach((listener) => listener(event));
  }
}

describe("Maze application shell", () => {
  beforeEach(() => {
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    vi.stubGlobal("Worker", TestCandidateWorker);
    TestCandidateWorker.instances.forEach((worker) => {
      worker.requests.length = 0;
    });
    TestCandidateWorker.holdResponses = false;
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

  it("uses a single diameter for circular pending configuration", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "60" },
    });
    fireEvent.change(screen.getByLabelText("Geometry mode"), {
      target: { value: "circular" },
    });

    expect(screen.queryByLabelText("Design width")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Design depth")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Design diameter")).toHaveValue(40);
    expect(useConfigurationStore.getState().pending).toMatchObject({
      widthMeters: 40,
      depthMeters: 40,
    });
    fireEvent.change(screen.getByLabelText("Display units"), {
      target: { value: "km" },
    });
    fireEvent.change(screen.getByLabelText("Design diameter"), {
      target: { value: "0.05" },
    });
    expect(
      useConfigurationStore.getState().snapshotPending().config,
    ).toMatchObject({
      widthMeters: 50,
      depthMeters: 50,
    });
    fireEvent.change(screen.getByLabelText("Geometry mode"), {
      target: { value: "orthogonal" },
    });
    expect(screen.getByLabelText("Design width")).toHaveValue(0.05);
    expect(screen.getByLabelText("Design depth")).toHaveValue(0.05);
  });

  it("reports circular occupied diameter from constructed walls", async () => {
    useConfigurationStore.setState({
      pending: {
        ...DEFAULT_MAZE_CONFIG,
        geometry: "circular",
        widthMeters: 40.2,
        depthMeters: 40.2,
        targetTopologyNodes: 16,
        seedMode: "fixed",
      },
      chambers: DEFAULT_CHAMBERS.map((chamber) => ({
        ...chamber,
        enabled: false,
      })),
    });
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Generate$/ }));
    await waitFor(
      () => expect(useApplicationStore.getState().jobStatus).toBe("complete"),
      { timeout: 180_000 },
    );
    expect(
      screen.getByText("Actual occupied diameter").nextElementSibling,
    ).toHaveTextContent("40 m");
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
    await waitFor(
      () => {
        expect(useApplicationStore.getState().jobStatus).toBe("complete");
      },
      { timeout: 180_000 },
    );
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
  }, 65_000);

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

  it("explains why preference optimization without progression cannot start", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Generation strategy"), {
      target: { value: "optimize-preferences" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("progression"),
    );
    expect(
      TestCandidateWorker.instances.flatMap((worker) => worker.requests),
    ).toHaveLength(0);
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
    expect(
      TestCandidateWorker.instances.flatMap((worker) => worker.requests),
    ).toHaveLength(0);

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

  it("tracks generation, cancellation, and rendered export availability", () => {
    render(<App />);

    const generate = screen.getByRole("button", { name: "Generate" });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();

    fireEvent.click(generate);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Generation in progress",
    );
    expect(cancel).not.toBeDisabled();

    fireEvent.click(cancel);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Generation cancelled",
    );
  });

  it("lets a newer Generate submission supersede the active UI job", async () => {
    TestCandidateWorker.holdResponses = true;
    render(<App />);

    const generate = screen.getByRole("button", { name: "Generate" });
    const requestCounts = new Map(
      TestCandidateWorker.instances.map((worker) => [
        worker,
        worker.requests.length,
      ]),
    );
    fireEvent.click(generate);
    expect(generate).toBeEnabled();
    const originalWorkers = TestCandidateWorker.instances.filter(
      (worker) => worker.requests.length > (requestCounts.get(worker) ?? 0),
    );

    fireEvent.change(screen.getByLabelText("Design width"), {
      target: { value: "60" },
    });
    fireEvent.click(generate);

    expect(originalWorkers.every((worker) => worker.isTerminated)).toBe(true);
    TestCandidateWorker.holdResponses = false;
    TestCandidateWorker.instances.forEach((worker) => worker.completePending());

    await waitFor(() => {
      expect(useApplicationStore.getState().jobStatus).toBe("complete");
    });
    const submittedSeeds = TestCandidateWorker.instances.flatMap((worker) =>
      worker.requests.map(
        (request) => request.payload.configuration.config.seed,
      ),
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

    const submittedWidths = TestCandidateWorker.instances.flatMap((worker) =>
      worker.requests.map(
        (request) => request.payload.configuration.config.widthMeters,
      ),
    );
    expect(submittedWidths.length).toBeGreaterThan(0);
    expect(submittedWidths.every((width) => width === 60)).toBe(true);
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(80);
    expect(
      useConfigurationStore.getState().renderedSnapshot?.config.widthMeters,
    ).toBe(60);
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
    expect(screen.getByRole("status")).toHaveTextContent("Ready");
  });

  it("distinguishes determinate and indeterminate generation progress", () => {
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
      expect(screen.getByRole("status")).toHaveTextContent("seed copied");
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
});
