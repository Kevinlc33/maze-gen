import { afterEach, describe, expect, it, vi } from "vitest";
import { useConfigurationStore } from "../config/configurationStore";
import { isValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import type { WorkerRequest, WorkerResponse } from "../workers/jobScheduler";
import {
  buildCandidate,
  type CandidateBuildPayload,
  type CandidateBuildResult,
} from "./candidateWorker";
import type {
  BrowserPipelineRequest,
  BrowserPipelineResponse,
} from "./browserPipelineProtocol";

class ConstructionWorker {
  static malformed = false;
  static candidates = new Map<string, CandidateBuildResult>();
  private listener:
    | ((event: MessageEvent<WorkerResponse<CandidateBuildResult>>) => void)
    | null = null;

  addEventListener(type: string, listener: EventListener): void {
    if (type === "message") this.listener = (event) => listener(event);
  }

  postMessage(request: WorkerRequest<CandidateBuildPayload>): void {
    const key = JSON.stringify(request.payload.configuration);
    let candidate = ConstructionWorker.candidates.get(key);
    if (!candidate) {
      candidate = buildCandidate(request.payload, () => undefined);
      ConstructionWorker.candidates.set(key, candidate);
    }
    const result = { ...candidate };
    if (ConstructionWorker.malformed) {
      Object.defineProperty(result, "topology", {
        get: () => {
          throw new Error("Malformed topology");
        },
      });
    }
    queueMicrotask(() =>
      this.listener?.(
        new MessageEvent("message", {
          data: {
            type: "complete",
            jobId: request.jobId,
            revision: request.revision,
            result,
          },
        }),
      ),
    );
  }

  terminate(): void {}
}

describe("browser coordinator worker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    ConstructionWorker.malformed = false;
    ConstructionWorker.candidates.clear();
  });

  it("runs verification in the coordinator and sends an unbranded presentation copy", async () => {
    let receive:
      ((event: MessageEvent<BrowserPipelineRequest>) => void) | null = null;
    const responses: BrowserPipelineResponse[] = [];
    let failReporting: "string" | "error" | null = null;
    let resolveCompletion: (() => void) | null = null;
    const completion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    vi.stubGlobal("Worker", ConstructionWorker);
    vi.stubGlobal("self", {
      location: new URL("http://localhost:3000/"),
      addEventListener: (_type: string, listener: typeof receive) => {
        receive = listener;
      },
      postMessage: (response: BrowserPipelineResponse) => {
        if (failReporting && response.message.type === "failure") {
          const failure = failReporting;
          failReporting = null;
          if (failure === "error") throw new Error("Failure delivery failed");
          throw "Transport error";
        }
        responses.push(structuredClone(response));
        if (response.message.type === "complete") resolveCompletion?.();
      },
    });
    await import("./browserPipelineWorkerEntry");
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const request: BrowserPipelineRequest = {
      runId: 7,
      configuration: {
        ...snapshot,
        config: {
          ...snapshot.config,
          targetTopologyNodes: 4,
          strategy: "generate-once",
        },
        chambers: snapshot.chambers.map((chamber) => ({
          ...chamber,
          enabled: false,
        })),
      },
    };
    if (!receive)
      throw new Error("Coordinator did not register its request listener.");
    const dispatch: (event: MessageEvent<BrowserPipelineRequest>) => void =
      receive;
    dispatch(new MessageEvent("message", { data: request }));
    await completion;

    expect(responses.every((response) => response.runId === 7)).toBe(true);
    expect(
      responses.some(
        ({ message }) =>
          message.type === "progress" &&
          message.progress.stage === "geometry-validation",
      ),
    ).toBe(true);
    const published = responses.find(
      ({ message }) => message.type === "publish",
    );
    if (!published || published.message.type !== "publish")
      throw new Error("Expected a published candidate.");
    expect(published.message.candidate.metadata.verificationStatus).toBe(
      "solvable",
    );
    expect(
      isValidatedNavigationArtifact(published.message.candidate.navigation),
    ).toBe(false);

    const secondCompletion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    dispatch(
      new MessageEvent("message", {
        data: {
          runId: 8,
          configuration: {
            ...request.configuration,
            config: { ...request.configuration.config, widthMeters: 0 },
          },
        },
      }),
    );
    await secondCompletion;
    expect(responses).toContainEqual(
      expect.objectContaining({
        runId: 8,
        message: expect.objectContaining({
          type: "failure",
          message: expect.stringContaining("Width"),
        }),
      }),
    );
    expect(
      responses.filter(
        (response) =>
          response.runId === 8 && response.message.type === "publish",
      ),
    ).toHaveLength(0);

    const thirdCompletion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    dispatch(
      new MessageEvent("message", {
        data: {
          runId: 9,
          configuration: {
            ...request.configuration,
            config: {
              ...request.configuration.config,
              widthMeters: 160,
              depthMeters: 80,
              wallThicknessMeters: 0.0001,
              minimumPassageWidthMeters: 0.0001,
              constructionIncrementMeters: null,
            },
          },
        },
      }),
    );
    await thirdCompletion;
    expect(responses).toContainEqual(
      expect.objectContaining({
        runId: 9,
        message: expect.objectContaining({
          type: "incomplete",
          message: expect.stringContaining("resource limit"),
        }),
      }),
    );

    ConstructionWorker.malformed = true;
    const fourthCompletion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    dispatch(new MessageEvent("message", { data: { ...request, runId: 10 } }));
    await fourthCompletion;
    expect(
      responses.filter(
        ({ runId, message }) => runId === 10 && message.type === "failure",
      ),
    ).toHaveLength(1);

    failReporting = "string";
    const fifthCompletion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    dispatch(new MessageEvent("message", { data: { ...request, runId: 11 } }));
    await fifthCompletion;
    expect(responses).toContainEqual({
      runId: 11,
      message: { type: "failure", message: "Candidate generation failed." },
    });

    failReporting = "error";
    const sixthCompletion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    dispatch(new MessageEvent("message", { data: { ...request, runId: 12 } }));
    await sixthCompletion;
    expect(responses).toContainEqual({
      runId: 12,
      message: { type: "failure", message: "Failure delivery failed" },
    });
  });
});
