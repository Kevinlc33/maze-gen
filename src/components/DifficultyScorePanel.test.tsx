import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DifficultyWeights } from "../core/domain/types";
import type { DifficultyMetricValues } from "../core/optimization/difficultyMetrics";
import { scoreDifficulty } from "../core/optimization/difficultyScoring";
import { DifficultyScorePanel } from "./DifficultyScorePanel";

const REFERENCE_METRICS: DifficultyMetricValues = {
  distanceMeters: 100,
  decisionComplexityBits: 16,
  requiredBacktrackingMeters: 40,
  misleadingBranches: 16,
  progressionComplexity: 16,
};

const REFERENCE_WEIGHTS: DifficultyWeights = {
  minimumCompletionDistance: 20,
  decisionComplexity: 25,
  requiredBacktracking: 20,
  misleadingBranches: 25,
  progressionComplexity: 10,
};

interface ControlledPanelHarnessProps {
  initialWeights: DifficultyWeights;
}

function ControlledPanelHarness({
  initialWeights,
}: ControlledPanelHarnessProps) {
  const [weights, setWeights] = useState(initialWeights);
  return (
    <DifficultyScorePanel
      rawMetrics={REFERENCE_METRICS}
      weights={weights}
      onWeightsChange={setWeights}
    />
  );
}

describe("DifficultyScorePanel", () => {
  it("renders raw metrics, normalized values, weights, contributions, and score from the scoring engine", () => {
    const result = scoreDifficulty(REFERENCE_METRICS, REFERENCE_WEIGHTS);
    expect(result.status).toBe("scored");

    render(
      <DifficultyScorePanel
        rawMetrics={REFERENCE_METRICS}
        weights={REFERENCE_WEIGHTS}
        onWeightsChange={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Difficulty score" }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Minimum completion distance (m) raw value"),
    ).toHaveTextContent("100");
    expect(
      screen.getByLabelText("Minimum completion distance (m) normalized value"),
    ).toHaveTextContent("0.5");
    expect(
      screen.getByLabelText(
        "Minimum completion distance (m) normalized weight",
      ),
    ).toHaveTextContent("20");
    expect(
      screen.getByLabelText(
        "Minimum completion distance (m) weighted contribution",
      ),
    ).toHaveTextContent("0.1");
    expect(
      screen.getByLabelText("Composite difficulty score"),
    ).toHaveTextContent("0.5");
  });

  it("emits edited input weights and displays the recomputed normalized values", () => {
    const onWeightsChange = vi.fn<(weights: DifficultyWeights) => void>();
    const { rerender } = render(
      <DifficultyScorePanel
        rawMetrics={REFERENCE_METRICS}
        weights={REFERENCE_WEIGHTS}
        onWeightsChange={onWeightsChange}
      />,
    );

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "Minimum completion distance (m) input weight",
      }),
      { target: { value: "40" } },
    );

    const editedWeights: DifficultyWeights = {
      ...REFERENCE_WEIGHTS,
      minimumCompletionDistance: 40,
    };
    expect(onWeightsChange).toHaveBeenCalledWith(editedWeights);

    rerender(
      <DifficultyScorePanel
        rawMetrics={REFERENCE_METRICS}
        weights={editedWeights}
        onWeightsChange={onWeightsChange}
      />,
    );

    const expected = scoreDifficulty(REFERENCE_METRICS, editedWeights);
    if (expected.status !== "scored") throw new Error("Expected a score");
    expect(
      screen.getByLabelText("Minimum completion distance (m) input weight"),
    ).toHaveValue(40);
    expect(
      screen.getByLabelText(
        "Minimum completion distance (m) normalized weight",
      ),
    ).toHaveTextContent(
      String(expected.normalizedWeights.minimumCompletionDistance),
    );
    expect(
      screen.getByLabelText("Composite difficulty score"),
    ).toHaveTextContent(String(expected.score));
  });

  it("reports invalid weights rather than displaying a score", () => {
    render(
      <DifficultyScorePanel
        rawMetrics={REFERENCE_METRICS}
        weights={{
          minimumCompletionDistance: 0,
          decisionComplexity: 0,
          requiredBacktracking: 0,
          misleadingBranches: 0,
          progressionComplexity: 0,
        }}
        onWeightsChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Score unavailable: invalid weights (all-zero).",
    );
    expect(
      screen.queryByLabelText("Composite difficulty score"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("spinbutton", {
        name: "Minimum completion distance (m) input weight",
      }),
    ).toBeEnabled();
  });

  it("keeps a cleared controlled weight editable and recovers when its parent restores a value", () => {
    render(<ControlledPanelHarness initialWeights={REFERENCE_WEIGHTS} />);

    const distanceWeight = screen.getByRole("spinbutton", {
      name: "Minimum completion distance (m) input weight",
    });
    fireEvent.change(distanceWeight, { target: { value: "" } });

    expect(screen.getByRole("status")).toHaveTextContent(
      "Score unavailable: invalid weights (invalid-value).",
    );
    expect(
      screen.getByRole("spinbutton", {
        name: "Minimum completion distance (m) input weight",
      }),
    ).toBeEnabled();
    expect(
      screen.queryByLabelText("Composite difficulty score"),
    ).not.toBeInTheDocument();

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "Minimum completion distance (m) input weight",
      }),
      { target: { value: "20" } },
    );

    expect(screen.queryByText(/^Score unavailable:/)).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("Composite difficulty score"),
    ).toHaveTextContent("0.5");
  });

  it("recovers from a controlled all-zero weight set without hiding the inputs", () => {
    render(
      <ControlledPanelHarness
        initialWeights={{
          minimumCompletionDistance: 0,
          decisionComplexity: 0,
          requiredBacktracking: 0,
          misleadingBranches: 0,
          progressionComplexity: 0,
        }}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Score unavailable: invalid weights (all-zero).",
    );
    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "Minimum completion distance (m) input weight",
      }),
      { target: { value: "20" } },
    );

    expect(screen.queryByText(/^Score unavailable:/)).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("Composite difficulty score"),
    ).toHaveTextContent("0.5");
  });
});
