import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const vite = await createServer({
  root,
  configFile: resolve(root, "vite.config.ts"),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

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
    { effectiveMaximumOrdinaryCorridorWidthMeters },
    { deriveCandidateId },
    {
      CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      TOPOLOGY_GENERATOR_ALGORITHM_VERSION,
      TOPOLOGY_SIZING_ALGORITHM_VERSION,
    },
  ] = await Promise.all([
    load("src/core/config/defaults.ts"),
    load("src/core/geometry/allocatedConstruction.ts"),
    load("src/core/geometry/physicalAllocation.ts"),
    load("src/core/navigation/physicalNavigation.ts"),
    load("src/core/generation/candidateWorker.ts"),
    load("src/core/topology/generator.ts"),
    load("src/core/topology/topologySizing.ts"),
    load("src/core/config/validation.ts"),
    load("src/core/config/seed.ts"),
    load("src/core/algorithmVersions.ts"),
  ]);

  const chamberSeeds = [
    "maze-default",
    "f135-chamber-seed-02",
    "f135-chamber-seed-03",
    "f135-chamber-seed-04",
    "f135-chamber-seed-05",
    "f135-chamber-seed-06",
    "f135-chamber-seed-07",
    "f135-chamber-seed-08",
    "f135-chamber-seed-09",
    "f135-chamber-seed-10",
  ];

  function makeConfiguration(
    widthMeters,
    depthMeters,
    { chambered = false, uniformCorridorWidthMeters = null, seed },
  ) {
    return {
      config: {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters,
        depthMeters,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes: 100,
        seed,
        entrancePlacement: { wall: "south", position: "middle" },
        exitPlacement: { wall: "north", position: "middle" },
      },
      chambers: DEFAULT_CHAMBERS.map((chamber) => ({
        ...chamber,
        enabled: chambered && chamber.id === "chamber-1",
        ...(chamber.id === "chamber-1" ? { areaMetersSquared: 16 } : {}),
      })),
      difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
      wallPlacementPreference: "automatic",
      progressionInput: { status: "absent" },
      editRevision: 0,
    };
  }

  function allocationMetrics(sizing, configuration) {
    const allocation = sizing.allocation;
    return {
      requestMeters: [
        configuration.config.widthMeters,
        configuration.config.depthMeters,
      ],
      actualMeters: [allocation.widthMeters, allocation.depthMeters],
      rows: sizing.rows,
      columns: sizing.columns,
      activeNodes: sizing.nodeCount,
      gridCells: sizing.rows * sizing.columns,
      corridorWidthsMeters: allocation.corridorWidthRangeMeters,
      effectiveMaximumOrdinaryCorridorWidthMeters:
        effectiveMaximumOrdinaryCorridorWidthMeters(configuration.config),
      allocationStatus: sizing.allocationOptimality,
      axisUtilization: [
        allocation.widthMeters / configuration.config.widthMeters,
        allocation.depthMeters / configuration.config.depthMeters,
      ],
      areaUtilization:
        (allocation.widthMeters / configuration.config.widthMeters) *
        (allocation.depthMeters / configuration.config.depthMeters),
      allocationOptimality: sizing.allocationOptimality,
      endpoints: allocation.endpointPlacement.resolved,
      chambers: allocation.chambers.map((chamber) => ({
        id: chamber.id,
        areaMetersSquared: chamber.areaMetersSquared,
        gridCells: chamber.gridCells,
        reservedCells: chamber.reservedCells,
      })),
    };
  }

  function createTopology(sizing, seed) {
    return generateIntendedTopology({
      rows: sizing.rows,
      columns: sizing.columns,
      mode: "labyrinth",
      seed,
      gridNodeIds: sizing.allocation.gridNodeIds,
      chamberNodeIds: sizing.allocation.chambers.map(
        (chamber) => chamber.nodeId,
      ),
      nodeCentersById: sizing.allocation.nodeCentersById,
      nodeBoundsById: sizing.allocation.nodeBoundsById,
      corridorWidthMeters: sizing.allocation.corridorWidthMeters,
      entranceNodeId:
        sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      exitNodeId: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    });
  }

  function edgeSet(topology) {
    return new Set(
      topology.edges.map((edge) => [edge.from, edge.to].sort().join("|")),
    );
  }

  function jaccardDistance(left, right) {
    let intersection = 0;
    for (const edge of left) if (right.has(edge)) intersection += 1;
    return 1 - intersection / (left.size + right.size - intersection);
  }

  function pathStats(topology, start) {
    const adjacency = new Map(
      topology.nodes.map((node) => [node.id, new Set()]),
    );
    for (const edge of topology.edges) {
      adjacency.get(edge.from)?.add(edge.to);
      adjacency.get(edge.to)?.add(edge.from);
    }
    const path = [start];
    let previous;
    while (path.length < topology.nodes.length) {
      const current = path[path.length - 1];
      const next = [...(adjacency.get(current) ?? [])].find(
        (node) => node !== previous,
      );
      if (!current || !next) break;
      previous = current;
      path.push(next);
    }
    const positions = new Map(
      topology.nodes.map((node) => [
        node.id,
        { row: node.row, column: node.column },
      ]),
    );
    let turns = 0;
    for (let index = 1; index < path.length - 1; index += 1) {
      const previousPosition = positions.get(path[index - 1]);
      const currentPosition = positions.get(path[index]);
      const nextPosition = positions.get(path[index + 1]);
      if (!previousPosition || !currentPosition || !nextPosition) continue;
      turns += Number(
        previousPosition.row !== nextPosition.row &&
          previousPosition.column !== nextPosition.column,
      );
    }
    return {
      pathLength: path.length,
      turns,
      turnDensity: turns / Math.max(1, path.length - 2),
      allNodeIdsMatchNumericGridPattern: topology.nodes.every((node) =>
        /^node-\d+-\d+$/.test(node.id),
      ),
      windingRepairEarlyExit: turns >= (path.length - 2) * 0.9,
    };
  }

  function summarizeTopology(sizing, configuration, seeds) {
    const samples = [];
    const validatedEdgeSets = new Set();
    for (const seed of seeds) {
      const topology = createTopology(sizing, seed);
      if (topology.generationIssue) {
        samples.push({
          seed,
          outcome: "unresolved",
          generationStatus: topology.generationStatus,
          reason: topology.generationIssue,
        });
        continue;
      }

      const edges = edgeSet(topology);
      const signature = [...edges].sort().join(";");
      const edgeSetHash = createHash("sha256")
        .update(signature)
        .digest("hex")
        .slice(0, 16);
      let physicalStatus = "same edge set already validated";
      if (!validatedEdgeSets.has(signature)) {
        const construction = constructAllocatedGeometry(
          topology,
          configuration.config,
          sizing.allocation,
          [],
        );
        if (!construction.geometry) {
          physicalStatus = "construction failed";
        } else {
          const validation = validatePhysicalCandidate(
            topology,
            construction.geometry,
            configuration.config.minimumPassageWidthMeters,
          );
          physicalStatus = validation.status;
        }
        validatedEdgeSets.add(signature);
      }
      samples.push({
        seed,
        outcome: "generated",
        nodeCount: topology.nodes.length,
        edgeCount: topology.edges.length,
        pathStats: pathStats(
          topology,
          sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
        ),
        canonicalEdgeSetHash: edgeSetHash,
        physicalStatus,
        edges,
      });
    }

    const generated = samples.filter(
      (sample) => sample.outcome === "generated",
    );
    const distances = [];
    for (let first = 0; first < generated.length; first += 1) {
      for (let second = first + 1; second < generated.length; second += 1) {
        distances.push(
          jaccardDistance(generated[first].edges, generated[second].edges),
        );
      }
    }
    return {
      seeds: samples.map(({ edges, ...sample }) => sample),
      generatedCount: generated.length,
      unresolvedCount: samples.length - generated.length,
      uniqueCanonicalEdgeSets: new Set(
        generated.map((sample) => [...sample.edges].sort().join(";")),
      ).size,
      meanPairwiseJaccardDistance:
        distances.length === 0
          ? null
          : distances.reduce((sum, distance) => sum + distance, 0) /
            distances.length,
    };
  }

  function quality(metrics) {
    return {
      minimumAxisUtilization: Math.min(
        metrics.width / metrics.requestWidth,
        metrics.depth / metrics.requestDepth,
      ),
      areaUtilization:
        (metrics.width / metrics.requestWidth) *
        (metrics.depth / metrics.requestDepth),
      nodeCount: metrics.nodeCount ?? 0,
      widthDisparity: metrics.widthDisparity ?? 0,
      aspectDifference: Math.abs(
        Math.log(metrics.width) -
          Math.log(metrics.depth) -
          Math.log(metrics.requestWidth) +
          Math.log(metrics.requestDepth),
      ),
    };
  }

  function compareQuality(left, right) {
    return (
      right.minimumAxisUtilization - left.minimumAxisUtilization ||
      right.areaUtilization - left.areaUtilization ||
      right.nodeCount - left.nodeCount ||
      left.widthDisparity - right.widthDisparity ||
      left.aspectDifference - right.aspectDifference
    );
  }

  function historicalApproximatePhysicalSize(rows, columns, configuration) {
    const config = configuration.config;
    const chamberWidthLimit = configuration.chambers
      .filter((chamber) => chamber.enabled)
      .reduce(
        (limit, chamber) =>
          Math.min(limit, Math.sqrt(chamber.areaMetersSquared)),
        Number.POSITIVE_INFINITY,
      );
    const quantize = (maximum) =>
      config.constructionIncrementMeters === null
        ? maximum
        : Math.floor((maximum + 1e-7) / config.constructionIncrementMeters) *
          config.constructionIncrementMeters;
    const minCorridorWidth =
      config.constructionIncrementMeters === null
        ? config.minimumPassageWidthMeters
        : Math.ceil(
            (config.minimumPassageWidthMeters - 1e-7) /
              config.constructionIncrementMeters,
          ) * config.constructionIncrementMeters;

    let vertical = quantize(
      Math.min(
        (config.widthMeters - config.wallThicknessMeters) / columns -
          config.wallThicknessMeters,
        chamberWidthLimit,
      ),
    );
    let horizontal = quantize(
      Math.min(
        (config.depthMeters - config.wallThicknessMeters) / rows -
          config.wallThicknessMeters,
        chamberWidthLimit,
      ),
    );
    if (
      config.uniformCorridorWidthMeters === null &&
      Math.abs(vertical - horizontal) < 1e-7
    ) {
      const available = vertical - minCorridorWidth;
      const variation =
        config.constructionIncrementMeters === null
          ? Math.min(available, vertical * 0.1)
          : available >= config.constructionIncrementMeters - 1e-7
            ? config.constructionIncrementMeters
            : 0;
      horizontal = Math.max(minCorridorWidth, horizontal - variation);
    }

    if (config.uniformCorridorWidthMeters !== null) {
      vertical = config.uniformCorridorWidthMeters;
      horizontal = config.uniformCorridorWidthMeters;
    }
    const width =
      columns * (vertical + config.wallThicknessMeters) +
      config.wallThicknessMeters;
    const depth =
      rows * (horizontal + config.wallThicknessMeters) +
      config.wallThicknessMeters;
    return {
      width,
      depth,
      minimumAxisUtilization: Math.min(
        width / config.widthMeters,
        depth / config.depthMeters,
      ),
      areaUtilization:
        (width / config.widthMeters) * (depth / config.depthMeters),
      aspectDifference: Math.abs(
        Math.log(width) -
          Math.log(depth) -
          Math.log(config.widthMeters) +
          Math.log(config.depthMeters),
      ),
    };
  }

  function estimatePhysicalSize(rows, columns, configuration) {
    const config = configuration.config;
    const chamberWidthLimit = configuration.chambers
      .filter((chamber) => chamber.enabled)
      .reduce(
        (limit, chamber) =>
          Math.min(limit, Math.sqrt(chamber.areaMetersSquared)),
        Number.POSITIVE_INFINITY,
      );
    const quantize = (maximum) =>
      config.constructionIncrementMeters === null
        ? maximum
        : Math.floor(
            (maximum + 1e-7) / config.constructionIncrementMeters,
          ) * config.constructionIncrementMeters;
    const maximumOrdinaryWidth =
      config.uniformCorridorWidthMeters === null
        ? effectiveMaximumOrdinaryCorridorWidthMeters(config)
        : Number.POSITIVE_INFINITY;
    const vertical = config.uniformCorridorWidthMeters ?? quantize(
      Math.min(
        (config.widthMeters - config.wallThicknessMeters) / columns -
          config.wallThicknessMeters,
        chamberWidthLimit,
        maximumOrdinaryWidth,
      ),
    );
    const horizontal = config.uniformCorridorWidthMeters ?? quantize(
      Math.min(
        (config.depthMeters - config.wallThicknessMeters) / rows -
          config.wallThicknessMeters,
        chamberWidthLimit,
        maximumOrdinaryWidth,
      ),
    );
    const width =
      columns * (vertical + config.wallThicknessMeters) +
      config.wallThicknessMeters;
    const depth =
      rows * (horizontal + config.wallThicknessMeters) +
      config.wallThicknessMeters;
    return {
      width,
      depth,
      widthDisparity: Math.abs(vertical - horizontal),
      minimumAxisUtilization: Math.min(
        width / config.widthMeters,
        depth / config.depthMeters,
      ),
      areaUtilization:
        (width / config.widthMeters) * (depth / config.depthMeters),
      aspectDifference: Math.abs(
        Math.log(width) -
          Math.log(depth) -
          Math.log(config.widthMeters) +
          Math.log(config.depthMeters),
      ),
    };
  }

  function makeOpenGrid(rows, columns, mode) {
    const nodes = [];
    const edges = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const from = `node-${row}-${column}`;
        nodes.push({
          id: from,
          row,
          column,
          kind: "corridor",
          region: mode === "labyrinth" ? "unicursal" : "branching",
        });
        if (column + 1 < columns) {
          edges.push({
            id: `open-h-${row}-${column}`,
            from,
            to: `node-${row}-${column + 1}`,
            kind: "corridor",
          });
        }
        if (row + 1 < rows) {
          edges.push({
            id: `open-v-${row}-${column}`,
            from,
            to: `node-${row + 1}-${column}`,
            kind: "corridor",
          });
        }
      }
    }
    return { mode, seed: "allocation-diagnostic", nodes, edges };
  }

  function inspectPruningEnvelope(configuration, sizing) {
    const config = configuration.config;
    const maxRows = Math.floor((config.depthMeters - 1 + 1e-7) / 2);
    const maxColumns = Math.floor((config.widthMeters - 1 + 1e-7) / 2);
    const grids = [];
    for (let rows = 2; rows <= maxRows; rows += 1) {
      for (let columns = 2; columns <= maxColumns; columns += 1) {
        const nodeCount = rows * columns;
        if (nodeCount < config.targetTopologyNodes) continue;
        const estimate = estimatePhysicalSize(rows, columns, configuration);
        grids.push({
          rows,
          columns,
          nodeCount,
          estimate,
          ...quality({
            ...estimate,
            nodeCount,
            requestWidth: config.widthMeters,
            requestDepth: config.depthMeters,
          }),
        });
      }
    }
    grids.sort(
      (left, right) =>
        compareQuality(left, right) ||
        left.nodeCount - right.nodeCount ||
        left.rows - right.rows ||
        left.columns - right.columns,
    );

    const sampleGrids = grids.slice(0, 12);
    const measured = [];
    const topologyProbes = [];
    const probedDimensions = new Set();
    const probeTopology = (grid, allocation) => {
      const topology = generateIntendedTopology({
        rows: grid.rows,
        columns: grid.columns,
        mode: config.topology,
        seed: config.seed,
        gridNodeIds: allocation.gridNodeIds,
        chamberNodeIds: allocation.chambers.map((chamber) => chamber.nodeId),
        nodeCentersById: allocation.nodeCentersById,
        nodeBoundsById: allocation.nodeBoundsById,
        corridorWidthMeters: allocation.corridorWidthMeters,
        entranceNodeId: allocation.endpointPlacement.resolved.entrance.nodeId,
        exitNodeId: allocation.endpointPlacement.resolved.exit.nodeId,
      });
      topologyProbes.push({
        rows: grid.rows,
        columns: grid.columns,
        activeNodes: allocation.activeNodeCount,
        outcome: topology.generationIssue ? "unresolved" : "generated",
        generationStatus: topology.generationStatus ?? null,
        reason: topology.generationIssue ?? null,
      });
      probedDimensions.add(`${grid.rows}x${grid.columns}`);
    };
    const inspectGrid = (grid, includeTopologyProbe) => {
      const estimate =
        grid.estimate ??
        estimatePhysicalSize(grid.rows, grid.columns, configuration);
      const openTopology = makeOpenGrid(
        grid.rows,
        grid.columns,
        config.topology,
      );
      const assignments = assignChambersToTopology(configuration, openTopology);
      if (!assignments) {
        measured.push({
          rows: grid.rows,
          columns: grid.columns,
          estimate: [estimate.width, estimate.depth],
          widthDisparity: estimate.widthDisparity,
          enumerated: null,
          status: "chamber assignment unresolved",
        });
        return;
      }
      const enumeration = enumeratePhysicalGridAllocations(
        openTopology,
        config,
        assignments,
        1,
      );
      const first = enumeration.next();
      if (!first.done && includeTopologyProbe) probeTopology(grid, first.value);
      measured.push({
        rows: grid.rows,
        columns: grid.columns,
        estimate: [estimate.width, estimate.depth],
        widthDisparity: estimate.widthDisparity,
        enumerated: first.done
          ? null
          : [first.value.widthMeters, first.value.depthMeters],
        enumeratedWidthRange: first.done
          ? null
          : first.value.corridorWidthRangeMeters,
        status: first.done ? "no allocation" : "enumerated",
      });
    };
    for (const grid of sampleGrids) {
      inspectGrid(grid, topologyProbes.length < 4);
    }
    for (let offset = 1; offset <= 5; offset += 1) {
      const higherGrid = {
        rows: sizing.rows + offset,
        columns: sizing.columns,
        nodeCount: (sizing.rows + offset) * sizing.columns,
      };
      if (
        higherGrid.rows <= maxRows &&
        higherGrid.nodeCount >= config.targetTopologyNodes &&
        !probedDimensions.has(`${higherGrid.rows}x${higherGrid.columns}`)
      ) {
        inspectGrid(higherGrid, true);
      }
    }

    const actual = {
      width: sizing.allocation.widthMeters,
      depth: sizing.allocation.depthMeters,
      minimumAxisUtilization: Math.min(
        sizing.allocation.widthMeters / config.widthMeters,
        sizing.allocation.depthMeters / config.depthMeters,
      ),
      areaUtilization:
        (sizing.allocation.widthMeters / config.widthMeters) *
        (sizing.allocation.depthMeters / config.depthMeters),
      aspectDifference: Math.abs(
        Math.log(sizing.allocation.widthMeters) -
          Math.log(sizing.allocation.depthMeters) -
          Math.log(config.widthMeters) +
          Math.log(config.depthMeters),
      ),
      nodeCount: sizing.nodeCount,
      widthDisparity:
        sizing.allocation.corridorWidthRangeMeters[1] -
        sizing.allocation.corridorWidthRangeMeters[0],
    };
    const incumbentQuality = quality({
      ...actual,
      nodeCount: sizing.nodeCount,
      widthDisparity: actual.widthDisparity,
      requestWidth: config.widthMeters,
      requestDepth: config.depthMeters,
    });
    return {
      sampledHigherRankedGridCount: sampleGrids.length,
      selectedPhysicalSizeMeters: [actual.width, actual.depth],
      selectedGridRowsColumns: [sizing.rows, sizing.columns],
      selectedGridEstimateMatchesAllocation:
        Math.abs(
          estimatePhysicalSize(sizing.rows, sizing.columns, configuration)
            .width - actual.width,
        ) < 1e-7 &&
        Math.abs(
          estimatePhysicalSize(sizing.rows, sizing.columns, configuration)
            .depth - actual.depth,
        ) < 1e-7,
      allSampledEstimatesMatchEnumeration: measured.every(
        (sample) =>
          sample.enumerated === null ||
          (Math.abs(sample.estimate[0] - sample.enumerated[0]) < 1e-7 &&
            Math.abs(sample.estimate[1] - sample.enumerated[1]) < 1e-7),
      ),
      sampledGrids: measured,
      higherRankedTopologyProbes: topologyProbes,
      prunePredicate:
        "none; approximate allocations order the search only, and exact candidates are ranked lexicographically",
      incumbentPhysicalQuality: incumbentQuality,
      scope:
        "bounded checks compare the sizing estimate with the production physical allocator; they do not prove any topology is feasible",
    };
  }

  function runCase(widthMeters, depthMeters, options, seeds) {
    const caseStartedAt = performance.now();
    const configuration = makeConfiguration(widthMeters, depthMeters, options);
    const sizing = deriveTopologyDimensions(configuration);
    if (sizing.status !== "selected") {
      return {
        allocation: sizing,
        seeds,
        allocationElapsedMs: performance.now() - caseStartedAt,
      };
    }
    const allocationElapsedMs = performance.now() - caseStartedAt;
    const topology = summarizeTopology(sizing, configuration, seeds);
    const result = {
      allocation: allocationMetrics(sizing, configuration),
      pruningEnvelope: inspectPruningEnvelope(configuration, sizing),
      topology,
      allocationElapsedMs,
      elapsedMs: performance.now() - caseStartedAt,
    };
    assert.ok(
      sizing.allocation.widthMeters <= widthMeters + 1e-7 &&
        sizing.allocation.depthMeters <= depthMeters + 1e-7,
    );
    return result;
  }

  function runExactLiveRegression() {
    const seed = "3ec0ee77a0d084e0359e26261cf2f172";
    const configuration = makeConfiguration(80, 80, {
      chambered: true,
      uniformCorridorWidthMeters: 1,
      seed,
    });
    configuration.chambers = DEFAULT_CHAMBERS.map((chamber) => ({
      ...chamber,
      enabled: true,
      areaMetersSquared: 16,
    }));
    configuration.config.targetTopologyNodes = 100;
    configuration.config.solvabilityMode = "standard-solvable";
    configuration.config.strategy = "generate-once";
    const sizing = deriveTopologyDimensions(configuration);
    assert.equal(sizing.status, "selected");
    if (sizing.status !== "selected") return sizing;

    const topology = createTopology(sizing, seed);
    assert.equal(topology.generationIssue, undefined);
    assert.equal(topology.nodes.length, sizing.nodeCount);
    assert.equal(topology.edges.length, sizing.nodeCount - 1);
    const construction = constructAllocatedGeometry(
      topology,
      configuration.config,
      sizing.allocation,
      [],
    );
    assert.ok(construction.geometry);
    if (!construction.geometry) {
      throw new Error(
        construction.issues.map((issue) => issue.message).join("; "),
      );
    }
    const candidateId = deriveCandidateId(
      configuration,
      0,
      CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      [],
      construction.geometry.solidRegions,
      construction.geometry.endpointPlacement,
    );
    const geometry = { ...construction.geometry, levelId: candidateId };
    const physical = validatePhysicalCandidate(
      topology,
      geometry,
      configuration.config.minimumPassageWidthMeters,
    );
    const areaUtilization =
      (sizing.allocation.widthMeters / configuration.config.widthMeters) *
      (sizing.allocation.depthMeters / configuration.config.depthMeters);
    assert.equal(candidateId, "candidate-0-b5683f07e691db69");
    assert.equal(sizing.rows, 21);
    assert.equal(sizing.columns, 11);
    assert.equal(sizing.nodeCount, 207);
    assert.equal(sizing.allocation.widthMeters, 23);
    assert.equal(sizing.allocation.depthMeters, 43);
    assert.equal(
      Number((areaUtilization * 100).toFixed(6)),
      15.453125,
    );
    assert.equal(sizing.allocationOptimality, "best-known");
    assert.equal(sizing.allocation.chambers.length, 3);
    assert.equal(physical.status, "valid");
    return {
      seed,
      configuration: {
        requestedMeters: [
          configuration.config.widthMeters,
          configuration.config.depthMeters,
        ],
        topology: configuration.config.topology,
        solvabilityMode: configuration.config.solvabilityMode,
        wallThicknessMeters: configuration.config.wallThicknessMeters,
        minimumPassageWidthMeters:
          configuration.config.minimumPassageWidthMeters,
        uniformCorridorWidthMeters:
          configuration.config.uniformCorridorWidthMeters,
        constructionIncrementMeters:
          configuration.config.constructionIncrementMeters,
        minimumActiveNodes: configuration.config.targetTopologyNodes,
        strategy: configuration.config.strategy,
        progressionInput: configuration.progressionInput.status,
        chamberAreasMetersSquared: configuration.chambers
          .filter((chamber) => chamber.enabled)
          .map((chamber) => chamber.areaMetersSquared),
      },
      candidateId,
      algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      topologyGeneratorVersion: TOPOLOGY_GENERATOR_ALGORITHM_VERSION,
      topologySizingVersion: TOPOLOGY_SIZING_ALGORITHM_VERSION,
      allocation: allocationMetrics(sizing, configuration),
      topology: {
        generationIssue: topology.generationIssue ?? null,
        nodeCount: topology.nodes.length,
        edgeCount: topology.edges.length,
      },
      constructionIssues: construction.issues,
      physicalValidation: physical.status,
      reportedCorridorLengthMeters: {
        value: 0.0412,
        note: "retained as the supplied F-127 observation; not reinterpreted",
      },
    };
  }

  const exactLiveOnly = process.argv.includes("--exact-live-three-chamber");
  const f134Only = process.argv.includes("--f134-only");
  const f135Only = process.argv.includes("--f135-only");
  const f134Cases = f135Only || exactLiveOnly ? [] : [
    runCase(80, 120, { seed: "f134-80x120-nonuniform" }, [
      "f134-80x120-nonuniform",
    ]),
    runCase(80, 80, { seed: "f134-80x80-nonuniform" }, [
      "f134-80x80-nonuniform",
    ]),
  ];
  const f135Cases = f134Only || exactLiveOnly ? [] : [
    runCase(
      80,
      80,
      {
        chambered: true,
        uniformCorridorWidthMeters: 1,
        seed: chamberSeeds[0],
      },
      chamberSeeds,
    ),
    runCase(
      40,
      80,
      {
        chambered: true,
        uniformCorridorWidthMeters: 1,
        seed: "f135-40x80-independent-seed",
      },
      ["f135-40x80-independent-seed", ...chamberSeeds.slice(1)],
    ),
  ];
  const report = {
    diagnostic: "F-134/F-135 physical allocation and chamber diversity",
    bounds: {
      fixedCaseCount: exactLiveOnly
        ? 1
        : (f134Only ? 0 : 2) + (f135Only ? 0 : 2),
      chamberSeedCount: chamberSeeds.length,
      allocationEstimateSamplesPerCase: 12,
    },
    pruningBoundaryCounterexample: (() => {
      const increment = 1 / 11_111_111;
      const corridorWidth = 1 + 0.88 * increment;
      const designSpan = 2 * (corridorWidth + 1) + 1;
      const configuration = makeConfiguration(designSpan, designSpan, {
        seed: "f134-pruning-boundary",
      });
      configuration.config.constructionIncrementMeters = increment;
      const estimate = historicalApproximatePhysicalSize(
        2,
        2,
        configuration,
      );
      const enumeration = enumeratePhysicalGridAllocations(
        makeOpenGrid(2, 2, "labyrinth"),
        configuration.config,
        [],
        1,
      );
      const first = enumeration.next();
      return {
        requestMeters: [designSpan, designSpan],
        constructionIncrementMeters: increment,
        estimateMeters: [estimate.width, estimate.depth],
        enumeratedMeters: first.done
          ? null
          : [first.value.widthMeters, first.value.depthMeters],
        estimateIsUpperBound: first.done
          ? null
          : estimate.width >= first.value.widthMeters &&
            estimate.depth >= first.value.depthMeters,
        cause:
          "the retained pre-remediation estimate subtracts a sub-epsilon variation that the physical allocator does not apply; current sizing uses exact allocation metrics and does not prune on this estimate",
      };
    })(),
    f134: f134Cases,
    f135: f135Cases,
    exactLiveRegression: exactLiveOnly ? runExactLiveRegression() : null,
  };
  for (const group of [report.f134, report.f135]) {
    for (const testCase of group) {
      for (const sample of testCase.topology?.seeds ?? []) {
        delete sample.edges;
      }
    }
  }
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await vite.close();
}
