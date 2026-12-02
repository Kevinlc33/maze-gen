import { createBrowserCandidateWorker } from "./browserCandidateWorker";
import { createCandidatePipeline } from "./candidatePipeline";
import type {
  BrowserPipelineMessage,
  BrowserPipelineRequest,
  BrowserPipelineResponse,
} from "./browserPipelineProtocol";

const workerScope = self as unknown as {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<BrowserPipelineRequest>) => void,
  ) => void;
  postMessage: (response: BrowserPipelineResponse) => void;
};

let currentRunId = 0;
let failureReported = false;
const send = (message: BrowserPipelineMessage) =>
  workerScope.postMessage({ runId: currentRunId, message });
const pipeline = createCandidatePipeline({
  createWorker: createBrowserCandidateWorker,
  maximumWorkers: 2,
  onProgress: (progress) => send({ type: "progress", progress }),
  onPublish: (candidate, configuration) =>
    send({ type: "publish", candidate, configuration }),
  onIncomplete: (message) => send({ type: "incomplete", message }),
  onFailure: (message) => {
    send({ type: "failure", message });
    failureReported = true;
  },
});

workerScope.addEventListener("message", (event) => {
  currentRunId = event.data.runId;
  failureReported = false;
  void pipeline
    .generate(event.data.configuration, event.data.reconstructionCandidateIndex)
    .catch((error: unknown) => {
      if (!failureReported) {
        send({
          type: "failure",
          message:
            error instanceof Error
              ? error.message
              : "Candidate generation failed.",
        });
      }
    })
    .finally(() => {
      send({ type: "complete" });
    });
});
