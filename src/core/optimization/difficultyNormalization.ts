import type { DifficultyMetricValues } from "./difficultyMetrics";

export const DIFFICULTY_REFERENCE_SCALES: Readonly<DifficultyMetricValues> =
  Object.freeze({
    distanceMeters: 100,
    decisionComplexityBits: 16,
    requiredBacktrackingMeters: 40,
    misleadingBranches: 16,
    progressionComplexity: 16,
  });

function normalizeValue(value: number, scale: number): number {
  if (value === 0) return 0;
  return value / (value + scale);
}

export function normalizeDifficultyMetrics(
  values: DifficultyMetricValues,
): DifficultyMetricValues {
  return {
    distanceMeters: normalizeValue(
      values.distanceMeters,
      DIFFICULTY_REFERENCE_SCALES.distanceMeters,
    ),
    decisionComplexityBits: normalizeValue(
      values.decisionComplexityBits,
      DIFFICULTY_REFERENCE_SCALES.decisionComplexityBits,
    ),
    requiredBacktrackingMeters: normalizeValue(
      values.requiredBacktrackingMeters,
      DIFFICULTY_REFERENCE_SCALES.requiredBacktrackingMeters,
    ),
    misleadingBranches: normalizeValue(
      values.misleadingBranches,
      DIFFICULTY_REFERENCE_SCALES.misleadingBranches,
    ),
    progressionComplexity: normalizeValue(
      values.progressionComplexity,
      DIFFICULTY_REFERENCE_SCALES.progressionComplexity,
    ),
  };
}
