import { useId, useState } from "react";
import type { MazeGeometry, StraightWall } from "../core/geometry/models";
import { buildSvgScene } from "../core/geometry/svgScene";
import type { CompletionRouteResult } from "../core/verification/verifiedCompletionRoute";
import type { UnitSystem } from "../core/domain/types";
import {
  METERS_PER_UNIT,
  metersToLength,
  unitLabel,
} from "../core/geometry/units";

interface MazeViewportProps {
  geometry: MazeGeometry;
  objectives?: readonly {
    id: string;
    required: boolean;
    position: { x: number; y: number };
  }[];
  designatedWall?: StraightWall | null;
  completionRoute?: CompletionRouteResult | null;
  candidateOverlays?: readonly { id: string; geometry: MazeGeometry }[];
  displayUnit?: UnitSystem;
  constructionIncrementMeters?: number | null;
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
  const minorPixels =
    (gridSpacing / width) * viewWidthInScreenPixels * (zoom / 1);
  const minorVisible = minorPixels >= 8;
  const majorPixels =
    (majorGridSpacing / width) * viewWidthInScreenPixels * (zoom / 1);
  const majorVisible = majorPixels >= 8;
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
            onChange={(event) => setShowRoute(event.currentTarget.checked)}
          />{" "}
          Completion route
        </label>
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
      <svg
        role="img"
        aria-label="Read-only maze viewport"
        viewBox={`${x} ${y} ${width} ${depth}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {grid && (
          <>
            <defs>
              <pattern
                id={`${patternId}-minor`}
                data-testid="grid-minor-pattern"
                width={gridSpacing}
                height={gridSpacing}
                patternUnits="userSpaceOnUse"
              >
                <path
                  data-testid="grid-minor"
                  d={`M ${gridSpacing} 0 H 0 V ${gridSpacing}`}
                  fill="none"
                  stroke="#64748b"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              </pattern>
              <pattern
                id={`${patternId}-major`}
                data-testid="grid-major-pattern"
                width={majorGridSpacing}
                height={majorGridSpacing}
                patternUnits="userSpaceOnUse"
              >
                <path
                  data-testid="grid-major"
                  d={`M ${majorGridSpacing} 0 H 0 V ${majorGridSpacing}`}
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1.5"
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
        {scene.walls.map((wall) =>
          wall.kind === "line" ? (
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
          ) : (
            <path
              key={wall.id}
              data-testid={`wall-${wall.id}`}
              d={wall.d}
              fill="none"
              stroke="#171a21"
              strokeWidth={wall.width}
            />
          ),
        )}
        {scene.portals.map((portal) => (
          <circle
            key={portal.id}
            cx={portal.position.x}
            cy={portal.position.y}
            r={
              markerSize *
              ((portal.type === "secret" && secretDoors) ||
              ((portal.type === "permanently-inaccessible" ||
                portal.type === "subgoal-dependent") &&
                restrictedDoors)
                ? 2
                : 1)
            }
            fill="#7b3fa0"
          >
            <title>{portal.type} door</title>
          </circle>
        ))}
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
          objectives.map((objective) => (
            <circle
              key={objective.id}
              cx={objective.position.x}
              cy={objective.position.y}
              r={markerSize * 1.5}
              fill={objective.required ? "#005ea8" : "#654300"}
            >
              <title>
                {objective.required ? "Required" : "Optional"} objective:{" "}
                {objective.id}
              </title>
            </circle>
          ))}
        {showDesignatedWall && designatedScene && (
          <g role="group" aria-label="Designated wall overlay">
            {designatedScene.kind === "line" ? (
              <line
                x1={designatedScene.x1}
                y1={designatedScene.y1}
                x2={designatedScene.x2}
                y2={designatedScene.y2}
                stroke="#b10e1e"
                strokeWidth={designatedScene.width}
                strokeLinecap="square"
              />
            ) : (
              <path
                d={designatedScene.d}
                fill="none"
                stroke="#b10e1e"
                strokeWidth={designatedScene.width}
              />
            )}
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
            {addedWalls.map((wall) =>
              wall.kind === "line" ? (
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
              ) : (
                <path
                  key={wall.id}
                  d={wall.d}
                  fill="none"
                  stroke="#b10e1e"
                  strokeWidth={wall.width}
                >
                  <title>Added wall: {wall.id}</title>
                </path>
              ),
            )}
            {removedWalls.map((wall) =>
              wall.kind === "line" ? (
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
              ) : (
                <path
                  key={wall.id}
                  d={wall.d}
                  fill="none"
                  stroke="#b10e1e"
                  strokeWidth={wall.width}
                  strokeDasharray={`${wall.width * 2} ${wall.width}`}
                >
                  <title>Removed wall: {wall.id}</title>
                </path>
              ),
            )}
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
      </svg>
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
