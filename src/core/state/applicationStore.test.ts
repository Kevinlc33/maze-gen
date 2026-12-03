import { beforeEach, describe, expect, it } from "vitest";
import { useApplicationStore } from "./applicationStore";

beforeEach(() => {
  useApplicationStore.setState({
    jobStatus: "idle",
    renderedDesignId: null,
    renderedCandidate: null,
    feedback: "Ready",
    progress: null,
  });
});

describe("application generation state", () => {
  it("clears stale progress when a generation starts or is cancelled", () => {
    const progress = {
      stage: "candidate-generation" as const,
      completedCandidates: 1,
      totalCandidates: 2,
      completedWork: null,
      totalWork: null,
    };

    useApplicationStore.getState().reportProgress(progress);
    useApplicationStore.getState().startGeneration();
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "running",
      feedback: "Generation in progress",
      progress: null,
    });

    useApplicationStore.getState().reportProgress(progress);
    useApplicationStore.getState().cancelGeneration();
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "cancelled",
      feedback: "Generation cancelled",
      progress: null,
    });
  });

  it("keeps incomplete and failed outcomes distinct and reports operation feedback", () => {
    const store = useApplicationStore.getState();

    store.reportProgress({
      stage: "geometry-validation",
      completedCandidates: 2,
      totalCandidates: 3,
      completedWork: null,
      totalWork: null,
    });
    store.incompleteGeneration("budget exhausted");
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "incomplete",
      feedback: "Generation incomplete: budget exhausted",
      progress: null,
    });

    store.reportProgress({
      stage: "candidate-generation",
      completedCandidates: 0,
      totalCandidates: 1,
      completedWork: null,
      totalWork: null,
      candidateStatus: "failed",
      candidateCounts: {
        screened: 0,
        scopeProvenanceVerified: 0,
        selected: 0,
      },
    });
    store.failGeneration("candidate failed");
    expect(useApplicationStore.getState()).toMatchObject({
      jobStatus: "failed",
      feedback: "candidate failed",
      progress: null,
    });
    store.reportProgress({
      stage: "candidate-generation",
      completedCandidates: 1,
      totalCandidates: 1,
      completedWork: null,
      totalWork: null,
      candidateStatus: "failed",
      candidateCounts: {
        screened: 1,
        scopeProvenanceVerified: 0,
        selected: 0,
      },
    });
    expect(useApplicationStore.getState().progress).toBeNull();
    store.reportSuccess("Project saved successfully.");
    expect(useApplicationStore.getState().feedback).toBe(
      "Project saved successfully.",
    );
    store.reportFailure("Unable to save the project.");
    expect(useApplicationStore.getState().feedback).toBe(
      "Unable to save the project.",
    );
  });
});
