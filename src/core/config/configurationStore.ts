import { create } from "zustand";
import type {
  ChamberConfig,
  DifficultyWeights,
  MazeConfig,
  ProgressionConfigurationInput,
  WallPlacementPreference,
} from "../domain/types";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "./defaults";
import { cloneProgressionConfigurationInput } from "./progressionConfiguration";

export interface ConfigurationSnapshot {
  readonly config: Readonly<MazeConfig>;
  readonly chambers: readonly Readonly<ChamberConfig>[];
  readonly difficultyWeights: Readonly<DifficultyWeights>;
  readonly wallPlacementPreference: WallPlacementPreference;
  readonly progressionInput: ProgressionConfigurationInput;
  readonly editRevision: number;
}

interface ConfigurationState {
  pending: MazeConfig;
  rendered: MazeConfig | null;
  renderedSnapshot: ConfigurationSnapshot | null;
  editRevision: number;
  chambers: ChamberConfig[];
  nextChamberId: number;
  difficultyWeights: DifficultyWeights;
  wallPlacementPreference: WallPlacementPreference;
  progressionInput: ProgressionConfigurationInput;
  setPending: (patch: Partial<MazeConfig>) => void;
  setChamber: (id: string, patch: Partial<ChamberConfig>) => void;
  addChamber: () => void;
  removeChamber: (id: string) => void;
  setDifficultyWeights: (weights: DifficultyWeights) => void;
  setWallPlacementPreference: (preference: WallPlacementPreference) => void;
  setProgressionInput: (input: ProgressionConfigurationInput) => void;
  snapshotPending: (resolvedSeed?: string) => ConfigurationSnapshot;
  setRenderedSnapshot: (snapshot: ConfigurationSnapshot) => void;
}

export const useConfigurationStore = create<ConfigurationState>((set, get) => ({
  pending: { ...DEFAULT_MAZE_CONFIG },
  rendered: null,
  renderedSnapshot: null,
  editRevision: 0,
  chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
  nextChamberId: DEFAULT_CHAMBERS.length + 1,
  difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
  wallPlacementPreference: "automatic",
  progressionInput: { status: "absent" },
  setPending: (patch) =>
    set((state) => ({
      pending: { ...state.pending, ...patch },
      editRevision: state.editRevision + 1,
    })),
  setChamber: (id, patch) =>
    set((state) => {
      if (!state.chambers.some((chamber) => chamber.id === id)) {
        throw new Error(`Unknown chamber configuration: ${id}`);
      }
      return {
        chambers: state.chambers.map((chamber) =>
          chamber.id === id ? { ...chamber, ...patch } : chamber,
        ),
        editRevision: state.editRevision + 1,
      };
    }),
  addChamber: () =>
    set((state) => {
      if (state.chambers.length >= 3) {
        throw new RangeError(
          "A design may contain no more than three chambers.",
        );
      }
      let suffix = state.nextChamberId;
      while (
        state.chambers.some((chamber) => chamber.id === `chamber-${suffix}`)
      )
        suffix += 1;
      return {
        chambers: [
          ...state.chambers,
          {
            id: `chamber-${suffix}`,
            enabled: true,
            areaMetersSquared: 16,
          },
        ],
        nextChamberId: suffix + 1,
        editRevision: state.editRevision + 1,
      };
    }),
  removeChamber: (id) =>
    set((state) => {
      if (!state.chambers.some((chamber) => chamber.id === id)) {
        throw new Error(`Unknown chamber configuration: ${id}`);
      }
      return {
        chambers: state.chambers.filter((chamber) => chamber.id !== id),
        editRevision: state.editRevision + 1,
      };
    }),
  setDifficultyWeights: (weights) =>
    set((state) => ({
      difficultyWeights: { ...weights },
      editRevision: state.editRevision + 1,
    })),
  setWallPlacementPreference: (preference) =>
    set((state) => ({
      wallPlacementPreference: preference,
      editRevision: state.editRevision + 1,
    })),
  setProgressionInput: (input) =>
    set((state) => ({
      progressionInput: cloneProgressionConfigurationInput(input),
      editRevision: state.editRevision + 1,
    })),
  snapshotPending: (resolvedSeed) => {
    const state = get();
    return Object.freeze({
      config: Object.freeze({
        ...state.pending,
        ...(resolvedSeed === undefined ? {} : { seed: resolvedSeed }),
        entrancePlacement: Object.freeze({
          ...state.pending.entrancePlacement,
        }),
        exitPlacement: Object.freeze({ ...state.pending.exitPlacement }),
      }),
      chambers: Object.freeze(
        state.chambers.map((chamber) => Object.freeze({ ...chamber })),
      ),
      difficultyWeights: Object.freeze({ ...state.difficultyWeights }),
      wallPlacementPreference: state.wallPlacementPreference,
      progressionInput: cloneProgressionConfigurationInput(
        state.progressionInput,
      ),
      editRevision: state.editRevision,
    });
  },
  setRenderedSnapshot: (snapshot) =>
    set({
      rendered: { ...snapshot.config },
      renderedSnapshot: snapshot,
    }),
}));
