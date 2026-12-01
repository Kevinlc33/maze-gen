import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "./defaults";
import { useConfigurationStore } from "./configurationStore";

beforeEach(() => {
  useConfigurationStore.setState({
    pending: { ...DEFAULT_MAZE_CONFIG },
    rendered: null,
    renderedSnapshot: null,
    editRevision: 0,
    chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "absent" },
  });
});

describe("configuration snapshots", () => {
  it("freezes submitted difficulty weights independently of later edits", () => {
    const store = useConfigurationStore.getState();
    store.setDifficultyWeights({
      minimumCompletionDistance: 100,
      decisionComplexity: 0,
      requiredBacktracking: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    });
    const snapshot = useConfigurationStore.getState().snapshotPending();
    useConfigurationStore.getState().setDifficultyWeights({
      minimumCompletionDistance: 0,
      decisionComplexity: 100,
      requiredBacktracking: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    });
    expect(snapshot.difficultyWeights.minimumCompletionDistance).toBe(100);
    expect(Object.isFrozen(snapshot.difficultyWeights)).toBe(true);
  });

  it("deeply freezes and isolates the submitted progression configuration", () => {
    const configuration = {
      schemaVersion: 1 as const,
      mode: "unordered" as const,
      anchors: [
        { id: "objective", kind: "objective-location" as const },
        { id: "portal-location", kind: "portal-location" as const },
      ],
      objectives: [
        {
          id: "key",
          anchorId: "objective",
          required: true,
          dependencies: [],
        },
      ],
      portals: [
        {
          id: "door",
          anchorId: "portal-location",
          type: "ordinary" as const,
          dependencies: [],
        },
      ],
      exitDependencies: ["key"],
    };

    useConfigurationStore.getState().setProgressionInput({
      status: "configured",
      configuration,
    });
    const snapshot = useConfigurationStore.getState().snapshotPending();

    expect(snapshot.progressionInput).not.toBe(
      useConfigurationStore.getState().progressionInput,
    );
    expect(Object.isFrozen(snapshot.progressionInput)).toBe(true);
    if (snapshot.progressionInput.status !== "configured") {
      throw new Error(
        "Expected configured progression in the immutable snapshot.",
      );
    }
    expect(Object.isFrozen(snapshot.progressionInput.configuration)).toBe(true);
    expect(
      Object.isFrozen(snapshot.progressionInput.configuration.anchors),
    ).toBe(true);
    expect(
      Object.isFrozen(snapshot.progressionInput.configuration.anchors[0]),
    ).toBe(true);
    expect(
      Object.isFrozen(
        snapshot.progressionInput.configuration.objectives[0].dependencies,
      ),
    ).toBe(true);

    useConfigurationStore.getState().setProgressionInput({ status: "absent" });
    expect(snapshot.progressionInput.status).toBe("configured");
    expect(snapshot.progressionInput.configuration.exitDependencies).toEqual([
      "key",
    ]);
  });

  it("preserves invalid progression drafts in snapshots instead of treating them as absent", () => {
    useConfigurationStore.getState().setProgressionInput({
      status: "invalid",
      raw: "{",
      message: "Progression must be valid JSON.",
    });

    const snapshot = useConfigurationStore.getState().snapshotPending();

    expect(snapshot.progressionInput).toEqual({
      status: "invalid",
      raw: "{",
      message: "Progression must be valid JSON.",
    });
    expect(Object.isFrozen(snapshot.progressionInput)).toBe(true);
  });

  it("preserves an explicitly empty ordered sequence in the frozen job snapshot", () => {
    useConfigurationStore.getState().setProgressionInput({
      status: "configured",
      configuration: {
        schemaVersion: 1,
        mode: "ordered",
        anchors: [],
        objectives: [],
        portals: [],
        exitDependencies: [],
        orderedRequiredObjectiveIds: [],
      },
    });

    const snapshot = useConfigurationStore.getState().snapshotPending();

    expect(snapshot.progressionInput).toMatchObject({
      status: "configured",
      configuration: { orderedRequiredObjectiveIds: [] },
    });
  });
});
