import { beforeEach, describe, expect, it, vi } from "vitest";
import { encloseFixture } from "../geometry/enclosedFixture.test-utils";
import type { DifficultyEvidence } from "../optimization/difficultyMetrics";
import { analyzeDifficultyMetrics } from "../optimization/difficultyMetrics";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import type { MazeGeometry } from "../geometry/models";
import type { IntendedTopology } from "../topology/generator";
import { analyzePhysicalModificationImpact } from "./modificationImpact";

vi.mock("../optimization/difficultyMetrics", () => ({
  analyzeDifficultyMetrics: vi.fn(),
}));

vi.mock("../optimization/validatedDifficultyEvidence", () => ({
  buildValidatedDifficultyEvidence: vi.fn(),
}));

const topology: IntendedTopology = {
  mode: "maze",
  seed: "impact-failure-reference",
  nodes: [0, 1].map((column) => ({
    id: `node-0-${column}`,
    row: 0,
    column,
    kind: "corridor",
    region: "branching",
  })),
  edges: [
    {
      id: "edge-node-0-0-node-0-1",
      from: "node-0-0",
      to: "node-0-1",
      kind: "corridor",
    },
  ],
};

const geometry: MazeGeometry = encloseFixture({
  schemaVersion: "2",
  levelId: "impact-failure-reference",
  boundsWidthMeters: 20,
  boundsDepthMeters: 10,
  walls: [],
  solidRegions: [],
  chambers: [],
  portals: [],
  entrance: {
    id: "entrance",
    kind: "entrance",
    position: { x: 5, y: 5 },
    connectedRegionId: "node-0-0",
  },
  exit: {
    id: "exit",
    kind: "exit",
    position: { x: 15, y: 5 },
    connectedRegionId: "node-0-1",
  },
});

const progression = {
  progressionMode: "unordered" as const,
  objectives: [
    {
      id: "goal",
      required: true,
      dependencies: [],
      regionId: "node-0-0",
      anchorId: "goal-anchor",
    },
  ],
  exitDependencies: ["goal"],
  provenance: {
    schemaVersion: 1 as const,
    anchorMappings: [
      {
        anchorId: "goal-anchor",
        kind: "objective-location" as const,
        regionId: "node-0-0",
        position: { x: 5, y: 5 },
      },
    ],
  },
};

const completeEvidence: DifficultyEvidence = {
  completeness: { status: "complete" },
  progressionMode: "unordered",
  states: [],
  transitions: [],
  objectives: [],
  entranceLocationId: "node-0-0",
  exitLocationId: "node-0-1",
  exitDependencies: [],
  startStateId: "start",
  completionStateIds: ["done"],
};

function request() {
  return {
    geometry: structuredClone(geometry),
    topology,
    progression,
    minimumPassageWidthMeters: 1,
    modification: {
      kind: "door" as const,
      action: "add" as const,
      portalId: "candidate-door",
      connectionId: "edge-node-0-0-node-0-1-passage-1",
      type: "subgoal-dependent" as const,
      dependencies: ["goal"],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("modification impact failure evidence", () => {
  it("reports invalid difficulty evidence without producing metric snapshots", () => {
    vi.mocked(buildValidatedDifficultyEvidence).mockReturnValue({
      status: "invalid",
      reason: "invalid-corridor-groups",
    });

    const result = analyzePhysicalModificationImpact(request());

    expect(result).toMatchObject({
      status: "complete",
      baseline: {
        metrics: {
          status: "unavailable",
          reason: "difficulty-evidence-invalid",
        },
      },
    });
    expect(analyzeDifficultyMetrics).not.toHaveBeenCalled();
  });

  it.each([
    {
      status: "unreachable" as const,
      reason: "difficulty-analysis-unreachable",
    },
    {
      status: "invalid" as const,
      invalidReason: "invalid-graph" as const,
      reason: "difficulty-analysis-invalid",
    },
  ])(
    "reports a $status metric analysis without a fallback snapshot",
    ({ status, invalidReason, reason }) => {
      vi.mocked(buildValidatedDifficultyEvidence).mockReturnValue({
        status: "complete",
        evidence: completeEvidence,
      });
      vi.mocked(analyzeDifficultyMetrics).mockReturnValue(
        status === "unreachable"
          ? { status }
          : { status, reason: invalidReason! },
      );

      const result = analyzePhysicalModificationImpact(request());

      expect(result).toMatchObject({
        status: "complete",
        baseline: { metrics: { status: "unavailable", reason } },
      });
    },
  );
});
