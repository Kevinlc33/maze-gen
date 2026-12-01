import { afterEach, describe, expect, it, vi } from "vitest";
import { useConfigurationStore } from "../config/configurationStore";
import { createBrowserPipeline } from "./browserPipeline";
import type {
  BrowserPipelineMessage,
  BrowserPipelineRequest,
  BrowserPipelineResponse,
  RenderedCandidate,
} from "./browserPipelineProtocol";

class TestWorker {
  static instances: TestWorker[] = [];
  static failPost = false;
  private messageListener:
    ((event: MessageEvent<BrowserPipelineResponse>) => void) | null = null;
  private errorListener: ((event: ErrorEvent) => void) | null = null;
  private messageErrorListener: ((event: MessageEvent) => void) | null = null;
  requests: BrowserPipelineRequest[] = [];
  terminated = false;

  constructor() {
    TestWorker.instances.push(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    if (type === "message") this.messageListener = (event) => listener(event);
    if (type === "error") this.errorListener = (event) => listener(event);
    if (type === "messageerror")
      this.messageErrorListener = (event) => listener(event);
  }

  postMessage(value: unknown): void {
    if (TestWorker.failPost) throw new Error("Cannot send configuration");
    this.requests.push(structuredClone(value) as BrowserPipelineRequest);
  }

  terminate(): void {
    this.terminated = true;
  }

  send(
    message: BrowserPipelineMessage,
    runId = this.requests[this.requests.length - 1].runId,
  ): void {
    this.messageListener?.(
      new MessageEvent("message", { data: { runId, message } }),
    );
  }

  fail(message: string): void {
    this.errorListener?.(new ErrorEvent("error", { message }));
  }

  failMessage(): void {
    this.messageErrorListener?.(new MessageEvent("messageerror"));
  }
}

function harness() {
  vi.stubGlobal("Worker", TestWorker);
  const callbacks = {
    onStart: vi.fn(),
    onProgress: vi.fn(),
    onPublish: vi.fn(),
    onIncomplete: vi.fn(),
    onCancel: vi.fn(),
    onFailure: vi.fn(),
  };
  return { callbacks, pipeline: createBrowserPipeline(callbacks) };
}

afterEach(() => {
  TestWorker.instances = [];
  TestWorker.failPost = false;
  vi.unstubAllGlobals();
});

describe("browser generation orchestration", () => {
  it("sends a snapshot to a worker and publishes immutable presentation data", async () => {
    const { callbacks, pipeline } = harness();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const configuration = { ...snapshot, config: { ...snapshot.config } };
    const job = pipeline.generate(configuration);
    const worker = TestWorker.instances[0];
    const submitted = structuredClone(configuration);
    expect(worker.requests[0].configuration).toEqual(submitted);
    configuration.config.seed = "later edit";
    expect(worker.requests[0].configuration).toEqual(submitted);
    const progress = {
      stage: "geometry-validation" as const,
      completedCandidates: 0,
      totalCandidates: 1,
      completedWork: null,
      totalWork: null,
      jobRevision: 0,
      candidateStatus: "screened" as const,
      candidateCounts: { screened: 1, scopeProvenanceVerified: 0, selected: 0 },
    };
    worker.send({ type: "progress", progress });
    const wall = { id: "wall" };
    const candidate = {
      metadata: { id: "candidate" },
      geometry: { walls: [wall, wall] },
      difficulty: null,
    } as RenderedCandidate;
    worker.send({ type: "publish", candidate, configuration: submitted });
    worker.send({ type: "complete" });
    await job;

    expect(callbacks.onStart).toHaveBeenCalledOnce();
    expect(callbacks.onProgress).toHaveBeenCalledWith(progress);
    expect(callbacks.onPublish).toHaveBeenCalledWith(candidate, submitted);
    expect(Object.isFrozen(candidate.geometry.walls[0])).toBe(true);
    expect(Object.isFrozen(submitted.config)).toBe(true);
    expect(worker.terminated).toBe(false);
    const next = pipeline.generate(submitted);
    worker.send(
      { type: "failure", message: "stale" },
      worker.requests[0].runId,
    );
    expect(callbacks.onFailure).not.toHaveBeenCalled();
    worker.send({ type: "complete" });
    await next;
    expect(TestWorker.instances).toHaveLength(1);
    pipeline.dispose();
    expect(worker.terminated).toBe(true);
  });

  it("cancels and supersedes workers without publishing stale results", async () => {
    const { callbacks, pipeline } = harness();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const first = pipeline.generate(snapshot);
    const stale = TestWorker.instances[0];
    const second = pipeline.generate(snapshot);
    const current = TestWorker.instances[1];
    stale.send({ type: "failure", message: "stale failure" });
    stale.fail("stale error");
    stale.failMessage();
    await first;
    expect(stale.terminated).toBe(true);
    expect(callbacks.onFailure).not.toHaveBeenCalled();
    expect(pipeline.cancel()).toBe(true);
    await second;
    expect(current.terminated).toBe(true);
    expect(callbacks.onCancel).toHaveBeenCalledOnce();
    expect(pipeline.cancel()).toBe(false);
  });

  it("reports worker failures, incomplete results, and disposes resources", async () => {
    const { callbacks, pipeline } = harness();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const first = pipeline.generate(snapshot);
    const worker = TestWorker.instances[0];
    worker.send({ type: "incomplete", message: "Resource limit" });
    worker.send({ type: "failure", message: "Worker result failure" });
    worker.send({ type: "complete" });
    await first;
    expect(callbacks.onIncomplete).toHaveBeenCalledWith("Resource limit");
    expect(callbacks.onFailure).toHaveBeenCalledWith("Worker result failure");

    const second = pipeline.generate(snapshot);
    worker.fail("Worker crashed");
    await second;
    expect(callbacks.onFailure).toHaveBeenCalledWith("Worker crashed");
    const third = pipeline.generate(snapshot);
    TestWorker.instances[1].failMessage();
    await third;
    expect(callbacks.onFailure).toHaveBeenCalledWith(
      "Candidate generation worker returned an unreadable message.",
    );
    pipeline.dispose();
    expect(() => pipeline.generate(snapshot)).toThrow("disposed");
  });

  it("rejects a failed submission and terminates its worker", async () => {
    const { pipeline } = harness();
    TestWorker.failPost = true;
    await expect(
      pipeline.generate(useConfigurationStore.getState().snapshotPending()),
    ).rejects.toThrow("Cannot send configuration");
    expect(TestWorker.instances[0].terminated).toBe(true);
    expect(pipeline.cancel()).toBe(false);
  });

  it("reports an error without a worker message and replaces a crashed idle worker", async () => {
    const { callbacks, pipeline } = harness();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const first = pipeline.generate(snapshot);
    const worker = TestWorker.instances[0];
    worker.fail("");
    await first;
    expect(callbacks.onFailure).toHaveBeenCalledWith(
      "Candidate generation worker failed.",
    );
    const second = pipeline.generate(snapshot);
    const replacement = TestWorker.instances[1];
    replacement.send({ type: "complete" });
    await second;
    replacement.fail("Idle worker crashed");
    const third = pipeline.generate(snapshot);
    expect(TestWorker.instances).toHaveLength(3);
    TestWorker.instances[2].send({ type: "complete" });
    await third;
    TestWorker.instances[2].failMessage();
    const fourth = pipeline.generate(snapshot);
    expect(TestWorker.instances).toHaveLength(4);
    TestWorker.instances[3].send({ type: "complete" });
    await fourth;
    pipeline.dispose();
  });
});
