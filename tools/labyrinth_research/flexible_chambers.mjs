import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { createServer } from "vite";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const vite = await createServer({
  root,
  configFile: resolve(root, "vite.config.ts"),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

function verifySplice(host, chamber, cutIndex, orientation) {
  const hostNodes = host.map((index) => `host-${index}`);
  const chamberNodes = chamber.map((index) => `room-${index}`);
  const path = orientation
    ? [
        ...hostNodes.slice(0, cutIndex + 1),
        ...chamberNodes,
        ...hostNodes.slice(cutIndex + 1),
      ]
    : [
        ...hostNodes.slice(0, cutIndex + 1),
        ...[...chamberNodes].reverse(),
        ...hostNodes.slice(cutIndex + 1),
      ];
  const edges = new Set(
    [
      ...hostNodes
        .slice(1)
        .map((node, index) => [hostNodes[index], node])
        .filter((_, index) => index !== cutIndex),
      ...chamberNodes.slice(1).map((node, index) => [chamberNodes[index], node]),
      [hostNodes[cutIndex], orientation ? chamberNodes[0] : chamberNodes.at(-1)],
      [orientation ? chamberNodes.at(-1) : chamberNodes[0], hostNodes[cutIndex + 1]],
    ].map(([first, second]) => [first, second].sort().join("|")),
  );
  const pathEdges = new Set(
    path.slice(1).map((node, index) =>
      [path[index], node].sort().join("|"),
    ),
  );
  const vertices = new Set(path);
  const degree = new Map([...vertices].map((node) => [node, 0]));
  for (const edge of edges) {
    const [first, second] = edge.split("|");
    degree.set(first, (degree.get(first) ?? 0) + 1);
    degree.set(second, (degree.get(second) ?? 0) + 1);
  }
  const expectedEndpoints = new Set([hostNodes[0], hostNodes.at(-1)]);
  const connected = (() => {
    const adjacency = new Map([...vertices].map((node) => [node, new Set()]));
    for (const edge of edges) {
      const [first, second] = edge.split("|");
      adjacency.get(first).add(second);
      adjacency.get(second).add(first);
    }
    const visited = new Set([hostNodes[0]]);
    const queue = [hostNodes[0]];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      for (const next of adjacency.get(queue[cursor])) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    return visited.size === vertices.size;
  })();
  return (
    path.length === vertices.size &&
    pathEdges.size === vertices.size - 1 &&
    [...pathEdges].every((edge) => edges.has(edge)) &&
    connected &&
    [...degree].every(([node, value]) =>
      value === (expectedEndpoints.has(node) ? 1 : 2),
    )
  );
}

const spliceProperty = fc.property(
  fc.integer({ min: 2, max: 12 }),
  fc.integer({ min: 2, max: 12 }),
  fc.boolean(),
  (hostLength, chamberLength, orientation) => {
    const host = Array.from({ length: hostLength }, (_, index) => index);
    const chamber = Array.from(
      { length: chamberLength },
      (_, index) => index,
    );
    const cutIndex = Math.floor(hostLength / 2) - 1;
    return verifySplice(host, chamber, cutIndex, orientation);
  },
);
fc.assert(spliceProperty, { numRuns: 100 });

try {
  const load = (path) => vite.ssrLoadModule(resolve(root, path));
  const [
    { DEFAULT_CHAMBERS, DEFAULT_DIFFICULTY_WEIGHTS, DEFAULT_MAZE_CONFIG },
    { constructAllocatedGeometry },
    { enumeratePhysicalGridAllocations },
    { validatePhysicalCandidate },
    { assignChambersToTopology },
    { generateIntendedTopology },
    { deriveTopologyDimensions },
  ] = await Promise.all([
    load("src/core/config/defaults.ts"),
    load("src/core/geometry/allocatedConstruction.ts"),
    load("src/core/geometry/physicalAllocation.ts"),
    load("src/core/navigation/physicalNavigation.ts"),
    load("src/core/generation/candidateWorker.ts"),
    load("src/core/topology/generator.ts"),
    load("src/core/topology/topologySizing.ts"),
  ]);

  const categoryFactors = { standard: 2, larger: 3, grand: 4 };
  const exactHistoricalCases = [
    {
      label: "historical 80x80 one chamber, exact 16m2",
      width: 80,
      depth: 80,
      areas: [16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "historical 80x80 two chambers, exact 16/24m2",
      width: 80,
      depth: 80,
      areas: [16, 24],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger"],
    },
    {
      label: "historical 80x80 three chambers, exact 16/24/36m2",
      width: 80,
      depth: 80,
      areas: [16, 24, 36],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger", "grand"],
    },
  ];
  const flexibleCoreCases = [
    {
      label: "flexible 80x80 one standard chamber",
      width: 80,
      depth: 80,
      areas: [4],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "flexible 80x80 two standard/grand chambers",
      width: 80,
      depth: 80,
      areas: [4, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "grand"],
    },
    {
      label: "flexible 80x80 three standard/larger/grand chambers",
      width: 80,
      depth: 80,
      areas: [4, 9, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger", "grand"],
    },
    {
      label: "flexible 40x80 one standard chamber",
      width: 40,
      depth: 80,
      areas: [4],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
  ];
  const acceptanceCases = [
    {
      label: "historical 80x80 1513-node one-chamber allocation",
      width: 80,
      depth: 80,
      areas: [16],
      targetNodes: 1500,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "flexible 80x80 high-target standard chamber",
      width: 80,
      depth: 80,
      areas: [4],
      targetNodes: 1500,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "historical 40x80 733-node one-chamber allocation",
      width: 40,
      depth: 80,
      areas: [16],
      targetNodes: 730,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "flexible 40x80 high-target standard chamber",
      width: 40,
      depth: 80,
      areas: [4],
      targetNodes: 730,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "80x120 two mixed preferences and nonuniform corridors",
      width: 80,
      depth: 120,
      areas: [4, 16],
      targetNodes: 100,
      uniformWidth: null,
      categories: ["standard", "grand"],
    },
    {
      label: "160x80 one grand chamber and nonuniform corridors",
      width: 160,
      depth: 80,
      areas: [16],
      targetNodes: 100,
      uniformWidth: null,
      categories: ["grand"],
    },
    {
      label: "historical live seed three exact 16m2 chambers",
      width: 80,
      depth: 80,
      areas: [16, 16, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "standard", "standard"],
      seed: "3ec0ee77a0d084e0359e26261cf2f172",
    },
    {
      label: "flexible live seed mixed standard/larger/grand chambers",
      width: 80,
      depth: 80,
      areas: [4, 9, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger", "grand"],
      seed: "3ec0ee77a0d084e0359e26261cf2f172",
    },
  ];
  const fixedGeometryCases = [
    {
      label: "flexible 80x80 one standard chamber at F-135 505-node grid",
      width: 80,
      depth: 80,
      rows: 27,
      columns: 19,
      areas: [4],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "historical 80x80 one exact 16m2 chamber at F-135 grid",
      width: 80,
      depth: 80,
      rows: 27,
      columns: 19,
      areas: [16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "flexible 80x80 two mixed chambers at 478-node grid",
      width: 80,
      depth: 80,
      rows: 25,
      columns: 20,
      areas: [4, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "grand"],
    },
    {
      label: "historical 80x80 two exact 16/24m2 chambers at 478-node grid",
      width: 80,
      depth: 80,
      rows: 25,
      columns: 20,
      areas: [16, 24],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger"],
    },
    {
      label: "flexible 80x80 three mixed chambers at 207-node live grid",
      width: 80,
      depth: 80,
      rows: 21,
      columns: 11,
      areas: [4, 9, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger", "grand"],
    },
    {
      label: "historical 80x80 three exact 16/24/36m2 comparison grid",
      width: 80,
      depth: 80,
      rows: 21,
      columns: 11,
      areas: [16, 24, 36],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger", "grand"],
    },
    {
      label: "flexible 40x80 one standard chamber at 733-node grid",
      width: 40,
      depth: 80,
      rows: 39,
      columns: 19,
      areas: [4],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "historical 40x80 one exact 16m2 chamber at 733-node grid",
      width: 40,
      depth: 80,
      rows: 39,
      columns: 19,
      areas: [16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "80x120 mixed preferences with nonuniform passages",
      width: 80,
      depth: 120,
      rows: 25,
      columns: 20,
      areas: [4, 16],
      targetNodes: 100,
      uniformWidth: null,
      categories: ["standard", "grand"],
    },
    {
      label: "historical 80x120 two-chamber exact-area comparison",
      width: 80,
      depth: 120,
      rows: 25,
      columns: 20,
      areas: [16, 36],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "grand"],
    },
    {
      label: "80x120 mixed categories targeted from actual 2m axis width",
      width: 80,
      depth: 120,
      rows: 25,
      columns: 20,
      areas: [16, 64],
      targetNodes: 100,
      uniformWidth: null,
      categories: ["standard", "grand"],
    },
    {
      label: "160x80 grand chamber with nonuniform passages",
      width: 160,
      depth: 80,
      rows: 25,
      columns: 39,
      areas: [16],
      targetNodes: 100,
      uniformWidth: null,
      categories: ["grand"],
    },
    {
      label: "160x80 grand target based on actual 2m axis width",
      width: 160,
      depth: 80,
      rows: 25,
      columns: 39,
      areas: [64],
      targetNodes: 100,
      uniformWidth: null,
      categories: ["grand"],
    },
    {
      label: "exact live seed three 16m2 chambers",
      width: 80,
      depth: 80,
      rows: 21,
      columns: 11,
      areas: [16, 16, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "standard", "standard"],
      seed: "3ec0ee77a0d084e0359e26261cf2f172",
    },
    {
      label: "exact live seed mixed standard/larger/grand",
      width: 80,
      depth: 80,
      rows: 21,
      columns: 11,
      areas: [4, 9, 16],
      targetNodes: 100,
      uniformWidth: 1,
      categories: ["standard", "larger", "grand"],
      seed: "3ec0ee77a0d084e0359e26261cf2f172",
    },
    {
      label: "historical 1513-node high-target allocation",
      width: 80,
      depth: 80,
      rows: 39,
      columns: 39,
      areas: [16],
      targetNodes: 1500,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "flexible 1513-grid standard chamber high-target allocation",
      width: 80,
      depth: 80,
      rows: 39,
      columns: 39,
      areas: [4],
      targetNodes: 1500,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "historical 733-node high-target allocation",
      width: 40,
      depth: 80,
      rows: 39,
      columns: 19,
      areas: [16],
      targetNodes: 730,
      uniformWidth: 1,
      categories: ["standard"],
    },
    {
      label: "flexible 733-grid standard chamber high-target allocation",
      width: 40,
      depth: 80,
      rows: 39,
      columns: 19,
      areas: [4],
      targetNodes: 730,
      uniformWidth: 1,
      categories: ["standard"],
    },
  ];

  function makeConfiguration(spec, seedOverride) {
    const seed = seedOverride ?? spec.seed ?? "flexible-chamber-research";
    return {
      config: {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters: spec.width,
        depthMeters: spec.depth,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: spec.uniformWidth,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: spec.targetNodes,
        seed,
        entrancePlacement: { wall: "south", position: "middle" },
        exitPlacement: { wall: "north", position: "middle" },
      },
      chambers: DEFAULT_CHAMBERS.map((chamber, index) => ({
        ...chamber,
        enabled: index < spec.areas.length,
        areaMetersSquared: spec.areas[index] ?? chamber.areaMetersSquared,
      })),
      difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
      wallPlacementPreference: "automatic",
      progressionInput: { status: "absent" },
      editRevision: 0,
    };
  }

  function makeOpenGrid(rows, columns) {
    return {
      mode: "labyrinth",
      seed: "flexible-chamber-fixed-allocation",
      nodes: Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (_, column) => ({
          id: `node-${row}-${column}`,
          row,
          column,
          kind: "corridor",
          region: "unicursal",
        })),
      ).flat(),
      edges: [],
    };
  }

  function directAllocation(configuration, rows, columns) {
    const openTopology = makeOpenGrid(rows, columns);
    const assignments = assignChambersToTopology(configuration, openTopology);
    if (!assignments) return { status: "unresolved", reason: "chamber assignment failed" };
    const first = enumeratePhysicalGridAllocations(
      openTopology,
      configuration.config,
      assignments,
      1,
    ).next();
    if (first.done) {
      return {
        status: "unresolved",
        reason: "no physical allocation within the unchanged one-combination research bound",
      };
    }
    return { status: "allocated", allocation: first.value };
  }

  function generateTopology(sizing, configuration, seed) {
    return generateIntendedTopology({
      rows: sizing.rows,
      columns: sizing.columns,
      mode: "labyrinth",
      seed,
      candidateIndex: 0,
      gridNodeIds: sizing.allocation.gridNodeIds,
      chamberNodeIds: sizing.allocation.chambers.map((room) => room.nodeId),
      nodeCentersById: sizing.allocation.nodeCentersById,
      nodeBoundsById: sizing.allocation.nodeBoundsById,
      corridorWidthMeters: sizing.allocation.corridorWidthMeters,
      entranceNodeId:
        sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      exitNodeId:
        sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    });
  }

  function topologyPath(topology, startId, endId) {
    const adjacency = new Map(topology.nodes.map((node) => [node.id, new Set()]));
    for (const edge of topology.edges) {
      adjacency.get(edge.from)?.add(edge.to);
      adjacency.get(edge.to)?.add(edge.from);
    }
    const path = [startId];
    let previous = null;
    while (path.at(-1) !== endId && path.length <= topology.nodes.length) {
      const next = [...(adjacency.get(path.at(-1)) ?? [])].find(
        (node) => node !== previous,
      );
      if (!next) return null;
      previous = path.at(-1);
      path.push(next);
    }
    if (
      path.at(-1) !== endId ||
      path.length !== topology.nodes.length ||
      new Set(path).size !== topology.nodes.length ||
      topology.edges.length !== topology.nodes.length - 1
    )
      return null;
    return path;
  }

  function pathMetrics(topology, path) {
    const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
    const directions = [];
    for (let index = 1; index < path.length; index += 1) {
      const first = nodeById.get(path[index - 1]);
      const second = nodeById.get(path[index]);
      if (!first || !second) return null;
      directions.push([
        Math.sign(second.row - first.row),
        Math.sign(second.column - first.column),
      ]);
    }
    let turns = 0;
    const runs = [];
    let runLength = 1;
    for (let index = 1; index < directions.length; index += 1) {
      if (
        directions[index][0] === directions[index - 1][0] &&
        directions[index][1] === directions[index - 1][1]
      ) {
        runLength += 1;
      } else {
        turns += 1;
        runs.push(runLength);
        runLength = 1;
      }
    }
    if (directions.length > 0) runs.push(runLength);
    const motifByBin = new Map();
    const windowsByBin = new Map();
    for (let index = 0; index + 8 <= directions.length; index += 1) {
      const node = nodeById.get(path[index]);
      if (!node) continue;
      const bin = `${Math.floor(node.row / 5)},${Math.floor(node.column / 5)}`;
      const motif = directions
        .slice(index, index + 8)
        .map((direction) => direction.join(","))
        .join(";");
      if (!motifByBin.has(bin)) motifByBin.set(bin, new Set());
      motifByBin.get(bin).add(motif);
      windowsByBin.set(bin, (windowsByBin.get(bin) ?? 0) + 1);
    }
    const localizedRepetition = [...windowsByBin].reduce(
      (sum, [bin, count]) => sum + count - motifByBin.get(bin).size,
      0,
    );
    const histogram = Object.fromEntries(
      [...runs.reduce((counts, run) => {
        counts.set(run, (counts.get(run) ?? 0) + 1);
        return counts;
      }, new Map())].sort(([left], [right]) => left - right),
    );
    return {
      turns,
      turnDensity: turns / Math.max(1, topology.nodes.length - 2),
      straightRunHistogram: histogram,
      maximumStraightRun: Math.max(0, ...runs),
      localizedEightEdgeMotifRepetition: localizedRepetition,
      coordinateSemantics:
        "contracted-node grid directions and 5x5 bins; not physical passage lengths",
    };
  }

  function physicalCandidate(topology, configuration, sizing) {
    const construction = constructAllocatedGeometry(
      topology,
      configuration.config,
      sizing.allocation,
      [],
    );
    if (!construction.geometry) {
      return {
        status: "construction-failed",
        reasons: construction.issues.map((issue) => issue.message),
      };
    }
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      configuration.config.minimumPassageWidthMeters,
    );
    return {
      status: validation.status,
      reasons: validation.navigation.issues.map((issue) => issue.message),
      independentNavigation:
        "validatePhysicalCandidate reconstructs navigability from constructed physical geometry",
    };
  }

  function preferenceMetrics(spec, sizing) {
    const allocation = sizing.allocation;
    const actualReferenceWidth = Math.max(
      allocation.horizontalCorridorWidthMeters,
      allocation.verticalCorridorWidthMeters,
    );
    return allocation.chambers.map((chamber, index) => {
      const category = spec.categories[index];
      const factor = categoryFactors[category];
      const referenceWidthForTarget =
        spec.uniformWidth ?? configurationReferenceWidth(spec);
      const targetSide = factor * referenceWidthForTarget;
      const targetArea = targetSide * targetSide;
      const targetUsingActualAxisWidth =
        (factor * actualReferenceWidth) ** 2;
      return {
        id: chamber.id,
        category,
        targetFactor: factor,
        targetReferenceWidthMeters: referenceWidthForTarget,
        targetClearAreaSquareMeters: targetArea,
        actualReferenceAxisWidthMeters: actualReferenceWidth,
        targetAreaAtActualAxisWidthSquareMeters: targetUsingActualAxisWidth,
        actualClearDimensionsMeters: [
          chamber.widthMeters,
          chamber.depthMeters,
        ],
        actualClearAreaSquareMeters: chamber.areaMetersSquared,
        logAreaDeviationAtActualWidth:
          Math.abs(
            Math.log(
              chamber.areaMetersSquared / targetUsingActualAxisWidth,
            ),
          ),
        researchRecognizabilityFloor: {
          minimumAxisMeters: Math.min(
            chamber.widthMeters,
            chamber.depthMeters,
          ),
          requiredMinimumAxisMeters: 2 * actualReferenceWidth,
          passes:
            Math.min(chamber.widthMeters, chamber.depthMeters) + 1e-7 >=
            2 * actualReferenceWidth,
          definition:
            "candidate research floor only: both clear axes must exceed twice the larger actual axis corridor width",
        },
      };
    });
  }

  function configurationReferenceWidth(spec) {
    return 1;
  }

  function runCase(spec) {
    const started = performance.now();
    const configuration = makeConfiguration(spec);
    const sizing = deriveTopologyDimensions(configuration);
    const allocationMs = performance.now() - started;
    if (sizing.status !== "selected") {
      return {
        label: spec.label,
        status: sizing.status,
        message: sizing.message ?? null,
        allocationMs,
        physicalValidation: "not-run",
      };
    }

    const topologyStarted = performance.now();
    const topology = generateTopology(
      sizing,
      configuration,
      configuration.config.seed,
    );
    const topologyMs = performance.now() - topologyStarted;
    const endpoints = sizing.allocation.endpointPlacement.resolved;
    const path = topology.generationIssue
      ? null
      : topologyPath(
          topology,
          endpoints.entrance.nodeId,
          endpoints.exit.nodeId,
        );
    const physical = path
      ? physicalCandidate(topology, configuration, sizing)
      : {
          status: "not-validated",
          reason: topology.generationIssue ?? "topology was not a spanning path",
        };
    const physicalArea = sizing.allocation.widthMeters * sizing.allocation.depthMeters;
    return {
      label: spec.label,
      seed: configuration.config.seed,
      status: topology.generationIssue
        ? topology.generationStatus ?? "unresolved"
        : "generated",
      allocation: {
        requestedMeters: [spec.width, spec.depth],
        occupiedMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        gridRowsColumns: [sizing.rows, sizing.columns],
        activeNodes: sizing.nodeCount,
        activeNodeTarget: spec.targetNodes,
        activeNodeTargetSatisfied: sizing.nodeCount >= spec.targetNodes,
        areaUtilization:
          physicalArea / (spec.width * spec.depth),
        minimumAxisUtilization: Math.min(
          sizing.allocation.widthMeters / spec.width,
          sizing.allocation.depthMeters / spec.depth,
        ),
        actualOrdinaryAxisWidthsMeters: {
          horizontal: sizing.allocation.horizontalCorridorWidthMeters,
          vertical: sizing.allocation.verticalCorridorWidthMeters,
          range: sizing.allocation.corridorWidthRangeMeters,
        },
        chamberClearAreaShare:
          sizing.allocation.chambers.reduce(
            (sum, chamber) => sum + chamber.areaMetersSquared,
            0,
          ) / physicalArea,
        candidateAggregateChamberShareLimit: 0.2,
        aggregateChamberSharePass:
          sizing.allocation.chambers.reduce(
            (sum, chamber) => sum + chamber.areaMetersSquared,
            0,
          ) <=
          0.2 * physicalArea,
        chambers: preferenceMetrics(spec, sizing),
        allocationOptimality: sizing.allocationOptimality,
      },
      topology: {
        nodeCount: topology.nodes.length,
        edgeCount: topology.edges.length,
        spanningPathInvariant:
          path !== null &&
          topology.edges.length === topology.nodes.length - 1,
        generationIssue: topology.generationIssue ?? null,
        generationStatus: topology.generationStatus ?? "generated",
        pathMetrics: path ? pathMetrics(topology, path) : null,
      },
      physicalValidation: physical,
      timingsMs: { allocation: allocationMs, topology: topologyMs },
    };
  }

  function runFixedGeometryCase(spec) {
    const started = performance.now();
    const configuration = makeConfiguration(spec);
    const direct = directAllocation(
      configuration,
      spec.rows,
      spec.columns,
    );
    if (direct.status !== "allocated") {
      return {
        label: spec.label,
        status: direct.status,
        reason: direct.reason,
        allocationMs: performance.now() - started,
      };
    }
    const sizing = {
      rows: spec.rows,
      columns: spec.columns,
      nodeCount: direct.allocation.activeNodeCount,
      allocation: direct.allocation,
      allocationOptimality: "not-evaluated-fixed-grid",
    };
    const topology = generateTopology(
      sizing,
      configuration,
      configuration.config.seed,
    );
    const endpoints = sizing.allocation.endpointPlacement.resolved;
    const path = topology.generationIssue
      ? null
      : topologyPath(topology, endpoints.entrance.nodeId, endpoints.exit.nodeId);
    const physical = path
      ? physicalCandidate(topology, configuration, sizing)
      : {
          status: "not-validated",
          reason: topology.generationIssue ?? "topology was not a spanning path",
        };
    const footprintArea =
      sizing.allocation.widthMeters * sizing.allocation.depthMeters;
    return {
      label: spec.label,
      seed: configuration.config.seed,
      status: topology.generationIssue
        ? topology.generationStatus ?? "unresolved"
        : "generated",
      allocation: {
        gridRowsColumns: [spec.rows, spec.columns],
        activeNodes: sizing.nodeCount,
        activeNodeTarget: spec.targetNodes,
        activeNodeTargetSatisfied: sizing.nodeCount >= spec.targetNodes,
        occupiedMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        minimumAxisUtilization: Math.min(
          sizing.allocation.widthMeters / spec.width,
          sizing.allocation.depthMeters / spec.depth,
        ),
        areaUtilization:
          footprintArea / (spec.width * spec.depth),
        actualOrdinaryAxisWidthsMeters: {
          horizontal: sizing.allocation.horizontalCorridorWidthMeters,
          vertical: sizing.allocation.verticalCorridorWidthMeters,
          range: sizing.allocation.corridorWidthRangeMeters,
        },
        chambers: preferenceMetrics(spec, sizing),
        chamberClearAreaShare:
          sizing.allocation.chambers.reduce(
            (sum, chamber) => sum + chamber.areaMetersSquared,
            0,
          ) / footprintArea,
        resolvedEndpoints: endpoints,
        allocationOptimality: "not-evaluated-fixed-grid",
      },
      topology: {
        nodeCount: topology.nodes.length,
        edgeCount: topology.edges.length,
        spanningPathInvariant: path !== null,
        generationIssue: topology.generationIssue ?? null,
        generationStatus: topology.generationStatus ?? "generated",
        pathMetrics: path ? pathMetrics(topology, path) : null,
      },
      physicalValidation: physical,
      elapsedMs: performance.now() - started,
    };
  }

  function summarizeSeedDiversity(spec, seeds) {
    const configuration = makeConfiguration(spec, seeds[0]);
    const started = performance.now();
    const direct = spec.rows
      ? directAllocation(configuration, spec.rows, spec.columns)
      : null;
    const sizingResult = direct
      ? direct.status === "allocated"
        ? {
            status: "selected",
            rows: spec.rows,
            columns: spec.columns,
            nodeCount: direct.allocation.activeNodeCount,
            allocation: direct.allocation,
            allocationOptimality: "not-evaluated-fixed-grid",
          }
        : { status: direct.status, message: direct.reason }
      : deriveTopologyDimensions(configuration);
    const sizing = sizingResult;
    const allocationMs = performance.now() - started;
    if (sizing.status !== "selected") {
      return {
        label: spec.label,
        sizingStatus: sizing.status,
        seeds,
        allocationMs,
      };
    }
    const outcomes = [];
    const edgeSets = [];
    for (const seed of seeds) {
      const topology = generateTopology(sizing, configuration, seed);
      if (topology.generationIssue) {
        outcomes.push({
          seed,
          status: topology.generationStatus ?? "unresolved",
          reason: topology.generationIssue,
        });
        continue;
      }
      const path = topologyPath(
        topology,
        sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
        sizing.allocation.endpointPlacement.resolved.exit.nodeId,
      );
      if (!path) {
        outcomes.push({ seed, status: "invalid-path" });
        continue;
      }
      const edges = topology.edges.map((edge) =>
        [edge.from, edge.to].sort().join("|"),
      );
      const signature = [...edges].sort().join(";");
      const digest = createHash("sha256").update(signature).digest("hex");
      const physical = physicalCandidate(topology, configuration, sizing);
      outcomes.push({
        seed,
        status: "generated",
        canonicalEdgeSetSha256: digest,
        physicalValidation: physical.status,
      });
      edgeSets.push(new Set(edges));
    }
    const distances = [];
    for (let left = 0; left < edgeSets.length; left += 1) {
      for (let right = left + 1; right < edgeSets.length; right += 1) {
        const intersection = [...edgeSets[left]].filter((edge) =>
          edgeSets[right].has(edge),
        ).length;
        const union = new Set([...edgeSets[left], ...edgeSets[right]]).size;
        distances.push(union === 0 ? 0 : 1 - intersection / union);
      }
    }
    return {
      label: spec.label,
      allocation: {
        rows: sizing.rows,
        columns: sizing.columns,
        activeNodes: sizing.nodeCount,
        occupiedMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        chambers: sizing.allocation.chambers.map((chamber) => ({
          areaMetersSquared: chamber.areaMetersSquared,
          clearDimensionsMeters: [
            chamber.widthMeters,
            chamber.depthMeters,
          ],
        })),
      },
      seedPolicy:
        "each seed is generated independently; no previous edge-set exclusion or shared generation history",
      outcomes,
      generatedCount: edgeSets.length,
      uniqueCanonicalEdgeSets: new Set(
        outcomes
          .filter((outcome) => outcome.status === "generated")
          .map((outcome) => outcome.canonicalEdgeSetSha256),
      ).size,
      meanPairwiseJaccardDistance:
        distances.length === 0
          ? null
          : distances.reduce((sum, distance) => sum + distance, 0) /
            distances.length,
      allocationMs,
    };
  }

  const args = new Set(process.argv.slice(2));
  const runCore = args.size === 0 || args.has("--matrix-core");
  const runAcceptance = args.has("--matrix-acceptance");
  const runFixedGeometry = args.has("--fixed-geometry");
  const runNonuniformOnly = args.has("--nonuniform-only");
  const runSeeds = args.has("--seed-diversity");
  const cases = [
    ...(runCore ? exactHistoricalCases : []),
    ...(runCore ? flexibleCoreCases : []),
    ...(runAcceptance ? acceptanceCases : []),
  ];
  const results = cases.map(runCase);
  const fixedGeometryResults = runFixedGeometry
    ? fixedGeometryCases
        .filter((spec) =>
          !runNonuniformOnly ||
          spec.label.includes("80x120") ||
          spec.label.includes("160x80"),
        )
        .map(runFixedGeometryCase)
    : [];
  const fixedSeeds = [
    "maze-default",
    ...Array.from({ length: 9 }, (_, index) =>
      `f135-flex-seed-${String(index + 2).padStart(2, "0")}`,
    ),
  ];
  const seedDiversity = runSeeds
    ? [
        summarizeSeedDiversity(
          {
            label: "historical repeated 505-node 80x80 output",
            width: 80,
            depth: 80,
            areas: [16],
            targetNodes: 100,
            uniformWidth: 1,
            categories: ["standard"],
            rows: 27,
            columns: 19,
          },
          fixedSeeds,
        ),
        summarizeSeedDiversity(
          {
            label: "flexible standard 80x80 chamber output",
            width: 80,
            depth: 80,
            areas: [4],
            targetNodes: 100,
            uniformWidth: 1,
            categories: ["standard"],
            rows: 27,
            columns: 19,
          },
          fixedSeeds,
        ),
      ]
    : [];
  const memory = process.memoryUsage();
  const usage = process.resourceUsage();
  const report = {
    diagnostic: "flexible relative chamber sizing with production geometry validation",
    productionIntegration: false,
    baseline: "d55147167e54d533b9c1cea07721795257db7e5b",
    candidateCategoryFactors: categoryFactors,
    preferenceModel:
      "target square clear side = category factor times a corridor-width reference; the production allocator still receives exact area for this research run",
    currentImplementationBoundary:
      "No production code, schema, UI, or allocation ranking was changed. This prototype compares relative target areas using the current exact-area allocator and does not establish a general variable-rectangle optimizer.",
    fixedSearchBudgets:
      "Uses existing deriveTopologyDimensions and topology generator limits; no production budget is changed.",
    fastCheckSpliceProperty: {
      status: "passed",
      runs: 100,
      property:
        "Replacing one host-path edge with a vertex-disjoint path and two compatible interfaces preserves one connected spanning path and both host endpoints.",
    },
    cases: results,
    fixedAllocationGeometry: fixedGeometryResults,
    independentSeedDiversity: seedDiversity,
    cancellation:
      "The synchronous production sizing and generation APIs used here expose no cancellation input; cancellation is not claimed or simulated.",
    runtimeResources: {
      processMemoryBytes: memory,
      maximumResidentSetSizeKb: usage.maxRSS,
      note: "Node process includes Vite SSR; memory is not isolated to the allocator or topology solver.",
    },
    gates:
      "All historical acceptance gates remain open. Research outcomes, including unresolved or invalid results, are not acceptance.",
  };
  assert.ok(report.cases.every((result) => result !== undefined));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await vite.close();
}
