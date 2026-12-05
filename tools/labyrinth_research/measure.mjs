import assert from "node:assert/strict";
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

try {
  const load = (path) => vite.ssrLoadModule(resolve(root, path));
  const [
    { DEFAULT_CHAMBERS, DEFAULT_DIFFICULTY_WEIGHTS, DEFAULT_MAZE_CONFIG },
    { TOPOLOGY_GENERATOR_ALGORITHM_VERSION, TOPOLOGY_SIZING_ALGORITHM_VERSION },
    { constructAllocatedGeometry },
    { validatePhysicalCandidate },
    { generateIntendedTopology },
    { deriveTopologyDimensions },
  ] = await Promise.all([
    load("src/core/config/defaults.ts"),
    load("src/core/algorithmVersions.ts"),
    load("src/core/geometry/allocatedConstruction.ts"),
    load("src/core/navigation/physicalNavigation.ts"),
    load("src/core/topology/generator.ts"),
    load("src/core/topology/topologySizing.ts"),
  ]);

  const makeConfiguration = (widthMeters, depthMeters, chambered) => ({
    config: {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters,
      depthMeters,
      topology: "labyrinth",
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      uniformCorridorWidthMeters: chambered ? null : 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes:
        widthMeters === 40 && chambered
          ? 16
          : widthMeters === 80 && !chambered
            ? 300
            : 100,
      seed: chambered ? "maze-default" : "south-north-middle",
      entrancePlacement: { wall: "south", position: "middle" },
      exitPlacement: { wall: "north", position: "middle" },
    },
    chambers: DEFAULT_CHAMBERS.map((chamber) => ({
      ...chamber,
      enabled: chambered && chamber.enabled,
    })),
    difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
    wallPlacementPreference: "automatic",
    progressionInput: { status: "absent" },
    editRevision: 0,
  });

  const fixedSeeds = Array.from(
    { length: 10 },
    (_, index) => `labyrinth-diversity-${String(index + 1).padStart(2, "0")}`,
  );

  function getEndpoints(sizing) {
    return {
      start: sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      end: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    };
  }

  function createTopology(sizing, seed) {
    const topology = generateIntendedTopology({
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
      entranceNodeId: getEndpoints(sizing).start,
      exitNodeId: getEndpoints(sizing).end,
    });
    return topology;
  }

  function pathFromTopology(topology, start, end) {
    const adjacency = new Map(
      topology.nodes.map((node) => [node.id, new Set()]),
    );
    for (const edge of topology.edges) {
      adjacency.get(edge.from)?.add(edge.to);
      adjacency.get(edge.to)?.add(edge.from);
    }
    assert.equal(topology.edges.length, topology.nodes.length - 1);
    assert.ok(
      [...adjacency.values()].every((neighbors) => neighbors.size <= 2),
    );
    const path = [start];
    let previous;
    while (path.length < topology.nodes.length) {
      const current = path.at(-1);
      const next = [...(adjacency.get(current) ?? [])].find(
        (candidate) => candidate !== previous,
      );
      assert.ok(next, `Path stopped at ${current}`);
      previous = current;
      path.push(next);
    }
    assert.equal(path.at(-1), end);
    assert.equal(new Set(path).size, path.length);
    return path;
  }

  function coordinates(topology) {
    return new Map(
      topology.nodes.map((node) => [
        node.id,
        { row: node.row, column: node.column },
      ]),
    );
  }

  function manhattan(first, second) {
    return (
      Math.abs(first.row - second.row) + Math.abs(first.column - second.column)
    );
  }

  function assertHamiltonPath(path, positions, start, end) {
    assert.equal(path[0], start);
    assert.equal(path.at(-1), end);
    assert.equal(new Set(path).size, path.length);
    for (let index = 1; index < path.length; index += 1) {
      assert.equal(
        manhattan(positions.get(path[index - 1]), positions.get(path[index])),
        1,
      );
    }
  }

  function seededRandom(seed) {
    let state = 2166136261;
    for (const character of seed) {
      state ^= character.charCodeAt(0);
      state = Math.imul(state, 16777619);
    }
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  }

  function legalTwoOptMoves(path, positions) {
    const positionById = new Map(
      [...positions].map(([id, position]) => [
        `${position.row},${position.column}`,
        id,
      ]),
    );
    const indexById = new Map(path.map((id, index) => [id, index]));
    const moves = [];
    for (let firstEdge = 0; firstEdge < path.length - 2; firstEdge += 1) {
      const first = positions.get(path[firstEdge]);
      const firstNext = positions.get(path[firstEdge + 1]);
      for (const [rowDelta, columnDelta] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const secondId = positionById.get(
          `${first.row + rowDelta},${first.column + columnDelta}`,
        );
        const secondEdge = indexById.get(secondId);
        if (
          secondEdge === undefined ||
          secondEdge < firstEdge + 2 ||
          secondEdge >= path.length - 1
        ) {
          continue;
        }
        const secondNext = positions.get(path[secondEdge + 1]);
        if (manhattan(firstNext, secondNext) === 1) {
          moves.push({ firstEdge, secondEdge });
        }
      }
    }
    return moves;
  }

  function randomizedTwoOpt(initialPath, positions, seed, maximumMoves = 128) {
    const path = [...initialPath];
    const random = seededRandom(`${seed}:research-two-opt`);
    const visited = new Set([path.join("|")]);
    const initialLegalMoveCount = legalTwoOptMoves(path, positions).length;
    let acceptedMoves = 0;
    while (acceptedMoves < maximumMoves) {
      const choices = [];
      for (const { firstEdge, secondEdge } of legalTwoOptMoves(
        path,
        positions,
      )) {
        const reversed = path.slice(firstEdge + 1, secondEdge + 1).reverse();
        const candidate = [
          ...path.slice(0, firstEdge + 1),
          ...reversed,
          ...path.slice(secondEdge + 1),
        ];
        const signature = candidate.join("|");
        if (!visited.has(signature)) choices.push({ candidate, signature });
      }
      if (choices.length === 0) break;
      const choice = choices[Math.floor(random() * choices.length)];
      if (!choice) break;
      path.splice(0, path.length, ...choice.candidate);
      visited.add(choice.signature);
      acceptedMoves += 1;
    }
    return { path, acceptedMoves, initialLegalMoveCount, maximumMoves };
  }

  function randomizedThreeOpt(initialPath, positions, seed, attempts = 10_000) {
    const path = [...initialPath];
    const random = seededRandom(`${seed}:research-three-opt`);
    const visited = new Set([path.join("|")]);
    let acceptedMoves = 0;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (path.length < 6) break;
      const firstEdge = Math.floor(random() * (path.length - 5));
      const secondEdge =
        firstEdge + 2 + Math.floor(random() * (path.length - firstEdge - 5));
      const thirdEdge =
        secondEdge + 2 + Math.floor(random() * (path.length - secondEdge - 3));
      if (
        firstEdge > path.length - 6 ||
        secondEdge > path.length - 4 ||
        thirdEdge > path.length - 2
      ) {
        continue;
      }
      const firstSegment = path.slice(firstEdge + 1, secondEdge + 1);
      const secondSegment = path.slice(secondEdge + 1, thirdEdge + 1);
      const suffix = path[thirdEdge + 1];
      if (!suffix) continue;
      const choices = [];
      for (const reverseFirst of [false, true]) {
        const first = reverseFirst ? [...firstSegment].reverse() : firstSegment;
        if (
          manhattan(positions.get(path[firstEdge]), positions.get(first[0])) !==
          1
        )
          continue;
        for (const reverseSecond of [false, true]) {
          const second = reverseSecond
            ? [...secondSegment].reverse()
            : secondSegment;
          if (
            manhattan(positions.get(first.at(-1)), positions.get(second[0])) !==
              1 ||
            manhattan(positions.get(second.at(-1)), positions.get(suffix)) !== 1
          ) {
            continue;
          }
          const candidate = [
            ...path.slice(0, firstEdge + 1),
            ...first,
            ...second,
            ...path.slice(thirdEdge + 1),
          ];
          const signature = candidate.join("|");
          if (!visited.has(signature)) choices.push({ candidate, signature });
        }
      }
      if (choices.length === 0) continue;
      const choice = choices[Math.floor(random() * choices.length)];
      if (!choice) continue;
      path.splice(0, path.length, ...choice.candidate);
      visited.add(choice.signature);
      acceptedMoves += 1;
    }
    return { path, acceptedMoves, attempts };
  }

  function summarizePath(path, positions) {
    const directions = [];
    for (let index = 1; index < path.length; index += 1) {
      const previous = positions.get(path[index - 1]);
      const current = positions.get(path[index]);
      const rowDelta = current.row - previous.row;
      const columnDelta = current.column - previous.column;
      directions.push(
        rowDelta === -1
          ? "N"
          : rowDelta === 1
            ? "S"
            : columnDelta === 1
              ? "E"
              : "W",
      );
    }
    let turns = 0;
    const straightRuns = [];
    let runLength = 0;
    const directionCounts = { N: 0, E: 0, S: 0, W: 0 };
    for (let index = 0; index < directions.length; index += 1) {
      const direction = directions[index];
      directionCounts[direction] += 1;
      if (index > 0 && directions[index] !== directions[index - 1]) {
        turns += 1;
        straightRuns.push(runLength);
        runLength = 0;
      }
      runLength += 1;
    }
    if (runLength > 0) straightRuns.push(runLength);
    const motifs = new Map();
    for (let index = 0; index + 7 < directions.length; index += 1) {
      const motif = directions.slice(index, index + 8).join("");
      motifs.set(motif, (motifs.get(motif) ?? 0) + 1);
    }
    const repeatedMotifs = [...motifs.values()].reduce(
      (total, count) => total + Math.max(0, count - 1),
      0,
    );
    const horizontal = directionCounts.E + directionCounts.W;
    const vertical = directionCounts.N + directionCounts.S;
    const total = directions.length;
    return {
      turns,
      turnDensity: turns / Math.max(1, path.length - 2),
      straightRuns,
      maximumStraightRun: Math.max(...straightRuns),
      repeatedDirectionMotifs: repeatedMotifs,
      distinctDirectionMotifs: motifs.size,
      directionCounts,
      horizontalFraction: horizontal / total,
      verticalFraction: vertical / total,
    };
  }

  function edgeSet(path) {
    return new Set(
      path.slice(1).map((id, index) => [path[index], id].sort().join("|")),
    );
  }

  function diversity(samples) {
    const signatures = new Set(
      samples.map((sample) => [...sample.edges].sort().join(";")),
    );
    const distances = [];
    for (let first = 0; first < samples.length; first += 1) {
      for (let second = first + 1; second < samples.length; second += 1) {
        const left = samples[first].edges;
        const right = samples[second].edges;
        let intersection = 0;
        for (const edge of left) if (right.has(edge)) intersection += 1;
        distances.push(
          1 - intersection / (left.size + right.size - intersection),
        );
      }
    }
    return {
      uniqueEdgeSets: signatures.size,
      pairwiseJaccardDistance: {
        mean:
          distances.reduce((total, value) => total + value, 0) /
          Math.max(1, distances.length),
        minimum: Math.min(...distances),
        maximum: Math.max(...distances),
      },
    };
  }

  function aggregate(samples) {
    const runHistogram = {};
    for (const sample of samples) {
      for (const length of sample.metrics.straightRuns) {
        runHistogram[length] = (runHistogram[length] ?? 0) + 1;
      }
    }
    const mean = (select) =>
      samples.reduce((total, sample) => total + select(sample), 0) /
      samples.length;
    const directionCounts = { N: 0, E: 0, S: 0, W: 0 };
    for (const sample of samples) {
      for (const direction of Object.keys(directionCounts)) {
        directionCounts[direction] += sample.metrics.directionCounts[direction];
      }
    }
    return {
      ...diversity(samples),
      meanTurns: mean((sample) => sample.metrics.turns),
      meanTurnDensity: mean((sample) => sample.metrics.turnDensity),
      meanMaximumStraightRun: mean(
        (sample) => sample.metrics.maximumStraightRun,
      ),
      meanDistinctEightEdgeMotifs: mean(
        (sample) => sample.metrics.distinctDirectionMotifs,
      ),
      meanRepeatedEightEdgeMotifs: mean(
        (sample) => sample.metrics.repeatedDirectionMotifs,
      ),
      meanHorizontalFraction: mean(
        (sample) => sample.metrics.horizontalFraction,
      ),
      meanVerticalFraction: mean((sample) => sample.metrics.verticalFraction),
      pooledDirectionCounts: directionCounts,
      pooledStraightRunHistogram: Object.fromEntries(
        Object.entries(runHistogram).sort(
          ([left], [right]) => Number(left) - Number(right),
        ),
      ),
      meanElapsedMs: mean((sample) => sample.elapsedMs),
      maximumElapsedMs: Math.max(...samples.map((sample) => sample.elapsedMs)),
    };
  }

  function topologyForPath(topology, path) {
    const positions = coordinates(topology);
    const edges = path.slice(1).map((id, index) => {
      const previous = path[index];
      const [from, to] = [previous, id].sort();
      const first = positions.get(previous);
      const second = positions.get(id);
      return {
        id: `edge-${from}-${to}`,
        from,
        to,
        kind: "unicursal",
        interface: {
          first: { row: first.row, column: first.column },
          second: { row: second.row, column: second.column },
        },
      };
    });
    return { ...topology, edges };
  }

  function physicallyValidate(topology, configuration, sizing) {
    const constructed = constructAllocatedGeometry(
      topology,
      configuration.config,
      sizing.allocation,
      [],
    );
    assert.ok(
      constructed.geometry,
      JSON.stringify(constructed.issues ?? constructed),
    );
    const result = validatePhysicalCandidate(
      topology,
      constructed.geometry,
      configuration.config.minimumPassageWidthMeters,
    );
    assert.equal(result.status, "valid", JSON.stringify(result));
    return result;
  }

  function runSmallPropertyCheck() {
    let propertyAcceptedMoves = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 6 }),
        fc.integer({ min: 2, max: 6 }),
        fc.string({ maxLength: 18 }),
        (rowFactor, columnFactor, seed) => {
          const rows = rowFactor * 2;
          const columns = columnFactor * 2 + 1;
          const start = `node-${rows - 1}-${Math.floor(columns / 2)}`;
          const end = `node-0-${Math.floor(columns / 2)}`;
          const topology = generateIntendedTopology({
            rows,
            columns,
            mode: "labyrinth",
            seed,
            entranceNodeId: start,
            exitNodeId: end,
          });
          assert.equal(topology.generationIssue, undefined);
          const positions = coordinates(topology);
          const initialPath = pathFromTopology(topology, start, end);
          const transformed = randomizedTwoOpt(
            initialPath,
            positions,
            `${seed}:${rows}x${columns}`,
            128,
          );
          propertyAcceptedMoves += transformed.acceptedMoves;
          assertHamiltonPath(transformed.path, positions, start, end);
        },
      ),
      { numRuns: 40 },
    );
    const witnessPath = [
      "node-0-0",
      "node-1-0",
      "node-2-0",
      "node-2-1",
      "node-2-2",
      "node-1-2",
      "node-0-2",
      "node-0-1",
      "node-1-1",
    ];
    const witnessPositions = new Map(
      witnessPath.map((id) => {
        const [, row, column] = id.split("-");
        return [id, { row: Number(row), column: Number(column) }];
      }),
    );
    const witnessResult = randomizedTwoOpt(
      witnessPath,
      witnessPositions,
      "two-opt-3x3-witness",
      8,
    );
    assert.ok(witnessResult.initialLegalMoveCount > 0);
    assert.ok(witnessResult.acceptedMoves > 0);
    assert.notDeepEqual(edgeSet(witnessResult.path), edgeSet(witnessPath));
    assertHamiltonPath(
      witnessResult.path,
      witnessPositions,
      witnessPath[0],
      witnessPath.at(-1),
    );
    return {
      propertyAcceptedMoves,
      witnessAcceptedMoves: witnessResult.acceptedMoves,
    };
  }

  function runChamberCase(widthMeters, depthMeters, seed) {
    const configuration = makeConfiguration(widthMeters, depthMeters, true);
    const sizingStarted = performance.now();
    const sizing = deriveTopologyDimensions(configuration);
    const sizingElapsedMs = performance.now() - sizingStarted;
    assert.equal(
      sizing.status,
      "selected",
      sizing.status === "selected" ? "" : sizing.message,
    );
    const topologyStarted = performance.now();
    const topology = createTopology(sizing, seed);
    const topologyElapsedMs = performance.now() - topologyStarted;
    if (topology.generationIssue) {
      return {
        areaMeters: [widthMeters, depthMeters],
        seed,
        rows: sizing.rows,
        columns: sizing.columns,
        activeNodes: sizing.nodeCount,
        allocationOptimality: sizing.allocationOptimality,
        occupiedMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        topologyStatus: "unresolved",
        reason: topology.generationIssue,
        timingsMs: {
          sizing: sizingElapsedMs,
          topology: topologyElapsedMs,
        },
      };
    }
    const { start, end } = getEndpoints(sizing);
    const path = pathFromTopology(topology, start, end);
    const validationStarted = performance.now();
    physicallyValidate(topology, configuration, sizing);
    const physicalValidationMs = performance.now() - validationStarted;
    return {
      areaMeters: [widthMeters, depthMeters],
      seed,
      rows: sizing.rows,
      columns: sizing.columns,
      activeNodes: sizing.nodeCount,
      allocationOptimality: sizing.allocationOptimality,
      occupiedMeters: [
        sizing.allocation.widthMeters,
        sizing.allocation.depthMeters,
      ],
      chamberNodes: sizing.allocation.chambers.map((chamber) => chamber.nodeId),
      endpoints: { start, end },
      edgeCount: topology.edges.length,
      uniquePathNodes: new Set(path).size,
      generationStatus: "valid Hamilton path on contracted adjacency",
      timingsMs: {
        sizing: sizingElapsedMs,
        topology: topologyElapsedMs,
        physicalValidation: physicalValidationMs,
      },
    };
  }

  function runChamberFreeCase(widthMeters, depthMeters) {
    const configuration = makeConfiguration(widthMeters, depthMeters, false);
    const sizingStarted = performance.now();
    const sizing = deriveTopologyDimensions(configuration);
    const sizingElapsedMs = performance.now() - sizingStarted;
    assert.equal(
      sizing.status,
      "selected",
      sizing.status === "selected" ? "" : sizing.message,
    );
    const { start, end } = getEndpoints(sizing);
    const baseline = [];
    const twoOptSamples = [];
    const randomized = [];
    let prototypePhysicalValidationMs = null;
    let prototypeAcceptedMoves = 0;
    let twoOptAcceptedMoves = 0;
    let twoOptInitialLegalMoves = 0;
    let threeEdgeCutUnchanged = 0;
    let twoOptRepresentative = null;
    for (const seed of fixedSeeds) {
      const generationStarted = performance.now();
      const topology = createTopology(sizing, seed);
      const elapsedMs = performance.now() - generationStarted;
      assert.equal(
        topology.generationIssue,
        undefined,
        `${seed}: ${topology.generationIssue}`,
      );
      const positions = coordinates(topology);
      const path = pathFromTopology(topology, start, end);
      assertHamiltonPath(path, positions, start, end);
      const metrics = summarizePath(path, positions);
      baseline.push({ seed, edges: edgeSet(path), metrics, elapsedMs });

      const twoOptStarted = performance.now();
      const twoOpt = randomizedTwoOpt(path, positions, seed);
      const twoOptElapsedMs = performance.now() - twoOptStarted;
      twoOptAcceptedMoves += twoOpt.acceptedMoves;
      twoOptInitialLegalMoves += twoOpt.initialLegalMoveCount;
      assertHamiltonPath(twoOpt.path, positions, start, end);
      twoOptSamples.push({
        seed,
        edges: edgeSet(twoOpt.path),
        metrics: summarizePath(twoOpt.path, positions),
        elapsedMs: twoOptElapsedMs,
      });
      if (seed === fixedSeeds[4]) {
        twoOptRepresentative = {
          seed,
          topology: topologyForPath(topology, twoOpt.path),
        };
      }

      const prototypeStarted = performance.now();
      const walk = randomizedThreeOpt(path, positions, seed);
      const prototypeElapsedMs = performance.now() - prototypeStarted;
      prototypeAcceptedMoves += walk.acceptedMoves;
      assertHamiltonPath(walk.path, positions, start, end);
      const prototypeMetrics = summarizePath(walk.path, positions);
      randomized.push({
        seed,
        edges: edgeSet(walk.path),
        metrics: prototypeMetrics,
        elapsedMs: prototypeElapsedMs,
      });
      if (
        [...edgeSet(path)].sort().join(";") ===
        [...edgeSet(walk.path)].sort().join(";")
      ) {
        threeEdgeCutUnchanged += 1;
      }
    }
    assert.ok(twoOptRepresentative);
    const validationStarted = performance.now();
    physicallyValidate(twoOptRepresentative.topology, configuration, sizing);
    prototypePhysicalValidationMs = performance.now() - validationStarted;
    const baselineSummary = aggregate(baseline);
    const twoOptSummary = aggregate(twoOptSamples);
    const threeOptSummary = aggregate(randomized);
    return {
      areaMeters: [widthMeters, depthMeters],
      rows: sizing.rows,
      columns: sizing.columns,
      activeNodes: sizing.nodeCount,
      occupiedMeters: [
        sizing.allocation.widthMeters,
        sizing.allocation.depthMeters,
      ],
      endpoints: { start, end },
      allocationOptimality: sizing.allocationOptimality,
      allocationMs: sizingElapsedMs,
      seedCount: fixedSeeds.length,
      fixedSeeds,
      baseline: {
        ...baselineSummary,
        meanTopologyGenerationMs: baselineSummary.meanElapsedMs,
        maximumTopologyGenerationMs: baselineSummary.maximumElapsedMs,
      },
      randomizedPathTransforms: {
        twoOpt: {
          ...twoOptSummary,
          meanTransformMs: twoOptSummary.meanElapsedMs,
          maximumTransformMs: twoOptSummary.maximumElapsedMs,
          maximumAcceptedMovesPerSeed: 128,
          acceptedMovesTotal: twoOptAcceptedMoves,
          initialLegalMovesTotal: twoOptInitialLegalMoves,
          physicalValidation: {
            seed: twoOptRepresentative.seed,
            status: "valid",
            elapsedMs: prototypePhysicalValidationMs,
          },
        },
        threeEdgeCut: {
          ...threeOptSummary,
          meanTransformMs: threeOptSummary.meanElapsedMs,
          maximumTransformMs: threeOptSummary.maximumElapsedMs,
          attemptsPerSeed: 10_000,
          acceptedMovesTotal: prototypeAcceptedMoves,
          acceptedMovesMean: prototypeAcceptedMoves / randomized.length,
          unchangedEdgeSetsComparedToBaseline: threeEdgeCutUnchanged,
          seedOrder: "starts from the same-seed production constructive path",
        },
      },
    };
  }

  const propertyCheck = runSmallPropertyCheck();
  const started = performance.now();
  const report = {
    evidence: "finite deterministic implementation experiment",
    productionVersions: {
      topologyGenerator: TOPOLOGY_GENERATOR_ALGORITHM_VERSION,
      topologySizing: TOPOLOGY_SIZING_ALGORITHM_VERSION,
    },
    chamberFree: [runChamberFreeCase(40, 40), runChamberFreeCase(80, 80)],
    chambered: [
      runChamberCase(40, 40, "maze-default"),
      runChamberCase(80, 80, "maze-default"),
    ],
    smallPropertyCheck: {
      status: "passed",
      cases: 40,
      propertyAcceptedMoves: propertyCheck.propertyAcceptedMoves,
      witnessAcceptedMoves: propertyCheck.witnessAcceptedMoves,
      domain:
        "even rows 4..12, odd columns 5..13, south/north middle endpoints",
      oracle:
        "all node IDs occur once, endpoints remain fixed, every consecutive pair is an orthogonal grid edge",
    },
    totalElapsedMs: 0,
  };
  report.totalElapsedMs = performance.now() - started;
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await vite.close();
}
