import type { ConfigurationSnapshot } from "../config/configurationStore";
import type {
  CandidatePipelineProgress,
  VerifiedCandidate,
} from "./candidatePipeline";

type Serializable<T> = T extends readonly unknown[]
  ? { [Key in keyof T]: Serializable<T[Key]> }
  : T extends object
    ? {
        [Key in keyof T as Key extends string ? Key : never]: Serializable<
          T[Key]
        >;
      }
    : T;

export type RenderedCandidate = Serializable<VerifiedCandidate>;

export type BrowserPipelineMessage =
  | { type: "progress"; progress: CandidatePipelineProgress }
  | {
      type: "publish";
      candidate: RenderedCandidate;
      configuration: ConfigurationSnapshot;
    }
  | { type: "incomplete"; message: string }
  | { type: "failure"; message: string }
  | { type: "complete" };

export interface BrowserPipelineRequest {
  runId: number;
  configuration: ConfigurationSnapshot;
  reconstructionCandidateIndex?: number;
}

export interface BrowserPipelineResponse {
  runId: number;
  message: BrowserPipelineMessage;
}
