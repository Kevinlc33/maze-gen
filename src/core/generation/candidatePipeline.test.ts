import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { deriveCandidateId } from "../config/seed";
import {
  DEFAULT_MAZE_CONFIG,
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
} from "../config/defaults";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { buildValidatedDifficultyEvidence } from "../optimization/validatedDifficultyEvidence";
import { analyzeDifficultyMetrics } from "../optimization/difficultyMetrics";
import {
  compareDifficultyRankEntries,
  scoreDifficulty,
} from "../optimization/difficultyScoring";
import { verifySolvability } from "../verification/finiteStateVerifier";
import * as verifiedCompletionRoute from "../verification/verifiedCompletionRoute";
import { generateIntendedTopology } from "../topology/generator";
import { deriveTopologyDimensions } from "../topology/topologySizing";
import { constructAllocatedGeometry } from "../geometry/allocatedConstruction";
import { allocatePhysicalGrid } from "../geometry/physicalAllocation";
import type { MazeGeometry } from "../geometry/models";
import { useApplicationStore } from "../state/applicationStore";
import { useConfigurationStore } from "../config/configurationStore";
import type {
  WorkerPort,
  WorkerProgress,
  WorkerRequest,
  WorkerResponse,
} from "../workers/jobScheduler";
import type { ProgressionConfigurationV1 } from "../domain/types";
import { createCandidatePipeline } from "./candidatePipeline";
import {
  assignChambersToTopology,
  buildCandidate,
  type CandidateBuildPayload,
  type CandidateBuildResult,
} from "./candidateWorker";
import {
  enumerateTypedPortalPlacementAlternatives,
  planCandidateAnchorMappings,
} from "./progressionAnchors";
import {
  assessCounterfactualPortalBenefit,
  compareTypedPortalSavings,
} from "./typedPortalSemantics";
import {
  selectProductionWallToggle,
  wallForProductionConnection,
} from "./productionWallToggle";
import {
  parseProjectJson,
  revalidateProjectCandidate,
  serializeProjectJson,
} from "../persistence/projectSharing";
import { buildExportSvg } from "../persistence/svgExport";
import { GEOMETRY_EPSILON_METERS } from "../geometry/precision";
import { MAX_ROUTE_VISIBILITY_WORK } from "../navigation/physicalNavigation";

class FakeCandidateWorker implements WorkerPort<
  CandidateBuildPayload,
  CandidateBuildResult
> {
  onmessage:
    ((event: { data: WorkerResponse<CandidateBuildResult> }) => void) | null =
    null;
  onerror: ((event: { message: string }) => void) | null = null;
  readonly requests: WorkerRequest<CandidateBuildPayload>[] = [];
  terminated = false;

  postMessage(message: WorkerRequest<CandidateBuildPayload>): void {
    this.requests.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  reportProgress(
    request: WorkerRequest<CandidateBuildPayload>,
    progress: WorkerProgress,
  ): void {
    this.onmessage?.({
      data: {
        type: "progress",
        jobId: request.jobId,
        revision: request.revision,
        progress,
      },
    });
  }

  complete(
    request: WorkerRequest<CandidateBuildPayload>,
    result: CandidateBuildResult,
  ): void {
    this.onmessage?.({
      data: {
        type: "complete",
        jobId: request.jobId,
        revision: request.revision,
        result,
      },
    });
  }

  exhaust(
    request: WorkerRequest<CandidateBuildPayload>,
    message: string,
  ): void {
    this.onmessage?.({
      data: {
        type: "resource-exhausted",
        jobId: request.jobId,
        revision: request.revision,
        message,
      },
    });
  }
}

function builtCandidate(payload: CandidateBuildPayload): CandidateBuildResult {
  const key = JSON.stringify(payload);
  if (key === undefined)
    throw new Error("Candidate fixture is not serializable.");
  let result = builtCandidateCache.get(key);
  if (!result) {
    result = buildCandidate(payload, () => undefined);
    freezeDeep(result);
    builtCandidateCache.set(key, result);
  }
  return structuredClone(result);
}

function segmentCrossesOpenRectangle(
  start: { x: number; y: number },
  end: { x: number; y: number },
  rectangle: { minX: number; maxX: number; minY: number; maxY: number },
): boolean {
  const interval = (
    origin: number,
    delta: number,
    minimum: number,
    maximum: number,
  ): [number, number] | null => {
    if (delta === 0)
      return origin > minimum && origin < maximum ? [0, 1] : null;
    const first = (minimum - origin) / delta;
    const second = (maximum - origin) / delta;
    return [Math.min(first, second), Math.max(first, second)];
  };
  const x = interval(start.x, end.x - start.x, rectangle.minX, rectangle.maxX);
  const y = interval(start.y, end.y - start.y, rectangle.minY, rectangle.maxY);
  if (!x || !y) return false;
  return Math.min(1, x[1], y[1]) - Math.max(0, x[0], y[0]) > Number.EPSILON;
}

function assertPhysicalRouteClearance(
  points: readonly { x: number; y: number }[],
  geometry: MazeGeometry,
  minimumPassageWidthMeters: number,
): void {
  const clearanceRadius = Math.max(
    0,
    minimumPassageWidthMeters / 2 - GEOMETRY_EPSILON_METERS,
  );
  const obstacles = [
    ...geometry.walls.map((wall) => ({
      minX:
        Math.min(wall.start.x, wall.end.x) -
        wall.thicknessMeters / 2 -
        clearanceRadius,
      maxX:
        Math.max(wall.start.x, wall.end.x) +
        wall.thicknessMeters / 2 +
        clearanceRadius,
      minY:
        Math.min(wall.start.y, wall.end.y) -
        wall.thicknessMeters / 2 -
        clearanceRadius,
      maxY:
        Math.max(wall.start.y, wall.end.y) +
        wall.thicknessMeters / 2 +
        clearanceRadius,
    })),
    ...geometry.solidRegions.map(({ bounds }) => ({
      minX: bounds.minX - clearanceRadius,
      maxX: bounds.maxX + clearanceRadius,
      minY: bounds.minY - clearanceRadius,
      maxY: bounds.maxY + clearanceRadius,
    })),
  ];
  for (let index = 1; index < points.length; index += 1) {
    for (const obstacle of obstacles) {
      expect(
        segmentCrossesOpenRectangle(
          points[index - 1]!,
          points[index]!,
          obstacle,
        ),
      ).toBe(false);
    }
  }
}

function segmentCrossesOpening(
  start: { x: number; y: number },
  end: { x: number; y: number },
  witness: {
    axis: "horizontal" | "vertical";
    coordinate: number;
    start: number;
    end: number;
  },
): boolean {
  const vertical = witness.axis === "vertical";
  const startPerpendicular = vertical ? start.x : start.y;
  const endPerpendicular = vertical ? end.x : end.y;
  const startAlong = vertical ? start.y : start.x;
  const endAlong = vertical ? end.y : end.x;
  if (
    Math.abs(startPerpendicular - witness.coordinate) <=
      GEOMETRY_EPSILON_METERS &&
    Math.abs(endPerpendicular - witness.coordinate) <= GEOMETRY_EPSILON_METERS
  ) {
    return (
      Math.max(Math.min(startAlong, endAlong), witness.start) <
      Math.min(Math.max(startAlong, endAlong), witness.end) -
        GEOMETRY_EPSILON_METERS
    );
  }
  const denominator = endPerpendicular - startPerpendicular;
  if (Math.abs(denominator) <= GEOMETRY_EPSILON_METERS) return false;
  const parameter = (witness.coordinate - startPerpendicular) / denominator;
  if (
    parameter < -GEOMETRY_EPSILON_METERS ||
    parameter > 1 + GEOMETRY_EPSILON_METERS
  )
    return false;
  const along = startAlong + parameter * (endAlong - startAlong);
  return (
    along >= witness.start - GEOMETRY_EPSILON_METERS &&
    along <= witness.end + GEOMETRY_EPSILON_METERS
  );
}

const builtCandidateCache = new Map<string, CandidateBuildResult>();

function freezeDeep(value: unknown): void {
  if (value === null || typeof value !== "object" || Object.isFrozen(value))
    return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeDeep(child);
}

function makeHarness(candidateCount: number | null = 2) {
  const workers: FakeCandidateWorker[] = [];
  const published: Array<{
    candidateId: string;
    geometry: MazeGeometry;
    configuration: ConfigurationSnapshot;
  }> = [];
  const progress: WorkerProgress[] = [];
  const pipeline = createCandidatePipeline({
    createWorker: () => {
      const worker = new FakeCandidateWorker();
      workers.push(worker);
      return worker;
    },
    maximumWorkers: 2,
    ...(candidateCount === null ? {} : { candidateCount }),
    onStart: () => useApplicationStore.getState().startGeneration(),
    onProgress: (update) => {
      progress.push(update);
      useApplicationStore.getState().reportProgress(update);
    },
    onPublish: (candidate, configuration) => {
      published.push({
        candidateId: candidate.metadata.id,
        geometry: candidate.geometry,
        configuration,
      });
      useConfigurationStore.getState().setRenderedSnapshot(configuration);
      useApplicationStore.getState().completeGeneration(candidate);
    },
    onIncomplete: (message) =>
      useApplicationStore.getState().incompleteGeneration(message),
    onCancel: () => useApplicationStore.getState().cancelGeneration(),
    onFailure: (message) =>
      useApplicationStore.getState().failGeneration(message),
  });
  return { pipeline, workers, published, progress };
}

function completeRequest(worker: FakeCandidateWorker, index = 0): void {
  const request = worker.requests[index];
  if (!request) throw new Error(`Worker has no request at index ${index}.`);
  worker.complete(request, builtCandidate(request.payload));
}

function optimizationSnapshot(
  snapshot: ConfigurationSnapshot,
): ConfigurationSnapshot {
  return {
    ...snapshot,
    config: { ...snapshot.config, strategy: "optimize-preferences" },
    progressionInput: {
      status: "configured",
      configuration: {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [],
        objectives: [],
        portals: [],
        exitDependencies: [],
      },
    },
  };
}

function setSmallCandidateConfiguration(preserveDimensions = false): void {
  const state = useConfigurationStore.getState();
  useConfigurationStore.setState({
    pending: {
      ...state.pending,
      ...(preserveDimensions
        ? {}
        : {
            widthMeters: 10,
            depthMeters: 10,
            constructionIncrementMeters: null,
          }),
      targetTopologyNodes: 4,
    },
    chambers: state.chambers.map((chamber) => ({
      ...chamber,
      enabled: false,
    })),
  });
}

function requiredObjectiveIsBehindItsGate(
  result: CandidateBuildResult,
): boolean {
  const objective = result.anchorMappings.find(
    (mapping) =>
      mapping.anchorId === "goal-anchor" &&
      mapping.kind === "objective-location",
  );
  const portal = result.anchorMappings.find(
    (mapping) =>
      mapping.anchorId === "gate-anchor" && mapping.kind === "portal-location",
  );
  if (
    !objective ||
    objective.kind !== "objective-location" ||
    !portal ||
    portal.kind !== "portal-location" ||
    !result.geometry
  )
    return false;
  const reachable = new Set([result.geometry.entrance.connectedRegionId]);
  const pending = [result.geometry.entrance.connectedRegionId];
  while (pending.length > 0) {
    const regionId = pending.pop();
    if (!regionId) continue;
    for (const edge of result.topology.edges) {
      if (edge.id === portal.passageId) continue;
      const neighbor =
        edge.from === regionId
          ? edge.to
          : edge.to === regionId
            ? edge.from
            : null;
      if (neighbor && !reachable.has(neighbor)) {
        reachable.add(neighbor);
        pending.push(neighbor);
      }
    }
  }
  if (portal.passageId.startsWith("typed-")) {
    return (
      portal.fromRegionId === objective.regionId ||
      portal.toRegionId === objective.regionId
    );
  }
  return !reachable.has(objective.regionId);
}

beforeEach(() => {
  useConfigurationStore.setState({
    pending: { ...DEFAULT_MAZE_CONFIG, targetTopologyNodes: 16 },
    renderedSnapshot: null,
    editRevision: 0,
    chambers: DEFAULT_CHAMBERS.map((chamber) => ({ ...chamber })),
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "absent" },
  });
  useApplicationStore.setState({
    jobStatus: "idle",
    renderedDesignId: null,
    renderedCandidate: null,
    feedback: "Ready",
    progress: null,
  });
});

describe("production candidate pipeline", { timeout: 20_000 }, () => {
  it("reconstructs the reported large navigation-only solution", async () => {
    useConfigurationStore.setState({
      pending: {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: 80,
        depthMeters: 120,
        minimumPassageWidthMeters: 2,
        uniformCorridorWidthMeters: 2,
        targetTopologyNodes: 100,
        seed: "8f9cc141ee380cf34fa182834c22cd5d",
      },
      chambers: DEFAULT_CHAMBERS.map((chamber) => ({
        ...chamber,
        enabled: true,
        areaMetersSquared: 24,
      })),
    });
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const harness = makeHarness(1);
    const job = harness.pipeline.generate(snapshot);
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome.status).toBe("complete");
    if (outcome.status !== "complete") throw new Error("Expected candidate");
    expect(outcome.candidate.metadata.id).toBe("candidate-0-57df73628fd76962");
    expect(outcome.candidate.geometry.boundsWidthMeters).toBe(79);
    expect(outcome.candidate.geometry.boundsDepthMeters).toBe(118);
    expect(outcome.candidate.topology.nodes).toHaveLength(990);
    expect(outcome.candidate.verification).toMatchObject({
      status: "solvable",
      scope: "navigation-reachability",
    });
    expect(outcome.candidate.structuralComplexity).toEqual({
      status: "incomplete",
      reason: "route-metrics-incomplete",
    });
    expect(outcome.candidate.metadata.fullyVerified).toBe(false);
    expect(outcome.candidate.difficulty).toBeNull();
    const route = outcome.candidate.completionRoute;
    if (
      route?.status !== "complete" ||
      route.algorithmVersion !== "completion-route-v4"
    ) {
      throw new Error(
        `Expected bounded legal witness, got ${route?.status === "unavailable" ? route.reason : route?.algorithmVersion}.`,
      );
    }
    expect(route.routeKind).toBe("legal-witness");
    expect(route.reconstructionWorkUnits).toBeGreaterThan(0);
    expect(route.reconstructionWorkUnits).toBeLessThan(
      MAX_ROUTE_VISIBILITY_WORK,
    );
    const independentlyVerified = verifySolvability(
      outcome.candidate.navigation,
      null,
    );
    expect(independentlyVerified.status).toBe("solvable");
    if (independentlyVerified.status !== "solvable")
      throw new Error("Expected independent navigation verification");
    expect(
      route.steps
        .filter((step) => step.kind === "passage")
        .map((step) => step.connectionId),
    ).toEqual(
      independentlyVerified.routeSteps
        .filter((step) => step.kind === "movement")
        .map((step) => step.connectionId),
    );

    let current = outcome.candidate.geometry.entrance.position;
    let currentRegionId = outcome.candidate.geometry.entrance.connectedRegionId;
    let routeDistanceMeters = 0;
    let chamberTransitions = 0;
    const passageById = new Map(
      outcome.candidate.navigation.connections.map((connection) => [
        connection.id,
        connection,
      ]),
    );
    const routeLocationById = new Map(
      outcome.candidate.navigation.routeLocations.map((location) => [
        location.id,
        location,
      ]),
    );
    const belongsToCurrentRegion = (point: { x: number; y: number }) =>
      outcome.candidate.navigation.routeLocations.some(
        (location) =>
          location.regionId === currentRegionId &&
          Math.hypot(
            location.position.x - point.x,
            location.position.y - point.y,
          ) <= GEOMETRY_EPSILON_METERS,
      );
    for (const step of route.steps) {
      if (step.kind === "objective-action") {
        expect(step.position).toEqual(current);
        expect(belongsToCurrentRegion(step.position)).toBe(true);
        continue;
      }
      expect(step.waypoints[0]).toEqual(current);
      assertPhysicalRouteClearance(
        step.waypoints,
        outcome.candidate.geometry,
        snapshot.config.minimumPassageWidthMeters,
      );
      routeDistanceMeters += step.distanceMeters;
      current = step.waypoints[step.waypoints.length - 1]!;
      if (step.kind !== "passage") {
        expect(belongsToCurrentRegion(step.waypoints[0]!)).toBe(true);
        expect(belongsToCurrentRegion(current)).toBe(true);
        for (
          let pointIndex = 1;
          pointIndex < step.waypoints.length;
          pointIndex += 1
        ) {
          for (const connection of passageById.values()) {
            expect(
              segmentCrossesOpening(
                step.waypoints[pointIndex - 1]!,
                step.waypoints[pointIndex]!,
                connection.witness,
              ),
            ).toBe(false);
          }
        }
        continue;
      }
      const connection = passageById.get(step.connectionId);
      expect(connection).toBeDefined();
      if (!connection) throw new Error("Expected validated passage identity");
      const passage = outcome.candidate.navigation.routePassages.find(
        (candidate) => candidate.connectionId === connection.id,
      );
      if (!passage) throw new Error("Expected validated route passage");
      const passageFrom = routeLocationById.get(passage.fromLocationId);
      const passageTo = routeLocationById.get(passage.toLocationId);
      if (!passageFrom || !passageTo)
        throw new Error("Expected passage-side route locations");
      const stepStartsAtPassageFrom =
        Math.hypot(
          passageFrom.position.x - step.waypoints[0]!.x,
          passageFrom.position.y - step.waypoints[0]!.y,
        ) <= GEOMETRY_EPSILON_METERS;
      const stepStartsAtPassageTo =
        Math.hypot(
          passageTo.position.x - step.waypoints[0]!.x,
          passageTo.position.y - step.waypoints[0]!.y,
        ) <= GEOMETRY_EPSILON_METERS;
      expect(stepStartsAtPassageFrom !== stepStartsAtPassageTo).toBe(true);
      const sourceLocation = stepStartsAtPassageFrom ? passageFrom : passageTo;
      const destinationLocation = stepStartsAtPassageFrom
        ? passageTo
        : passageFrom;
      expect(sourceLocation.regionId).toBe(currentRegionId);
      expect([connection.fromRegionId, connection.toRegionId].sort()).toEqual(
        [sourceLocation.regionId, destinationLocation.regionId].sort(),
      );
      expect(destinationLocation.position).toEqual(
        step.waypoints[step.waypoints.length - 1],
      );
      currentRegionId = destinationLocation.regionId;
      const witness = connection.witness;
      const passageStart = step.waypoints[0]!;
      const passageEnd = step.waypoints[step.waypoints.length - 1]!;
      const alongAxis = witness.axis === "vertical" ? "y" : "x";
      const perpendicularAxis = witness.axis === "vertical" ? "x" : "y";
      expect(
        Math.abs(passageStart[alongAxis] - witness.position[alongAxis]),
      ).toBeLessThanOrEqual(GEOMETRY_EPSILON_METERS);
      expect(
        Math.abs(passageEnd[alongAxis] - witness.position[alongAxis]),
      ).toBeLessThanOrEqual(GEOMETRY_EPSILON_METERS);
      expect(passageStart[alongAxis]).toBeGreaterThanOrEqual(
        witness.start - GEOMETRY_EPSILON_METERS,
      );
      expect(passageStart[alongAxis]).toBeLessThanOrEqual(
        witness.end + GEOMETRY_EPSILON_METERS,
      );
      expect(
        (passageStart[perpendicularAxis] - witness.coordinate) *
          (passageEnd[perpendicularAxis] - witness.coordinate),
      ).toBeLessThan(0);
      const chamberNodeId = [
        connection.fromRegionId,
        connection.toRegionId,
      ].find((regionId) =>
        outcome.candidate.topology.nodes.some(
          (node) => node.id === regionId && node.kind === "chamber",
        ),
      );
      if (!chamberNodeId) continue;
      const chamber = outcome.candidate.geometry.chambers.find((candidate) => {
        const center = {
          x: candidate.points.reduce((sum, point) => sum + point.x, 0) / 4,
          y: candidate.points.reduce((sum, point) => sum + point.y, 0) / 4,
        };
        const columns =
          outcome.candidate.geometry.gridAllocation?.columnBoundaries ?? [];
        const rows =
          outcome.candidate.geometry.gridAllocation?.rowBoundaries ?? [];
        const column = columns.findIndex(
          (bound, index) =>
            index < columns.length - 1 &&
            center.x >= bound &&
            center.x <= columns[index + 1]!,
        );
        const row = rows.findIndex(
          (bound, index) =>
            index < rows.length - 1 &&
            center.y >= bound &&
            center.y <= rows[index + 1]!,
        );
        return (
          outcome.candidate.geometry.gridAllocation?.gridNodeIds?.[row]?.[
            column
          ] === chamberNodeId
        );
      });
      expect(chamber).toBeDefined();
      if (!chamber) throw new Error("Expected chamber physical bounds");
      const roomBounds = {
        minX: Math.min(...chamber.points.map((point) => point.x)),
        maxX: Math.max(...chamber.points.map((point) => point.x)),
        minY: Math.min(...chamber.points.map((point) => point.y)),
        maxY: Math.max(...chamber.points.map((point) => point.y)),
      };
      const roomPoint = [
        step.waypoints[0]!,
        step.waypoints[step.waypoints.length - 1]!,
      ].find(
        (point) =>
          point.x > roomBounds.minX &&
          point.x < roomBounds.maxX &&
          point.y > roomBounds.minY &&
          point.y < roomBounds.maxY,
      );
      expect(roomPoint).toBeDefined();
      const corridorPoint =
        roomPoint === step.waypoints[0]
          ? step.waypoints[step.waypoints.length - 1]!
          : step.waypoints[0]!;
      expect(
        corridorPoint.x <= roomBounds.minX ||
          corridorPoint.x >= roomBounds.maxX ||
          corridorPoint.y <= roomBounds.minY ||
          corridorPoint.y >= roomBounds.maxY,
      ).toBe(true);
      if (Math.abs(step.waypoints[0]!.y - step.waypoints[1]!.y) <= 1e-6) {
        expect(
          Math.abs(step.waypoints[0]!.x - roomBounds.minX) <= 1e-3 ||
            Math.abs(step.waypoints[0]!.x - roomBounds.maxX) <= 1e-3,
        ).toBe(true);
        expect(step.waypoints[0]!.y).toBeGreaterThan(roomBounds.minY);
        expect(step.waypoints[0]!.y).toBeLessThan(roomBounds.maxY);
      } else {
        expect(
          Math.abs(step.waypoints[0]!.y - roomBounds.minY) <= 1e-3 ||
            Math.abs(step.waypoints[0]!.y - roomBounds.maxY) <= 1e-3,
        ).toBe(true);
        expect(step.waypoints[0]!.x).toBeGreaterThan(roomBounds.minX);
        expect(step.waypoints[0]!.x).toBeLessThan(roomBounds.maxX);
      }
      chamberTransitions += 1;
    }
    expect(current).toEqual(outcome.candidate.geometry.exit.position);
    expect(currentRegionId).toBe(
      outcome.candidate.geometry.exit.connectedRegionId,
    );
    expect(chamberTransitions).toBeGreaterThan(0);
    expect(route.distanceMeters).toBeCloseTo(routeDistanceMeters);
    const exportRoute = route.steps.flatMap((step) =>
      step.kind === "objective-action" ? [step.position] : step.waypoints,
    );
    const exportedSvg = buildExportSvg(outcome.candidate.geometry, {
      completionRoute: exportRoute,
    });
    expect(exportedSvg).toContain(
      `<polyline points="${exportRoute.map(({ x, y }) => `${x},${y}`).join(" ")}"`,
    );
  }, 60_000);

  it("accepts a designated wall whose surfaces, rather than centerline, follow the increment", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      wallThicknessMeters: 0.5,
      uniformCorridorWidthMeters: 1,
      constructionIncrementMeters: 0.5,
    };
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "wall-surfaces",
    });
    const allocation = allocatePhysicalGrid(topology, config, []);
    if (!allocation) throw new Error("Expected physical allocation");
    const construction = constructAllocatedGeometry(
      topology,
      config,
      allocation,
      [],
    );
    if (!construction.geometry)
      throw new Error("Expected physical construction");
    const physical = validatePhysicalCandidate(
      topology,
      construction.geometry,
      config.minimumPassageWidthMeters,
    );
    if (!physical.validatedNavigation)
      throw new Error(
        JSON.stringify({
          issues: physical.navigation.issues,
          mismatches: physical.connectivityMismatches,
        }),
      );
    const navigation = physical.validatedNavigation;
    const connection = navigation.connections[0];
    const wall = wallForProductionConnection(
      construction.geometry,
      topology,
      config,
      connection,
    );
    if (!wall || wall.kind !== "straight")
      throw new Error("Expected an increment-aligned orthogonal physical wall");
    const half = wall.thicknessMeters / 2;
    const surfaces = [
      Math.min(wall.start.x, wall.end.x) - half,
      Math.max(wall.start.x, wall.end.x) + half,
      Math.min(wall.start.y, wall.end.y) - half,
      Math.max(wall.start.y, wall.end.y) + half,
    ];
    for (const surface of surfaces)
      expect(surface / 0.5).toBeCloseTo(Math.round(surface / 0.5));
    expect(
      [wall.start.x, wall.start.y].some(
        (value) => value / 0.5 !== Math.round(value / 0.5),
      ),
    ).toBe(true);
    const blockedTopology = {
      ...topology,
      edges: topology.edges.filter(
        (edge) =>
          !(
            (edge.from === connection.fromRegionId &&
              edge.to === connection.toRegionId) ||
            (edge.to === connection.fromRegionId &&
              edge.from === connection.toRegionId)
          ),
      ),
    };
    expect(
      validatePhysicalCandidate(
        blockedTopology,
        {
          ...construction.geometry,
          walls: [...construction.geometry.walls, wall],
        },
        config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
    const shifted = {
      ...connection,
      witness: {
        ...connection.witness,
        position: {
          x: connection.witness.position.x + 0.25,
          y: connection.witness.position.y + 0.25,
        },
      },
    };
    expect(
      wallForProductionConnection(
        construction.geometry,
        topology,
        config,
        shifted,
      ),
    ).toBeNull();
  });

  it("places a designated wall at the measured allocated passage rather than the design-grid midpoint", () => {
    const topology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "wall-position",
    });
    const geometry: MazeGeometry = {
      schemaVersion: "2",
      levelId: "level-1",
      boundsWidthMeters: 20,
      boundsDepthMeters: 20,
      walls: [],
      solidRegions: [],
      chambers: [],
      portals: [],
      entrance: {
        id: "entrance",
        kind: "entrance",
        position: { x: 0, y: 3 },
        connectedRegionId: "node-0-0",
      },
      exit: {
        id: "exit",
        kind: "exit",
        position: { x: 20, y: 15 },
        connectedRegionId: "node-1-1",
      },
      gridAllocation: {
        corridorWidthMeters: 2,
        columnCenters: [3, 12],
        rowCenters: [3, 15],
        columnBoundaries: [0, 7, 20],
        rowBoundaries: [0, 9, 20],
      },
    };
    const wall = wallForProductionConnection(
      geometry,
      topology,
      { ...DEFAULT_MAZE_CONFIG, uniformCorridorWidthMeters: 2 },
      {
        id: "passage",
        fromRegionId: "node-0-0",
        toRegionId: "node-0-1",
        witness: {
          axis: "vertical",
          coordinate: 7,
          start: 2,
          end: 4,
          position: { x: 7, y: 3 },
        },
      },
    );
    expect(wall).toEqual({
      id: "designated-passage",
      kind: "straight",
      start: { x: 7, y: 2.5 },
      end: { x: 7, y: 3.5 },
      thicknessMeters: 1,
    });
    const horizontalWall = wallForProductionConnection(
      geometry,
      topology,
      { ...DEFAULT_MAZE_CONFIG, uniformCorridorWidthMeters: 2 },
      {
        id: "south-passage",
        fromRegionId: "node-0-0",
        toRegionId: "node-1-0",
        witness: {
          axis: "horizontal",
          coordinate: 9,
          start: 2,
          end: 4,
          position: { x: 3, y: 9 },
        },
      },
    );
    expect(horizontalWall).toEqual({
      id: "designated-south-passage",
      kind: "straight",
      start: { x: 2.5, y: 9 },
      end: { x: 3.5, y: 9 },
      thicknessMeters: 1,
    });
  });

  it("reports explicit no-match and cancellation outcomes for production wall selection", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      targetTopologyNodes: 4,
      widthMeters: 10,
      depthMeters: 10,
    };
    const progression = {
      progressionMode: "unordered" as const,
      objectives: [],
      exitDependencies: [],
    };
    const cycleTopology = generateIntendedTopology({
      rows: 2,
      columns: 2,
      mode: "maze",
      seed: "wall-toggle-no-match",
      loopChance: 1,
    });
    const cycleAllocation = allocatePhysicalGrid(cycleTopology, config, []);
    if (!cycleAllocation)
      throw new Error("Expected looped physical allocation");
    const cycleGeometry = constructAllocatedGeometry(
      cycleTopology,
      config,
      cycleAllocation,
      [],
    ).geometry;
    if (!cycleGeometry) throw new Error("Expected looped physical geometry");
    expect(
      validatePhysicalCandidate(
        cycleTopology,
        cycleGeometry,
        config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
    expect(
      selectProductionWallToggle(
        cycleGeometry,
        cycleTopology,
        progression,
        config,
        "automatic",
        () => false,
      ),
    ).toEqual({ status: "no-match" });
    expect(
      selectProductionWallToggle(
        cycleGeometry,
        cycleTopology,
        progression,
        config,
        "automatic",
        () => true,
      ),
    ).toEqual({ status: "incomplete", reason: "cancelled" });
  });

  it.each(["single-wall-addition", "single-wall-removal"] as const)(
    "publishes independently verified production wall states for %s",
    async (mode) => {
      const harness = makeHarness(1);
      setSmallCandidateConfiguration();
      const snapshot = optimizationSnapshot(
        useConfigurationStore.getState().snapshotPending(),
      );
      const job = harness.pipeline.generate({
        ...snapshot,
        config: {
          ...snapshot.config,
          solvabilityMode: mode,
          wallThicknessMeters: 0.5,
          uniformCorridorWidthMeters: 1,
          constructionIncrementMeters: 0.5,
        },
      });
      completeRequest(harness.workers[0]);
      const outcome = await job;
      expect(
        outcome,
        outcome.status === "failed" ||
          outcome.status === "no-qualifying-candidate"
          ? outcome.message
          : "",
      ).toMatchObject({ status: "complete" });
      if (outcome.status !== "complete")
        throw new Error("Expected verified toggle candidate");
      const candidate = outcome.candidate;
      expect(candidate.togglePair).toMatchObject({
        withWall: {
          verification: { status: "unsolvable", scope: "full-progression" },
        },
        withoutWall: {
          verification: { status: "solvable", scope: "full-progression" },
        },
      });
      if (mode === "single-wall-removal") {
        expect(candidate.completionRoute).toEqual({
          status: "unavailable",
          reason: "not-solvable",
        });
      } else {
        if (candidate.completionRoute?.status !== "complete")
          throw new Error("Expected route for the solvable toggle state");
        expect(candidate.completionRoute.provenance).toEqual(
          candidate.togglePair?.withoutWall.verification.provenance,
        );
      }
      expect(
        candidate.togglePair?.withWall.geometry.walls.filter(
          ({ id }) => id === candidate.togglePair?.wall.id,
        ),
      ).toHaveLength(1);
      expect(
        candidate.togglePair?.withoutWall.geometry.walls.some(
          ({ id }) => id === candidate.togglePair?.wall.id,
        ),
      ).toBe(false);
      const pair = candidate.togglePair!;
      if (!candidate.progression)
        throw new Error("Expected selected progression configuration");
      const withWallEvidence = validatePhysicalCandidate(
        pair.withWall.topology,
        pair.withWall.geometry,
        snapshot.config.minimumPassageWidthMeters,
      );
      const withoutWallEvidence = validatePhysicalCandidate(
        pair.withoutWall.topology,
        pair.withoutWall.geometry,
        snapshot.config.minimumPassageWidthMeters,
      );
      expect(withWallEvidence.status).toBe("valid");
      expect(withoutWallEvidence.status).toBe("valid");
      if (
        !withWallEvidence.validatedNavigation ||
        !withoutWallEvidence.validatedNavigation
      )
        throw new Error("Expected both wall states to reconstruct physically");
      expect(
        withWallEvidence.validatedNavigation.connections.some(
          ({ id }) => id === pair.connectionId,
        ),
      ).toBe(false);
      const openPassage =
        withoutWallEvidence.validatedNavigation.connections.find(
          ({ id }) => id === pair.connectionId,
        );
      expect(openPassage).toBeDefined();
      if (!openPassage) throw new Error("Expected the physically open passage");
      const halfThickness = pair.wall.thicknessMeters / 2;
      for (const surface of [
        Math.min(pair.wall.start.x, pair.wall.end.x) - halfThickness,
        Math.max(pair.wall.start.x, pair.wall.end.x) + halfThickness,
        Math.min(pair.wall.start.y, pair.wall.end.y) - halfThickness,
        Math.max(pair.wall.start.y, pair.wall.end.y) + halfThickness,
      ]) {
        expect(surface / 0.5).toBeCloseTo(Math.round(surface / 0.5));
      }
      const alongPassageAxis =
        openPassage.witness.axis === "vertical"
          ? [pair.wall.start.y, pair.wall.end.y]
          : [pair.wall.start.x, pair.wall.end.x];
      expect(Math.min(...alongPassageAxis) - halfThickness).toBeLessThanOrEqual(
        openPassage.witness.start + 1e-8,
      );
      expect(
        Math.max(...alongPassageAxis) + halfThickness,
      ).toBeGreaterThanOrEqual(openPassage.witness.end - 1e-8);
      expect(pair.withWall.geometry.solidRegions).toEqual(
        pair.withoutWall.geometry.solidRegions,
      );
      const independentlyVerifiedWithWall = verifySolvability(
        withWallEvidence.validatedNavigation,
        candidate.progression,
      );
      const independentlyVerifiedWithoutWall = verifySolvability(
        withoutWallEvidence.validatedNavigation,
        candidate.progression,
      );
      expect(independentlyVerifiedWithWall.status).toBe("unsolvable");
      expect(independentlyVerifiedWithoutWall.status).toBe("solvable");
      expect(independentlyVerifiedWithWall.provenance).toEqual(
        pair.withWall.verification.provenance,
      );
      expect(independentlyVerifiedWithoutWall.provenance).toEqual(
        pair.withoutWall.verification.provenance,
      );
      expect(independentlyVerifiedWithWall.provenance?.candidateId).toBe(
        candidate.metadata.id,
      );
      expect(independentlyVerifiedWithoutWall.provenance?.candidateId).toBe(
        candidate.metadata.id,
      );
      expect({
        ...pair.withWall.geometry,
        walls: pair.withWall.geometry.walls.filter(
          ({ id }) => id !== pair.wall.id,
        ),
      }).toEqual(pair.withoutWall.geometry);
      expect(
        pair.withWall.verification.provenance?.configurationFingerprint,
      ).not.toBe(
        pair.withoutWall.verification.provenance?.configurationFingerprint,
      );
      expect(
        pair.withWall.verification.provenance?.progressionFingerprint,
      ).toBe(pair.withoutWall.verification.provenance?.progressionFingerprint);
      expect(candidate.metadata.verificationStatus).toBe(
        mode === "single-wall-removal" ? "unsolvable" : "solvable",
      );
      expect(candidate.metadata.fullyVerified).toBe(
        mode === "single-wall-addition",
      );
      expect(candidate.difficulty?.scope).toBe("wall-removed");
      if (mode === "single-wall-removal") {
        const entry = candidate.modificationCandidates.entries.find(
          ({ modification, impact }) =>
            modification.kind === "wall" &&
            modification.action === "remove" &&
            modification.wallId === pair.wall.id &&
            impact.status === "complete",
        );
        expect(entry?.impact.status).toBe("complete");
        if (!entry || entry.impact.status !== "complete")
          throw new Error("Expected wall impact");
        const changed = entry.impact.modifiedGeometry.gridAllocation;
        const overlay = entry.impact.candidateOverlay.geometry.gridAllocation;
        const withoutWall = pair.withoutWall.geometry.gridAllocation;
        const withWall = pair.withWall.geometry.gridAllocation;
        if (!changed || !overlay || !withoutWall || !withWall)
          throw new Error("Expected grid allocation");
        for (const key of [
          "columnCenters",
          "rowCenters",
          "columnBoundaries",
          "rowBoundaries",
        ] as const) {
          const original = overlay[key][0];
          changed[key][0] += 1;
          expect(overlay[key][0]).toBe(original);
          expect(withoutWall[key][0]).toBe(original);
          withWall[key][0] += 1;
          expect(withoutWall[key][0]).toBe(original);
        }
      }
    },
  );

  it.each(["subgoal-dependent", "permanently-inaccessible"] as const)(
    "round-trips an objective and %s portal",
    async (type) => {
      setSmallCandidateConfiguration();
      const snapshot = useConfigurationStore.getState().snapshotPending();
      const submitted: ConfigurationSnapshot = {
        ...snapshot,
        config: {
          ...snapshot.config,
          widthMeters: 8,
          depthMeters: 8,
          wallThicknessMeters: 0.5,
          uniformCorridorWidthMeters: 1,
          constructionIncrementMeters: 0.5,
          seedMode: "fixed",
          seed: "spatial-deadlock-0",
          strategy: "generate-once",
        },
        progressionInput: {
          status: "configured",
          configuration: {
            schemaVersion: 1,
            mode: "unordered",
            anchors: [
              { id: "goal-anchor", kind: "objective-location" },
              { id: "gate-anchor", kind: "portal-location" },
            ],
            objectives: [
              {
                id: "goal",
                anchorId: "goal-anchor",
                required: true,
                dependencies: [],
              },
            ],
            portals: [
              {
                id: "gate",
                anchorId: "gate-anchor",
                type,
                dependencies: type === "subgoal-dependent" ? ["goal"] : [],
              },
            ],
            exitDependencies: ["goal"],
          },
        },
      };
      const harness = makeHarness(1);
      const job = harness.pipeline.generate(submitted);
      completeRequest(harness.workers[0]);
      const outcome = await job;
      if (outcome.status !== "complete")
        throw new Error(JSON.stringify(outcome));
      const decoded = parseProjectJson(
        serializeProjectJson(outcome.candidate, outcome.configuration),
      );
      if (!decoded.candidate) throw new Error("Missing candidate");
      const loaded = await revalidateProjectCandidate(
        decoded.candidate,
        decoded.snapshot,
      );
      expect(loaded.metadata.id).toBe(outcome.candidate.metadata.id);
      expect(loaded.geometry).toEqual(outcome.candidate.geometry);
      expect(loaded.progression).toEqual(outcome.candidate.progression);
    },
  );

  it("constructs and publishes internal chamber reservations within utilized design bounds", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: {
        ...snapshot.config,
        widthMeters: 40,
        depthMeters: 40,
      },
    });
    const request = harness.workers[0].requests[0];
    if (!request)
      throw new Error(
        `Expected generation request: ${JSON.stringify(await job)}`,
      );
    const allocation = request.payload.allocation;
    if (!allocation) throw new Error("Expected physical chamber reservations");
    expect(allocation.activeNodeCount).toBeGreaterThanOrEqual(16);
    expect(allocation.widthMeters).toBeGreaterThanOrEqual(30);
    expect(allocation.depthMeters).toBeGreaterThanOrEqual(30);
    expect(
      allocation.chambers.every(
        (room) =>
          room.row > 0 &&
          room.row < allocation.rows - 1 &&
          room.column > 0 &&
          room.column < allocation.columns - 1,
      ),
    ).toBe(true);
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome, JSON.stringify(outcome)).toMatchObject({
      status: "complete",
    });
    if (outcome.status !== "complete")
      throw new Error("Expected verified candidate");
    expect(
      outcome.candidate.geometry.chambers.map(
        ({ areaMetersSquared }) => areaMetersSquared,
      ),
    ).toEqual([16, 36]);
    expect(outcome.candidate.metadata.verificationStatus).toBe("solvable");
  });

  it("rejects toggle generation without explicit progression before scheduling", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const outcome = await harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, solvabilityMode: "single-wall-addition" },
    });
    expect(outcome).toMatchObject({
      status: "failed",
      message: expect.stringContaining("explicit progression"),
    });
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
  });

  it("reports progression budget exhaustion before cloning or scheduling workers", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const overBudgetObjectives = new Proxy(
      Array.from({ length: 33 }, (_, index) => ({
        id: `objective-${index}`,
        anchorId: `anchor-${index}`,
        required: false,
        dependencies: [],
      })),
      {
        get(target, property, receiver) {
          if (property === "map") {
            throw new Error("Over-budget progression must not be cloned.");
          }
          return Reflect.get(target, property, receiver);
        },
      },
    );
    const outcome = await harness.pipeline.generate({
      ...snapshot,
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: Array.from({ length: 33 }, (_, index) => ({
            id: `anchor-${index}`,
            kind: "objective-location" as const,
          })),
          objectives: overBudgetObjectives,
          portals: [],
          exitDependencies: [],
        },
      },
    });

    expect(outcome).toMatchObject({
      status: "incomplete",
      reason: "resource-exhausted",
      message: expect.stringContaining("Progression resource limit exceeded"),
    });
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
    expect(useApplicationStore.getState().feedback).toContain(
      "Progression resource limit exceeded",
    );
  });

  it("cancels during informational analysis without publishing a stale candidate", async () => {
    const harness = makeHarness(1);
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const job = harness.pipeline.generate(snapshot);
    completeRequest(harness.workers[0]);
    await vi.waitFor(() => {
      expect(
        harness.progress.some(
          ({ stage, completedWork }) =>
            stage === "final-rendering" && completedWork === null,
        ),
      ).toBe(true);
    });
    expect(harness.pipeline.cancel()).toBe(true);
    expect(await job).toMatchObject({
      status: "incomplete",
      reason: "cancelled",
    });
    expect(harness.published).toHaveLength(0);
  });

  it("keeps modification analysis unavailable without explicit progression", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, strategy: "generate-once" },
      progressionInput: { status: "absent" },
    });
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome).toMatchObject({ status: "complete" });
    if (outcome.status !== "complete")
      throw new Error("Expected navigation-only candidate publication");
    expect(outcome.candidate.verification).toMatchObject({
      status: "solvable",
      scope: "navigation-reachability",
    });
    expect(outcome.candidate.metadata).toMatchObject({
      verificationScope: "navigation-reachability",
      fullyVerified: false,
    });
    expect(outcome.candidate.difficulty).toBeNull();
    expect(outcome.candidate.completionRoute).toMatchObject({
      status: "complete",
      provenance: {
        candidateId: outcome.candidate.metadata.id,
      },
    });
    if (outcome.candidate.completionRoute?.status !== "complete")
      throw new Error("Expected continuous navigation-only route evidence");
    expect(outcome.candidate.completionRoute.provenance).toEqual(
      outcome.candidate.verification.provenance,
    );
    for (const step of outcome.candidate.completionRoute.steps) {
      if (step.kind === "objective-action") continue;
      if (step.kind === "travel") {
        expect(step.waypoints.length).toBeGreaterThan(0);
        expect(step.distanceMeters).toBeCloseTo(
          step.waypoints
            .slice(1)
            .reduce(
              (distance, point, index) =>
                distance +
                Math.hypot(
                  point.x - step.waypoints[index]!.x,
                  point.y - step.waypoints[index]!.y,
                ),
              0,
            ),
        );
        assertPhysicalRouteClearance(
          step.waypoints,
          outcome.candidate.geometry,
          outcome.configuration.config.minimumPassageWidthMeters,
        );
      } else {
        expect(
          outcome.candidate.navigation.routePassages.some(
            (passage) => passage.connectionId === step.connectionId,
          ),
        ).toBe(true);
      }
    }
    expect(outcome.candidate.modificationCandidates).toEqual({
      status: "unavailable",
      entries: [],
      reason: "Explicit progression configuration is required.",
    });
    expect(outcome.candidate.geometry).toEqual(harness.published[0].geometry);

    const reconstructionHarness = makeHarness(1);
    const reconstruction = reconstructionHarness.pipeline.generate(snapshot, 0);
    completeRequest(reconstructionHarness.workers[0]);
    const reconstructed = await reconstruction;
    expect(reconstructed.status).toBe("complete");
    if (reconstructed.status !== "complete")
      throw new Error("Expected deterministic seeded reconstruction");
    expect(reconstructed.candidate.metadata.id).toBe(
      outcome.candidate.metadata.id,
    );
    expect(reconstructed.candidate.completionRoute).toEqual(
      outcome.candidate.completionRoute,
    );

    const project = parseProjectJson(
      serializeProjectJson(outcome.candidate, outcome.configuration),
    );
    if (!project.candidate) throw new Error("Expected saved candidate");
    const loaded = await revalidateProjectCandidate(
      project.candidate,
      project.snapshot,
    );
    expect(loaded.metadata.id).toBe(outcome.candidate.metadata.id);
    expect(loaded.completionRoute).toEqual(outcome.candidate.completionRoute);

    const legacyCandidate = structuredClone(project.candidate);
    legacyCandidate.completionRoute = null;
    const legacyLoaded = await revalidateProjectCandidate(
      legacyCandidate,
      project.snapshot,
    );
    expect(legacyLoaded.completionRoute).toEqual(
      outcome.candidate.completionRoute,
    );
  });

  it("reconstructs a full-progression route for explicitly empty progression", async () => {
    setSmallCandidateConfiguration();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const harness = makeHarness(1);
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, strategy: "generate-once" },
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [],
          objectives: [],
          portals: [],
          exitDependencies: [],
        },
      },
    });
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome.status).toBe("complete");
    if (outcome.status !== "complete")
      throw new Error("Expected explicit-empty progression candidate");
    expect(outcome.candidate.verification.scope).toBe("full-progression");
    expect(outcome.candidate.completionRoute).toMatchObject({
      status: "complete",
    });

    const project = parseProjectJson(
      serializeProjectJson(outcome.candidate, outcome.configuration),
    );
    if (!project.candidate) throw new Error("Expected saved candidate");
    if (project.candidate.completionRoute?.status !== "complete")
      throw new Error("Expected persisted completion route");
    for (const algorithmVersion of [
      "completion-route-v2",
      "completion-route-v3",
    ]) {
      const legacyCandidate = structuredClone(project.candidate);
      if (legacyCandidate.completionRoute?.status !== "complete")
        throw new Error("Expected persisted completion route");
      Object.assign(legacyCandidate.completionRoute, { algorithmVersion });
      const loaded = await revalidateProjectCandidate(
        legacyCandidate,
        project.snapshot,
      );
      expect(loaded.completionRoute).toEqual(outcome.candidate.completionRoute);
    }
  });

  it("publishes verified objective locations, route geometry, and informational impact candidates", async () => {
    const harness = makeHarness(1);
    setSmallCandidateConfiguration();
    useConfigurationStore.setState((state) => ({
      pending: {
        ...state.pending,
        wallThicknessMeters: 0.5,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 23,
      },
    }));
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const job = harness.pipeline.generate({
      ...snapshot,
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [{ id: "key-anchor", kind: "objective-location" }],
          objectives: [
            {
              id: "key",
              anchorId: "key-anchor",
              required: true,
              dependencies: [],
            },
          ],
          portals: [],
          exitDependencies: ["key"],
        },
      },
    });
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome).toMatchObject({ status: "complete" });
    if (outcome.status !== "complete")
      throw new Error("Expected verified candidate");
    const { candidate } = outcome;
    expect(candidate.objectiveLocations).toEqual([
      expect.objectContaining({ id: "key", required: true }),
    ]);
    if (!candidate.progression)
      throw new Error("Expected selected progression configuration");
    expect(candidate.completionRoute).toMatchObject({
      status: "complete",
      provenance: candidate.verification.provenance,
      steps: expect.arrayContaining([
        expect.objectContaining({
          kind: "objective-action",
          objectiveId: "key",
        }),
      ]),
    });
    const reconstructed = validatePhysicalCandidate(
      candidate.topology,
      candidate.geometry,
      snapshot.config.minimumPassageWidthMeters,
    );
    expect(reconstructed.status).toBe("valid");
    if (!reconstructed.validatedNavigation)
      throw new Error(
        "Expected physical navigation reconstructed from geometry",
      );
    const independentlyVerified = verifySolvability(
      reconstructed.validatedNavigation,
      candidate.progression,
    );
    expect(independentlyVerified.status).toBe("solvable");
    if (independentlyVerified.status !== "solvable")
      throw new Error("Expected independent full-progression verification");
    if (candidate.completionRoute?.status !== "complete")
      throw new Error("Expected a complete verified route");
    expect(candidate.completionRoute?.provenance).toEqual(
      independentlyVerified.provenance,
    );
    expect(candidate.completionRoute.provenance.candidateId).toBe(
      candidate.metadata.id,
    );
    const expectedActions = independentlyVerified.routeSteps
      .filter((step) => step.kind === "objective-action")
      .map((step) => step.objectiveId);
    expect(
      candidate.completionRoute.steps
        .filter((step) => step.kind === "objective-action")
        .map((step) => step.objectiveId),
    ).toEqual(expectedActions);
    for (const objective of candidate.objectiveLocations) {
      const action = candidate.completionRoute.steps.find(
        (step) =>
          step.kind === "objective-action" && step.objectiveId === objective.id,
      );
      expect(action).toMatchObject({ position: objective.position });
    }
    expect(
      candidate.verification.provenance?.anchorMappingFingerprint,
    ).not.toBe(null);
    expect(candidate.completionRoute.provenance.anchorMappingFingerprint).toBe(
      candidate.verification.provenance?.anchorMappingFingerprint,
    );
    const expectedMovements = independentlyVerified.routeSteps.filter(
      (step) => step.kind === "movement",
    );
    const routePassages = candidate.completionRoute.steps.filter(
      (step) => step.kind === "passage",
    );
    expect(routePassages.map(({ connectionId }) => connectionId)).toEqual(
      expectedMovements.map(({ connectionId }) => connectionId),
    );
    const routeLocations = new Map(
      reconstructed.validatedNavigation.routeLocations.map((location) => [
        location.id,
        location,
      ]),
    );
    const physicalPassages = new Map(
      reconstructed.validatedNavigation.routePassages.map((passage) => [
        passage.connectionId,
        passage,
      ]),
    );
    const physicalConnections = new Map(
      reconstructed.validatedNavigation.connections.map((connection) => [
        connection.id,
        connection,
      ]),
    );
    for (const [index, movement] of expectedMovements.entries()) {
      const passageStep = routePassages[index];
      const connection = physicalConnections.get(movement.connectionId);
      const passage = physicalPassages.get(movement.connectionId);
      if (!passageStep || !connection || !passage)
        throw new Error(
          "Route passage is absent from reconstructed navigation",
        );
      const forward =
        connection.fromRegionId === movement.fromRegionId &&
        connection.toRegionId === movement.toRegionId;
      const fromLocationId = forward
        ? passage.fromLocationId
        : passage.toLocationId;
      const toLocationId = forward
        ? passage.toLocationId
        : passage.fromLocationId;
      const from = routeLocations.get(fromLocationId);
      const to = routeLocations.get(toLocationId);
      if (!from || !to)
        throw new Error("Reconstructed passage locations are missing");
      expect(passageStep.waypoints).toEqual([from.position, to.position]);
      expect(passageStep.distanceMeters).toBeCloseTo(passage.distanceMeters);
    }
    for (const step of candidate.completionRoute.steps) {
      if (step.kind === "objective-action") continue;
      if (step.kind === "travel") {
        const physicalTravel =
          reconstructed.validatedNavigation.routeTravel.find(
            (travel) =>
              JSON.stringify(travel.waypoints) ===
              JSON.stringify(step.waypoints),
          );
        expect(physicalTravel).toBeDefined();
        if (!physicalTravel)
          throw new Error(
            "Travel route is absent from reconstructed navigation",
          );
        expect(step.distanceMeters).toBeCloseTo(physicalTravel.distanceMeters);
      } else {
        expect(
          reconstructed.validatedNavigation.connections.some(
            ({ id }) => id === step.connectionId,
          ),
        ).toBe(true);
      }
    }
    expect(
      candidate.completionRoute.steps.reduce(
        (sum, step) =>
          sum + (step.kind === "objective-action" ? 0 : step.distanceMeters),
        0,
      ),
    ).toBeCloseTo(candidate.completionRoute.distanceMeters);
    expect(candidate.modificationCandidates).toMatchObject({
      status: "incomplete",
      reason: expect.stringContaining("resource limit"),
    });
    expect(candidate.modificationCandidates.entries.length).toBeGreaterThan(0);
    expect(candidate.modificationCandidates.entries[0].impact.status).toBe(
      "complete",
    );
    const provenanceBoundImpact = candidate.modificationCandidates.entries.find(
      ({ impact }) =>
        impact.status === "complete" &&
        impact.baseline.physicalValidation.status === "valid" &&
        impact.modified.physicalValidation.status === "valid" &&
        (impact.baseline.verification?.status === "solvable" ||
          impact.baseline.verification?.status === "unsolvable") &&
        (impact.modified.verification?.status === "solvable" ||
          impact.modified.verification?.status === "unsolvable"),
    );
    expect(provenanceBoundImpact).toBeDefined();
    if (
      !provenanceBoundImpact ||
      provenanceBoundImpact.impact.status !== "complete"
    )
      throw new Error(
        "Expected a physically revalidated modification candidate",
      );
    const impact = provenanceBoundImpact.impact;
    const baselineNavigation =
      impact.baseline.physicalValidation.validatedNavigation;
    const modifiedNavigation =
      impact.modified.physicalValidation.validatedNavigation;
    if (
      !baselineNavigation ||
      !modifiedNavigation ||
      !impact.baseline.verification ||
      !impact.modified.verification
    )
      throw new Error("Expected complete state-specific impact evidence");
    expect(baselineNavigation.candidateId).toBe(candidate.metadata.id);
    expect(impact.baseline.verification.provenance?.candidateId).toBe(
      candidate.metadata.id,
    );
    expect(modifiedNavigation.candidateId).toBe(
      impact.modifiedGeometry.levelId,
    );
    expect(impact.modified.verification.provenance?.candidateId).toBe(
      impact.modifiedGeometry.levelId,
    );
    expect(impact.candidateOverlay.role).toBe("informational");
    expect(impact.candidateOverlay.geometry).toEqual(impact.modifiedGeometry);
    expect(impact.modifiedGeometry.solidRegions).toEqual(
      candidate.geometry.solidRegions,
    );
    expect(candidate.geometry).toEqual(harness.published[0].geometry);
  });

  it("publishes verified completion-route geometry for a selected candidate", async () => {
    const harness = makeHarness(1);
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const job = harness.pipeline.generate({
      ...snapshot,
      chambers: snapshot.chambers.map((chamber) => ({
        ...chamber,
        enabled: false,
      })),
      config: {
        ...snapshot.config,
        strategy: "generate-once",
        widthMeters: 40,
        depthMeters: 40,
        targetTopologyNodes: 16,
      },
    });
    const request = harness.workers[0].requests[0];
    if (!request)
      throw new Error(
        `Expected generation request: ${JSON.stringify(await job)}`,
      );
    const result = builtCandidate(request.payload);
    if (!result.geometry) throw new Error("Expected constructed geometry");
    harness.workers[0].complete(request, result);
    const outcome = await job;
    expect(
      outcome,
      outcome.status === "failed" ? outcome.message : "",
    ).toMatchObject({
      status: "complete",
      candidate: {
        metadata: { verificationStatus: "solvable", fullyVerified: true },
        completionRoute: { status: "complete" },
      },
    });
    expect(harness.published).toHaveLength(1);
  });

  it("generates a 400-node candidate with both default chambers", async () => {
    const harness = makeHarness(1);
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const job = harness.pipeline.generate({
      ...snapshot,
      config: {
        ...snapshot.config,
        strategy: "generate-once",
        widthMeters: 160,
        depthMeters: 80,
        targetTopologyNodes: 400,
      },
    });
    const request = harness.workers[0].requests[0];
    if (!request)
      throw new Error(
        `Expected generation request: ${JSON.stringify(await job)}`,
      );
    const allocation = request.payload.allocation;
    if (!allocation) throw new Error("Expected physical allocation");
    expect(allocation.activeNodeCount).toBeGreaterThanOrEqual(400);
    expect(allocation.widthMeters).toBeGreaterThanOrEqual(120);
    expect(allocation.depthMeters).toBeGreaterThanOrEqual(60);
    expect(allocation.chambers.map((room) => room.areaMetersSquared)).toEqual([
      16, 36,
    ]);
    expect(allocation.widthMeters / allocation.depthMeters).toBeGreaterThan(
      1.5,
    );
    expect(allocation.widthMeters / allocation.depthMeters).toBeLessThan(2.5);
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome).toMatchObject({
      status: "complete",
      candidate: {
        metadata: { verificationStatus: "solvable", fullyVerified: true },
      },
    });
  }, 60_000);

  it("calculates structural complexity when required objectives share a location", async () => {
    const harness = makeHarness(1);
    setSmallCandidateConfiguration();
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const job = harness.pipeline.generate({
      ...snapshot,
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [{ id: "shared", kind: "objective-location" }],
          objectives: [
            {
              id: "first",
              anchorId: "shared",
              required: true,
              dependencies: [],
            },
            {
              id: "second",
              anchorId: "shared",
              required: true,
              dependencies: [],
            },
          ],
          portals: [],
          exitDependencies: [],
        },
      },
    });
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome.status).toBe("complete");
    if (outcome.status !== "complete")
      throw new Error("Expected a verified candidate.");
    expect(outcome.candidate.structuralComplexity.status).toBe("complete");
  });

  it("normalizes absent progression for Optimize for Preferences", async () => {
    const harness = makeHarness(1);
    setSmallCandidateConfiguration();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, strategy: "optimize-preferences" },
      progressionInput: { status: "absent" },
    });
    await Promise.resolve();
    await Promise.resolve();
    const request = harness.workers[0].requests[0];
    if (!request) throw new Error("Expected normalized generation request.");
    expect(request.payload.configuration.progressionInput).toEqual({
      status: "configured",
      configuration: {
        schemaVersion: 1,
        mode: "unordered",
        anchors: [],
        objectives: [],
        portals: [],
        exitDependencies: [],
      },
    });
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome.status).not.toBe("failed");
    expect(harness.published[0]?.configuration.progressionInput.status).toBe(
      "configured",
    );
  });

  it.each([
    ["fast", 10],
    ["balanced", 50],
    ["thorough", 200],
  ] as const)(
    "uses the %s optimization budget",
    async (effort, expectedCandidates) => {
      const harness = makeHarness(null);
      const snapshot = useConfigurationStore.getState().snapshotPending();
      const job = harness.pipeline.generate({
        ...snapshot,
        config: {
          ...snapshot.config,
          strategy: "optimize-preferences",
          effort,
        },
        progressionInput: {
          status: "configured",
          configuration: {
            schemaVersion: 1,
            mode: "unordered",
            anchors: [],
            objectives: [],
            portals: [],
            exitDependencies: [],
          },
        },
      });

      expect(harness.workers[0].requests[0]?.payload.totalCandidates).toBe(
        expectedCandidates,
      );
      expect(harness.pipeline.cancel()).toBe(true);
      expect(await job).toMatchObject({
        status: "incomplete",
        reason: "cancelled",
      });
    },
  );

  it("evaluates exactly one candidate for Generate Once", async () => {
    const harness = makeHarness(2);
    const job = harness.pipeline.generate(
      useConfigurationStore.getState().snapshotPending(),
    );

    expect(harness.workers[0].requests).toHaveLength(1);
    expect(harness.workers[1].requests).toHaveLength(0);
    completeRequest(harness.workers[0]);

    const outcome = await job;
    expect(outcome).toMatchObject({ status: "complete" });
    if (outcome.status !== "complete")
      throw new Error("Expected generated candidate");
    const { geometry, topology } = outcome.candidate;
    expect(outcome.candidate.metadata).toMatchObject({
      verificationScope: "navigation-reachability",
      fullyVerified: false,
    });
    expect(
      outcome.candidate.verification.provenance?.progressionFingerprint,
    ).toBeNull();
    const perimeterWall = geometry.walls.find(
      (wall) =>
        wall.kind === "straight" &&
        wall.start.x === wall.end.x &&
        wall.start.x - wall.thicknessMeters / 2 === 0,
    );
    expect(perimeterWall).toBeDefined();
    if (!perimeterWall) throw new Error("Expected physical west boundary");
    expect(validatePhysicalCandidate(topology, geometry, 1).status).toBe(
      "valid",
    );
    expect(
      validatePhysicalCandidate(
        topology,
        {
          ...geometry,
          walls: geometry.walls.filter((wall) => wall.id !== perimeterWall.id),
        },
        1,
      ).status,
    ).toBe("invalid");
  });

  it("publishes deterministic randomized and same-wall endpoints with a 2 m corridor and disabled chambers", async () => {
    const harness = makeHarness(1);
    const pending = useConfigurationStore.getState().snapshotPending();
    const baseConfiguration: ConfigurationSnapshot = {
      ...pending,
      config: {
        ...pending.config,
        seedMode: "fixed",
        seed: "production-endpoint-seed",
        widthMeters: 10,
        depthMeters: 10,
        wallThicknessMeters: 0.5,
        constructionIncrementMeters: null,
        uniformCorridorWidthMeters: 2,
        targetTopologyNodes: 4,
      },
      chambers: pending.chambers.map((chamber) => ({
        ...chamber,
        enabled: false,
      })),
    };

    const generate = async (configuration: ConfigurationSnapshot) => {
      const requestCounts = new Map(
        harness.workers.map((worker) => [worker, worker.requests.length]),
      );
      const job = harness.pipeline.generate(configuration);
      const worker = harness.workers.find(
        (candidateWorker) =>
          candidateWorker.requests.length >
          (requestCounts.get(candidateWorker) ?? 0),
      );
      if (!worker)
        throw new Error("Expected production candidate worker request.");
      const request = worker.requests[worker.requests.length - 1];
      if (!request)
        throw new Error("Expected production candidate worker request data.");
      worker.complete(request, builtCandidate(request.payload));
      return job;
    };
    const randomized = {
      ...baseConfiguration,
      config: {
        ...baseConfiguration.config,
        entrancePlacement: {
          wall: "random" as const,
          position: "random" as const,
        },
        exitPlacement: { wall: "random" as const, position: "random" as const },
      },
    };

    const firstRandomized = await generate(randomized);
    const secondRandomized = await generate(randomized);
    expect(firstRandomized.status).toBe("complete");
    expect(secondRandomized.status).toBe("complete");
    if (
      firstRandomized.status !== "complete" ||
      secondRandomized.status !== "complete"
    )
      return;
    expect(firstRandomized.candidate.geometry.endpointPlacement).toEqual(
      secondRandomized.candidate.geometry.endpointPlacement,
    );
    expect(firstRandomized.candidate.metadata.id).toBe(
      secondRandomized.candidate.metadata.id,
    );
    expect(
      firstRandomized.candidate.geometry.gridAllocation?.corridorWidthMeters,
    ).toBe(2);
    expect(firstRandomized.candidate.geometry.chambers).toEqual([]);

    const sameWall = {
      ...baseConfiguration,
      config: {
        ...baseConfiguration.config,
        entrancePlacement: {
          wall: "north" as const,
          position: "start" as const,
        },
        exitPlacement: { wall: "north" as const, position: "end" as const },
      },
    };
    const sameWallOutcome = await generate(sameWall);
    expect(sameWallOutcome.status).toBe("complete");
    if (sameWallOutcome.status !== "complete") return;
    const { entrance, exit, endpointPlacement } =
      sameWallOutcome.candidate.geometry;
    expect(entrance.wall).toBe("north");
    expect(exit.wall).toBe("north");
    expect(entrance.connectedRegionId).not.toBe(exit.connectedRegionId);
    expect(endpointPlacement?.resolved.entrance.nodeId).not.toBe(
      endpointPlacement?.resolved.exit.nodeId,
    );
    expect(
      validatePhysicalCandidate(
        sameWallOutcome.candidate.topology,
        sameWallOutcome.candidate.geometry,
        sameWall.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");

    const requestCount = harness.workers.reduce(
      (count, worker) => count + worker.requests.length,
      0,
    );
    const conflict = await harness.pipeline.generate({
      ...baseConfiguration,
      config: {
        ...baseConfiguration.config,
        entrancePlacement: { wall: "north", position: "middle" },
        exitPlacement: { wall: "north", position: "middle" },
      },
    });
    expect(conflict.status).toBe("failed");
    expect(
      harness.workers.reduce(
        (count, worker) => count + worker.requests.length,
        0,
      ),
    ).toBe(requestCount);
  });

  it("applies the submitted ordinary-width cap in deterministic production allocations", async () => {
    const harness = makeHarness(1);
    const pending = useConfigurationStore.getState().snapshotPending();
    const maximumWidth = 1.5;
    const configuration: ConfigurationSnapshot = {
      ...pending,
      config: {
        ...pending.config,
        seedMode: "fixed",
        seed: "production-ordinary-width-cap",
        topology: "maze",
        widthMeters: 12,
        depthMeters: 12,
        wallThicknessMeters: 0.5,
        minimumPassageWidthMeters: 1,
        maximumOrdinaryCorridorWidthMeters: maximumWidth,
        uniformCorridorWidthMeters: null,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 16,
      },
      chambers: pending.chambers.map((chamber) => ({
        ...chamber,
        enabled: false,
      })),
    };

    const generate = async () => {
      const requestCounts = new Map(
        harness.workers.map((worker) => [worker, worker.requests.length]),
      );
      const job = harness.pipeline.generate(configuration);
      const worker = harness.workers.find(
        (candidateWorker) =>
          candidateWorker.requests.length >
          (requestCounts.get(candidateWorker) ?? 0),
      );
      if (!worker)
        throw new Error("Expected production candidate worker request.");
      const request = worker.requests[worker.requests.length - 1];
      if (!request)
        throw new Error("Expected pending production worker request.");
      expect(request.payload.configuration.config).toEqual(
        configuration.config,
      );
      worker.complete(request, builtCandidate(request.payload));
      const outcome = await job;
      expect(
        harness.workers.reduce(
          (count, candidateWorker) => count + candidateWorker.requests.length,
          0,
        ),
      ).toBeGreaterThan(
        [...requestCounts.values()].reduce(
          (total, previousCount) => total + previousCount,
          0,
        ),
      );
      return outcome;
    };

    const first = await generate();
    const repeated = await generate();
    expect(first.status).toBe("complete");
    expect(repeated.status).toBe("complete");
    if (first.status !== "complete" || repeated.status !== "complete") return;
    const firstAllocation = first.candidate.geometry.gridAllocation;
    const repeatedAllocation = repeated.candidate.geometry.gridAllocation;
    if (!firstAllocation || !repeatedAllocation)
      throw new Error("Expected physical allocations in both worker results.");
    const firstWidthRange = firstAllocation.corridorWidthRangeMeters;
    const repeatedWidthRange = repeatedAllocation.corridorWidthRangeMeters;
    if (!firstWidthRange || !repeatedWidthRange)
      throw new Error("Expected measured width ranges in both allocations.");
    expect(firstWidthRange[1]).toBeLessThanOrEqual(maximumWidth);
    expect(repeatedWidthRange).toEqual(firstWidthRange);
    expect(repeated.candidate.topology.edges).toEqual(
      first.candidate.topology.edges,
    );
    expect(
      validatePhysicalCandidate(
        first.candidate.topology,
        first.candidate.geometry,
        configuration.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
  });

  it("publishes a physically verified 100-node candidate with both default chambers", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...DEFAULT_MAZE_CONFIG },
    });
    expect(harness.workers[0].requests).toHaveLength(1);
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(
      outcome,
      outcome.status === "failed" ? outcome.message : "",
    ).toMatchObject({ status: "complete" });
    if (outcome.status !== "complete")
      throw new Error("Expected generated candidate");
    expect(outcome.candidate.topology.nodes.length).toBeGreaterThanOrEqual(100);
    expect(
      outcome.candidate.geometry.chambers
        .map((chamber) => chamber.areaMetersSquared)
        .sort((a, b) => a - b),
    ).toEqual([16, 36]);
    for (const endpoint of [
      outcome.candidate.geometry.entrance,
      outcome.candidate.geometry.exit,
    ]) {
      expect(
        outcome.candidate.topology.nodes.find(
          (node) => node.id === endpoint.connectedRegionId,
        )?.kind,
      ).toBe("corridor");
    }
    expect(
      validatePhysicalCandidate(
        outcome.candidate.topology,
        outcome.candidate.geometry,
        snapshot.config.minimumPassageWidthMeters,
      ).status,
    ).toBe("valid");
    expect(outcome.candidate.metadata.verificationStatus).toBe("solvable");
  }, 60_000);

  it("publishes the submitted snapshot without overwriting newer pending edits", async () => {
    const harness = makeHarness(1);
    const result = harness.pipeline.generate(
      useConfigurationStore.getState().snapshotPending(),
    );
    const firstRequest = harness.workers[0].requests[0];

    useConfigurationStore.getState().setPending({ widthMeters: 80 });
    harness.workers[0].complete(
      firstRequest,
      builtCandidate(firstRequest.payload),
    );

    const outcome = await result;

    expect(
      outcome,
      outcome.status === "failed" ? outcome.message : "",
    ).toMatchObject({
      status: "complete",
    });
    expect(harness.published).toHaveLength(1);
    expect(harness.published[0].configuration.config.widthMeters).toBe(40);
    expect(harness.published[0].configuration.editRevision).toBe(0);
    expect(outcome.status === "complete" ? outcome.jobRevision : -1).toBe(0);
    expect(useConfigurationStore.getState().editRevision).toBe(1);
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(80);
    expect(
      useConfigurationStore.getState().renderedSnapshot?.config.widthMeters,
    ).toBe(40);
    expect(useApplicationStore.getState().renderedCandidate?.geometry).toEqual(
      harness.published[0].geometry,
    );
    expect(
      useApplicationStore.getState().renderedCandidate?.metadata,
    ).toMatchObject({
      verificationStatus: "solvable",
      verificationScope: "navigation-reachability",
      fullyVerified: false,
    });
    expect(
      useApplicationStore.getState().renderedCandidate?.metadata
        .verificationProvenance?.progressionFingerprint,
    ).toBeNull();
    expect(
      useApplicationStore.getState().renderedCandidate?.metadata
        .verificationProvenance,
    ).toMatchObject({
      candidateId:
        useApplicationStore.getState().renderedCandidate?.geometry.levelId,
      algorithmVersion: "finite-state-verifier-v7",
    });
    expect(
      useApplicationStore.getState().renderedCandidate?.structuralComplexity
        .status,
    ).toBe("complete");
    expect(harness.progress[harness.progress.length - 1]).toMatchObject({
      candidateStatus: "selected",
      candidateCounts: { screened: 1, selected: 1 },
    });
  });

  it("does not publish geometry with an unintended physical shortcut", async () => {
    const harness = makeHarness(1);
    const job = harness.pipeline.generate(
      useConfigurationStore.getState().snapshotPending(),
    );
    const worker = harness.workers[0];
    const request = worker.requests[0];
    const invalidCandidate = builtCandidate(request.payload);
    if (!invalidCandidate.geometry)
      throw new Error("Expected the reference candidate to construct.");
    invalidCandidate.geometry.walls = [];
    worker.complete(request, invalidCandidate);

    const outcome = await job;

    expect(outcome).toMatchObject({ status: "failed" });
    expect(outcome.status === "failed" ? outcome.message : "").toContain(
      "unintended shortcut",
    );
    expect(harness.published).toHaveLength(0);
    expect(useApplicationStore.getState().renderedDesignId).toBeNull();
  });

  it("derives worker dimensions from the submitted structural target", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const targetSnapshot = {
      ...snapshot,
      config: { ...snapshot.config, targetTopologyNodes: 17 },
    };
    const job = harness.pipeline.generate(targetSnapshot);
    const request = harness.workers[0].requests[0];

    expect(request.payload.allocation?.activeNodeCount).toBeGreaterThanOrEqual(
      17,
    );
    completeRequest(harness.workers[0]);
    const outcome = await job;

    expect(outcome).toMatchObject({ status: "complete" });
    if (outcome.status !== "complete") return;
    const allocation = request.payload.allocation;
    if (!allocation) throw new Error("Expected topology allocation");
    expect(outcome.candidate.topology.nodes).toHaveLength(
      allocation.activeNodeCount,
    );
    expect(outcome.candidate.metadata.id).toBe(
      outcome.candidate.geometry.levelId,
    );
  });

  it("rejects invalid progression input before scheduling and never treats it as absent", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const outcome = await harness.pipeline.generate({
      ...snapshot,
      progressionInput: {
        status: "invalid",
        raw: "{",
        message: "Progression configuration must be valid JSON.",
      },
    });

    expect(outcome).toMatchObject({ status: "failed" });
    expect(outcome.status === "failed" ? outcome.message : "").toContain(
      "valid JSON",
    );
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
    expect(harness.published).toHaveLength(0);
  });

  it("maps configured progression through validated navigation and binds it to verification provenance", async () => {
    const harness = makeHarness(1);
    setSmallCandidateConfiguration();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, strategy: "optimize-preferences" },
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [
            { id: "goal-anchor", kind: "objective-location" },
            { id: "gate-anchor", kind: "portal-location" },
          ],
          objectives: [
            {
              id: "goal",
              anchorId: "goal-anchor",
              required: true,
              dependencies: [],
            },
          ],
          portals: [
            {
              id: "gate",
              anchorId: "gate-anchor",
              type: "ordinary",
              dependencies: [],
            },
          ],
          exitDependencies: ["goal"],
        },
      },
    });
    const request = harness.workers[0].requests[0];
    if (!request)
      throw new Error("Configured progression should schedule a candidate.");
    const result = builtCandidate(request.payload);
    expect(result.anchorMappings).toHaveLength(2);
    harness.workers[0].complete(request, result);

    const outcome = await job;

    expect(outcome, JSON.stringify(outcome)).toMatchObject({
      status: "complete",
    });
    if (outcome.status !== "complete") return;
    expect(outcome.candidate.metadata).toMatchObject({
      verificationScope: "full-progression",
      fullyVerified: true,
      verificationProvenance: {
        progressionSchemaVersion: 1,
        anchorMappingFingerprint: expect.stringMatching(/^[a-f0-9]{16}$/),
      },
    });
    expect(
      outcome.candidate.verification.provenance?.progressionFingerprint,
    ).toMatch(/^[a-f0-9]{16}$/);
    const saved = parseProjectJson(
      serializeProjectJson(outcome.candidate, outcome.configuration),
    );
    if (!saved.candidate) throw new Error("Expected persisted candidate");
    const restored = await revalidateProjectCandidate(
      saved.candidate,
      saved.snapshot,
    );
    expect(restored.geometry).toEqual(outcome.candidate.geometry);
    expect(restored.progression).toEqual(outcome.candidate.progression);
  });

  it("rejects project imports when BFS includes an ordinary portal absent from exact-canonical evidence", async () => {
    const harness = makeHarness(1);
    setSmallCandidateConfiguration();
    const pending = useConfigurationStore.getState().snapshotPending();
    const configuration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [{ id: "ordinary-anchor", kind: "portal-location" }],
      objectives: [],
      portals: [
        {
          id: "ordinary",
          anchorId: "ordinary-anchor",
          type: "ordinary",
          dependencies: [],
        },
      ],
      exitDependencies: [],
    };
    const snapshot: ConfigurationSnapshot = {
      ...pending,
      progressionInput: {
        status: "configured",
        configuration,
      },
    };
    const job = harness.pipeline.generate(snapshot);
    completeRequest(harness.workers[0]);
    const outcome = await job;
    expect(outcome.status).toBe("complete");
    if (outcome.status !== "complete")
      throw new Error("Expected a generated ordinary-portal candidate.");
    const candidate = outcome.candidate;
    const progression = candidate.progression;
    if (!progression)
      throw new Error("Expected resolved ordinary-portal progression.");
    const portalConnection = candidate.navigation.connections.find(
      ({ portalId }) => portalId === "ordinary",
    );
    if (!portalConnection)
      throw new Error("Expected the validated ordinary-portal connection.");
    const bfs = verifySolvability(candidate.navigation, progression);
    expect(bfs.status).toBe("solvable");
    if (bfs.status !== "solvable")
      throw new Error("Expected a BFS solvability witness.");
    expect(
      bfs.routeSteps.some(
        (step) =>
          step.kind === "movement" && step.connectionId === portalConnection.id,
      ),
    ).toBe(true);
    const exact = verifiedCompletionRoute.buildVerifiedCompletionRoute(
      candidate.navigation,
      progression,
    );
    expect(exact.status).toBe("complete");
    if (exact.status !== "complete")
      throw new Error("Expected exact canonical route evidence.");
    expect(
      exact.steps.some(
        (step) =>
          step.kind === "passage" && step.connectionId === portalConnection.id,
      ),
    ).toBe(true);
    const mockedExact = {
      ...exact,
      steps: exact.steps.filter(
        (step) =>
          step.kind !== "passage" || step.connectionId !== portalConnection.id,
      ),
    };
    const routeSpy = vi
      .spyOn(verifiedCompletionRoute, "buildVerifiedCompletionRoute")
      .mockReturnValue(mockedExact);
    try {
      await expect(
        revalidateProjectCandidate(candidate, outcome.configuration),
      ).rejects.toThrow(
        "Project ordinary portal ordinary is not on the canonical completion route.",
      );
    } finally {
      routeSpy.mockRestore();
    }
  });

  it("selects the highest independently validated shortcut benefit within the deterministic placement bound", () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const progressionConfiguration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [{ id: "secret-anchor", kind: "portal-location" }],
      objectives: [],
      portals: [
        {
          id: "secret-shortcut",
          anchorId: "secret-anchor",
          type: "secret",
          dependencies: [],
        },
      ],
      exitDependencies: [],
    };
    const configuration: ConfigurationSnapshot = {
      ...snapshot,
      config: { ...snapshot.config, seed: "placement-savings-ranking" },
      progressionInput: {
        status: "configured",
        configuration: progressionConfiguration,
      },
    };
    const dimensions = deriveTopologyDimensions(configuration);
    if (dimensions.status !== "selected")
      throw new Error("Expected physical allocation for portal ranking.");
    const payload: CandidateBuildPayload = {
      configuration,
      candidateIndex: 0,
      rows: dimensions.rows,
      columns: dimensions.columns,
      allocation: dimensions.allocation,
      totalCandidates: 1,
    };
    const result = builtCandidate(payload);
    if (!result.geometry) {
      throw new Error(
        `Expected an eligible physical shortcut: ${JSON.stringify(result.issues)}`,
      );
    }
    const progression = {
      progressionMode: "unordered" as const,
      objectives: [],
      exitDependencies: [],
    };
    const alternatives = enumerateTypedPortalPlacementAlternatives(
      progressionConfiguration,
      result.topology,
      "secret-shortcut",
      result.seed,
      new Set(),
      8,
    );
    const evaluated = alternatives.flatMap((alternative) => {
      const construction = constructAllocatedGeometry(
        result.topology,
        configuration.config,
        dimensions.allocation,
        [alternative.assignment],
      );
      if (!construction.geometry) return [];
      const physical = validatePhysicalCandidate(
        result.topology,
        construction.geometry,
        configuration.config.minimumPassageWidthMeters,
      );
      if (!physical.validatedNavigation) return [];
      const assessment = assessCounterfactualPortalBenefit(
        physical.validatedNavigation,
        { id: "secret-shortcut" },
        progression,
      );
      return assessment.status === "eligible"
        ? [{ alternative, assessment }]
        : [];
    });
    const expected = [...evaluated].sort(
      (left, right) =>
        compareTypedPortalSavings(left.assessment, right.assessment) ||
        (left.alternative.mapping.passageId <
        right.alternative.mapping.passageId
          ? -1
          : left.alternative.mapping.passageId >
              right.alternative.mapping.passageId
            ? 1
            : 0),
    )[0];
    if (!expected)
      throw new Error(
        "Reference alternatives did not contain an eligible route.",
      );
    const selected = result.anchorMappings.find(
      (mapping) =>
        mapping.kind === "portal-location" &&
        mapping.portalId === "secret-shortcut",
    );

    expect(alternatives.length).toBeLessThanOrEqual(8);
    expect(
      new Set(
        evaluated.map(
          ({ assessment }) =>
            (assessment.unavailableDistanceMeters ?? 0) -
            (assessment.availableDistanceMeters ?? 0),
        ),
      ).size,
    ).toBeGreaterThan(1);
    expect(selected).toEqual(expected.alternative.mapping);
  });

  it("ranks only fully verified candidates by difficulty score and candidate-ID tie-break", async () => {
    const harness = makeHarness(2);
    setSmallCandidateConfiguration();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const configuration = {
      ...snapshot,
      config: { ...snapshot.config, strategy: "optimize-preferences" as const },
      progressionInput: {
        status: "configured" as const,
        configuration: {
          schemaVersion: 1 as const,
          mode: "unordered" as const,
          anchors: [],
          objectives: [],
          portals: [],
          exitDependencies: [],
        },
      },
    };
    const job = harness.pipeline.generate(configuration);
    const requests = harness.workers.map((worker) => worker.requests[0]);
    const scores = requests
      .map((request) => {
        if (!request)
          throw new Error("Both optimization candidates should be scheduled.");
        const result = builtCandidate(request.payload);
        if (!result.geometry)
          throw new Error("Expected each optimization candidate to construct.");
        const physical = validatePhysicalCandidate(
          result.topology,
          result.geometry,
          configuration.config.minimumPassageWidthMeters,
        );
        if (!physical.validatedNavigation)
          throw new Error("Expected physical validation to pass.");
        const progression = {
          progressionMode: "unordered" as const,
          objectives: [],
          exitDependencies: [],
          provenance: { schemaVersion: 1 as const, anchorMappings: [] },
        };
        const verification = verifySolvability(
          physical.validatedNavigation,
          progression,
        );
        if (verification.status !== "solvable") {
          throw new Error(
            "Expected explicit empty progression to be solvable.",
          );
        }
        const evidence = buildValidatedDifficultyEvidence(
          physical.validatedNavigation,
          progression,
          verification,
        );
        if (evidence.status !== "complete")
          throw new Error("Expected complete difficulty evidence.");
        const metrics = analyzeDifficultyMetrics(evidence.evidence);
        if (metrics.status !== "complete")
          throw new Error("Expected complete difficulty metrics.");
        const score = scoreDifficulty(metrics.raw);
        if (score.status !== "scored")
          throw new Error("Expected valid difficulty score.");
        return { candidateId: result.geometry.levelId, score: score.score };
      })
      .sort(compareDifficultyRankEntries);

    expect(scores[0].score).toBe(scores[1].score);
    expect(scores[0].candidateId < scores[1].candidateId).toBe(true);
    requests.forEach((request, index) => {
      if (!request)
        throw new Error("Both optimization candidates should be scheduled.");
      harness.workers[index].complete(request, builtCandidate(request.payload));
    });
    const outcome = await job;

    expect(outcome).toMatchObject({ status: "complete" });
    if (outcome.status !== "complete") return;
    expect(outcome.candidate.metadata.id).toBe(scores[0].candidateId);
    expect(outcome.candidate.metadata).toMatchObject({
      verificationScope: "full-progression",
      fullyVerified: true,
    });
    expect(harness.published).toHaveLength(1);
    expect(harness.progress[harness.progress.length - 1]).toMatchObject({
      candidateStatus: "selected",
      candidateCounts: {
        screened: 2,
        scopeProvenanceVerified: 2,
        selected: 1,
      },
    });
  });

  it("uses submitted weights from immutable snapshots when ranking candidates", async () => {
    setSmallCandidateConfiguration();
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const weights = {
      minimumCompletionDistance: 100,
      decisionComplexity: 0,
      requiredBacktracking: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    };
    const harness = makeHarness(2);
    const first = harness.pipeline.generate({
      ...snapshot,
      difficultyWeights: weights,
    });
    weights.minimumCompletionDistance = 0;
    weights.decisionComplexity = 100;
    completeRequest(harness.workers[1]);
    completeRequest(harness.workers[0]);
    const distanceWinner = await first;
    expect(distanceWinner.status).toBe("complete");
    if (distanceWinner.status !== "complete")
      throw new Error("Expected distance-ranked candidate.");
    expect(distanceWinner.candidate.metadata.seed).toBeOneOf([
      `${snapshot.config.seed}:candidate:0`,
      `${snapshot.config.seed}:candidate:1`,
    ]);
    expect(
      distanceWinner.configuration.difficultyWeights.minimumCompletionDistance,
    ).toBe(100);

    const second = harness.pipeline.generate({
      ...snapshot,
      difficultyWeights: weights,
    });
    completeRequest(harness.workers[0], 1);
    completeRequest(harness.workers[1], 1);
    const decisionWinner = await second;
    expect(decisionWinner.status).toBe("complete");
    if (decisionWinner.status !== "complete")
      throw new Error("Expected decision-ranked candidate.");
    expect(decisionWinner.candidate.metadata.seed).toBeOneOf([
      `${snapshot.config.seed}:candidate:0`,
      `${snapshot.config.seed}:candidate:1`,
    ]);
    expect(distanceWinner.candidate.difficulty?.score.inputWeights).toEqual({
      minimumCompletionDistance: 100,
      decisionComplexity: 0,
      requiredBacktracking: 0,
      misleadingBranches: 0,
      progressionComplexity: 0,
    });
    expect(decisionWinner.candidate.difficulty?.score.inputWeights).toEqual(
      weights,
    );
  });

  it("rejects invalid submitted weights before scheduling candidates", async () => {
    const harness = makeHarness(2);
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const outcome = await harness.pipeline.generate({
      ...snapshot,
      difficultyWeights: {
        minimumCompletionDistance: 0,
        decisionComplexity: 0,
        requiredBacktracking: 0,
        misleadingBranches: 0,
        progressionComplexity: 0,
      },
    });
    expect(outcome).toMatchObject({
      status: "failed",
      message: expect.stringContaining("all-zero"),
    });
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
  });

  it("returns an explicit no-qualifying-candidate result without publishing an invalid candidate", async () => {
    const harness = makeHarness(2);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, strategy: "optimize-preferences" },
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [],
          objectives: [],
          portals: [],
          exitDependencies: [],
        },
      },
    });
    const requests = harness.workers.map((worker) => worker.requests[0]);
    requests.forEach((request, index) => {
      if (!request)
        throw new Error("Both optimization candidates should be scheduled.");
      const invalid = builtCandidate(request.payload);
      if (!invalid.geometry)
        throw new Error("Expected the invalid fixture to construct first.");
      invalid.geometry.walls = [];
      harness.workers[index].complete(request, invalid);
    });

    const outcome = await job;

    expect(outcome).toMatchObject({ status: "no-qualifying-candidate" });
    expect(
      outcome.status === "no-qualifying-candidate" ? outcome.message : "",
    ).toContain("No candidate qualified for preference optimization");
    expect(harness.published).toHaveLength(0);
    expect(useApplicationStore.getState().renderedDesignId).toBeNull();
    expect(harness.progress[harness.progress.length - 1]).toMatchObject({
      candidateStatus: "no-qualifying-candidate",
      candidateCounts: { screened: 2, selected: 0 },
    });
  });

  it("filters spatially deadlocked dependent portal placements before construction", () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const progressionConfiguration = {
      schemaVersion: 1 as const,
      mode: "unordered" as const,
      anchors: [
        { id: "goal-anchor", kind: "objective-location" as const },
        { id: "gate-anchor", kind: "portal-location" as const },
      ],
      objectives: [
        {
          id: "goal",
          anchorId: "goal-anchor",
          required: true,
          dependencies: [],
        },
      ],
      portals: [
        {
          id: "gate",
          anchorId: "gate-anchor",
          type: "subgoal-dependent" as const,
          dependencies: ["goal"],
        },
      ],
      exitDependencies: ["goal"],
    };
    const candidates: CandidateBuildResult[] = [];
    for (let seedIndex = 0; seedIndex < 4; seedIndex += 1) {
      const configuration: ConfigurationSnapshot = {
        ...snapshot,
        config: {
          ...snapshot.config,
          seed: `spatial-deadlock-${seedIndex}`,
          strategy: "optimize-preferences",
        },
        progressionInput: {
          status: "configured",
          configuration: progressionConfiguration,
        },
      };
      const dimensions = deriveTopologyDimensions(configuration);
      if (dimensions.status !== "selected")
        throw new Error("Expected physical allocation");
      const payload: CandidateBuildPayload = {
        configuration,
        candidateIndex: 0,
        rows: dimensions.rows,
        columns: dimensions.columns,
        allocation: dimensions.allocation,
        totalCandidates: 1,
      };
      candidates.push(builtCandidate(payload));
    }

    expect(
      candidates.every(
        (candidate) => !requiredObjectiveIsBehindItsGate(candidate),
      ),
    ).toBe(true);
    expect(
      candidates.some((candidate) => candidate.geometry !== null),
      JSON.stringify(
        candidates.map(({ issues, portalPlacementFailure }) => ({
          issues,
          portalPlacementFailure,
        })),
      ),
    ).toBe(true);
    for (const candidate of candidates) {
      if (candidate.geometry === null) {
        expect(candidate.portalPlacementFailure).toBe("no-eligible-placement");
      }
    }
  });

  it("rejects a candidate with an unresolved anchor and continues with another candidate", async () => {
    setSmallCandidateConfiguration();
    const harness = makeHarness(2);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const job = harness.pipeline.generate({
      ...snapshot,
      config: { ...snapshot.config, strategy: "optimize-preferences" },
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [{ id: "goal-anchor", kind: "objective-location" }],
          objectives: [
            {
              id: "goal",
              anchorId: "goal-anchor",
              required: true,
              dependencies: [],
            },
          ],
          portals: [],
          exitDependencies: ["goal"],
        },
      },
    });
    const firstRequest = harness.workers[0].requests[0];
    const secondRequest = harness.workers[1].requests[0];
    if (!firstRequest || !secondRequest) {
      throw new Error(
        "Both candidates should be scheduled for anchor-isolation testing.",
      );
    }
    const first = builtCandidate(firstRequest.payload);
    const second = builtCandidate(secondRequest.payload);
    const firstMapping = first.anchorMappings[0];
    if (
      !first.geometry ||
      !firstMapping ||
      firstMapping.kind !== "objective-location"
    ) {
      throw new Error(
        "The first candidate should have a resolvable objective mapping.",
      );
    }
    const invalidMappings = [{ ...firstMapping, regionId: "missing-region" }];
    const invalidCandidateId = deriveCandidateId(
      firstRequest.payload.configuration,
      0,
      first.algorithmVersion,
      invalidMappings,
      first.geometry.solidRegions,
    );
    harness.workers[0].complete(firstRequest, {
      ...first,
      anchorMappings: invalidMappings,
      geometry: { ...first.geometry, levelId: invalidCandidateId },
    });
    harness.workers[1].complete(secondRequest, second);

    const outcome = await job;

    expect(
      outcome,
      outcome.status === "failed" ? outcome.message : "",
    ).toMatchObject({
      status: "complete",
    });
    if (outcome.status !== "complete") return;
    expect(outcome.candidate.metadata.id).toBe(
      deriveCandidateId(
        secondRequest.payload.configuration,
        1,
        outcome.candidate.metadata.algorithmVersion,
        second.anchorMappings,
        second.geometry?.solidRegions ?? [],
        second.geometry?.endpointPlacement,
      ),
    );
    expect(harness.published).toHaveLength(1);
  });

  it("reports hard-constraint infeasibility without starting worker generation", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const constrainedSnapshot = {
      ...snapshot,
      config: {
        ...snapshot.config,
        widthMeters: 3,
        depthMeters: 3,
        targetTopologyNodes: 4,
      },
    };

    const outcome = await harness.pipeline.generate(constrainedSnapshot);

    expect(outcome).toMatchObject({ status: "failed" });
    expect(outcome.status === "failed" ? outcome.message : "").toContain(
      "No rectangular topology",
    );
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
    expect(harness.published).toHaveLength(0);
  });

  it("surfaces sizing safeguards as resource exhaustion rather than infeasibility", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const resourceLimitedSnapshot = {
      ...snapshot,
      config: {
        ...snapshot.config,
        widthMeters: 160,
        depthMeters: 80,
        wallThicknessMeters: 0.0001,
        minimumPassageWidthMeters: 0.0001,
        constructionIncrementMeters: null,
        targetTopologyNodes: 4,
      },
    };

    const outcome = await harness.pipeline.generate(resourceLimitedSnapshot);

    expect(outcome).toMatchObject({
      status: "incomplete",
      reason: "resource-exhausted",
    });
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
  });

  it("reports chamber increment infeasibility before scheduling workers", async () => {
    const harness = makeHarness(1);
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const outcome = await harness.pipeline.generate({
      ...snapshot,
      config: {
        ...snapshot.config,
        widthMeters: 20,
        depthMeters: 20,
        targetTopologyNodes: 16,
      },
      chambers: snapshot.chambers.map((chamber) =>
        chamber.id === "chamber-1"
          ? { ...chamber, areaMetersSquared: 24.1 }
          : chamber,
      ),
    });

    expect(outcome).toMatchObject({
      status: "failed",
      message: expect.stringContaining("cannot be represented"),
    });
    expect(harness.workers.flatMap((worker) => worker.requests)).toHaveLength(
      0,
    );
    expect(harness.published).toHaveLength(0);
  });

  it("supersedes older jobs and publishes only the newer request", async () => {
    setSmallCandidateConfiguration();
    const harness = makeHarness(1);
    const oldJob = harness.pipeline.generate(
      optimizationSnapshot(useConfigurationStore.getState().snapshotPending()),
    );
    const oldRequests = harness.workers.flatMap((worker) =>
      worker.requests.map((request) => ({ worker, request })),
    );

    useConfigurationStore.getState().setPending({ seed: "new-seed" });
    const newJob = harness.pipeline.generate(
      optimizationSnapshot(useConfigurationStore.getState().snapshotPending()),
    );
    const oldOutcome = await oldJob;
    const newRequest = harness.workers
      .flatMap((worker) =>
        worker.requests.map((request) => ({ worker, request })),
      )
      .find(
        ({ request }) =>
          !oldRequests.some(
            (oldRequest) => oldRequest.request.revision === request.revision,
          ),
      );
    if (!newRequest) throw new Error("The new candidate should be scheduled.");

    expect(oldOutcome).toMatchObject({
      status: "incomplete",
      reason: "superseded",
    });
    expect(
      harness.progress
        .filter((progress) => progress.jobRevision === oldOutcome.jobRevision)
        .pop(),
    ).toMatchObject({ candidateStatus: "incomplete" });
    expect(
      oldRequests.every(
        ({ request }) => request.revision !== newRequest.request.revision,
      ),
    ).toBe(true);
    const newResult = builtCandidate(newRequest.request.payload);
    oldRequests.forEach(({ worker, request }) => {
      worker.complete(request, structuredClone(newResult));
    });
    expect(harness.published).toHaveLength(0);
    newRequest.worker.complete(newRequest.request, newResult);
    const newOutcome = await newJob;

    expect(newOutcome).toMatchObject({ status: "complete" });
    expect(harness.published).toHaveLength(1);
    expect(harness.published[0].configuration.config.seed).toBe("new-seed");
    expect(harness.published[0].configuration.editRevision).toBe(1);
    expect(newOutcome.status === "complete" ? newOutcome.jobRevision : -1).toBe(
      1,
    );
  });

  it("does not let an invalid newer request leave an older job publishable", async () => {
    setSmallCandidateConfiguration();
    const harness = makeHarness();
    const oldJob = harness.pipeline.generate(
      optimizationSnapshot(useConfigurationStore.getState().snapshotPending()),
    );
    const oldWorkers = harness.workers.slice(0, 2);
    const oldRequests = oldWorkers.map((worker) => worker.requests[0]);

    useConfigurationStore.getState().setPending({ widthMeters: 0 });
    const invalidJob = harness.pipeline.generate(
      optimizationSnapshot(useConfigurationStore.getState().snapshotPending()),
    );
    const invalidOutcome = await invalidJob;
    const oldOutcome = await oldJob;
    const staleResult = builtCandidate(oldRequests[0].payload);
    oldWorkers.forEach((worker, index) => {
      const request = oldRequests[index];
      if (!request) throw new Error("The old candidate should be scheduled.");
      worker.complete(request, structuredClone(staleResult));
    });

    expect(invalidOutcome).toMatchObject({ status: "failed" });
    expect(oldOutcome).toMatchObject({
      status: "incomplete",
      reason: "superseded",
    });
    expect(harness.published).toHaveLength(0);
  });

  it("cancels late work without replacing the last completed design", async () => {
    setSmallCandidateConfiguration(true);
    const harness = makeHarness();
    const previousSnapshot = useConfigurationStore.getState().snapshotPending();
    useConfigurationStore.getState().setRenderedSnapshot(previousSnapshot);
    useConfigurationStore.getState().setPending({ widthMeters: 80 });
    useApplicationStore.setState({
      jobStatus: "complete",
      renderedDesignId: "previous-design",
      feedback: "Generation complete",
    });
    const job = harness.pipeline.generate(
      optimizationSnapshot(useConfigurationStore.getState().snapshotPending()),
    );
    const lateRequests = harness.workers
      .slice(0, 2)
      .map((worker) => worker.requests[0]);
    const completedResult = builtCandidate(lateRequests[0].payload);
    harness.workers[0].complete(lateRequests[0], completedResult);
    await Promise.resolve();

    expect(harness.pipeline.cancel()).toBe(true);
    const outcome = await job;
    harness.workers[1].complete(
      lateRequests[1],
      structuredClone(completedResult),
    );

    expect(outcome).toMatchObject({
      status: "incomplete",
      reason: "cancelled",
    });
    expect(
      outcome.status === "incomplete"
        ? outcome.bestCandidate?.metadata.id
        : null,
    ).toBe(completedResult.geometry?.levelId);
    expect(harness.published).toHaveLength(0);
    expect(useApplicationStore.getState().renderedDesignId).toBe(
      "previous-design",
    );
    expect(
      useConfigurationStore.getState().renderedSnapshot?.config.widthMeters,
    ).toBe(40);
    expect(useConfigurationStore.getState().pending.widthMeters).toBe(80);
    expect(harness.progress[harness.progress.length - 1]).toMatchObject({
      candidateStatus: "cancelled",
    });
  });

  it("surfaces resource exhaustion as incomplete instead of leaving the UI running", async () => {
    const harness = makeHarness();
    const job = harness.pipeline.generate(
      optimizationSnapshot(useConfigurationStore.getState().snapshotPending()),
    );
    const firstRequest = harness.workers[0].requests[0];
    const secondRequest = harness.workers[1].requests[0];
    if (!firstRequest || !secondRequest)
      throw new Error("Both candidates should be in flight.");
    const bestResult = builtCandidate(firstRequest.payload);
    harness.workers[0].complete(firstRequest, bestResult);
    harness.workers[1].exhaust(
      secondRequest,
      "Candidate worker resource limit reached.",
    );

    const outcome = await job;

    expect(outcome).toMatchObject({
      status: "incomplete",
      reason: "resource-exhausted",
    });
    expect(
      outcome.status === "incomplete" ? outcome.bestCandidate?.metadata : null,
    ).toMatchObject({ fullyVerified: true });
    expect(
      outcome.status === "incomplete"
        ? outcome.bestCandidate?.metadata.id
        : null,
    ).toBe(bestResult.geometry?.levelId);
    expect(useApplicationStore.getState().jobStatus).toBe("incomplete");
    expect(useApplicationStore.getState().feedback).toContain("resource limit");
    expect(harness.progress[harness.progress.length - 1]).toMatchObject({
      candidateStatus: "exhausted",
      candidateCounts: { screened: 1, selected: 0 },
    });
  });

  it("reports real worker progress and selects the same candidate under permuted completion orders", async () => {
    setSmallCandidateConfiguration();
    const harness = makeHarness();
    const pending = useConfigurationStore.getState().snapshotPending();
    const snapshot = optimizationSnapshot({
      ...pending,
      config: {
        ...pending.config,
        seedMode: "fixed",
        seed: "stable-pipeline-seed",
      },
    });
    const firstRun = harness.pipeline.generate(snapshot);
    const firstRequests = harness.workers
      .slice(0, 2)
      .map((worker) => worker.requests[0]);
    const firstResults = firstRequests.map((request) =>
      builtCandidate(request.payload),
    );
    harness.workers[0].reportProgress(firstRequests[0], {
      stage: "physical-construction",
      completedCandidates: 0,
      totalCandidates: 2,
      completedWork: null,
      totalWork: null,
    });
    harness.workers[1].complete(firstRequests[1], firstResults[1]);
    harness.workers[0].complete(firstRequests[0], firstResults[0]);
    const firstOutcome = await firstRun;

    const secondRun = harness.pipeline.generate(snapshot);
    const secondWorkers = harness.workers.slice(0, 2);
    const secondRequests = secondWorkers.map((worker) => worker.requests[1]);
    secondWorkers[0].complete(
      secondRequests[0],
      structuredClone(firstResults[0]),
    );
    secondWorkers[1].complete(
      secondRequests[1],
      structuredClone(firstResults[1]),
    );
    const secondOutcome = await secondRun;

    const constructionProgress = harness.progress.find(
      (update) => update.stage === "physical-construction",
    );
    expect(constructionProgress).toMatchObject({
      stage: "physical-construction",
      jobRevision: 0,
      totalCandidates: 2,
    });
    expect(firstOutcome.status).toBe("complete");
    expect(secondOutcome.status).toBe("complete");
    if (
      firstOutcome.status !== "complete" ||
      secondOutcome.status !== "complete"
    )
      return;
    expect(firstOutcome.candidate.metadata.id).toBe(
      secondOutcome.candidate.metadata.id,
    );
    expect(firstOutcome.candidate.geometry).toEqual(
      secondOutcome.candidate.geometry,
    );
    const modificationEvidence = (candidate: typeof firstOutcome.candidate) =>
      candidate.modificationCandidates.entries.map(
        ({ modification, impact }) => ({
          modification,
          status: impact.status,
          baselineCandidateId:
            impact.status === "complete"
              ? (impact.baseline.physicalValidation.validatedNavigation
                  ?.candidateId ?? null)
              : null,
          modifiedCandidateId:
            impact.status === "complete"
              ? (impact.modified.physicalValidation.validatedNavigation
                  ?.candidateId ?? null)
              : null,
          baselineProvenance:
            impact.status === "complete"
              ? (impact.baseline.verification?.provenance ?? null)
              : null,
          modifiedProvenance:
            impact.status === "complete"
              ? (impact.modified.verification?.provenance ?? null)
              : null,
        }),
      );
    expect(modificationEvidence(firstOutcome.candidate)).toEqual(
      modificationEvidence(secondOutcome.candidate),
    );
  });

  it("validates completed candidates immediately while keeping worker slots bounded", async () => {
    const harness = makeHarness(3);
    setSmallCandidateConfiguration();
    const snapshot = optimizationSnapshot(
      useConfigurationStore.getState().snapshotPending(),
    );
    const job = harness.pipeline.generate(snapshot);
    const firstRequest = harness.workers[0].requests[0];
    const secondRequest = harness.workers[1].requests[0];
    if (!firstRequest || !secondRequest) {
      throw new Error(
        "The bounded optimization should start two candidate builds.",
      );
    }
    expect(firstRequest?.payload.candidateIndex).toBe(0);
    expect(secondRequest?.payload.candidateIndex).toBe(1);
    expect(harness.workers.every((worker) => worker.requests.length <= 1)).toBe(
      true,
    );

    harness.workers[0].complete(
      firstRequest,
      builtCandidate(firstRequest.payload),
    );
    await Promise.resolve();

    expect(
      harness.progress.some(
        (progress) =>
          progress.stage === "geometry-validation" &&
          progress.completedCandidates >= 1,
      ),
    ).toBe(true);
    expect(harness.workers[0].requests[1]?.payload.candidateIndex).toBe(2);
    expect(harness.workers[1].requests).toHaveLength(1);

    const thirdRequest = harness.workers[0].requests[1];
    if (!thirdRequest)
      throw new Error(
        "The freed worker slot should receive candidate index 2.",
      );
    harness.workers[1].complete(
      secondRequest,
      builtCandidate(secondRequest.payload),
    );
    harness.workers[0].complete(
      thirdRequest,
      builtCandidate(thirdRequest.payload),
    );

    expect(await job).toMatchObject({ status: "complete" });
    expect(harness.published).toHaveLength(1);
  });

  it("isolates cached candidate fixtures from mutation and build order", () => {
    builtCandidateCache.clear();
    setSmallCandidateConfiguration();
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const configuration = {
      ...snapshot,
      config: { ...snapshot.config, seed: "immutable-fixture-cache" },
    };
    const dimensions = deriveTopologyDimensions(configuration);
    if (dimensions.status !== "selected")
      throw new Error("Expected a small physical allocation.");
    const payload: CandidateBuildPayload = {
      configuration,
      candidateIndex: 0,
      rows: dimensions.rows,
      columns: dimensions.columns,
      allocation: dimensions.allocation,
      totalCandidates: 1,
    };
    const first = builtCandidate(payload);
    if (!first.geometry)
      throw new Error("Expected candidate fixture geometry.");
    const expectedFirst = JSON.stringify(first);

    first.geometry.walls.pop();
    first.topology.nodes.pop();

    const otherPayload = { ...payload, candidateIndex: 1 };
    const other = builtCandidate(otherPayload);
    const expectedOther = JSON.stringify(other);
    const repeated = builtCandidate(payload);

    expect(other.candidateIndex).toBe(1);
    expect(repeated).not.toBe(first);
    expect(repeated.geometry).not.toBe(first.geometry);
    expect(JSON.stringify(repeated)).toBe(expectedFirst);

    builtCandidateCache.clear();
    const otherBuiltFirst = builtCandidate(otherPayload);
    const firstBuiltSecond = builtCandidate(payload);
    expect(JSON.stringify(otherBuiltFirst)).toBe(expectedOther);
    expect(JSON.stringify(firstBuiltSecond)).toBe(expectedFirst);
    builtCandidateCache.clear();
  });

  it("derives candidate identity from configuration, stable index, and generator version", () => {
    const configuration = useConfigurationStore.getState().snapshotPending();
    const payload: CandidateBuildPayload = {
      configuration,
      candidateIndex: 0,
      rows: 12,
      columns: 12,
      totalCandidates: 1,
    };
    const first = builtCandidate(payload);
    const repeated = builtCandidate(payload);
    const changedConfiguration = builtCandidate({
      ...payload,
      configuration: {
        ...configuration,
        config: { ...configuration.config, widthMeters: 60 },
      },
    });
    const changedTarget = builtCandidate({
      ...payload,
      configuration: {
        ...configuration,
        config: { ...configuration.config, targetTopologyNodes: 20 },
      },
    });

    expect(first.geometry?.levelId).toBe(repeated.geometry?.levelId);
    expect(changedConfiguration.geometry?.levelId).not.toBe(
      first.geometry?.levelId,
    );
    expect(changedTarget.geometry?.levelId).not.toBe(first.geometry?.levelId);
    expect(first.algorithmVersion).toBe(changedConfiguration.algorithmVersion);
    const solid = {
      id: "identity-solid",
      kind: "rectangle" as const,
      bounds: { minX: 1, maxX: 2, minY: 3, maxY: 4 },
    };
    const changedSolid = {
      ...solid,
      bounds: { ...solid.bounds, maxX: 2.5 },
    };
    const anotherSolid = {
      id: "another-solid",
      kind: "rectangle" as const,
      bounds: { minX: 4, maxX: 5, minY: 6, maxY: 7 },
    };
    const withSolid = deriveCandidateId(
      configuration,
      0,
      first.algorithmVersion,
      [],
      [solid],
    );
    expect(withSolid).not.toBe(
      deriveCandidateId(configuration, 0, first.algorithmVersion),
    );
    expect(
      deriveCandidateId(
        configuration,
        0,
        first.algorithmVersion,
        [],
        [changedSolid],
      ),
    ).not.toBe(withSolid);
    expect(
      deriveCandidateId(
        configuration,
        0,
        first.algorithmVersion,
        [],
        [solid, anotherSolid],
      ),
    ).toBe(
      deriveCandidateId(
        configuration,
        0,
        first.algorithmVersion,
        [],
        [anotherSolid, solid],
      ),
    );
    expect(first.algorithmVersion).toContain("topology-generator-v7");
    expect(first.algorithmVersion).toContain("topology-sizing-v13");
    expect(first.algorithmVersion).toContain("orthogonal-construction-v13");
    expect(first.algorithmVersion).toContain("typed-portal-placement-v3");
    expect(first.algorithmVersion).toContain("finite-state-verifier-v7");
    expect(first.algorithmVersion).toContain("difficulty-evidence-adapter-v2");
    expect(first.algorithmVersion).toContain("canonical-completion-route-v2");
    expect(first.algorithmVersion).toContain("structural-complexity-v2");
    expect(first.geometry?.levelId).not.toBe(
      deriveCandidateId(
        configuration,
        0,
        first.algorithmVersion.replace(
          "structural-complexity-v2",
          "structural-complexity-v1",
        ),
        [],
        first.geometry?.solidRegions,
      ),
    );
    expect(first.geometry?.levelId).not.toBe(
      deriveCandidateId(
        configuration,
        0,
        "topology-generator-v1+orthogonal-construction-v2+physical-navigation-v2+finite-state-verifier-v1",
        [],
        first.geometry?.solidRegions,
      ),
    );
  });

  it("regenerates omitted modification evidence on project load without changing candidate identity", async () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const submitted: ConfigurationSnapshot = {
      ...snapshot,
      config: {
        ...snapshot.config,
        seedMode: "fixed",
        seed: "project-load-modification-evidence",
        targetTopologyNodes: 16,
        strategy: "generate-once",
      },
      chambers: [],
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: [],
          objectives: [],
          portals: [],
          exitDependencies: [],
        },
      },
    };
    const harness = makeHarness(1);
    const job = harness.pipeline.generate(submitted);
    const request = harness.workers[0].requests[0];
    if (!request) throw new Error("Expected one candidate build request.");
    harness.workers[0].complete(request, builtCandidate(request.payload));
    const generated = await job;
    if (generated.status !== "complete") {
      throw new Error("Expected the persistence fixture to generate.");
    }

    expect(generated.candidate.modificationCandidates.status).toBe("complete");
    expect(
      generated.candidate.modificationCandidates.entries.length,
    ).toBeGreaterThan(0);
    const projectJson = serializeProjectJson(
      generated.candidate,
      generated.configuration,
    );
    const persistedCandidate = JSON.parse(projectJson).candidate;
    expect(persistedCandidate.modificationCandidates).toMatchObject({
      status: "unavailable",
      entries: [],
    });

    const decoded = parseProjectJson(projectJson);
    if (!decoded.candidate)
      throw new Error("Expected saved candidate geometry.");
    const loaded = await revalidateProjectCandidate(
      decoded.candidate,
      decoded.snapshot,
    );

    expect(loaded.modificationCandidates.status).toBe("complete");
    expect(loaded.modificationCandidates.entries.length).toBeGreaterThan(0);
    expect(loaded.metadata.id).toBe(generated.candidate.metadata.id);
    expect(loaded.metadata.candidateIndex).toBe(
      generated.candidate.metadata.candidateIndex,
    );
    expect(loaded.geometry.levelId).toBe(generated.candidate.geometry.levelId);
  });

  it.each([
    "standard-solvable",
    "single-wall-addition",
    "single-wall-removal",
  ] as const)(
    "round-trips a production candidate with typed portals in %s",
    async (mode) => {
      setSmallCandidateConfiguration();
      const snapshot = useConfigurationStore.getState().snapshotPending();
      const submitted: ConfigurationSnapshot = {
        ...snapshot,
        config: {
          ...snapshot.config,
          widthMeters: 8,
          depthMeters: 8,
          seedMode: "fixed",
          seed: "placement-savings-ranking",
          strategy: "generate-once",
          solvabilityMode: mode,
          wallThicknessMeters: 0.5,
          uniformCorridorWidthMeters: 1,
          constructionIncrementMeters: 0.5,
        },
        progressionInput: {
          status: "configured",
          configuration: {
            schemaVersion: 1,
            mode: "unordered",
            anchors: [
              { id: "door-anchor", kind: "portal-location" },
              { id: "secret-anchor", kind: "portal-location" },
            ],
            objectives: [],
            portals: [
              {
                id: "door",
                anchorId: "door-anchor",
                type: "ordinary",
                dependencies: [],
              },
              {
                id: "secret-shortcut",
                anchorId: "secret-anchor",
                type: "secret",
                dependencies: [],
              },
            ],
            exitDependencies: [],
          },
        },
      };
      const harness = makeHarness(1);
      const job = harness.pipeline.generate(submitted);
      completeRequest(harness.workers[0]);
      const generated = await job;
      expect(generated.status).toBe("complete");
      if (generated.status !== "complete")
        throw new Error(JSON.stringify(generated));
      const built = builtCandidate(harness.workers[0].requests[0].payload);
      if (
        submitted.progressionInput.status !== "configured" ||
        !built.geometry
      ) {
        throw new Error("Expected planned portal fixture");
      }
      const planned = planCandidateAnchorMappings(
        submitted.progressionInput.configuration,
        built.topology,
        built.seed,
        built.geometry.endpointPlacement?.resolved.entrance.nodeId,
        built.geometry.endpointPlacement?.resolved.exit.nodeId,
      );
      if (planned.status !== "resolved")
        throw new Error("Expected anchor plan");
      expect(
        planned.mappings.find(
          (mapping) => mapping.anchorId === "secret-anchor",
        ),
      ).toMatchObject({ fromRegionId: "node-3-3", toRegionId: "node-4-3" });
      expect(
        built.anchorMappings.find(
          (mapping) => mapping.anchorId === "secret-anchor",
        ),
      ).toMatchObject({ fromRegionId: "node-2-0", toRegionId: "node-3-0" });
      expect(
        planned.mappings.find((mapping) => mapping.anchorId === "door-anchor"),
      ).toMatchObject({ passageId: "edge-node-4-1-node-4-2" });
      expect(
        generated.candidate.progression?.provenance?.anchorMappings.find(
          (mapping) => mapping.anchorId === "door-anchor",
        ),
      ).toMatchObject({ passageId: "edge-node-0-0-node-0-1" });
      const saved = serializeProjectJson(
        generated.candidate,
        generated.configuration,
      );
      const decoded = parseProjectJson(saved);
      if (!decoded.candidate) throw new Error("Missing candidate");
      const loaded = await revalidateProjectCandidate(
        decoded.candidate,
        decoded.snapshot,
      );
      expect(loaded.metadata.id).toBe(generated.candidate.metadata.id);
      expect(loaded.geometry).toEqual(generated.candidate.geometry);
      expect(loaded.secretFreeVerification).toEqual(
        generated.candidate.secretFreeVerification,
      );
      expect(loaded.progression).toEqual(generated.candidate.progression);

      useConfigurationStore.getState().setPending({
        widthMeters: 12,
        seedMode: "fixed",
        seed: "different-project",
        solvabilityMode: "standard-solvable",
      });
      const secondHarness = makeHarness(1);
      const secondJob = secondHarness.pipeline.generate(
        useConfigurationStore.getState().snapshotPending(),
      );
      completeRequest(secondHarness.workers[0]);
      const second = await secondJob;
      if (second.status !== "complete") throw new Error(JSON.stringify(second));
      expect(second.candidate.metadata.id).not.toBe(
        generated.candidate.metadata.id,
      );
      const retainedCandidate =
        useApplicationStore.getState().renderedCandidate;
      const retainedSnapshot =
        useConfigurationStore.getState().renderedSnapshot;
      const retainedPending = useConfigurationStore.getState().pending;

      const invalidIdentity = structuredClone(decoded.candidate);
      invalidIdentity.metadata.id = "tampered-candidate";
      await expect(
        revalidateProjectCandidate(invalidIdentity, decoded.snapshot),
      ).rejects.toThrow();

      const invalidMapping = structuredClone(decoded.candidate);
      const portalMapping =
        invalidMapping.progression?.provenance?.anchorMappings.find(
          (mapping) => mapping.kind === "portal-location",
        );
      if (!portalMapping || portalMapping.kind !== "portal-location") {
        throw new Error("Expected persisted portal mapping");
      }
      if (!invalidMapping.progression?.provenance) {
        throw new Error("Expected persisted progression provenance");
      }
      invalidMapping.progression = {
        ...invalidMapping.progression,
        provenance: {
          ...invalidMapping.progression.provenance,
          anchorMappings:
            invalidMapping.progression.provenance.anchorMappings.map(
              (mapping) =>
                mapping === portalMapping
                  ? { ...mapping, passageId: "tampered-passage" }
                  : mapping,
            ),
        },
      };
      await expect(
        revalidateProjectCandidate(invalidMapping, decoded.snapshot),
      ).rejects.toThrow();
      expect(useApplicationStore.getState().renderedCandidate).toBe(
        retainedCandidate,
      );
      expect(useConfigurationStore.getState().renderedSnapshot).toBe(
        retainedSnapshot,
      );
      expect(useConfigurationStore.getState().pending).toBe(retainedPending);

      const restored = await revalidateProjectCandidate(
        decoded.candidate,
        decoded.snapshot,
      );
      expect(restored.metadata).toEqual(generated.candidate.metadata);
      expect(restored.geometry).toEqual(generated.candidate.geometry);
      expect(decoded.snapshot).toEqual(generated.configuration);
    },
  );

  it("reports an explicit build failure when enabled chambers cannot be assigned", () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const result = builtCandidate({
      configuration: {
        ...snapshot,
        chambers: ["final-a", "final-b", "final-c", "final-d", "final-e"].map(
          (id) => ({
            id,
            enabled: true,
            areaMetersSquared: 16,
          }),
        ),
      },
      candidateIndex: 0,
      rows: 2,
      columns: 2,
      totalCandidates: 1,
    });

    expect(result.geometry).toBeNull();
    expect(result.issues).toEqual([
      "Enabled chamber reservations cannot be allocated inside the physical design bounds.",
    ]);
  });

  it("deterministically assigns chambers to distinct cells when preferred cells collide", () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const payload: CandidateBuildPayload = {
      configuration: {
        ...snapshot,
        chambers: ["final-a", "final-b"].map((id) => ({
          id,
          enabled: true,
          areaMetersSquared: 16,
        })),
      },
      candidateIndex: 0,
      rows: 11,
      columns: 11,
      totalCandidates: 1,
    };

    const first = builtCandidate(payload);
    const repeated = builtCandidate(payload);
    expect(first.issues).toEqual([]);
    expect(first.geometry?.chambers.map((chamber) => chamber.id)).toEqual([
      "final-a",
      "final-b",
    ]);
    expect(first.geometry?.chambers[0].points).not.toEqual(
      first.geometry?.chambers[1].points,
    );
    expect(first.geometry?.chambers).toEqual(repeated.geometry?.chambers);
  });

  it("rejects duplicate topology node identities rather than looping during chamber assignment", () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const node = {
      id: "node-0-0",
      row: 0,
      column: 0,
      kind: "corridor" as const,
      region: "branching" as const,
    };

    expect(
      assignChambersToTopology(snapshot, {
        mode: "maze",
        seed: "duplicate-identities",
        nodes: [node, { ...node }],
        edges: [],
      }),
    ).toBeNull();
  });

  it("reserves different preferred nodes for independently identified chambers", () => {
    const snapshot = useConfigurationStore.getState().snapshotPending();
    const rows = 9;
    const columns = 9;
    const topology = {
      mode: "maze" as const,
      seed: "chamber-identities",
      nodes: Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (_, column) => ({
          id: `node-${row}-${column}`,
          row,
          column,
          kind: "corridor" as const,
          region: "branching" as const,
        })),
      ).flat(),
      edges: [],
    };

    const assignments = assignChambersToTopology(
      {
        ...snapshot,
        chambers: snapshot.chambers.map((chamber) => ({
          ...chamber,
          enabled: true,
        })),
      },
      topology,
    );
    expect(assignments).toHaveLength(3);
    expect(new Set(assignments?.map(({ nodeId }) => nodeId)).size).toBe(3);
    expect(assignments?.map(({ config }) => config.id)).toEqual([
      "chamber-1",
      "chamber-2",
      "chamber-3",
    ]);
    expect(
      assignments?.every(({ nodeId }) => {
        const node = topology.nodes.find(
          (candidate) => candidate.id === nodeId,
        );
        return (
          node &&
          node.row > 0 &&
          node.row < rows - 1 &&
          node.column > 0 &&
          node.column < columns - 1
        );
      }),
    ).toBe(true);
  });
});
