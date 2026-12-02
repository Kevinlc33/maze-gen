import type { ConfigurationSnapshot } from "../config/configurationStore";
import type { CandidatePipelineProgress } from "./candidatePipeline";
import type {
  BrowserPipelineResponse,
  RenderedCandidate,
} from "./browserPipelineProtocol";

export interface BrowserPipelineOptions {
  onStart: () => void;
  onProgress: (progress: CandidatePipelineProgress) => void;
  onPublish: (
    candidate: RenderedCandidate,
    configuration: ConfigurationSnapshot,
  ) => void;
  onIncomplete: (message: string) => void;
  onCancel: () => void;
  onFailure: (message: string) => void;
}

function freezeGraph(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  Object.values(value).forEach((item) => freezeGraph(item, seen));
  Object.freeze(value);
}

export function createBrowserPipeline(options: BrowserPipelineOptions) {
  let worker: Worker | null = null;
  let active: { runId: number; resolve: () => void } | null = null;
  let nextRunId = 0;
  let disposed = false;
  const finish = () => {
    const finished = active;
    active = null;
    finished?.resolve();
  };
  const discardWorker = () => {
    worker?.terminate();
    worker = null;
    finish();
  };
  const ensureWorker = (): Worker => {
    if (worker) return worker;
    const created = new Worker(
      new URL("./browserPipelineWorkerEntry.ts", import.meta.url),
      { type: "module" },
    );
    worker = created;
    created.addEventListener(
      "message",
      (event: MessageEvent<BrowserPipelineResponse>) => {
        if (worker !== created || active?.runId !== event.data.runId) return;
        const { message } = event.data;
        switch (message.type) {
          case "progress":
            options.onProgress(message.progress);
            break;
          case "publish":
            freezeGraph(message.candidate);
            freezeGraph(message.configuration);
            options.onPublish(message.candidate, message.configuration);
            break;
          case "incomplete":
            options.onIncomplete(message.message);
            break;
          case "failure":
            options.onFailure(message.message);
            break;
          case "complete":
            finish();
            break;
        }
      },
    );
    created.addEventListener("error", (event: ErrorEvent) => {
      if (worker !== created) return;
      if (active)
        options.onFailure(
          event.message || "Candidate generation worker failed.",
        );
      discardWorker();
    });
    created.addEventListener("messageerror", () => {
      if (worker !== created) return;
      if (active)
        options.onFailure(
          "Candidate generation worker returned an unreadable message.",
        );
      discardWorker();
    });
    return created;
  };
  return {
    generate(
      configuration: ConfigurationSnapshot,
      reconstructionCandidateIndex?: number,
    ): Promise<void> {
      if (disposed) throw new Error("Candidate pipeline has been disposed.");
      if (active) discardWorker();
      const currentWorker = ensureWorker();
      const runId = ++nextRunId;
      return new Promise((resolve, reject) => {
        active = { runId, resolve };
        try {
          currentWorker.postMessage({
            runId,
            configuration,
            reconstructionCandidateIndex,
          });
          options.onStart();
        } catch (error) {
          active = null;
          discardWorker();
          reject(error);
        }
      });
    },
    cancel(): boolean {
      if (!active) return false;
      discardWorker();
      options.onCancel();
      return true;
    },
    dispose(): void {
      disposed = true;
      discardWorker();
    },
  };
}
