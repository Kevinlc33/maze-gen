import { create } from 'zustand'
import type {
  ChamberConfig,
  MazeConfig,
  ProgressionConfigurationInput,
  WallPlacementPreference,
} from '../domain/types'
import { DEFAULT_CHAMBERS, DEFAULT_MAZE_CONFIG } from './defaults'
import { cloneProgressionConfigurationInput } from './progressionConfiguration'

export interface ConfigurationSnapshot {
  readonly config: Readonly<MazeConfig>
  readonly chambers: readonly Readonly<ChamberConfig>[]
  readonly wallPlacementPreference: WallPlacementPreference
  readonly progressionInput: ProgressionConfigurationInput
  readonly editRevision: number
}

interface ConfigurationState {
  pending: MazeConfig
  rendered: MazeConfig | null
  renderedSnapshot: ConfigurationSnapshot | null
  editRevision: number
  chambers: ChamberConfig[]
  wallPlacementPreference: WallPlacementPreference
  progressionInput: ProgressionConfigurationInput
  setPending: (patch: Partial<MazeConfig>) => void
  setWallPlacementPreference: (preference: WallPlacementPreference) => void
  setProgressionInput: (input: ProgressionConfigurationInput) => void
  snapshotPending: () => ConfigurationSnapshot
  setRenderedSnapshot: (snapshot: ConfigurationSnapshot) => void
}

export const useConfigurationStore = create<ConfigurationState>((set, get) => ({
  pending: { ...DEFAULT_MAZE_CONFIG },
  rendered: null,
  renderedSnapshot: null,
  editRevision: 0,
  chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
  wallPlacementPreference: 'automatic',
  progressionInput: { status: 'absent' },
  setPending: (patch) => set((state) => ({
    pending: { ...state.pending, ...patch },
    editRevision: state.editRevision + 1,
  })),
  setWallPlacementPreference: (preference) => set((state) => ({
    wallPlacementPreference: preference,
    editRevision: state.editRevision + 1,
  })),
  setProgressionInput: (input) => set((state) => ({
    progressionInput: cloneProgressionConfigurationInput(input),
    editRevision: state.editRevision + 1,
  })),
  snapshotPending: () => {
    const state = get()
    return Object.freeze({
      config: Object.freeze({ ...state.pending }),
      chambers: Object.freeze(state.chambers.map((chamber) => Object.freeze({ ...chamber }))),
      wallPlacementPreference: state.wallPlacementPreference,
      progressionInput: cloneProgressionConfigurationInput(state.progressionInput),
      editRevision: state.editRevision,
    })
  },
  setRenderedSnapshot: (snapshot) => set({
    rendered: { ...snapshot.config },
    renderedSnapshot: snapshot,
  }),
}))
