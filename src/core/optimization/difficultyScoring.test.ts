import { describe, expect, it } from "vitest";
import { DEFAULT_DIFFICULTY_WEIGHTS } from "../config/defaults";
import type { DifficultyMetricValues } from "./difficultyMetrics";
import {
  compareDifficultyRankEntries,
  scoreDifficulty,
} from "./difficultyScoring";

describe("difficulty scoring", () => {
  it("uses the fixed reference scales and default weights for an independent equal-scale fixture", () => {
    const rawMetrics: DifficultyMetricValues = {
      distanceMeters: 100,
      decisionComplexityBits: 16,
      requiredBacktrackingMeters: 40,
      misleadingBranches: 16,
      progressionComplexity: 16,
    };

    expect(scoreDifficulty(rawMetrics)).toEqual({
      status: "scored",
      rawMetrics,
      normalizedMetrics: {
        distanceMeters: 0.5,
        decisionComplexityBits: 0.5,
        requiredBacktrackingMeters: 0.5,
        misleadingBranches: 0.5,
        progressionComplexity: 0.5,
      },
      inputWeights: DEFAULT_DIFFICULTY_WEIGHTS,
      normalizedWeights: DEFAULT_DIFFICULTY_WEIGHTS,
      weightedContributions: {
        distanceMeters: 0.1,
        decisionComplexityBits: 0.125,
        requiredBacktrackingMeters: 0.1,
        misleadingBranches: 0.125,
        progressionComplexity: 0.05,
      },
      score: 0.5,
    });
  });

  it("normalizes custom weights and scores a hand-calculated mixed fixture", () => {
    const result = scoreDifficulty(
      {
        distanceMeters: 0,
        decisionComplexityBits: 16,
        requiredBacktrackingMeters: 40,
        misleadingBranches: 8,
        progressionComplexity: 32,
      },
      {
        minimumCompletionDistance: 2,
        decisionComplexity: 3,
        requiredBacktracking: 4,
        misleadingBranches: 0,
        progressionComplexity: 1,
      },
    );

    expect(result).toMatchObject({
      status: "scored",
      rawMetrics: {
        distanceMeters: 0,
        decisionComplexityBits: 16,
        requiredBacktrackingMeters: 40,
        misleadingBranches: 8,
        progressionComplexity: 32,
      },
      normalizedMetrics: {
        distanceMeters: 0,
        decisionComplexityBits: 0.5,
        requiredBacktrackingMeters: 0.5,
        misleadingBranches: 1 / 3,
        progressionComplexity: 2 / 3,
      },
      inputWeights: {
        minimumCompletionDistance: 2,
        decisionComplexity: 3,
        requiredBacktracking: 4,
        misleadingBranches: 0,
        progressionComplexity: 1,
      },
      normalizedWeights: {
        minimumCompletionDistance: 20,
        decisionComplexity: 30,
        requiredBacktracking: 40,
        misleadingBranches: 0,
        progressionComplexity: 10,
      },
      weightedContributions: {
        distanceMeters: 0,
        decisionComplexityBits: 0.15,
        requiredBacktrackingMeters: 0.2,
        misleadingBranches: 0,
        progressionComplexity: 1 / 15,
      },
    });
    expect(result.status).toBe("scored");
    if (result.status !== "scored") throw new Error("Expected a score");
    expect(result.score).toBeCloseTo(5 / 12, 14);
  });

  it("keeps normalized values monotone and unclamped beyond reference scales", () => {
    const result = scoreDifficulty({
      distanceMeters: 200,
      decisionComplexityBits: 32,
      requiredBacktrackingMeters: 80,
      misleadingBranches: 32,
      progressionComplexity: 32,
    });

    expect(result.status).toBe("scored");
    if (result.status !== "scored") throw new Error("Expected a score");
    expect(result.normalizedMetrics).toEqual({
      distanceMeters: 2 / 3,
      decisionComplexityBits: 2 / 3,
      requiredBacktrackingMeters: 2 / 3,
      misleadingBranches: 2 / 3,
      progressionComplexity: 2 / 3,
    });
    expect(result.score).toBeCloseTo(2 / 3, 14);
  });

  it("handles the largest finite metric value without producing a non-finite score", () => {
    const result = scoreDifficulty(
      {
        distanceMeters: Number.MAX_VALUE,
        decisionComplexityBits: 0,
        requiredBacktrackingMeters: 0,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
      {
        minimumCompletionDistance: 100,
        decisionComplexity: 0,
        requiredBacktracking: 0,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
    );

    expect(result.status).toBe("scored");
    if (result.status !== "scored") throw new Error("Expected a score");
    expect(result.normalizedMetrics.distanceMeters).toBe(1);
    expect(Number.isFinite(result.score)).toBe(true);
    expect(result.score).toBe(1);
  });

  it("handles zero metrics, zero-valued weights, and extreme finite weights", () => {
    const zeroScore = scoreDifficulty(
      {
        distanceMeters: 0,
        decisionComplexityBits: 0,
        requiredBacktrackingMeters: 0,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
      {
        minimumCompletionDistance: 0,
        decisionComplexity: Number.MAX_VALUE,
        requiredBacktracking: Number.MAX_VALUE,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
    );

    expect(zeroScore.status).toBe("scored");
    if (zeroScore.status !== "scored") throw new Error("Expected a score");
    expect(zeroScore.normalizedMetrics).toEqual({
      distanceMeters: 0,
      decisionComplexityBits: 0,
      requiredBacktrackingMeters: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    });
    expect(zeroScore.normalizedWeights).toEqual({
      minimumCompletionDistance: 0,
      decisionComplexity: 50,
      requiredBacktracking: 50,
      misleadingBranches: 0,
      progressionComplexity: 0,
    });
    expect(zeroScore.score).toBe(0);
  });

  it("normalizes a subnormal nonzero weight without underflowing its total", () => {
    const result = scoreDifficulty(
      {
        distanceMeters: 100,
        decisionComplexityBits: 0,
        requiredBacktrackingMeters: 0,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
      {
        minimumCompletionDistance: Number.MIN_VALUE,
        decisionComplexity: 0,
        requiredBacktracking: 0,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
    );

    expect(result.status).toBe("scored");
    if (result.status !== "scored") throw new Error("Expected a score");
    expect(result.normalizedWeights.minimumCompletionDistance).toBe(100);
    expect(result.score).toBe(0.5);
  });

  it.each([
    [
      "missing metric",
      {
        distanceMeters: 1,
        decisionComplexityBits: 1,
        requiredBacktrackingMeters: 1,
        misleadingBranches: 1,
      },
    ],
    [
      "extra metric",
      {
        distanceMeters: 1,
        decisionComplexityBits: 1,
        requiredBacktrackingMeters: 1,
        misleadingBranches: 1,
        progressionComplexity: 1,
        unexpected: 1,
      },
    ],
    [
      "unknown metric key",
      {
        distanceMeters: 1,
        decisionComplexityBits: 1,
        requiredBacktrackingMeters: 1,
        misleadingBranches: 1,
        unexpected: 1,
      },
    ],
    ["non-object metrics", null],
    ["primitive metrics", 1],
    ["array metrics", [0, 0, 0, 0, 0]],
  ])("rejects invalid metric shape: %s", (_description, rawMetrics) => {
    expect(scoreDifficulty(rawMetrics).status).toBe("invalid");
    expect(scoreDifficulty(rawMetrics)).toMatchObject({
      status: "invalid",
      field: "metrics",
      reason: "invalid-shape",
    });
  });

  it.each([
    ["negative metric", -1],
    ["NaN metric", Number.NaN],
    ["infinite metric", Number.POSITIVE_INFINITY],
  ])("rejects invalid metric values: %s", (_description, distanceMeters) => {
    const rawMetrics = {
      distanceMeters,
      decisionComplexityBits: 0,
      requiredBacktrackingMeters: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    };

    expect(scoreDifficulty(rawMetrics)).toMatchObject({
      status: "invalid",
      field: "metrics",
      reason: "invalid-value",
    });
  });

  it.each([
    [
      "missing weight",
      {
        minimumCompletionDistance: 20,
        decisionComplexity: 25,
        requiredBacktracking: 20,
        misleadingBranches: 25,
      },
    ],
    [
      "extra weight",
      {
        minimumCompletionDistance: 20,
        decisionComplexity: 25,
        requiredBacktracking: 20,
        misleadingBranches: 25,
        progressionComplexity: 10,
        unexpected: 1,
      },
    ],
    [
      "unknown weight key",
      {
        minimumCompletionDistance: 20,
        decisionComplexity: 25,
        requiredBacktracking: 20,
        misleadingBranches: 25,
        unexpected: 10,
      },
    ],
    ["non-object weights", null],
    ["primitive weights", 1],
  ])("rejects invalid weight shape: %s", (_description, weights) => {
    expect(
      scoreDifficulty(
        {
          distanceMeters: 1,
          decisionComplexityBits: 1,
          requiredBacktrackingMeters: 1,
          misleadingBranches: 1,
          progressionComplexity: 1,
        },
        weights,
      ),
    ).toMatchObject({
      status: "invalid",
      field: "weights",
      reason: "invalid-shape",
    });
  });

  it.each([
    ["negative weight", { minimumCompletionDistance: -1 }],
    ["NaN weight", { minimumCompletionDistance: Number.NaN }],
    [
      "infinite weight",
      { minimumCompletionDistance: Number.POSITIVE_INFINITY },
    ],
  ])("rejects invalid weight values: %s", (_description, weightOverride) => {
    expect(
      scoreDifficulty(
        {
          distanceMeters: 1,
          decisionComplexityBits: 1,
          requiredBacktrackingMeters: 1,
          misleadingBranches: 1,
          progressionComplexity: 1,
        },
        {
          ...DEFAULT_DIFFICULTY_WEIGHTS,
          ...weightOverride,
        },
      ),
    ).toMatchObject({
      status: "invalid",
      field: "weights",
      reason: "invalid-value",
    });
  });

  it("rejects an all-zero weight set", () => {
    expect(
      scoreDifficulty(
        {
          distanceMeters: 1,
          decisionComplexityBits: 1,
          requiredBacktrackingMeters: 1,
          misleadingBranches: 1,
          progressionComplexity: 1,
        },
        {
          minimumCompletionDistance: 0,
          decisionComplexity: 0,
          requiredBacktracking: 0,
          misleadingBranches: 0,
          progressionComplexity: 0,
        },
      ),
    ).toEqual({
      status: "invalid",
      field: "weights",
      reason: "all-zero",
    });
  });

  it("sorts higher scores first and uses ordinal candidate IDs only for exact ties", () => {
    const candidates = [
      { candidateId: "candidate-z", score: 0.5 },
      { candidateId: "candidate-2", score: 0.5 },
      { candidateId: "candidate-10", score: 0.5 },
      { candidateId: "candidate-a", score: 0.5000000000000001 },
    ];

    expect(
      candidates
        .sort(compareDifficultyRankEntries)
        .map(({ candidateId }) => candidateId),
    ).toEqual(["candidate-a", "candidate-10", "candidate-2", "candidate-z"]);
    expect(
      compareDifficultyRankEntries(
        { candidateId: "same", score: 0.5 },
        { candidateId: "same", score: 0.5 },
      ),
    ).toBe(0);
    expect(
      compareDifficultyRankEntries(
        { candidateId: "lower", score: 0.49 },
        { candidateId: "higher", score: 0.5 },
      ),
    ).toBe(1);
    expect(
      compareDifficultyRankEntries(
        { candidateId: "z", score: 0.5 },
        { candidateId: "a", score: 0.5 },
      ),
    ).toBe(1);
  });
});
