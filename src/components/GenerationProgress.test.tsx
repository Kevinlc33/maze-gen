import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GenerationProgress } from "./GenerationProgress";

describe("GenerationProgress", () => {
  it("distinguishes candidate rejection from a selected result and reports status counts", () => {
    const progress = {
      stage: "topology-screening" as const,
      completedCandidates: 3,
      totalCandidates: 10,
      completedWork: null,
      totalWork: null,
      candidateStatus: "no-qualifying-candidate" as const,
      candidateCounts: {
        screened: 3,
        scopeProvenanceVerified: 0,
        selected: 0,
      },
    };

    const { rerender } = render(<GenerationProgress progress={progress} />);

    expect(
      screen.getByText("Candidate status: No qualifying candidate"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Screened: 3; verified: 0; selected: 0"),
    ).toBeInTheDocument();

    rerender(
      <GenerationProgress
        progress={{
          ...progress,
          stage: "final-rendering",
          candidateStatus: "selected",
          candidateCounts: {
            screened: 10,
            scopeProvenanceVerified: 4,
            selected: 1,
          },
        }}
      />,
    );

    expect(
      screen.getByText("Candidate status: Candidate selected"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Screened: 10; verified: 4; selected: 1"),
    ).toBeInTheDocument();
  });

  it("reports budget exhaustion separately from generation failure", () => {
    const progress = {
      stage: "solvability-verification" as const,
      completedCandidates: 2,
      totalCandidates: 10,
      completedWork: null,
      totalWork: null,
      candidateStatus: "exhausted" as const,
      candidateCounts: {
        screened: 2,
        scopeProvenanceVerified: 1,
        selected: 0,
      },
    };

    const { rerender } = render(<GenerationProgress progress={progress} />);
    expect(
      screen.getByText("Candidate status: Optimization budget exhausted"),
    ).toBeInTheDocument();

    rerender(
      <GenerationProgress
        progress={{ ...progress, candidateStatus: "failed" }}
      />,
    );
    expect(
      screen.getByText("Candidate status: Generation failed"),
    ).toBeInTheDocument();
  });

  it("keeps worker-only progress readable without candidate pipeline status fields", () => {
    const { rerender } = render(
      <GenerationProgress
        progress={{
          stage: "candidate-generation",
          completedCandidates: 0,
          totalCandidates: null,
          completedWork: null,
          totalWork: null,
        }}
      />,
    );

    expect(screen.getByText("Candidates: 0 completed")).toBeInTheDocument();
    expect(screen.getByText("Progress is indeterminate")).toBeInTheDocument();

    rerender(
      <GenerationProgress
        progress={{
          stage: "candidate-generation",
          completedCandidates: 1,
          totalCandidates: 2,
          completedWork: 1,
          totalWork: 2,
        }}
      />,
    );
    expect(screen.getByText("Candidates: 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("50% complete")).toBeInTheDocument();
  });
});
