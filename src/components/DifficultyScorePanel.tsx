import type { DifficultyWeights } from "../core/domain/types";
import type { DifficultyMetricValues } from "../core/optimization/difficultyMetrics";
import {
  scoreDifficulty,
  type DifficultyScoreResult,
} from "../core/optimization/difficultyScoring";

const METRIC_ROWS: ReadonlyArray<{
  key: keyof DifficultyMetricValues;
  weightKey: keyof DifficultyWeights;
  label: string;
}> = [
  {
    key: "distanceMeters",
    weightKey: "minimumCompletionDistance",
    label: "Minimum completion distance (m)",
  },
  {
    key: "decisionComplexityBits",
    weightKey: "decisionComplexity",
    label: "Decision complexity (bits)",
  },
  {
    key: "requiredBacktrackingMeters",
    weightKey: "requiredBacktracking",
    label: "Required backtracking (m)",
  },
  {
    key: "misleadingBranches",
    weightKey: "misleadingBranches",
    label: "Misleading branches",
  },
  {
    key: "progressionComplexity",
    weightKey: "progressionComplexity",
    label: "Progression complexity",
  },
];

interface DifficultyScorePanelProps {
  rawMetrics: unknown;
  weights: DifficultyWeights;
  onWeightsChange: (weights: DifficultyWeights) => void;
}

export function DifficultyScorePanel({
  rawMetrics,
  weights,
  onWeightsChange,
}: DifficultyScorePanelProps) {
  const result = scoreDifficulty(rawMetrics, weights);

  return (
    <section aria-labelledby="difficulty-score-heading">
      <h2 id="difficulty-score-heading">Difficulty score</h2>
      <fieldset>
        <legend>Difficulty weights</legend>
        {METRIC_ROWS.map(({ weightKey, label }) => (
          <label key={weightKey}>
            {label} input weight
            <input
              type="number"
              min="0"
              step="any"
              value={
                Number.isFinite(weights[weightKey]) ? weights[weightKey] : ""
              }
              aria-label={`${label} input weight`}
              onChange={(event) =>
                onWeightsChange({
                  ...weights,
                  [weightKey]: event.currentTarget.valueAsNumber,
                })
              }
            />
          </label>
        ))}
      </fieldset>
      {rawMetrics === null ? (
        <p>
          Completed-design difficulty, when available, appears with the
          viewport.
        </p>
      ) : result.status === "invalid" ? (
        <p role="status">
          Score unavailable: invalid {result.field} ({result.reason}).
        </p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">Raw value</th>
                <th scope="col">Normalized value</th>
                <th scope="col">Normalized weight (%)</th>
                <th scope="col">Weighted contribution</th>
              </tr>
            </thead>
            <tbody>
              {METRIC_ROWS.map(({ key, weightKey, label }) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>
                    <output aria-label={`${label} raw value`}>
                      {result.rawMetrics[key]}
                    </output>
                  </td>
                  <td>
                    <output aria-label={`${label} normalized value`}>
                      {result.normalizedMetrics[key]}
                    </output>
                  </td>
                  <td>
                    <output aria-label={`${label} normalized weight`}>
                      {result.normalizedWeights[weightKey]}
                    </output>
                  </td>
                  <td>
                    <output aria-label={`${label} weighted contribution`}>
                      {result.weightedContributions[key]}
                    </output>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Composite difficulty score:{" "}
            <output aria-label="Composite difficulty score">
              {result.score}
            </output>
          </p>
        </>
      )}
    </section>
  );
}

export function SubmittedDifficultySummary({
  result,
  scope,
}: {
  result: Extract<DifficultyScoreResult, { status: "scored" }>;
  scope: "selected" | "wall-removed";
}) {
  return (
    <section aria-label="Submitted difficulty">
      <h2>Submitted-weight difficulty ({scope})</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">Raw value</th>
            <th scope="col">Normalized value</th>
            <th scope="col">Submitted weight (%)</th>
            <th scope="col">Weighted contribution</th>
          </tr>
        </thead>
        <tbody>
          {METRIC_ROWS.map(({ key, weightKey, label }) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td>
                <output aria-label={`Submitted ${label} raw value`}>
                  {result.rawMetrics[key]}
                </output>
              </td>
              <td>{result.normalizedMetrics[key]}</td>
              <td>{result.normalizedWeights[weightKey]}</td>
              <td>{result.weightedContributions[key]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Composite difficulty score:{" "}
        <output aria-label="Submitted composite difficulty score">
          {result.score}
        </output>
      </p>
    </section>
  );
}
