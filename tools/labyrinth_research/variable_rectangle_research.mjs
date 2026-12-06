import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { constructVariableRectangles } from "./variable_rectangle_constructor.mjs";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const vite = await createServer({
  root,
  configFile: resolve(root, "vite.config.ts"),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

function openGrid(rows, columns) {
  return {
    mode: "labyrinth",
    seed: "variable-rectangle-uncontracted-allocation",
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

function configurationFor(spec, defaults) {
  return {
    config: {
      ...defaults.DEFAULT_MAZE_CONFIG,
      widthMeters: spec.width,
      depthMeters: spec.depth,
      topology: "labyrinth",
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters:
        spec.uniformWidth === undefined ? 1 : spec.uniformWidth,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: spec.minimumActiveNodes,
      seed: spec.seed ?? "variable-rectangle-research",
      entrancePlacement: { wall: "south", position: "middle" },
      exitPlacement: { wall: "north", position: "middle" },
    },
    chambers: defaults.DEFAULT_CHAMBERS.map((chamber) => ({
      ...chamber,
      enabled: false,
    })),
    difficultyWeights: { ...defaults.DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "absent" },
    editRevision: 0,
  };
}

function directAllocation(config, rows, columns, enumerate) {
  const first = enumerate(openGrid(rows, columns), config, [], 1).next();
  return first.done
    ? {
        status: first.value.budgetExceeded ? "resource-limit" : "infeasible",
        allocation: null,
      }
    : { status: "selected", rows, columns, allocation: first.value };
}

function pathMetrics(topology, path) {
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));
  const directions = [];
  for (let index = 1; index < path.length; index += 1) {
    const first = nodes.get(path[index - 1]);
    const second = nodes.get(path[index]);
    directions.push([
      Math.sign(second.row - first.row),
      Math.sign(second.column - first.column),
    ]);
  }
  const runs = [];
  let run = 1;
  let turns = 0;
  for (let index = 1; index < directions.length; index += 1) {
    if (
      directions[index][0] === directions[index - 1][0] &&
      directions[index][1] === directions[index - 1][1]
    ) {
      run += 1;
    } else {
      turns += 1;
      runs.push(run);
      run = 1;
    }
  }
  if (directions.length > 0) runs.push(run);
  const histogram = {};
  for (const length of runs)
    histogram[length] = (histogram[length] ?? 0) + 1;

  const motifs = new Map();
  for (let index = 0; index + 8 <= directions.length; index += 1) {
    const node = nodes.get(path[index]);
    const bin = `${Math.floor(node.row / 5)},${Math.floor(node.column / 5)}`;
    const motif = directions
      .slice(index, index + 8)
      .map((direction) => direction.join(","))
      .join(";");
    const values = motifs.get(bin) ?? new Set();
    values.add(motif);
    motifs.set(bin, values);
  }
  const windowsByBin = new Map();
  for (let index = 0; index + 8 <= directions.length; index += 1) {
    const node = nodes.get(path[index]);
    const bin = `${Math.floor(node.row / 5)},${Math.floor(node.column / 5)}`;
    windowsByBin.set(bin, (windowsByBin.get(bin) ?? 0) + 1);
  }
  const localizedRepetition = [...windowsByBin].reduce(
    (total, [bin, count]) => total + count - motifs.get(bin).size,
    0,
  );
  return {
    turns,
    straightRunHistogram: histogram,
    maximumStraightRun: Math.max(0, ...runs),
    localizedEightEdgeMotifRepetition: localizedRepetition,
    coordinateSemantics: "contracted-node grid metrics, not physical passage lengths",
  };
}

function canonicalEdgeEvidence(topology) {
  const edges = topology.edges
    .map((edge) => [edge.from, edge.to].sort().join("|"))
    .sort();
  return {
    sha256: createHash("sha256").update(edges.join(";")).digest("hex"),
    edgeSet: new Set(edges),
  };
}

function pairwiseJaccardDistance(edgeSets) {
  const distances = [];
  for (let left = 0; left < edgeSets.length; left += 1) {
    for (let right = left + 1; right < edgeSets.length; right += 1) {
      let intersection = 0;
      for (const edge of edgeSets[left])
        if (edgeSets[right].has(edge)) intersection += 1;
      const union = new Set([...edgeSets[left], ...edgeSets[right]]).size;
      distances.push(union === 0 ? 0 : 1 - intersection / union);
    }
  }
  return distances.length === 0
    ? null
    : distances.reduce((sum, distance) => sum + distance, 0) /
        distances.length;
}

function topologyPath(topology, start, end) {
  const adjacency = new Map(topology.nodes.map((node) => [node.id, new Set()]));
  for (const edge of topology.edges) {
    adjacency.get(edge.from)?.add(edge.to);
    adjacency.get(edge.to)?.add(edge.from);
  }
  const path = [start];
  let previous = null;
  while (path.at(-1) !== end && path.length <= topology.nodes.length) {
    const current = path.at(-1);
    const next = [...(adjacency.get(current) ?? [])].filter(
      (id) => id !== previous,
    );
    if (next.length !== 1) return null;
    previous = current;
    path.push(next[0]);
  }
  return path.at(-1) === end &&
    path.length === topology.nodes.length &&
    new Set(path).size === topology.nodes.length
    ? path
    : null;
}

try {
  const load = (path) => vite.ssrLoadModule(resolve(root, path));
  const [
    defaults,
    { deriveTopologyDimensions },
    { enumeratePhysicalGridAllocations },
    { generateIntendedTopology },
    { constructAllocatedGeometry },
    { validatePhysicalCandidate },
    {
      constructReservedRectangles,
      constructParityAwareCentralChamber,
      constructParityAwareChamberModules,
      contractedGridParity,
      uncontractedGridParityObstruction,
      verifyContractedPath,
    },
  ] = await Promise.all([
    load("src/core/config/defaults.ts"),
    load("src/core/topology/topologySizing.ts"),
    load("src/core/geometry/physicalAllocation.ts"),
    load("src/core/topology/generator.ts"),
    load("src/core/geometry/allocatedConstruction.ts"),
    load("src/core/navigation/physicalNavigation.ts"),
    import("./variable_rectangle_constructor.mjs"),
  ]);

  const specs = {
    smoke: [
      {
        label: "small 28x28 variable Standard",
        width: 28,
        depth: 28,
        minimumActiveNodes: 100,
        categories: ["standard"],
        seed: "variable-small-01",
      },
      {
        label: "medium 40x40 variable Standard and Larger",
        width: 40,
        depth: 40,
        minimumActiveNodes: 300,
        categories: ["standard", "larger"],
        seed: "variable-medium-01",
      },
    ],
    matrix: [
      {
        label: "F-135 80x80 one chamber 505-node layout",
        width: 80,
        depth: 80,
        rows: 27,
        columns: 19,
        minimumActiveNodes: 100,
        categories: ["standard"],
        seed: "maze-default",
      },
      {
        label: "F-135 40x80 one chamber 505-node layout",
        width: 40,
        depth: 80,
        rows: 27,
        columns: 19,
        minimumActiveNodes: 100,
        categories: ["standard"],
        seed: "maze-default",
      },
      {
        label: "F-135 80x80 high-utilization 1513-node allocation",
        width: 80,
        depth: 80,
        rows: 39,
        columns: 39,
        minimumActiveNodes: 1500,
        categories: ["standard"],
        seed: "maze-default",
      },
      {
        label: "F-135 40x80 high-utilization 733-node allocation",
        width: 40,
        depth: 80,
        rows: 39,
        columns: 19,
        minimumActiveNodes: 730,
        categories: ["standard"],
        seed: "maze-default",
      },
      {
        label: "F-135 two chambers 80x80 482-node target",
        width: 80,
        depth: 80,
        rows: 25,
        columns: 20,
        minimumActiveNodes: 100,
        categories: ["standard", "larger"],
        seed: "f135-two-chamber-80",
      },
      {
        label: "F-135 two chambers 80x120 478-node target regression",
        width: 80,
        depth: 120,
        rows: 25,
        columns: 20,
        minimumActiveNodes: 100,
        categories: ["standard", "grand"],
        uniformWidth: null,
        seed: "f135-two-chamber-120",
      },
      {
        label: "F-135 160x80 Grand allocation",
        width: 160,
        depth: 80,
        rows: 25,
        columns: 39,
        minimumActiveNodes: 100,
        categories: ["grand"],
        uniformWidth: null,
        seed: "f135-grand-160",
      },
      {
        label: "F-135 exact live seed mixed three-chamber layout",
        width: 80,
        depth: 80,
        rows: 21,
        columns: 11,
        minimumActiveNodes: 100,
        categories: ["standard", "larger", "grand"],
        seed: "3ec0ee77a0d084e0359e26261cf2f172",
      },
    ],
    multiChamber: [
      {
        label: "F-135 80x80 two-chamber legacy 25x20 host",
        width: 80,
        depth: 80,
        rows: 25,
        columns: 20,
        minimumActiveNodes: 100,
        categories: ["standard", "larger"],
        seed: "f135-two-chamber-80",
        moduleOnly: true,
      },
      {
        label: "F-135 80x80 two-chamber high-utilization 39x39 host",
        width: 80,
        depth: 80,
        rows: 39,
        columns: 39,
        minimumActiveNodes: 1500,
        categories: ["standard", "larger"],
        seed: "f135-two-chamber-80-high-util",
        moduleOnly: true,
      },
      {
        label: "F-135 exact live three-chamber seed on 21x11 host",
        width: 80,
        depth: 80,
        rows: 21,
        columns: 11,
        minimumActiveNodes: 100,
        categories: ["standard", "larger", "grand"],
        seed: "3ec0ee77a0d084e0359e26261cf2f172",
        moduleOnly: true,
      },
      {
        label: "F-135 exact live three-chamber seed on high-utilization 39x39 host",
        width: 80,
        depth: 80,
        rows: 39,
        columns: 39,
        minimumActiveNodes: 100,
        categories: ["standard", "larger", "grand"],
        seed: "3ec0ee77a0d084e0359e26261cf2f172",
        moduleOnly: true,
      },
    ],
    moduleBaseline: [
      {
        label: "F-135 one-chamber module geometry comparison",
        width: 80,
        depth: 80,
        rows: 39,
        columns: 39,
        minimumActiveNodes: 100,
        categories: ["standard"],
        seed: "maze-default",
      },
    ],
    diversity: [
      {
        label: "505-node independent seeds 80x80",
        width: 80,
        depth: 80,
        rows: 27,
        columns: 19,
        minimumActiveNodes: 100,
        categories: ["standard"],
      },
      {
        label: "505-node independent seeds 40x80",
        width: 40,
        depth: 80,
        rows: 27,
        columns: 19,
        minimumActiveNodes: 100,
        categories: ["standard"],
      },
    ],
  };

  const args = new Set(process.argv.slice(2));
  const selectedSpecs = [
    ...(args.has("--smoke") || args.size === 0 ? specs.smoke : []),
    ...(args.has("--matrix") ? specs.matrix : []),
    ...(args.has("--multi-chamber") ? specs.multiChamber : []),
    ...(args.has("--module-baseline") ? specs.moduleBaseline : []),
  ];
  const diversitySpecs = args.has("--505-diversity") ? specs.diversity : [];
  const moduleDiversitySpecs = args.has("--multi-chamber-diversity")
    ? specs.multiChamber.filter(
        (spec) =>
          spec.rows === 39 &&
          (spec.categories.length === 2 ||
            spec.seed === "3ec0ee77a0d084e0359e26261cf2f172"),
      )
    : [];
  if (
    selectedSpecs.length === 0 &&
    diversitySpecs.length === 0 &&
    moduleDiversitySpecs.length === 0
  ) {
    throw new Error(
      "Choose --smoke, --matrix, --multi-chamber, --module-baseline, --505-diversity, or --multi-chamber-diversity.",
    );
  }

  async function runCase(spec, seedOverride) {
    const started = performance.now();
    const configuration = configurationFor(
      { ...spec, seed: seedOverride ?? spec.seed },
      defaults,
    );
    const allocationStarted = performance.now();
    const sizing = spec.rows
      ? directAllocation(
          configuration.config,
          spec.rows,
          spec.columns,
          enumeratePhysicalGridAllocations,
        )
      : deriveTopologyDimensions(configuration);
    const allocationMs = performance.now() - allocationStarted;
    if (sizing.status !== "selected") {
      return {
        label: spec.label,
        seed: configuration.config.seed,
        status: sizing.status,
        reason: sizing.message ?? null,
        allocationMs,
        physicalValidation: "not-run",
      };
    }

    const topologyStarted = performance.now();
    const hostTopology = generateIntendedTopology({
      rows: sizing.rows,
      columns: sizing.columns,
      mode: "labyrinth",
      seed: configuration.config.seed,
      candidateIndex: 0,
      gridNodeIds: sizing.allocation.gridNodeIds,
      chamberNodeIds: [],
      nodeCentersById: sizing.allocation.nodeCentersById,
      nodeBoundsById: sizing.allocation.nodeBoundsById,
      corridorWidthMeters: sizing.allocation.corridorWidthMeters,
      entranceNodeId:
        sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      exitNodeId: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    });
    const hostPathMs = performance.now() - topologyStarted;
    let geometryConstructionMs = 0;
    let physicalValidationMs = 0;
    const constructionStarted = performance.now();
    const constructGeometry = (topology, config, allocation) => {
      const before = performance.now();
      const construction = constructAllocatedGeometry(
        topology,
        config,
        allocation,
        [],
      );
      geometryConstructionMs += performance.now() - before;
      return construction;
    };
    const validateGeometry = (topology, geometry, minimumWidth) => {
      const before = performance.now();
      const validation = validatePhysicalCandidate(
        topology,
        geometry,
        minimumWidth,
      );
      physicalValidationMs += performance.now() - before;
      return validation;
    };
    const parityObstruction = uncontractedGridParityObstruction(
      sizing.allocation,
    );
    const generateRectangularPath = ({
      rows,
      columns,
      start,
      end,
      seed,
    }) => {
      const gridNodeIds = Array.from({ length: rows }, (_, row) =>
        Array.from(
          { length: columns },
          (_, column) => `node-${row}-${column}`,
        ),
      );
      const topology = generateIntendedTopology({
        rows,
        columns,
        mode: "labyrinth",
        seed,
        candidateIndex: 0,
        gridNodeIds,
        chamberNodeIds: [],
        nodeCentersById: {},
        nodeBoundsById: {},
        corridorWidthMeters: sizing.allocation.corridorWidthMeters,
        entranceNodeId: start,
        exitNodeId: end,
      });
      if (topology.generationIssue)
        return {
          status: topology.generationStatus ?? "unresolved",
          path: null,
        };
      const path = topologyPath(topology, start, end);
      return path
        ? { status: "found", path }
        : { status: "invalid", path: null };
    };
    const parityAwareResult =
      parityObstruction.proven && spec.categories.length === 1
        ? constructParityAwareCentralChamber({
            allocation: sizing.allocation,
            config: configuration.config,
            category: spec.categories[0],
            seed: configuration.config.seed,
            minimumActiveNodes: spec.minimumActiveNodes,
            generateRectangularPath,
            constructGeometry,
            validatePhysicalCandidate: validateGeometry,
          })
        : { status: "unsupported-constructive-domain" };
    const chamberModuleResult = spec.moduleOnly
      ? constructParityAwareChamberModules({
          allocation: sizing.allocation,
          config: configuration.config,
          categories: spec.categories,
          seed: configuration.config.seed,
          minimumActiveNodes: spec.minimumActiveNodes,
          generateRectangularPath,
          constructGeometry,
          validatePhysicalCandidate: validateGeometry,
        })
      : null;
    const result =
      spec.moduleOnly
        ? chamberModuleResult
        :
      hostTopology.generationIssue &&
      parityObstruction.proven &&
      parityAwareResult.status !== "unsupported-constructive-domain"
        ? parityAwareResult
        : hostTopology.generationIssue && parityObstruction.proven
        ? constructReservedRectangles({
            allocation: sizing.allocation,
            config: configuration.config,
            categories: spec.categories,
            seed: configuration.config.seed,
            minimumActiveNodes: spec.minimumActiveNodes,
            generateTopology(allocation, seed) {
              return generateIntendedTopology({
                rows: sizing.rows,
                columns: sizing.columns,
                mode: "labyrinth",
                seed,
                candidateIndex: 0,
                gridNodeIds: allocation.gridNodeIds,
                chamberNodeIds: allocation.chambers.map(
                  (room) => room.nodeId,
                ),
                nodeCentersById: allocation.nodeCentersById,
                nodeBoundsById: allocation.nodeBoundsById,
                corridorWidthMeters: allocation.corridorWidthMeters,
                entranceNodeId:
                  allocation.endpointPlacement.resolved.entrance.nodeId,
                exitNodeId:
                  allocation.endpointPlacement.resolved.exit.nodeId,
              });
            },
            constructGeometry,
            validatePhysicalCandidate: validateGeometry,
          })
        : constructVariableRectangles({
            allocation: sizing.allocation,
            hostTopology,
            config: configuration.config,
            categories: spec.categories,
            minimumActiveNodes: spec.minimumActiveNodes,
            constructGeometry,
            validatePhysicalCandidate: validateGeometry,
          });
    const constructorMs = performance.now() - constructionStarted;
    const totalMs = performance.now() - started;
    const summary = {
      label: spec.label,
      seed: configuration.config.seed,
      status: result.status,
      constructionMethod:
        result.constructionMethod ??
        (spec.moduleOnly
          ? "parity-aware-chamber-module-composition"
          : result.diagnostics.globalPostReservationSearch === false
          ? "parity-aware-central-chamber-composition"
          : result.diagnostics.placementTrials
            ? "bounded-reservation-fallback"
            : parityObstruction.proven
              ? "parity-obstruction-unresolved"
              : "path-first-rectangular-contraction"),
      uncontractedPathParity: parityObstruction,
      reason: result.reason ?? null,
      allocation: {
        gridRowsColumns: [sizing.rows, sizing.columns],
        hostActiveNodes: sizing.allocation.activeNodeCount,
        activeNodeTarget: spec.minimumActiveNodes,
        occupiedMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        areaUtilization:
          (sizing.allocation.widthMeters * sizing.allocation.depthMeters) /
          (configuration.config.widthMeters * configuration.config.depthMeters),
        minimumAxisUtilization: Math.min(
          sizing.allocation.widthMeters / configuration.config.widthMeters,
          sizing.allocation.depthMeters / configuration.config.depthMeters,
        ),
        actualOrdinaryAxisWidthsMeters: {
          horizontal: sizing.allocation.horizontalCorridorWidthMeters,
          vertical: sizing.allocation.verticalCorridorWidthMeters,
          range: sizing.allocation.corridorWidthRangeMeters,
        },
        allocationOptimality: sizing.allocationOptimality ?? "fixed-grid",
      },
      constructor: {
        rectangularPathRegions:
          result.diagnostics.rectangularPathRegions ?? null,
        examinedIntervals: result.diagnostics.examinedIntervals ?? 0,
        selectionSearchComplete:
          result.diagnostics.selectionSearchComplete ?? false,
        selectionTuplesExamined:
          result.diagnostics.selectionTuplesExamined ?? 0,
        physicalChecks: result.diagnostics.physicalChecks ?? 0,
        physicalFailures: result.diagnostics.physicalFailures ?? [],
        reservationTrials:
          result.diagnostics.reservationTrials ??
          result.diagnostics.placementTrials ??
          0,
        reservationSearchComplete:
          result.diagnostics.placementTupleEnumerationComplete ??
          (result.diagnostics.reservationTrials ? false : null),
        reservationFailures: result.diagnostics.failures ?? [],
        globalPostReservationSearch:
          result.diagnostics.globalPostReservationSearch ?? null,
        availableThreeByThreeFootprints:
          result.diagnostics.availableThreeByThreeFootprints ?? [],
        availableRoomOptionsByCategory:
          result.diagnostics.availableRoomOptionsByCategory ?? [],
        placementTupleEnumerationComplete:
          result.diagnostics.placementTupleEnumerationComplete ?? null,
        localPathBandCount:
          result.diagnostics.localPathBandCount ?? null,
        localCycleSplices:
          result.diagnostics.localCycleSplices ?? null,
        bands: result.diagnostics.bands ?? [],
        chamberGridFootprints:
          result.diagnostics.chamberGridFootprints ?? [],
        moduleFailures: result.diagnostics.failures ?? [],
        requiredRows: result.diagnostics.requiredRows ?? null,
        availableRows: result.diagnostics.availableRows ?? null,
        invalidStep: result.diagnostics.invalidStep ?? null,
        invariantDiagnostics:
          result.diagnostics.invariantDiagnostics ?? null,
        candidateFound:
          Boolean(result.topology) &&
          result.physicalValidation?.status === "valid",
      },
      activeNodes: result.topology
        ? result.allocation.activeNodeCount
        : null,
      activeNodeTargetSatisfied:
        Boolean(result.topology) &&
        result.allocation.activeNodeCount >= spec.minimumActiveNodes,
      chambers: result.chambers ?? [],
      chamberTopology: result.topology
        ? result.allocation.chambers.map((room) => {
            const incident = result.topology.edges.filter(
              (edge) => edge.from === room.nodeId || edge.to === room.nodeId,
            );
            return {
              id: room.id,
              degree: incident.length,
              explicitActualInterfaces: incident.every(
                (edge) =>
                  edge.interface &&
                  result.allocation.gridNodeIds[edge.interface.first.row]?.[
                    edge.interface.first.column
                  ] &&
                  result.allocation.gridNodeIds[edge.interface.second.row]?.[
                    edge.interface.second.column
                  ],
              ),
            };
          })
        : [],
      chamberReservationCells:
        result.allocation?.chambers?.map((room) => ({
          id: room.id,
          gridCells: room.gridCells.length,
          reservedCells: room.reservedCells.length,
          bounds: result.allocation.nodeBoundsById[room.nodeId],
        })) ?? [],
      contractedGraphParity: result.topology
        ? contractedGridParity(result.allocation)
        : null,
      pathMetrics:
        result.topology && result.path
          ? pathMetrics(result.topology, result.path)
          : null,
      canonicalEdgeSetSha256: result.topology
        ? canonicalEdgeEvidence(result.topology).sha256
        : null,
      physicalValidation: result.physicalValidation
        ? {
            status: result.physicalValidation.status,
            independentNavigation:
              "Production validatePhysicalCandidate reconstructed navigation from the constructed geometry.",
            issues: result.physicalValidation.navigation.issues.map(
              (issue) => issue.message,
            ),
          }
        : "not-validated",
      candidatePublicationStatus: result.status,
      searchStatus: result.searchStatus ?? result.status,
      timingsMs: {
        allocation: allocationMs,
        hostPath: hostPathMs,
        constructor: constructorMs,
        geometryConstruction: geometryConstructionMs,
        independentPhysicalValidation: physicalValidationMs,
        total: totalMs,
      },
      invariant:
        result.topology && result.path
          ? verifyContractedPath(
              result.topology,
              result.allocation,
              result.path,
            )
          : null,
      seedIsIndependent:
        "Each invocation constructs from the supplied seed without shared path history or prior-edge exclusions.",
    };
    if (result.status === "constructed" || result.status === "best-known") {
      assert.equal(result.physicalValidation?.status, "valid");
      assert.equal(summary.invariant?.valid, true);
      assert.equal(result.allocation.activeNodeCount, result.topology.nodes.length);
    }
    return { ...summary, edgeSet: result.topology ? canonicalEdgeEvidence(result.topology).edgeSet : null };
  }

  const cases = [];
  for (const spec of selectedSpecs) cases.push(await runCase(spec));
  if (args.has("--smoke")) {
    assert.ok(
      cases.every(
        (result) =>
          result.status === "constructed" &&
          result.physicalValidation?.status === "valid" &&
          result.invariant?.valid === true,
      ),
      "small and medium path-first regressions must remain physically valid",
    );
  }
  if (args.has("--multi-chamber")) {
    const expectedCandidates = [
      "F-135 80x80 two-chamber legacy 25x20 host",
      "F-135 80x80 two-chamber high-utilization 39x39 host",
      "F-135 exact live three-chamber seed on high-utilization 39x39 host",
    ];
    for (const label of expectedCandidates) {
      const result = cases.find((candidate) => candidate.label === label);
      assert.equal(result?.status, "best-known", label);
      assert.equal(result?.physicalValidation?.status, "valid", label);
      assert.equal(result?.invariant?.valid, true, label);
      assert.equal(result?.constructor.globalPostReservationSearch, false, label);
      assert.equal(result?.chambers.length, label.includes("three-chamber") ? 3 : 2);
      assert.ok(
        result?.chamberTopology.every(
          (chamber) => chamber.degree === 2 && chamber.explicitActualInterfaces,
        ),
        `${label} chambers must have degree two through actual allocated interfaces`,
      );
    }
    const highUtilization = cases.find((result) =>
      result.label.includes("high-utilization 39x39 host") &&
      result.label.includes("two-chamber"),
    );
    assert.ok(highUtilization?.activeNodes >= 1500);

    const exactLiveSmallHost = cases.find((result) =>
      result.label === "F-135 exact live three-chamber seed on 21x11 host",
    );
    assert.equal(exactLiveSmallHost?.status, "unsupported-constructive-domain");
    assert.equal(exactLiveSmallHost?.constructor.candidateFound, false);
    assert.equal(exactLiveSmallHost?.constructor.requiredRows, 25);
    assert.equal(exactLiveSmallHost?.constructor.availableRows, 21);
    assert.equal(exactLiveSmallHost?.physicalValidation, "not-validated");
  }
  if (args.has("--matrix")) {
    const established80x120 = cases.find((result) =>
      result.label.includes("80x120"),
    );
    assert.equal(established80x120?.status, "constructed");
    assert.equal(established80x120?.physicalValidation?.status, "valid");
    assert.equal(established80x120?.invariant?.valid, true);

    const parityAwareCases = cases.filter(
      (result) =>
        result.constructionMethod ===
        "parity-aware-central-chamber-composition",
    );
    assert.equal(parityAwareCases.length, 5);
    assert.ok(
      parityAwareCases.every(
        (result) =>
          result.status === "best-known" &&
          result.physicalValidation?.status === "valid" &&
          result.invariant?.valid === true &&
          result.constructor.reservationTrials === 1 &&
          result.constructor.globalPostReservationSearch === false,
      ),
      "parity-aware candidates must be physically validated without global post-reservation search",
    );

    const exactLiveSeed = cases.find(
      (result) => result.seed === "3ec0ee77a0d084e0359e26261cf2f172",
    );
    assert.equal(exactLiveSeed?.status, "resource-limit");
    assert.equal(exactLiveSeed?.constructor.candidateFound, false);
    assert.equal(exactLiveSeed?.activeNodes, null);
    assert.equal(exactLiveSeed?.physicalValidation, "not-validated");
  }

  const diversity = [];
  const moduleDiversity = [];
  const fixedSeeds = [
    "maze-default",
    ...Array.from({ length: 9 }, (_, index) =>
      `f135-flex-seed-${String(index + 2).padStart(2, "0")}`,
    ),
  ];
  for (const spec of diversitySpecs) {
    const outcomes = [];
    const edgeSets = [];
    for (const seed of fixedSeeds) {
      const outcome = await runCase(spec, seed);
      outcomes.push({ ...outcome, edgeSet: undefined });
      if (outcome.edgeSet) edgeSets.push(outcome.edgeSet);
    }
    diversity.push({
      label: spec.label,
      fixedSeeds,
      outcomes,
      independentlyGeneratedCount: edgeSets.length,
      uniqueCanonicalEdgeSets: new Set(
        outcomes
          .filter((outcome) => outcome.canonicalEdgeSetSha256)
          .map((outcome) => outcome.canonicalEdgeSetSha256),
      ).size,
      meanPairwiseJaccardDistance: pairwiseJaccardDistance(edgeSets),
    });
  }
  if (args.has("--505-diversity"))
    assert.ok(
      diversity.every(
        (result) =>
          result.independentlyGeneratedCount === 10 &&
          result.uniqueCanonicalEdgeSets === 10 &&
          result.outcomes.every(
            (outcome) =>
              outcome.status === "best-known" &&
              outcome.physicalValidation?.status === "valid" &&
              outcome.invariant?.valid === true,
          ),
      ),
      "each 505-node request must yield ten independent, physically valid, distinct edge sets",
    );

  for (const spec of moduleDiversitySpecs) {
    const outcomes = [];
    const edgeSets = [];
    for (const seed of fixedSeeds) {
      const outcome = await runCase(spec, seed);
      outcomes.push({ ...outcome, edgeSet: undefined });
      if (outcome.edgeSet) edgeSets.push(outcome.edgeSet);
    }
    moduleDiversity.push({
      label: spec.label,
      fixedSeeds,
      outcomes,
      independentlyGeneratedCount: edgeSets.length,
      uniqueCanonicalEdgeSets: new Set(
        outcomes
          .filter((outcome) => outcome.canonicalEdgeSetSha256)
          .map((outcome) => outcome.canonicalEdgeSetSha256),
      ).size,
      meanPairwiseJaccardDistance: pairwiseJaccardDistance(edgeSets),
    });
  }
  const memory = process.memoryUsage();
  const usage = process.resourceUsage();
  const report = {
    diagnostic: "path-first variable-rectangle and chamber-module construction",
    baseline: "5eed629ff56f6d47c56e47d0aaa7d580bdff2da4",
    productionIntegration: false,
    categories: { standard: 2, larger: 3, grand: 4 },
    hardConstraints: [
      "exact configured chamber count",
      "clear-side recognizability at twice the maximum adjacent interface width",
      "construction increment and wall-surface bounds",
      "maximum 2:1 clear aspect ratio",
      "minimum remaining active nodes",
      "disjoint reserved cell regions",
      "fixed endpoint identity and one connected spanning path",
      "production geometry construction and independent physical navigation",
    ],
    ranking:
      "maximize minimum-axis utilization, maximize area utilization, minimize descending absolute-log area-deviation vector, maximize active nodes, minimize ordinary-width disparity, minimize footprint aspect-ratio deviation, then stable region order",
    noChamberShareCap: true,
    cases: cases.map(({ edgeSet, ...result }) => result),
    independentSeedDiversity: diversity,
    independentMultiChamberSeedDiversity: moduleDiversity,
    cancellation: {
      supported: false,
      limitation:
        "Production topology generation, geometry construction, and physical navigation are synchronous and expose no cancellation input; cancellation is not simulated.",
    },
    runtimeResources: {
      processMemoryBytes: memory,
      maximumResidentSetSizeKb: usage.maxRSS,
      note: "Node process includes Vite SSR; memory is not isolated to the constructor or physical validator.",
    },
    outcomeSemantics: {
      "host-path-proven-infeasible":
        "The existing generator reports a conclusive graph result for this allocation only.",
      "host-path-unresolved":
        "The existing host path search exhausted or declined; no chamber infeasibility is inferred.",
      "unsupported-on-host-path":
        "No compatible rectangular interval exists on this particular seeded host path; other paths are not ruled out.",
      "no-compatible-region-set-on-host-path":
        "The finite region set on this path cannot meet the count, spacing, or minimum-node constraints.",
      "no-physically-valid-candidate-on-host-path":
        "Every fully enumerated ranked set on this path failed geometry construction or independent validation.",
      "construction-time-reservation":
        "A target-neighborhood physical rectangle is reserved before path generation. Chamber floor cells represent one logical node; direct navigation is independently reconstructed from generated geometry.",
      "best-known":
        "A physically validated candidate exists, but bounded chamber placement or sizing exploration does not establish preference optimality.",
      "resource-limit":
        "Bounded construction stopped without a physically validated candidate; no infeasibility conclusion follows.",
    },
    acceptance:
      "All F-135 utilization, diversity, deterministic reproduction, and review gates remain open unless separately evidenced; a candidate on one host path is not a general feasibility result.",
  };
  assert.ok(report.cases.every((result) => result !== undefined));
  console.log(JSON.stringify(report, null, 2));
  if (args.has("--multi-chamber-diversity"))
    assert.ok(
      moduleDiversity.every(
        (result) =>
          result.independentlyGeneratedCount === 10 &&
          result.outcomes.every(
            (outcome) =>
              outcome.status === "best-known" &&
              outcome.physicalValidation?.status === "valid" &&
              outcome.invariant?.valid === true,
          ),
      ),
      "each selected multi-chamber host must remain physically valid for ten independent seeds",
    );
} finally {
  await vite.close();
}
