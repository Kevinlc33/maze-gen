import { useEffect, useId, useState } from "react";
import type { MazeGeometry, Wall } from "../core/geometry/models";
import {
  buildSvgScene,
  derivePortalOrientation,
} from "../core/geometry/svgScene";
import { buildGridCoordinateLayout } from "../core/presentation/gridCoordinates";
import type { CompletionRouteResult } from "../core/verification/verifiedCompletionRoute";
import { completionRouteUnavailableMessage } from "../core/verification/verifiedCompletionRoute";
import type { UnitSystem } from "../core/domain/types";
import {
  METERS_PER_UNIT,
  metersToLength,
  unitLabel,
} from "../core/geometry/units";
import type { ExportSceneOptions } from "../core/persistence/svgExport";

interface MazeViewportProps {
  geometry: MazeGeometry;
  objectives?: readonly {
    id: string;
    required: boolean;
    orderedLabel?: string;
    dependencies?: readonly string[];
    position: { x: number; y: number };
  }[];
  designatedWall?: Wall | null;
  completionRoute?: CompletionRouteResult | null;
  candidateOverlays?: readonly { id: string; geometry: MazeGeometry }[];
  displayUnit?: UnitSystem;
  constructionIncrementMeters?: number | null;
  onPresentationChange?: (options: ExportSceneOptions) => void;
}

function displayNumber(value: number): string {
  return String(Number(value.toPrecision(7)));
}

export function MazeViewport({
  geometry,
  objectives = [],
  designatedWall = null,
  completionRoute = null,
  candidateOverlays = [],
  displayUnit = "m",
  constructionIncrementMeters = null,
  onPresentationChange,
}: MazeViewportProps) {
  const scene = buildSvgScene(geometry);
  const patternId = useId();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [grid, setGrid] = useState(false);
  const [scale, setScale] = useState(false);
  const [dimensions, setDimensions] = useState(false);
  const [entranceExit, setEntranceExit] = useState(true);
  const [chambers, setChambers] = useState(true);
  const [objectiveMarkers, setObjectiveMarkers] = useState(true);
  const [legend, setLegend] = useState(true);
  const [secretDoors, setSecretDoors] = useState(false);
  const [restrictedDoors, setRestrictedDoors] = useState(false);
  const [showDesignatedWall, setShowDesignatedWall] = useState(false);
  const [showRoute, setShowRoute] = useState(false);
  const [showCandidates, setShowCandidates] = useState(false);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const width = scene.widthMeters / zoom;
  const depth = scene.depthMeters / zoom;
  const x = (scene.widthMeters - width) / 2 + pan.x;
  const y = (scene.depthMeters - depth) / 2 + pan.y;
  const markerSize = Math.min(scene.widthMeters, scene.depthMeters) / 80;
  const scaleLengthMeters = 10 ** Math.floor(Math.log10(width / 4));
  const gridSpacing =
    constructionIncrementMeters !== null &&
    Number.isFinite(constructionIncrementMeters) &&
    constructionIncrementMeters > 0
      ? constructionIncrementMeters
      : METERS_PER_UNIT[displayUnit];
  const majorGridSpacing = gridSpacing * 5;
  const viewWidthInScreenPixels = 800;
  const pixelsPerMeter = viewWidthInScreenPixels / width;
  const coordinateLayout = buildGridCoordinateLayout(
    scene.widthMeters,
    scene.depthMeters,
    gridSpacing,
    displayUnit,
    pixelsPerMeter,
  );
  const coordinateStart = `0 ${unitLabel(displayUnit)}`;
  const coordinateDescriptionId = `${patternId}-coordinate-description`;
  const xBoundLabel = coordinateLayout.xTicks.at(-1)?.label ?? coordinateStart;
  const yBoundLabel = coordinateLayout.yTicks.at(-1)?.label ?? coordinateStart;
  const minorPixels = gridSpacing * pixelsPerMeter;
  const minorVisible = minorPixels >= 8;
  const majorPixels = majorGridSpacing * pixelsPerMeter;
  const majorVisible = majorPixels >= 8;
  const gridPaddingX = grid ? coordinateLayout.paddingXMeters : 0;
  const gridPaddingY = grid ? coordinateLayout.paddingYMeters : 0;
  const minorGridYOffset =
    ((scene.depthMeters % gridSpacing) + gridSpacing) % gridSpacing;
  const majorGridYOffset =
    ((scene.depthMeters % majorGridSpacing) + majorGridSpacing) %
    majorGridSpacing;
  const designatedScene = designatedWall
    ? buildSvgScene({ ...geometry, walls: [designatedWall] }).walls[0]
    : null;
  const candidateGeometry = candidateOverlays[candidateIndex]?.geometry;
  const candidateScene = candidateGeometry
    ? buildSvgScene(candidateGeometry)
    : null;
  const addedWalls =
    candidateScene?.walls.filter(
      (wall) => !scene.walls.some(({ id }) => id === wall.id),
    ) ?? [];
  const removedWalls = candidateScene
    ? scene.walls.filter(
        (wall) => !candidateScene.walls.some(({ id }) => id === wall.id),
      )
    : [];
  const addedSolids =
    candidateScene?.solidRegions.filter(
      (region) =>
        !scene.solidRegions.some(
          (original) =>
            original.id === region.id &&
            JSON.stringify(original) === JSON.stringify(region),
        ),
    ) ?? [];
  const removedSolids = candidateScene
    ? scene.solidRegions.filter(
        (region) =>
          !candidateScene.solidRegions.some(
            (candidate) =>
              candidate.id === region.id &&
              JSON.stringify(candidate) === JSON.stringify(region),
          ),
      )
    : [];
  const changedPortals =
    candidateScene?.portals.filter((portal) => {
      const original = geometry.portals.find(({ id }) => id === portal.id);
      const modified = candidateGeometry?.portals.find(
        ({ id }) => id === portal.id,
      );
      return JSON.stringify(original) !== JSON.stringify(modified);
    }) ?? [];
  useEffect(() => {
    onPresentationChange?.({
      grid,
      dimensions,
      scale,
      chambers,
      entranceExit,
      objectives: objectiveMarkers ? objectives : [],
      legend,
      highlightedDoorTypes: [
        ...(secretDoors ? (["secret"] as const) : []),
        ...(restrictedDoors
          ? (["permanently-inaccessible", "subgoal-dependent"] as const)
          : []),
      ],
      designatedWall: showDesignatedWall ? designatedWall : null,
      completionRoute: showRoute
        ? completionRoute?.status === "complete"
          ? completionRoute.steps.flatMap((step) =>
              step.kind === "objective-action"
                ? [step.position]
                : [...step.waypoints],
            )
          : []
        : [],
      candidateGeometry: showCandidates ? (candidateGeometry ?? null) : null,
      constructionIncrementMeters,
      displayUnit,
    });
  }, [
    grid,
    dimensions,
    scale,
    chambers,
    entranceExit,
    secretDoors,
    restrictedDoors,
    objectiveMarkers,
    legend,
    objectives,
    designatedWall,
    showDesignatedWall,
    completionRoute,
    showRoute,
    candidateGeometry,
    showCandidates,
    constructionIncrementMeters,
    displayUnit,
    onPresentationChange,
  ]);

  const fit = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <>
      <div className="viewport-toolbar" aria-label="Viewport controls">
        <button type="button" onClick={fit}>
          Fit
        </button>
        <button
          type="button"
          onClick={() => setZoom((value) => Math.min(16, value * 1.25))}
        >
          Zoom in
        </button>
        <button
          type="button"
          onClick={() => setZoom((value) => Math.max(1, value / 1.25))}
        >
          Zoom out
        </button>
        <button
          type="button"
          onClick={() =>
            setPan((value) => ({ ...value, x: value.x - width / 10 }))
          }
        >
          Pan left
        </button>
        <button
          type="button"
          onClick={() =>
            setPan((value) => ({ ...value, x: value.x + width / 10 }))
          }
        >
          Pan right
        </button>
        <button
          type="button"
          onClick={() =>
            setPan((value) => ({ ...value, y: value.y - depth / 10 }))
          }
        >
          Pan up
        </button>
        <button
          type="button"
          onClick={() =>
            setPan((value) => ({ ...value, y: value.y + depth / 10 }))
          }
        >
          Pan down
        </button>
        <label>
          <input
            type="checkbox"
            checked={grid}
            onChange={(event) => setGrid(event.currentTarget.checked)}
          />{" "}
          Grid
        </label>
        <label>
          <input
            type="checkbox"
            checked={scale}
            onChange={(event) => setScale(event.currentTarget.checked)}
          />{" "}
          Scale
        </label>
        <label>
          <input
            type="checkbox"
            checked={dimensions}
            onChange={(event) => setDimensions(event.currentTarget.checked)}
          />{" "}
          Dimensions
        </label>
        <label>
          <input
            type="checkbox"
            checked={entranceExit}
            onChange={(event) => setEntranceExit(event.currentTarget.checked)}
          />{" "}
          Entrance and exit
        </label>
        <label>
          <input
            type="checkbox"
            checked={chambers}
            onChange={(event) => setChambers(event.currentTarget.checked)}
          />{" "}
          Chambers
        </label>
        <label>
          <input
            type="checkbox"
            checked={objectiveMarkers}
            onChange={(event) =>
              setObjectiveMarkers(event.currentTarget.checked)
            }
          />{" "}
          Objectives
        </label>
        <label>
          <input
            type="checkbox"
            checked={legend}
            onChange={(event) => setLegend(event.currentTarget.checked)}
          />{" "}
          Semantic marker legend
        </label>
        <label>
          <input
            type="checkbox"
            checked={secretDoors}
            onChange={(event) => setSecretDoors(event.currentTarget.checked)}
          />{" "}
          Secret doors
        </label>
        <label>
          <input
            type="checkbox"
            checked={restrictedDoors}
            onChange={(event) =>
              setRestrictedDoors(event.currentTarget.checked)
            }
          />{" "}
          Restricted doors
        </label>
        <label>
          <input
            type="checkbox"
            checked={showDesignatedWall}
            disabled={!designatedWall}
            onChange={(event) =>
              setShowDesignatedWall(event.currentTarget.checked)
            }
          />{" "}
          Designated wall
        </label>
        <label>
          <input
            type="checkbox"
            checked={showRoute}
            disabled={completionRoute?.status !== "complete"}
            aria-describedby={
              completionRoute?.status === "unavailable"
                ? "completion-route-status"
                : undefined
            }
            onChange={(event) => setShowRoute(event.currentTarget.checked)}
          />{" "}
          Completion route
        </label>
        {completionRoute?.status === "unavailable" && (
          <span className="visually-hidden" id="completion-route-status">
            Completion route unavailable:{" "}
            {completionRouteUnavailableMessage(completionRoute.reason)} (
            {completionRoute.reason})
          </span>
        )}
        <label>
          <input
            type="checkbox"
            checked={showCandidates}
            disabled={candidateOverlays.length === 0}
            onChange={(event) => setShowCandidates(event.currentTarget.checked)}
          />{" "}
          Difficulty candidates
        </label>
        {candidateOverlays.length > 0 && (
          <label>
            Candidate overlay
            <select
              aria-label="Candidate overlay"
              value={candidateIndex}
              onChange={(event) =>
                setCandidateIndex(Number(event.currentTarget.value))
              }
            >
              {candidateOverlays.map((candidate, index) => (
                <option key={candidate.id} value={index}>
                  {candidate.id}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {legend && (
        <section aria-label="Semantic marker legend">
          <details>
            <summary>Semantic marker legend and details</summary>
            <ul>
              <li>Ordinary portal: circle</li>
              <li>Secret portal: diamond</li>
              <li>Permanently inaccessible portal: square</li>
              <li>Subgoal-dependent portal: triangle</li>
              <li>Required objective: square</li>
              <li>Optional objective: diamond</li>
            </ul>
            {geometry.portals.map((portal) => (
              <p key={portal.id}>
                {portal.type} portal {portal.id}: opening{" "}
                {derivePortalOrientation(geometry, portal)}
                {portal.dependencies.length
                  ? `; prerequisites: ${portal.dependencies.join(", ")}`
                  : "; no prerequisites"}
              </p>
            ))}
            {objectives.map((objective) => (
              <p key={objective.id}>
                {objective.required ? "Required" : "Optional"} objective{" "}
                {objective.id}
                {objective.orderedLabel ? `: ${objective.orderedLabel}` : ""}
                {objective.dependencies?.length
                  ? `; prerequisites: ${objective.dependencies.join(", ")}`
                  : ""}
              </p>
            ))}
          </details>
        </section>
      )}
      <svg
        role="img"
        aria-label="Read-only maze viewport"
        aria-describedby={grid ? coordinateDescriptionId : undefined}
        viewBox={`${x - gridPaddingX} ${y - gridPaddingY} ${width + gridPaddingX * 2} ${depth + gridPaddingY * 2}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {chambers &&
          scene.chambers.map((chamber) => (
            <polygon
              key={chamber.id}
              points={chamber.points
                .map(({ x: px, y: py }) => `${px},${py}`)
                .join(" ")}
              fill="#e2ecff"
              stroke="none"
            />
          ))}
        {grid && (
          <>
            <defs>
              <pattern
                id={`${patternId}-minor`}
                data-testid="grid-minor-pattern"
                width={gridSpacing}
                height={gridSpacing}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(0 ${minorGridYOffset})`}
              >
                <path
                  data-testid="grid-minor"
                  d={`M ${gridSpacing} 0 H 0 V ${gridSpacing}`}
                  fill="none"
                  stroke="#475569"
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
              </pattern>
              <pattern
                id={`${patternId}-major`}
                data-testid="grid-major-pattern"
                width={majorGridSpacing}
                height={majorGridSpacing}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(0 ${majorGridYOffset})`}
              >
                <path
                  data-testid="grid-major"
                  d={`M ${majorGridSpacing} 0 H 0 V ${majorGridSpacing}`}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </pattern>
            </defs>
            <rect
              role="img"
              aria-label="Grid overlay"
              x="0"
              y="0"
              width={scene.widthMeters}
              height={scene.depthMeters}
              fill={minorVisible ? `url(#${patternId}-minor)` : "none"}
              opacity={minorVisible ? 0.9 : 0}
            />
            <rect
              role="img"
              aria-label="Major grid overlay"
              x="0"
              y="0"
              width={scene.widthMeters}
              height={scene.depthMeters}
              fill={majorVisible ? `url(#${patternId}-major)` : "none"}
              opacity={majorVisible ? 1 : 0}
            />
          </>
        )}
        {scene.solidRegions.map((region) => (
          <rect
            key={region.id}
            data-testid={`solid-region-${region.id}`}
            x={region.bounds.minX}
            y={region.bounds.minY}
            width={region.bounds.maxX - region.bounds.minX}
            height={region.bounds.maxY - region.bounds.minY}
            fill="#7b818c"
          >
            <title>Non-traversable solid region: {region.id}</title>
          </rect>
        ))}
        {scene.walls.map((wall) => (
          <line
            key={wall.id}
            data-testid={`wall-${wall.id}`}
            x1={wall.x1}
            y1={wall.y1}
            x2={wall.x2}
            y2={wall.y2}
            stroke="#171a21"
            strokeWidth={wall.width}
            strokeLinecap="square"
          />
        ))}
        {scene.portals.map((portal) => {
          const r =
            markerSize *
            ((portal.type === "secret" && secretDoors) ||
            ((portal.type === "permanently-inaccessible" ||
              portal.type === "subgoal-dependent") &&
              restrictedDoors)
              ? 2
              : 1);
          const orientation = derivePortalOrientation(geometry, portal);
          const details = `${portal.type} portal ${portal.id}${portal.dependencies.length ? `; prerequisites: ${portal.dependencies.join(", ")}` : "; no prerequisites"}; opening ${orientation}`;
          const opening =
            orientation === "horizontal" ? (
              <line
                x1={portal.position.x - r * 1.5}
                y1={portal.position.y}
                x2={portal.position.x + r * 1.5}
                y2={portal.position.y}
                stroke="#171a21"
                strokeWidth={r * 0.35}
                vectorEffect="non-scaling-stroke"
              />
            ) : (
              <line
                x1={portal.position.x}
                y1={portal.position.y - r * 1.5}
                x2={portal.position.x}
                y2={portal.position.y + r * 1.5}
                stroke="#171a21"
                strokeWidth={r * 0.35}
                vectorEffect="non-scaling-stroke"
              />
            );
          return (
            <g key={portal.id} role="img" aria-label={details}>
              {opening}
              {portal.type === "secret" ? (
                <polygon
                  points={`${portal.position.x},${portal.position.y - r} ${portal.position.x + r},${portal.position.y} ${portal.position.x},${portal.position.y + r} ${portal.position.x - r},${portal.position.y}`}
                  fill="#7b3fa0"
                  stroke="#171a21"
                  strokeWidth={r * 0.2}
                />
              ) : portal.type === "permanently-inaccessible" ? (
                <rect
                  x={portal.position.x - r}
                  y={portal.position.y - r}
                  width={r * 2}
                  height={r * 2}
                  fill="#8b1e1e"
                  stroke="#171a21"
                  strokeWidth={r * 0.2}
                />
              ) : portal.type === "subgoal-dependent" ? (
                <polygon
                  points={`${portal.position.x},${portal.position.y - r} ${portal.position.x + r},${portal.position.y + r} ${portal.position.x - r},${portal.position.y + r}`}
                  fill="#005ea8"
                  stroke="#171a21"
                  strokeWidth={r * 0.2}
                />
              ) : (
                <circle
                  cx={portal.position.x}
                  cy={portal.position.y}
                  r={r}
                  fill="#137333"
                  stroke="#171a21"
                  strokeWidth={r * 0.2}
                />
              )}
              <title>{details}</title>
            </g>
          );
        })}
        {entranceExit && (
          <>
            <circle
              cx={scene.entrance.position.x}
              cy={scene.entrance.position.y}
              r={markerSize}
              fill="#137333"
            >
              <title>Entrance</title>
            </circle>
            <circle
              cx={scene.exit.position.x}
              cy={scene.exit.position.y}
              r={markerSize}
              fill="#a4262c"
            >
              <title>Exit</title>
            </circle>
          </>
        )}
        {objectiveMarkers &&
          objectives.map((objective) => {
            const r = markerSize * 1.5;
            const label = `${objective.required ? "Required" : "Optional"} objective ${objective.id}${objective.orderedLabel ? `; ${objective.orderedLabel}` : ""}${objective.dependencies?.length ? `; prerequisites: ${objective.dependencies.join(", ")}` : ""}`;
            return (
              <g key={objective.id} role="img" aria-label={label}>
                {objective.required ? (
                  <rect
                    x={objective.position.x - r}
                    y={objective.position.y - r}
                    width={r * 2}
                    height={r * 2}
                    fill="#005ea8"
                    stroke="#171a21"
                    strokeWidth={r * 0.12}
                  />
                ) : (
                  <polygon
                    points={`${objective.position.x},${objective.position.y - r} ${objective.position.x + r},${objective.position.y} ${objective.position.x},${objective.position.y + r} ${objective.position.x - r},${objective.position.y}`}
                    fill="#654300"
                    stroke="#171a21"
                    strokeWidth={r * 0.12}
                  />
                )}
                <title>{label}</title>
              </g>
            );
          })}
        {showDesignatedWall && designatedScene && (
          <g role="group" aria-label="Designated wall overlay">
            <line
              x1={designatedScene.x1}
              y1={designatedScene.y1}
              x2={designatedScene.x2}
              y2={designatedScene.y2}
              stroke="#b10e1e"
              strokeWidth={designatedScene.width}
              strokeLinecap="square"
            />
          </g>
        )}
        {showRoute && completionRoute?.status === "complete" && (
          <g role="group" aria-label="Verified completion route">
            {completionRoute.steps.map((step, index) =>
              step.kind === "objective-action" ? (
                <circle
                  key={index}
                  cx={step.position.x}
                  cy={step.position.y}
                  r={markerSize}
                  fill="#005ea8"
                >
                  <title>Complete objective: {step.objectiveId}</title>
                </circle>
              ) : (
                <polyline
                  key={index}
                  points={step.waypoints
                    .map(({ x: px, y: py }) => `${px},${py}`)
                    .join(" ")}
                  fill="none"
                  stroke="#005ea8"
                  strokeWidth={markerSize / 3}
                />
              ),
            )}
          </g>
        )}
        {showCandidates && candidateScene && (
          <g role="group" aria-label="Difficulty candidate overlay">
            {addedWalls.map((wall) => (
              <line
                key={wall.id}
                x1={wall.x1}
                y1={wall.y1}
                x2={wall.x2}
                y2={wall.y2}
                stroke="#b10e1e"
                strokeWidth={wall.width}
                strokeLinecap="square"
              >
                <title>Added wall: {wall.id}</title>
              </line>
            ))}
            {removedWalls.map((wall) => (
              <line
                key={wall.id}
                x1={wall.x1}
                y1={wall.y1}
                x2={wall.x2}
                y2={wall.y2}
                stroke="#b10e1e"
                strokeWidth={wall.width}
                strokeLinecap="square"
                strokeDasharray={`${wall.width * 2} ${wall.width}`}
              >
                <title>Removed wall: {wall.id}</title>
              </line>
            ))}
            {addedSolids.map((region) => (
              <rect
                key={region.id}
                x={region.bounds.minX}
                y={region.bounds.minY}
                width={region.bounds.maxX - region.bounds.minX}
                height={region.bounds.maxY - region.bounds.minY}
                fill="#b10e1e"
              >
                <title>Added solid region: {region.id}</title>
              </rect>
            ))}
            {removedSolids.map((region) => (
              <rect
                key={region.id}
                x={region.bounds.minX}
                y={region.bounds.minY}
                width={region.bounds.maxX - region.bounds.minX}
                height={region.bounds.maxY - region.bounds.minY}
                fill="#b10e1e"
                fillOpacity="0.35"
                stroke="#b10e1e"
                strokeDasharray="1 0.5"
              >
                <title>Removed solid region: {region.id}</title>
              </rect>
            ))}
            {changedPortals.map((portal) => (
              <circle
                key={portal.id}
                cx={portal.position.x}
                cy={portal.position.y}
                r={markerSize * 2}
                fill="#b10e1e"
              >
                <title>
                  Candidate {portal.type} door: {portal.id}
                </title>
              </circle>
            ))}
          </g>
        )}
        {grid && (
          <g
            data-testid="grid-coordinate-annotations"
            aria-label={`Grid coordinates in ${unitLabel(displayUnit)}; origin at bottom-left`}
            fill="#171a21"
            fontSize={coordinateLayout.fontSizeMeters}
          >
            {coordinateLayout.xTicks.map((tick) => {
              const isOrigin = tick.positionMeters === 0;
              const isBound =
                Math.abs(tick.positionMeters - scene.widthMeters) <= 1e-12;
              const textAnchor = isOrigin
                ? "end"
                : isBound
                  ? "start"
                  : "middle";
              return (
                <g key={`x-${tick.positionMeters}`} data-coordinate-axis="x">
                  <text
                    x={tick.positionMeters}
                    y={-coordinateLayout.paddingYMeters * 0.5}
                    textAnchor={textAnchor}
                    dominantBaseline="middle"
                    data-coordinate-side="top"
                  >
                    {tick.label}
                  </text>
                  <text
                    x={tick.positionMeters}
                    y={
                      scene.depthMeters + coordinateLayout.paddingYMeters * 0.5
                    }
                    textAnchor={textAnchor}
                    dominantBaseline="middle"
                    data-coordinate-side="bottom"
                  >
                    {tick.label}
                  </text>
                </g>
              );
            })}
            {coordinateLayout.yTicks.map((tick) => {
              const svgY = scene.depthMeters - tick.positionMeters;
              const dominantBaseline =
                tick.positionMeters === scene.depthMeters
                  ? "text-after-edge"
                  : tick.positionMeters === 0
                    ? "hanging"
                    : "middle";
              return (
                <g key={`y-${tick.positionMeters}`} data-coordinate-axis="y">
                  <text
                    x={-coordinateLayout.fontSizeMeters * 0.75}
                    y={svgY}
                    textAnchor="end"
                    dominantBaseline={dominantBaseline}
                    data-coordinate-side="left"
                  >
                    {tick.label}
                  </text>
                  <text
                    x={
                      scene.widthMeters + coordinateLayout.fontSizeMeters * 0.75
                    }
                    y={svgY}
                    textAnchor="start"
                    dominantBaseline={dominantBaseline}
                    data-coordinate-side="right"
                  >
                    {tick.label}
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
      {grid && (
        <p className="visually-hidden" id={coordinateDescriptionId}>
          Grid coordinates span X from {coordinateStart} to {xBoundLabel} and Y
          from {coordinateStart} to {yBoundLabel}; origin at bottom-left.
        </p>
      )}
      {scale && (
        <div
          className="viewport-scale"
          role="group"
          aria-label="Scale indicator"
        >
          <svg viewBox="0 0 180 24" aria-hidden="true">
            <line
              x1="10"
              y1="14"
              x2={10 + Math.min(160, (scaleLengthMeters / width) * 160)}
              y2="14"
              stroke="#171a21"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span>
            {displayNumber(metersToLength(scaleLengthMeters, displayUnit))}{" "}
            {unitLabel(displayUnit)}
          </span>
        </div>
      )}
      {dimensions && (
        <p aria-label="Dimension annotations">
          Dimensions:{" "}
          {displayNumber(metersToLength(scene.widthMeters, displayUnit))}{" "}
          {unitLabel(displayUnit)} ×{" "}
          {displayNumber(metersToLength(scene.depthMeters, displayUnit))}{" "}
          {unitLabel(displayUnit)}
        </p>
      )}
    </>
  );
}
