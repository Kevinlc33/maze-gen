import './App.css'
import { GenerationProgress } from './components/GenerationProgress'
import { DifficultyScorePanel, SubmittedDifficultySummary } from './components/DifficultyScorePanel'
import { MazeViewport } from './components/MazeViewport'
import { createBrowserCandidateWorker } from './core/generation/browserCandidateWorker'
import { createCandidatePipeline } from './core/generation/candidatePipeline'
import { useConfigurationStore } from './core/config/configurationStore'
import {
  parseProgressionConfigurationJson,
  validateProgressionConfiguration,
} from './core/config/progressionConfiguration'
import { useApplicationStore } from './core/state/applicationStore'
import type { ProgressionConfigurationInput } from './core/domain/types'

type ApplicationPipeline = ReturnType<typeof createCandidatePipeline>

let applicationPipeline: ApplicationPipeline | null = null

function getApplicationPipeline(): ApplicationPipeline {
  if (applicationPipeline) return applicationPipeline
  applicationPipeline = createCandidatePipeline({
    createWorker: createBrowserCandidateWorker,
    maximumWorkers: 2,
    onStart: () => useApplicationStore.getState().startGeneration(),
    onProgress: (progress) => useApplicationStore.getState().reportProgress(progress),
    onPublish: (candidate, configuration) => {
      useConfigurationStore.getState().setRenderedSnapshot(configuration)
      useApplicationStore.getState().completeGeneration(candidate)
    },
    onIncomplete: (message) => useApplicationStore.getState().incompleteGeneration(message),
    onCancel: () => useApplicationStore.getState().cancelGeneration(),
    onFailure: (message) => useApplicationStore.getState().failGeneration(message),
  })
  return applicationPipeline
}

function startGeneration(): void {
  try {
    const snapshot = useConfigurationStore.getState().snapshotPending()
    void getApplicationPipeline().generate(snapshot).catch((error: unknown) => {
      useApplicationStore.getState().failGeneration(
        error instanceof Error ? error.message : 'Candidate generation failed unexpectedly.',
      )
    })
  } catch (error) {
    useApplicationStore.getState().failGeneration(
      error instanceof Error ? error.message : 'Unable to start candidate generation.',
    )
  }
}

function cancelGeneration(): void {
  applicationPipeline?.cancel()
}

function progressionEditorValue(input: ProgressionConfigurationInput): string {
  if (input.status === 'invalid') return input.raw
  if (input.status === 'absent') return ''
  return JSON.stringify(input.configuration, null, 2)
}

function App() {
  const {
    jobStatus,
    renderedDesignId,
    renderedCandidate,
    feedback,
    progress,
    reportFailure,
  } = useApplicationStore()
  const pending = useConfigurationStore((state) => state.pending)
  const setPending = useConfigurationStore((state) => state.setPending)
  const wallPlacementPreference = useConfigurationStore((state) => state.wallPlacementPreference)
  const setWallPlacementPreference = useConfigurationStore((state) => state.setWallPlacementPreference)
  const difficultyWeights = useConfigurationStore((state) => state.difficultyWeights)
  const setDifficultyWeights = useConfigurationStore((state) => state.setDifficultyWeights)
  const progressionInput = useConfigurationStore((state) => state.progressionInput)
  const setProgressionInput = useConfigurationStore((state) => state.setProgressionInput)
  const progressionIssues = progressionInput.status === 'invalid'
    ? [{ field: 'progression', message: progressionInput.message }]
    : progressionInput.status === 'configured'
      ? validateProgressionConfiguration(progressionInput.configuration)
      : []
  const hasRenderedDesign = renderedDesignId !== null
  const candidateOverlays = renderedCandidate?.modificationCandidates.entries.flatMap((entry, index) =>
    entry.impact.status === 'complete' && entry.impact.modified.physicalValidation.status === 'valid'
      ? [{ id: `${index + 1}: ${entry.modification.kind} ${entry.modification.action}`, geometry: entry.impact.candidateOverlay.geometry }]
      : [],
  ) ?? []

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Labyrinth Software</p>
          <h1>Maze Studio</h1>
        </div>
        <div className="toolbar" aria-label="Project controls">
          <button type="button" onClick={startGeneration}>
            Generate
          </button>
          <button type="button" onClick={startGeneration} disabled={!hasRenderedDesign || jobStatus === 'running'}>
            Regenerate
          </button>
          <button type="button" onClick={cancelGeneration} disabled={jobStatus !== 'running'}>
            Cancel
          </button>
          <button type="button" disabled={!hasRenderedDesign} onClick={() => reportFailure('PNG export unavailable until rendering is implemented')}>Export PNG</button>
          <button type="button" disabled={!hasRenderedDesign} onClick={() => reportFailure('SVG export unavailable until rendering is implemented')}>Export SVG</button>
          <button type="button" disabled title="Not yet available">Save Project</button>
          <button type="button" disabled title="Not yet available">Load Project</button>
          <button type="button" disabled title="Not yet available">Copy Share Link</button>
          <button type="button" disabled title="Not yet available">Copy Share Text</button>
        </div>
      </header>

      <aside className="configuration-sidebar" aria-label="Maze configuration">
        <h2>Configuration</h2>
        <fieldset>
          <legend>Design Area</legend>
          <label>
            Width
            <input
              type="number"
              min="1"
              value={Number.isFinite(pending.widthMeters) ? pending.widthMeters : ''}
              onChange={(event) => setPending({ widthMeters: event.currentTarget.valueAsNumber })}
              aria-label="Design width"
            />
          </label>
          <label>
            Depth
            <input
              type="number"
              min="1"
              value={Number.isFinite(pending.depthMeters) ? pending.depthMeters : ''}
              onChange={(event) => setPending({ depthMeters: event.currentTarget.valueAsNumber })}
              aria-label="Design depth"
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Topology</legend>
          <label>
            Mode
            <select
              value={pending.topology}
              onChange={(event) => setPending({
                topology: event.currentTarget.value as typeof pending.topology,
              })}
              aria-label="Topology mode"
            >
              <option value="maze">Maze</option>
              <option value="labyrinth">Labyrinth</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </label>
          <label>
            Minimum topology nodes
            <input
              type="number"
              min="4"
              step="1"
              value={Number.isSafeInteger(pending.targetTopologyNodes)
                ? pending.targetTopologyNodes
                : ''}
              onChange={(event) => setPending({
                targetTopologyNodes: event.currentTarget.valueAsNumber,
              })}
              aria-label="Minimum topology nodes"
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Progression</legend>
          <label>
            Solvability mode
            <select
              aria-label="Solvability mode"
              value={pending.solvabilityMode}
              onChange={(event) => setPending({
                solvabilityMode: event.currentTarget.value as typeof pending.solvabilityMode,
              })}
            >
              <option value="standard-solvable">Standard solvable</option>
              <option value="single-wall-addition">Single-wall addition</option>
              <option value="single-wall-removal">Single-wall removal</option>
            </select>
          </label>
          <label>
            Designated-wall placement
            <select
              aria-label="Designated-wall placement"
              value={wallPlacementPreference}
              onChange={(event) => setWallPlacementPreference(
                event.currentTarget.value as typeof wallPlacementPreference,
              )}
            >
              <option value="automatic">Automatic</option>
              <option value="early">Early</option>
              <option value="middle">Middle</option>
              <option value="late">Late</option>
            </select>
          </label>
          {progressionInput.status === 'absent' ? (
            <button
              type="button"
              onClick={() => setProgressionInput({
                status: 'configured',
                configuration: {
                  schemaVersion: 1,
                  mode: 'unordered',
                  anchors: [],
                  objectives: [],
                  portals: [],
                  exitDependencies: [],
                },
              })}
            >
              Configure progression
            </button>
          ) : (
            <>
              <p>Logical anchors are resolved to physical locations for each candidate.</p>
              <label>
                Progression configuration (JSON)
                <textarea
                  aria-label="Progression configuration JSON"
                  aria-invalid={progressionIssues.length > 0}
                  value={progressionEditorValue(progressionInput)}
                  onChange={(event) => setProgressionInput(
                    parseProgressionConfigurationJson(event.currentTarget.value),
                  )}
                  rows={12}
                  spellCheck={false}
                />
              </label>
              {progressionIssues.length > 0 && (
                <ul role="alert">
                  {progressionIssues.map((issue, index) => (
                    <li key={`${issue.field}-${index}`}>{issue.message}</li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                onClick={() => setProgressionInput({ status: 'absent' })}
              >
                Remove progression configuration
              </button>
            </>
          )}
        </fieldset>
        <fieldset>
          <legend>Geometry</legend>
          <label>
            Mode
            <select
              value={pending.geometry}
              onChange={(event) => setPending({
                geometry: event.currentTarget.value as typeof pending.geometry,
              })}
              aria-label="Geometry mode"
            >
              <option value="orthogonal">Orthogonal</option>
              <option value="circular">Circular</option>
              <option value="mixed">Mixed</option>
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Generation</legend>
          <label>
            Generation strategy
            <select
              value={pending.strategy}
              onChange={(event) => setPending({
                strategy: event.currentTarget.value as typeof pending.strategy,
              })}
            >
              <option value="generate-once">Generate Once</option>
              <option value="optimize-preferences">Optimize for Preferences</option>
            </select>
          </label>
          <label>
            Optimization effort
            <select
              value={pending.effort}
              onChange={(event) => setPending({
                effort: event.currentTarget.value as typeof pending.effort,
              })}
            >
              <option value="fast">Fast</option>
              <option value="balanced">Balanced</option>
              <option value="thorough">Thorough</option>
            </select>
          </label>
        </fieldset>
        <DifficultyScorePanel
          rawMetrics={null}
          weights={difficultyWeights}
          onWeightsChange={setDifficultyWeights}
        />
      </aside>

      <section className="viewport-panel" aria-label="Maze viewport">
        <div className="viewport-empty">
          <p className="job-status" role="status">Status: {feedback}</p>
          {progress && <GenerationProgress progress={progress} />}
          {renderedCandidate ? (
            <>
              <p>Rendered maze: {renderedCandidate.metadata.id}</p>
              <p>
                Verification: {renderedCandidate.metadata.verificationStatus} ({renderedCandidate.metadata.verificationScope})
              </p>
              {renderedCandidate.togglePair && (
                <p>Toggle pair verified: wall present unsolvable; wall removed solvable.</p>
              )}
              {renderedCandidate.difficulty && (
                <SubmittedDifficultySummary
                  result={renderedCandidate.difficulty.score}
                  scope={renderedCandidate.difficulty.scope}
                />
              )}
              {renderedCandidate.completionRoute?.status === 'unavailable' && (
                <p>Completion route unavailable: {renderedCandidate.completionRoute.reason}.</p>
              )}
              {renderedCandidate.modificationCandidates.status !== 'complete' && (
                <p>Candidate analysis {renderedCandidate.modificationCandidates.status}: {renderedCandidate.modificationCandidates.reason}.</p>
              )}
              <MazeViewport
                key={renderedCandidate.metadata.id}
                geometry={renderedCandidate.geometry}
                objectives={renderedCandidate.objectiveLocations}
                designatedWall={renderedCandidate.togglePair?.wall}
                completionRoute={renderedCandidate.completionRoute}
                candidateOverlays={candidateOverlays}
              />
            </>
          ) : (
            <svg viewBox="0 0 800 500" role="img" aria-label="Read-only maze viewport">
              <text x="400" y="250" textAnchor="middle" fill="currentColor">No rendered maze</text>
            </svg>
          )}
        </div>
      </section>
    </main>
  )
}

export default App
