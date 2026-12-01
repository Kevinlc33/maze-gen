import { DEFAULT_DIFFICULTY_WEIGHTS } from "../config/defaults";
import type { DifficultyWeights } from "../domain/types";
import type { DifficultyMetricValues } from "./difficultyMetrics";
import { normalizeDifficultyMetrics } from "./difficultyNormalization";

const METRIC_KEYS = [
  "distanceMeters",
  "decisionComplexityBits",
  "requiredBacktrackingMeters",
  "misleadingBranches",
  "progressionComplexity",
] as const;

const WEIGHT_KEYS = [
  "minimumCompletionDistance",
  "decisionComplexity",
  "requiredBacktracking",
  "misleadingBranches",
  "progressionComplexity",
] as const;

export type DifficultyScoreResult =
  | {
      status: "scored";
      rawMetrics: DifficultyMetricValues;
      normalizedMetrics: DifficultyMetricValues;
      inputWeights: DifficultyWeights;
      normalizedWeights: DifficultyWeights;
      weightedContributions: DifficultyMetricValues;
      score: number;
    }
  | {
      status: "invalid";
      field: "metrics";
      reason: "invalid-shape" | "invalid-value";
    }
  | {
      status: "invalid";
      field: "weights";
      reason: "invalid-shape" | "invalid-value" | "all-zero";
    };

export interface DifficultyRankEntry {
  candidateId: string;
  score: number;
}

function hasExactKeys<K extends string>(
  value: unknown,
  keys: readonly K[],
): value is Record<K, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const actualKeys = Object.keys(value);
  return (
    actualKeys.length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

function hasFiniteNonnegativeValues<K extends string>(
  values: Record<K, unknown>,
  keys: readonly K[],
): values is Record<K, number> {
  return keys.every((key) => {
    const value = values[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
  });
}

function normalizedWeights(values: readonly number[]): number[] {
  const maximum = Math.max(...values);
  const scaledValues = values.map((value) => value / maximum);
  const scaledTotal = scaledValues.reduce((total, value) => total + value, 0);
  const percentages = scaledValues.map((value) => (value / scaledTotal) * 100);
  const largestWeightIndex = values.indexOf(maximum);
  const percentageTotal = percentages.reduce(
    (total, value) => total + value,
    0,
  );
  percentages[largestWeightIndex] += 100 - percentageTotal;
  return percentages;
}

function compareOrdinal(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function scoreDifficulty(
  rawMetrics: unknown,
  weights: unknown = DEFAULT_DIFFICULTY_WEIGHTS,
): DifficultyScoreResult {
  if (!hasExactKeys(rawMetrics, METRIC_KEYS)) {
    return { status: "invalid", field: "metrics", reason: "invalid-shape" };
  }
  if (!hasFiniteNonnegativeValues(rawMetrics, METRIC_KEYS)) {
    return { status: "invalid", field: "metrics", reason: "invalid-value" };
  }
  if (!hasExactKeys(weights, WEIGHT_KEYS)) {
    return { status: "invalid", field: "weights", reason: "invalid-shape" };
  }
  if (!hasFiniteNonnegativeValues(weights, WEIGHT_KEYS)) {
    return { status: "invalid", field: "weights", reason: "invalid-value" };
  }

  const inputWeights: DifficultyWeights = {
    minimumCompletionDistance: weights.minimumCompletionDistance,
    decisionComplexity: weights.decisionComplexity,
    requiredBacktracking: weights.requiredBacktracking,
    misleadingBranches: weights.misleadingBranches,
    progressionComplexity: weights.progressionComplexity,
  };
  const weightValues = WEIGHT_KEYS.map((key) => inputWeights[key]);
  if (weightValues.every((value) => value === 0)) {
    return { status: "invalid", field: "weights", reason: "all-zero" };
  }

  const normalizedWeightValues = normalizedWeights(weightValues);
  const normalizedWeightRecord: DifficultyWeights = {
    minimumCompletionDistance: normalizedWeightValues[0],
    decisionComplexity: normalizedWeightValues[1],
    requiredBacktracking: normalizedWeightValues[2],
    misleadingBranches: normalizedWeightValues[3],
    progressionComplexity: normalizedWeightValues[4],
  };
  const normalizedMetrics = normalizeDifficultyMetrics(rawMetrics);
  const weightedContributions: DifficultyMetricValues = {
    distanceMeters:
      (normalizedMetrics.distanceMeters *
        normalizedWeightRecord.minimumCompletionDistance) /
      100,
    decisionComplexityBits:
      (normalizedMetrics.decisionComplexityBits *
        normalizedWeightRecord.decisionComplexity) /
      100,
    requiredBacktrackingMeters:
      (normalizedMetrics.requiredBacktrackingMeters *
        normalizedWeightRecord.requiredBacktracking) /
      100,
    misleadingBranches:
      (normalizedMetrics.misleadingBranches *
        normalizedWeightRecord.misleadingBranches) /
      100,
    progressionComplexity:
      (normalizedMetrics.progressionComplexity *
        normalizedWeightRecord.progressionComplexity) /
      100,
  };
  const score = METRIC_KEYS.reduce(
    (total, key) => total + weightedContributions[key],
    0,
  );

  return {
    status: "scored",
    rawMetrics,
    normalizedMetrics,
    inputWeights,
    normalizedWeights: normalizedWeightRecord,
    weightedContributions,
    score,
  };
}

export function compareDifficultyRankEntries(
  left: DifficultyRankEntry,
  right: DifficultyRankEntry,
): number {
  if (left.score > right.score) return -1;
  if (left.score < right.score) return 1;
  return compareOrdinal(left.candidateId, right.candidateId);
}
