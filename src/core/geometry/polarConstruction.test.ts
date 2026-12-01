import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import { allocatePolarGrid } from "./polarAllocation";
import { constructPolarGeometry } from "./polarConstruction";
import { generateIntendedTopology } from "../topology/generator";
import { derivePolarTopologyDimensions } from "../topology/topologySizing";
import { buildCandidate } from "../generation/candidateWorker";
import { validatePhysicalCandidate } from "../navigation/physicalNavigation";
import { buildSvgScene } from "./svgScene";

function buildPolarCandidate() {
  const config = {
    ...DEFAULT_MAZE_CONFIG,
    geometry: "circular" as const,
    seed: "polar-construction-test",
    entrancePlacement: { wall: "south" as const, position: "middle" as const },
    exitPlacement: { wall: "north" as const, position: "middle" as const },
  };
  const allocation = allocatePolarGrid({
    widthMeters: config.widthMeters,
    depthMeters: config.depthMeters,
    wallThicknessMeters: config.wallThicknessMeters,
    minimumPassageWidthMeters: config.minimumPassageWidthMeters,
    constructionIncrementMeters: config.constructionIncrementMeters,
    targetTopologyNodes: 24,
  });
  if (allocation.status !== "allocated") {
    throw new Error("Test polar allocation unexpectedly failed.");
  }
  const rows = allocation.layout.gridNodeIds.length;
  const columns = allocation.layout.gridNodeIds[0]?.length ?? 0;
  const topology = generateIntendedTopology({
    rows,
    columns,
    mode: config.topology,
    seed: config.seed,
    gridNodeIds: allocation.layout.gridNodeIds,
    nodeCentersById: allocation.layout.nodeCentersById,
    wrapColumns: true,
  });
  const result = constructPolarGeometry(
    topology,
    config,
    allocation.layout,
    0,
    [],
  );
  return { config, topology, layout: allocation.layout, result };
}

describe("constructPolarGeometry", { timeout: 120_000 }, () => {
  it("constructs deterministic circular perimeter, arc and radial walls", () => {
    const first = buildPolarCandidate();
    const second = buildPolarCandidate();

    expect(first.result.issues).toEqual([]);
    expect(first.result.geometry).not.toBeNull();
    expect(
      first.result.geometry?.walls.some((wall) => wall.kind === "circular"),
    ).toBe(true);
    expect(
      first.result.geometry?.walls.some((wall) => wall.kind === "straight"),
    ).toBe(true);
    expect(first.result.geometry?.walls).toEqual(second.result.geometry?.walls);
    expect(first.result.geometry?.endpointPlacement?.resolved).toEqual(
      second.result.geometry?.endpointPlacement?.resolved,
    );
    expect(first.result.geometry?.entrance.connectedRegionId).not.toBe(
      first.result.geometry?.exit.connectedRegionId,
    );
  });

  it("rejects configured chambers rather than silently dropping them", () => {
    const candidate = buildPolarCandidate();
    const result = constructPolarGeometry(
      candidate.topology,
      candidate.config,
      candidate.layout,
      0,
      DEFAULT_CHAMBERS,
    );

    expect(result.geometry).toBeNull();
    expect(result.issues).toContain(
      "Polar construction cannot omit configured rectangular chamber reservations.",
    );
  });

  it("constructs one configured polar chamber and a mixed transition witness", () => {
    const candidate = buildPolarCandidate();
    const chamber = {
      ...DEFAULT_CHAMBERS[0],
      enabled: true,
      areaMetersSquared: 1,
    };
    const chamberResult = constructPolarGeometry(
      candidate.topology,
      candidate.config,
      candidate.layout,
      0,
      [chamber],
    );
    expect(chamberResult.geometry?.chambers).toHaveLength(1);
    expect(chamberResult.geometry?.chambers[0]?.areaMetersSquared).toBe(1);

    const mixedResult = constructPolarGeometry(
      candidate.topology,
      { ...candidate.config, geometry: "mixed" },
      candidate.layout,
      0,
      [],
    );
    expect(mixedResult.geometry?.levelId).toBe("mixed-polar-candidate");
    expect(mixedResult.geometry?.mixedTransition).toMatchObject({
      id: "polar-cartesian-transition",
      polarRegionId: "polar-hub",
      cartesianRegionId: "mixed-cartesian-core",
      clearWidthMeters: candidate.config.minimumPassageWidthMeters,
    });
  });

  it("builds a circular candidate through the production worker path", () => {
    const config = {
      ...DEFAULT_MAZE_CONFIG,
      geometry: "circular" as const,
      seed: "worker-polar-candidate",
    };
    const configuration: ConfigurationSnapshot = {
      config,
      chambers: [],
      difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
      wallPlacementPreference: "automatic",
      progressionInput: { status: "absent" },
      editRevision: 0,
    };
    const dimensions = derivePolarTopologyDimensions(configuration);
    expect(dimensions.status).toBe("selected");
    if (dimensions.status !== "selected") return;
    const result = buildCandidate(
      {
        configuration,
        candidateIndex: 0,
        rows: dimensions.rows,
        columns: dimensions.columns,
        polarLayout: dimensions.polarLayout,
        totalCandidates: 1,
      },
      () => undefined,
    );

    expect(result.issues).toEqual([]);
    expect(result.geometry?.polarGrid).toEqual(dimensions.polarLayout);
    expect(result.geometry?.levelId).not.toBe("polar-candidate");
    expect(
      result.geometry?.walls.some((wall) => wall.kind === "circular"),
    ).toBe(true);
    if (!result.geometry) return;
    const validation = validatePhysicalCandidate(
      result.topology,
      result.geometry,
      config.minimumPassageWidthMeters,
    );
    expect(
      validation.status,
      JSON.stringify({
        issues: validation.navigation.issues,
        mismatches: validation.connectivityMismatches,
      }),
    ).toBe("valid");
    expect(validation.validatedNavigation?.routeMetricStatus).toBe("complete");

    const seamEdgeIds = (dimensions.polarLayout.ringSectorCounts ?? []).map(
      (sectors, ring) => `polar-angular-${ring + 1}-${sectors - 1}`,
    );
    const seamEvidence = validation.navigation.boundaryEvidence.filter(
      ({ edgeId }) => seamEdgeIds.includes(edgeId),
    );
    expect(seamEvidence).toHaveLength(dimensions.rows - 1);
    expect(
      seamEvidence.every(
        ({ expectedTraversable, physicallyTraversable }) =>
          expectedTraversable === physicallyTraversable,
      ),
    ).toBe(true);

    const blockedBoundary = validation.navigation.boundaryEvidence.find(
      ({ expectedTraversable }) => !expectedTraversable,
    );
    if (!blockedBoundary)
      throw new Error("Expected a physically blocked polar interface.");
    const shortcutValidation = validatePhysicalCandidate(
      {
        ...result.topology,
        edges: [
          ...result.topology.edges,
          {
            id: "adversarial-polar-shortcut",
            from: blockedBoundary.from,
            to: blockedBoundary.to,
            kind: "corridor",
          },
        ],
      },
      result.geometry,
      config.minimumPassageWidthMeters,
    );
    expect(shortcutValidation.status).toBe("invalid");

    const omittedEdge = result.topology.edges[0];
    if (!omittedEdge) throw new Error("Expected generated polar passages.");
    const missingConnectionValidation = validatePhysicalCandidate(
      {
        ...result.topology,
        edges: result.topology.edges.filter(({ id }) => id !== omittedEdge.id),
      },
      result.geometry,
      config.minimumPassageWidthMeters,
    );
    expect(missingConnectionValidation.status).toBe("invalid");

    const scene = buildSvgScene(result.geometry);
    const circularWalls = result.geometry.walls.filter(
      (wall) => wall.kind === "circular",
    );
    const exportedArcs = scene.walls.filter((wall) => wall.kind === "path");
    expect(scene.widthMeters).toBe(result.geometry.boundsWidthMeters);
    expect(scene.depthMeters).toBe(result.geometry.boundsDepthMeters);
    expect(exportedArcs).toHaveLength(circularWalls.length);
    expect(exportedArcs.map(({ width }) => width)).toEqual(
      circularWalls.map(({ thicknessMeters }) => thicknessMeters),
    );
  });
});
