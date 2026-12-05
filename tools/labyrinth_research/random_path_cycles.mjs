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
    { constructAllocatedGeometry },
    { validatePhysicalCandidate },
    { deriveCandidateSeed },
    { generateIntendedTopology },
    { deriveTopologyDimensions },
    { TOPOLOGY_GENERATOR_ALGORITHM_VERSION },
  ] = await Promise.all([
    load("src/core/config/defaults.ts"),
    load("src/core/geometry/allocatedConstruction.ts"),
    load("src/core/navigation/physicalNavigation.ts"),
    load("src/core/config/seed.ts"),
    load("src/core/topology/generator.ts"),
    load("src/core/topology/topologySizing.ts"),
    load("src/core/algorithmVersions.ts"),
  ]);

  const chamberSeeds = [
    "maze-default",
    "path-cycle-chamber-02",
    "path-cycle-chamber-03",
  ];
  const chamberFreeOnly = process.argv.includes("--chamber-free-only");
  const chamberedOnly = process.argv.includes("--chambered-only");
  const diversitySeeds = Array.from(
    { length: 10 },
    (_, index) => `labyrinth-diversity-${String(index + 1).padStart(2, "0")}`,
  );
  assert.equal(TOPOLOGY_GENERATOR_ALGORITHM_VERSION, "topology-generator-v7");
  const baselineV5 = {
    40: {
      rows: 18,
      columns: 19,
      activeNodes: 342,
      occupiedMeters: [39, 37],
      endpoints: { start: idAt(17, 9), end: idAt(0, 9) },
      uniqueEdgeSets: 10,
      meanPairwiseJaccardDistance: 0.1059,
      meanEightEdgeMotifRepeatRate: 0.8102,
      meanTopologyGenerationMs: 26.3,
    },
    80: {
      rows: 38,
      columns: 39,
      activeNodes: 1482,
      occupiedMeters: [79, 77],
      endpoints: { start: idAt(37, 19), end: idAt(0, 19) },
      uniqueEdgeSets: 10,
      meanPairwiseJaccardDistance: 0.0581,
      meanEightEdgeMotifRepeatRate: 0.9528,
      meanTopologyGenerationMs: 301.68,
    },
  };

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

  function endpoints(sizing) {
    return {
      start: sizing.allocation.endpointPlacement.resolved.entrance.nodeId,
      end: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    };
  }

  function createProductionTopology(sizing, seed) {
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
      entranceNodeId: endpoints(sizing).start,
      exitNodeId: endpoints(sizing).end,
    });
  }

  function idAt(row, column) {
    return `node-${row}-${column}`;
  }

  function canonicalEdge(first, second) {
    return [first, second].sort().join("|");
  }

  function edgeSet(path) {
    return new Set(
      path.slice(1).map((node, index) => canonicalEdge(path[index], node)),
    );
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

  function assertHamiltonPath(
    path,
    positions,
    start,
    end,
    nodeCount,
    adjacency,
  ) {
    assert.equal(path.length, nodeCount);
    assert.equal(path[0], start);
    assert.equal(path.at(-1), end);
    assert.equal(new Set(path).size, nodeCount);
    for (let index = 1; index < path.length; index += 1) {
      const previous = positions.get(path[index - 1]);
      const current = positions.get(path[index]);
      assert.ok(previous && current);
      if (adjacency) {
        assert.ok(adjacency.get(path[index - 1])?.has(path[index]));
      } else {
        assert.equal(
          Math.abs(previous.row - current.row) +
            Math.abs(previous.column - current.column),
          1,
        );
      }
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

  function tileCycle(tile) {
    const row = tile.row * 2;
    const column = tile.column * 3 + (tile.columnOffset ?? 0);
    return [
      idAt(row, column),
      idAt(row, column + 1),
      idAt(row, column + 2),
      idAt(row + 1, column + 2),
      idAt(row + 1, column + 1),
      idAt(row + 1, column),
    ];
  }

  function orderedCycleArc(cycle, first, last) {
    const firstIndex = cycle.indexOf(first);
    const lastIndex = cycle.indexOf(last);
    assert.notEqual(firstIndex, -1);
    assert.notEqual(lastIndex, -1);
    const forwardNeighbor = cycle[(firstIndex + 1) % cycle.length];
    const backwardNeighbor =
      cycle[(firstIndex - 1 + cycle.length) % cycle.length];
    assert.ok(
      forwardNeighbor === last || backwardNeighbor === last,
      "The removed edge must belong to the tile perimeter cycle.",
    );
    const arc = [first];
    const step = forwardNeighbor === last ? -1 : 1;
    let index = (firstIndex + step + cycle.length) % cycle.length;
    while (cycle[index] !== last) {
      arc.push(cycle[index]);
      index = (index + step + cycle.length) % cycle.length;
    }
    arc.push(last);
    assert.equal(arc.length, cycle.length);
    return arc;
  }

  function spliceCycle(path, cycle, hostEdge, cycleEdge, matchingPairs) {
    assert.equal(new Set(cycle).size, cycle.length);
    assert.ok(
      cycle.every((node) => !path.includes(node)),
      "A cycle component must be disjoint from the current path.",
    );
    const hostIndex = path.findIndex(
      (node, index) =>
        index < path.length - 1 &&
        canonicalEdge(node, path[index + 1]) ===
          canonicalEdge(hostEdge[0], hostEdge[1]),
    );
    assert.notEqual(
      hostIndex,
      -1,
      "The selected host interface edge is absent.",
    );
    const cycleEdgeIndex = cycle.indexOf(cycleEdge[0]);
    assert.notEqual(cycleEdgeIndex, -1);
    assert.ok(
      cycle[(cycleEdgeIndex + 1) % cycle.length] === cycleEdge[1] ||
        cycle[(cycleEdgeIndex - 1 + cycle.length) % cycle.length] ===
          cycleEdge[1],
      "The selected cycle interface edge is absent.",
    );

    const hostFirst = path[hostIndex];
    const hostLast = path[hostIndex + 1];
    const firstMatch = matchingPairs.find(([host]) => host === hostFirst);
    const lastMatch = matchingPairs.find(([host]) => host === hostLast);
    assert.ok(firstMatch && lastMatch);
    const cycleFirst = firstMatch[1];
    const cycleLast = lastMatch[1];
    assert.equal(
      canonicalEdge(cycleFirst, cycleLast),
      canonicalEdge(cycleEdge[0], cycleEdge[1]),
    );
    for (const [host, cycleNode] of matchingPairs) {
      const [, hostRow, hostColumn] = host.split("-");
      const [, cycleRow, cycleColumn] = cycleNode.split("-");
      assert.equal(
        Math.abs(Number(hostRow) - Number(cycleRow)) +
          Math.abs(Number(hostColumn) - Number(cycleColumn)),
        1,
        "Each splice connector must be an actual grid interface edge.",
      );
    }
    const arc = orderedCycleArc(cycle, cycleFirst, cycleLast);
    return [
      ...path.slice(0, hostIndex + 1),
      ...arc,
      ...path.slice(hostIndex + 1),
    ];
  }

  function randomizedTileTree(
    tileRows,
    tileColumns,
    root,
    columnStart,
    random,
  ) {
    const visited = new Set([`${root.row},${root.column}`]);
    const tree = [];
    const frontier = [];
    const addFrontier = (tile) => {
      for (const [rowDelta, columnDelta] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const row = tile.row + rowDelta;
        const column = tile.column + columnDelta;
        const key = `${row},${column}`;
        if (
          row >= 0 &&
          row < tileRows &&
          column >= columnStart &&
          column < columnStart + tileColumns &&
          !visited.has(key)
        ) {
          frontier.push({
            parent: tile,
            child: { row, column, columnOffset: tile.columnOffset },
          });
        }
      }
    };
    addFrontier(root);
    while (visited.size < tileRows * tileColumns) {
      assert.ok(frontier.length > 0, "The tile frontier emptied prematurely.");
      const index = Math.floor(random() * frontier.length);
      const [edge] = frontier.splice(index, 1);
      assert.ok(edge);
      const key = `${edge.child.row},${edge.child.column}`;
      if (visited.has(key)) continue;
      visited.add(key);
      tree.push(edge);
      addFrontier(edge.child);
    }
    assert.equal(tree.length, tileRows * tileColumns - 1);
    return tree;
  }

  function tileInterface(parent, child, random) {
    const parentCycle = tileCycle(parent);
    const childCycle = tileCycle(child);
    if (parent.row === child.row) {
      const left = parent.column < child.column ? parent : child;
      const right = parent.column < child.column ? child : parent;
      const row = parent.row * 2;
      const leftBoundary = left.column * 3 + left.columnOffset + 2;
      const rightBoundary = right.column * 3 + right.columnOffset;
      const upperLeft = idAt(row, leftBoundary);
      const lowerLeft = idAt(row + 1, leftBoundary);
      const upperRight = idAt(row, rightBoundary);
      const lowerRight = idAt(row + 1, rightBoundary);
      const parentOnLeft = parent === left;
      const hostCycle = parentOnLeft ? parentCycle : childCycle;
      const otherCycle = parentOnLeft ? childCycle : parentCycle;
      return {
        hostCycle,
        otherCycle,
        hostEdge: parentOnLeft
          ? [upperLeft, lowerLeft]
          : [upperRight, lowerRight],
        cycleEdge: parentOnLeft
          ? [upperRight, lowerRight]
          : [upperLeft, lowerLeft],
        matchingPairs: parentOnLeft
          ? [
              [upperLeft, upperRight],
              [lowerLeft, lowerRight],
            ]
          : [
              [upperRight, upperLeft],
              [lowerRight, lowerLeft],
            ],
      };
    }

    const upper = parent.row < child.row ? parent : child;
    const lower = parent.row < child.row ? child : parent;
    const column =
      parent.column * 3 + parent.columnOffset + Math.floor(random() * 2);
    const upperFirst = idAt(upper.row * 2 + 1, column);
    const upperLast = idAt(upper.row * 2 + 1, column + 1);
    const lowerFirst = idAt(lower.row * 2, column);
    const lowerLast = idAt(lower.row * 2, column + 1);
    const parentIsUpper = parent === upper;
    return {
      hostCycle: parentIsUpper ? parentCycle : childCycle,
      otherCycle: parentIsUpper ? childCycle : parentCycle,
      hostEdge: parentIsUpper
        ? [upperFirst, upperLast]
        : [lowerFirst, lowerLast],
      cycleEdge: parentIsUpper
        ? [lowerFirst, lowerLast]
        : [upperFirst, upperLast],
      matchingPairs: parentIsUpper
        ? [
            [upperFirst, lowerFirst],
            [upperLast, lowerLast],
          ]
        : [
            [lowerFirst, upperFirst],
            [lowerLast, upperLast],
          ],
    };
  }

  function spliceTileTree(path, tree, random) {
    for (const { parent, child } of tree) {
      const { hostEdge, cycleEdge, matchingPairs } = tileInterface(
        parent,
        child,
        random,
      );
      path = spliceCycle(
        path,
        tileCycle(child),
        hostEdge,
        cycleEdge,
        matchingPairs,
      );
    }
    return path;
  }

  function pathCycleConstruction(rows, columns, start, end, seed) {
    const startMatch = /^node-(\d+)-(\d+)$/.exec(start);
    const endMatch = /^node-(\d+)-(\d+)$/.exec(end);
    if (
      !startMatch ||
      !endMatch ||
      rows < 4 ||
      rows % 2 !== 0 ||
      columns % 2 !== 1
    ) {
      return {
        path: null,
        reason: "Unsupported rectangular dimensions or endpoint IDs.",
      };
    }
    const startRow = Number(startMatch[1]);
    const startColumn = Number(startMatch[2]);
    const endRow = Number(endMatch[1]);
    const endColumn = Number(endMatch[2]);
    if (
      startColumn !== endColumn ||
      (startRow !== 0 && startRow !== rows - 1) ||
      endRow !== rows - 1 - startRow ||
      startColumn !== Math.floor(columns / 2)
    ) {
      return {
        path: null,
        reason: "Endpoints are not opposite-side middle terminals.",
      };
    }

    const stripWidth = 5;
    const sideWidth = (columns - stripWidth) / 2;
    if (sideWidth < 2 || !Number.isInteger(sideWidth)) {
      return {
        path: null,
        reason: "The side regions cannot be partitioned into 2x2/2x3 tiles.",
      };
    }
    const twoTileCount = sideWidth % 3 === 1 ? 2 : sideWidth % 3 === 2 ? 1 : 0;
    const threeTileCount = (sideWidth - 2 * twoTileCount) / 3;
    const baseTileWidths = [
      ...Array.from({ length: threeTileCount }, () => 3),
      ...Array.from({ length: twoTileCount }, () => 2),
    ];
    if (
      baseTileWidths.some((width) => width !== 2 && width !== 3) ||
      baseTileWidths.reduce((total, width) => total + width, 0) !== sideWidth
    ) {
      return {
        path: null,
        reason: "The mixed-width cycle tiles do not cover each side region.",
      };
    }
    const stripStart = sideWidth;
    const stripCenter = 2;
    const stripStartId = idAt(startRow, stripCenter);
    const stripEndId = idAt(endRow, stripCenter);
    const started = performance.now();
    const stripTopology = generateIntendedTopology({
      rows,
      columns: stripWidth,
      mode: "labyrinth",
      seed: `${seed}:endpoint-strip`,
      entranceNodeId: stripStartId,
      exitNodeId: stripEndId,
    });
    if (stripTopology.generationIssue) {
      return { path: null, reason: stripTopology.generationIssue };
    }
    let stripPath = pathFromTopology(
      stripTopology,
      stripStartId,
      stripEndId,
    ).map((id) => {
      const [, row, column] = id.split("-");
      return idAt(Number(row), Number(column) + stripStart);
    });
    const random = seededRandom(`${seed}:narrow-path-cycle-splice`);
    const tileRows = rows / 2;
    const allTileCells = new Set();
    for (let tileRow = 0; tileRow < tileRows; tileRow += 1) {
      let columnOffset = 0;
      for (const width of baseTileWidths) {
        for (let rowOffset = 0; rowOffset < 2; rowOffset += 1) {
          for (
            let columnOffsetInTile = 0;
            columnOffsetInTile < width;
            columnOffsetInTile += 1
          ) {
            const cell = idAt(
              tileRow * 2 + rowOffset,
              columnOffset + columnOffsetInTile,
            );
            assert.ok(!allTileCells.has(cell), "Mixed tiles overlap.");
            allTileCells.add(cell);
          }
        }
        columnOffset += width;
      }
      assert.equal(columnOffset, sideWidth);
    }
    assert.equal(allTileCells.size, rows * sideWidth);

    const tileAt = (row, column, widths, baseColumn) => {
      const width = widths[column];
      assert.ok(width === 2 || width === 3);
      const columnOffset =
        baseColumn +
        widths.slice(0, column).reduce((total, value) => total + value, 0);
      return { row, column, columnOffset, width };
    };
    const tileCycle = (tile) => [
      ...Array.from({ length: tile.width }, (_, index) =>
        idAt(tile.row * 2, tile.columnOffset + index),
      ),
      ...Array.from({ length: tile.width }, (_, index) =>
        idAt(tile.row * 2 + 1, tile.columnOffset + tile.width - 1 - index),
      ),
    ];
    const tileTree = (root, widths, baseColumn) => {
      const visited = new Set([`${root.row},${root.column}`]);
      const tree = [];
      const frontier = [];
      const addFrontier = (tile) => {
        for (const [rowDelta, columnDelta] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ]) {
          const row = tile.row + rowDelta;
          const column = tile.column + columnDelta;
          const key = `${row},${column}`;
          if (
            row >= 0 &&
            row < tileRows &&
            column >= 0 &&
            column < widths.length &&
            !visited.has(key)
          ) {
            frontier.push({
              parent: tile,
              child: tileAt(row, column, widths, baseColumn),
            });
          }
        }
      };
      addFrontier(root);
      while (visited.size < tileRows * widths.length) {
        assert.ok(frontier.length > 0, "The mixed tile frontier emptied.");
        const index = Math.floor(random() * frontier.length);
        const [edge] = frontier.splice(index, 1);
        assert.ok(edge);
        const key = `${edge.child.row},${edge.child.column}`;
        if (visited.has(key)) continue;
        visited.add(key);
        tree.push(edge);
        addFrontier(edge.child);
      }
      assert.equal(tree.length, tileRows * widths.length - 1);
      return tree;
    };
    const tileInterface = (parent, child) => {
      if (parent.row === child.row) {
        const left = parent.column < child.column ? parent : child;
        const right = parent.column < child.column ? child : parent;
        const row = parent.row * 2;
        const leftBoundary = left.columnOffset + left.width - 1;
        const rightBoundary = right.columnOffset;
        const upperLeft = idAt(row, leftBoundary);
        const lowerLeft = idAt(row + 1, leftBoundary);
        const upperRight = idAt(row, rightBoundary);
        const lowerRight = idAt(row + 1, rightBoundary);
        const parentOnLeft = parent === left;
        return {
          hostEdge: parentOnLeft
            ? [upperLeft, lowerLeft]
            : [upperRight, lowerRight],
          cycleEdge: parentOnLeft
            ? [upperRight, lowerRight]
            : [upperLeft, lowerLeft],
          matchingPairs: parentOnLeft
            ? [
                [upperLeft, upperRight],
                [lowerLeft, lowerRight],
              ]
            : [
                [upperRight, upperLeft],
                [lowerRight, lowerLeft],
              ],
        };
      }
      const upper = parent.row < child.row ? parent : child;
      const lower = parent.row < child.row ? child : parent;
      const column =
        parent.columnOffset + Math.floor(random() * (parent.width - 1));
      const upperFirst = idAt(upper.row * 2 + 1, column);
      const upperLast = idAt(upper.row * 2 + 1, column + 1);
      const lowerFirst = idAt(lower.row * 2, column);
      const lowerLast = idAt(lower.row * 2, column + 1);
      const parentIsUpper = parent === upper;
      return {
        hostEdge: parentIsUpper
          ? [upperFirst, upperLast]
          : [lowerFirst, lowerLast],
        cycleEdge: parentIsUpper
          ? [lowerFirst, lowerLast]
          : [upperFirst, upperLast],
        matchingPairs: parentIsUpper
          ? [
              [upperFirst, lowerFirst],
              [upperLast, lowerLast],
            ]
          : [
              [lowerFirst, upperFirst],
              [lowerLast, upperLast],
            ],
      };
    };

    for (const side of ["left", "right"]) {
      const tileWidths = [...baseTileWidths];
      for (let index = tileWidths.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(random() * (index + 1));
        [tileWidths[index], tileWidths[swapIndex]] = [
          tileWidths[swapIndex],
          tileWidths[index],
        ];
      }
      const boundaryColumn =
        side === "left" ? stripStart : stripStart + stripWidth - 1;
      const eligibleRows = [];
      for (let tileRow = 0; tileRow < tileRows; tileRow += 1) {
        const upper = idAt(tileRow * 2, boundaryColumn);
        const lower = idAt(tileRow * 2 + 1, boundaryColumn);
        if (
          stripPath.some(
            (node, index) =>
              index < stripPath.length - 1 &&
              canonicalEdge(node, stripPath[index + 1]) ===
                canonicalEdge(upper, lower),
          )
        ) {
          eligibleRows.push(tileRow);
        }
      }
      assert.ok(
        eligibleRows.length > 0,
        `${side} has no admissible terminal interface.`,
      );
      const rootRow = eligibleRows[Math.floor(random() * eligibleRows.length)];
      assert.notEqual(rootRow, undefined);
      const baseColumn = side === "left" ? 0 : stripStart + stripWidth;
      const rootColumn = side === "left" ? tileWidths.length - 1 : 0;
      const root = tileAt(rootRow, rootColumn, tileWidths, baseColumn);
      const tile = tileCycle(root);
      const hostColumn =
        side === "left" ? stripStart : stripStart + stripWidth - 1;
      const cycleColumn =
        side === "left" ? stripStart - 1 : stripStart + stripWidth;
      const upper = idAt(rootRow * 2, hostColumn);
      const lower = idAt(rootRow * 2 + 1, hostColumn);
      const cycleUpper = idAt(rootRow * 2, cycleColumn);
      const cycleLower = idAt(rootRow * 2 + 1, cycleColumn);
      stripPath = spliceCycle(
        stripPath,
        tile,
        [upper, lower],
        [cycleUpper, cycleLower],
        [
          [upper, cycleUpper],
          [lower, cycleLower],
        ],
      );
      for (const { parent, child } of tileTree(root, tileWidths, baseColumn)) {
        const splice = tileInterface(parent, child);
        stripPath = spliceCycle(
          stripPath,
          tileCycle(child),
          splice.hostEdge,
          splice.cycleEdge,
          splice.matchingPairs,
        );
      }
    }

    const elapsedMs = performance.now() - started;
    return { path: stripPath, elapsedMs, stripWidth };
  }

  function summarizePath(path, positions) {
    const directions = [];
    for (let index = 1; index < path.length; index += 1) {
      const previous = positions.get(path[index - 1]);
      const current = positions.get(path[index]);
      assert.ok(previous && current);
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
      if (index > 0 && direction !== directions[index - 1]) {
        turns += 1;
        straightRuns.push(runLength);
        runLength = 0;
      }
      runLength += 1;
    }
    if (runLength > 0) straightRuns.push(runLength);
    const motifs = new Map();
    const localizedMotifs = new Map();
    for (let index = 0; index + 7 < directions.length; index += 1) {
      const motif = directions.slice(index, index + 8).join("");
      motifs.set(motif, (motifs.get(motif) ?? 0) + 1);
      const position = positions.get(path[index]);
      assert.ok(position);
      const region = `${Math.floor(position.row / 5)},${Math.floor(position.column / 5)}`;
      const regionMotifs = localizedMotifs.get(region) ?? new Map();
      regionMotifs.set(motif, (regionMotifs.get(motif) ?? 0) + 1);
      localizedMotifs.set(region, regionMotifs);
    }
    const windows = Math.max(0, directions.length - 7);
    const repeatedMotifs = [...motifs.values()].reduce(
      (total, count) => total + count - 1,
      0,
    );
    let localizedWindowCount = 0;
    let localizedRepeatedMotifs = 0;
    let maximumLocalizedRepeatRate = 0;
    let maximumLocalizedRepeatedMotifs = 0;
    for (const regionMotifs of localizedMotifs.values()) {
      const regionWindows = [...regionMotifs.values()].reduce(
        (total, count) => total + count,
        0,
      );
      const regionRepeated = [...regionMotifs.values()].reduce(
        (total, count) => total + count - 1,
        0,
      );
      localizedWindowCount += regionWindows;
      localizedRepeatedMotifs += regionRepeated;
      maximumLocalizedRepeatedMotifs = Math.max(
        maximumLocalizedRepeatedMotifs,
        regionRepeated,
      );
      maximumLocalizedRepeatRate = Math.max(
        maximumLocalizedRepeatRate,
        regionRepeated / Math.max(1, regionWindows),
      );
    }
    const horizontal = directionCounts.E + directionCounts.W;
    const vertical = directionCounts.N + directionCounts.S;
    return {
      turns,
      turnDensity: turns / Math.max(1, path.length - 2),
      straightRunHistogram: Object.fromEntries(
        [...new Set(straightRuns)]
          .sort((left, right) => left - right)
          .map((length) => [
            length,
            straightRuns.filter((run) => run === length).length,
          ]),
      ),
      maximumStraightRun: Math.max(...straightRuns),
      distinctEightEdgeMotifs: motifs.size,
      repeatedEightEdgeMotifs: repeatedMotifs,
      eightEdgeMotifRepeatRate: repeatedMotifs / Math.max(1, windows),
      localizedEightEdgeMotifRepeatRate:
        localizedRepeatedMotifs / Math.max(1, localizedWindowCount),
      maximumLocalizedEightEdgeMotifRepeatRate: maximumLocalizedRepeatRate,
      maximumLocalizedRepeatedEightEdgeMotifs: maximumLocalizedRepeatedMotifs,
      directionCounts,
      horizontalFraction: horizontal / directions.length,
      verticalFraction: vertical / directions.length,
    };
  }

  function aggregate(samples) {
    const runHistogram = {};
    for (const sample of samples) {
      for (const [length, count] of Object.entries(
        sample.metrics.straightRunHistogram,
      )) {
        runHistogram[length] = (runHistogram[length] ?? 0) + count;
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
      uniqueEdgeSets: new Set(
        samples.map((sample) => [...sample.edges].sort().join(";")),
      ).size,
      pairwiseJaccardDistance: mean((sample) => sample.jaccardDistanceMean),
      meanTurns: mean((sample) => sample.metrics.turns),
      meanTurnDensity: mean((sample) => sample.metrics.turnDensity),
      meanMaximumStraightRun: mean(
        (sample) => sample.metrics.maximumStraightRun,
      ),
      backboneWidth: mean((sample) => sample.metrics.backboneWidth),
      backboneWidthFraction: mean(
        (sample) => sample.metrics.backboneWidthFraction,
      ),
      meanDistinctEightEdgeMotifs: mean(
        (sample) => sample.metrics.distinctEightEdgeMotifs,
      ),
      meanRepeatedEightEdgeMotifs: mean(
        (sample) => sample.metrics.repeatedEightEdgeMotifs,
      ),
      meanEightEdgeMotifRepeatRate: mean(
        (sample) => sample.metrics.eightEdgeMotifRepeatRate,
      ),
      meanLocalizedEightEdgeMotifRepeatRate: mean(
        (sample) => sample.metrics.localizedEightEdgeMotifRepeatRate,
      ),
      meanMaximumLocalizedEightEdgeMotifRepeatRate: mean(
        (sample) => sample.metrics.maximumLocalizedEightEdgeMotifRepeatRate,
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

  function withJaccardMeans(samples) {
    return samples.map((sample, index) => ({
      ...sample,
      jaccardDistanceMean:
        samples.reduce((total, other, otherIndex) => {
          if (otherIndex === index) return total;
          let intersection = 0;
          for (const edge of sample.edges) {
            if (other.edges.has(edge)) intersection += 1;
          }
          return (
            total +
            1 -
            intersection / (sample.edges.size + other.edges.size - intersection)
          );
        }, 0) / Math.max(1, samples.length - 1),
    }));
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
  }

  function pairwiseDiversity(samples) {
    const distances = [];
    for (let first = 0; first < samples.length; first += 1) {
      for (let second = first + 1; second < samples.length; second += 1) {
        let intersection = 0;
        for (const edge of samples[first].edges) {
          if (samples[second].edges.has(edge)) intersection += 1;
        }
        distances.push(
          1 -
            intersection /
              (samples[first].edges.size +
                samples[second].edges.size -
                intersection),
        );
      }
    }
    return {
      mean:
        distances.reduce((total, value) => total + value, 0) / distances.length,
      minimum: Math.min(...distances),
      maximum: Math.max(...distances),
    };
  }

  function runChamberFreeCase(widthMeters, depthMeters) {
    const configuration = makeConfiguration(widthMeters, depthMeters, false);
    const sizing = deriveTopologyDimensions(configuration);
    const expected = baselineV5[widthMeters];
    assert.equal(
      sizing.status,
      "selected",
      sizing.status === "selected" ? "" : sizing.message,
    );
    assert.equal(sizing.rows, expected.rows);
    assert.equal(sizing.columns, expected.columns);
    assert.equal(sizing.nodeCount, expected.activeNodes);
    assert.deepEqual(
      [sizing.allocation.widthMeters, sizing.allocation.depthMeters],
      expected.occupiedMeters,
    );
    const { start, end } = endpoints(sizing);
    assert.deepEqual({ start, end }, expected.endpoints);
    const productionSamples = [];
    let physicalValidationMs = 0;
    for (const seed of diversitySeeds) {
      const topologyStarted = performance.now();
      const topology = createProductionTopology(sizing, seed);
      const topologyElapsedMs = performance.now() - topologyStarted;
      assert.equal(topology.generationIssue, undefined);
      const positions = coordinates(topology);
      const productionPath = pathFromTopology(topology, start, end);
      assertHamiltonPath(
        productionPath,
        positions,
        start,
        end,
        sizing.nodeCount,
      );
      const pathCycle = pathCycleConstruction(
        sizing.rows,
        sizing.columns,
        start,
        end,
        topology.seed,
      );
      assert.ok(pathCycle.path, `${seed}: ${pathCycle.reason}`);
      assertHamiltonPath(
        pathCycle.path,
        positions,
        start,
        end,
        sizing.nodeCount,
      );
      assert.deepEqual(
        [...edgeSet(productionPath)].sort(),
        [...edgeSet(pathCycle.path)].sort(),
        `${seed}: production edge set differs from the research prototype`,
      );
      const validationStarted = performance.now();
      physicallyValidate(topology, configuration, sizing);
      physicalValidationMs += performance.now() - validationStarted;
      const metrics = summarizePath(productionPath, positions);
      metrics.backboneWidth = pathCycle.stripWidth;
      metrics.backboneWidthFraction = pathCycle.stripWidth / sizing.columns;
      productionSamples.push({
        seed,
        edges: edgeSet(productionPath),
        metrics,
        elapsedMs: topologyElapsedMs,
        prototypeConstructionMs: pathCycle.elapsedMs,
        stripWidth: pathCycle.stripWidth,
      });
    }
    const productionSummary = aggregate(withJaccardMeans(productionSamples));
    const motifRepeatRateAbsoluteImprovement =
      expected.meanEightEdgeMotifRepeatRate -
      productionSummary.meanEightEdgeMotifRepeatRate;
    const meanTimeRatio =
      productionSummary.meanElapsedMs / expected.meanTopologyGenerationMs;
    assert.equal(productionSummary.uniqueEdgeSets, 10);
    assert.equal(productionSummary.backboneWidth, 5);
    assert.equal(productionSummary.backboneWidthFraction, 5 / sizing.columns);
    assert.ok(
      productionSummary.pairwiseJaccardDistance >= 0.15,
      `Mean pairwise Jaccard distance ${productionSummary.pairwiseJaccardDistance} is below 0.15.`,
    );
    assert.ok(
      motifRepeatRateAbsoluteImprovement >= 0.15,
      `Motif-repeat improvement ${motifRepeatRateAbsoluteImprovement} is below 0.15.`,
    );
    assert.ok(
      meanTimeRatio <= 2,
      `Topology time ratio ${meanTimeRatio} exceeds 2× baseline.`,
    );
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
      seedCount: diversitySeeds.length,
      fixedSeeds: diversitySeeds,
      baselineV5: {
        algorithmVersion: "topology-generator-v5",
        uniqueEdgeSets: expected.uniqueEdgeSets,
        meanPairwiseJaccardDistance: expected.meanPairwiseJaccardDistance,
        meanEightEdgeMotifRepeatRate: expected.meanEightEdgeMotifRepeatRate,
        meanTopologyGenerationMs: expected.meanTopologyGenerationMs,
      },
      productionV7: {
        ...productionSummary,
        pairwiseJaccardDistance: pairwiseDiversity(productionSamples),
        meanTopologyGenerationMs: productionSummary.meanElapsedMs,
        motifRepeatRateAbsoluteImprovement,
        meanTimeRatio,
        physicalValidation: {
          status: "valid for all ten path outputs",
          totalElapsedMs: physicalValidationMs,
          meanElapsedMs: physicalValidationMs / productionSamples.length,
        },
        prototypeMatchesProduction: true,
        stripWidths: [
          ...new Set(productionSamples.map((sample) => sample.stripWidth)),
        ],
        samples: productionSamples.map((sample) => ({
          seed: sample.seed,
          turns: sample.metrics.turns,
          turnDensity: sample.metrics.turnDensity,
          maximumStraightRun: sample.metrics.maximumStraightRun,
          backboneWidth: sample.metrics.backboneWidth,
          backboneWidthFraction: sample.metrics.backboneWidthFraction,
          straightRunHistogram: sample.metrics.straightRunHistogram,
          distinctEightEdgeMotifs: sample.metrics.distinctEightEdgeMotifs,
          repeatedEightEdgeMotifs: sample.metrics.repeatedEightEdgeMotifs,
          eightEdgeMotifRepeatRate: sample.metrics.eightEdgeMotifRepeatRate,
          localizedEightEdgeMotifRepeatRate:
            sample.metrics.localizedEightEdgeMotifRepeatRate,
          maximumLocalizedEightEdgeMotifRepeatRate:
            sample.metrics.maximumLocalizedEightEdgeMotifRepeatRate,
          maximumLocalizedRepeatedEightEdgeMotifs:
            sample.metrics.maximumLocalizedRepeatedEightEdgeMotifs,
          horizontalFraction: sample.metrics.horizontalFraction,
          verticalFraction: sample.metrics.verticalFraction,
          topologyMs: sample.elapsedMs,
          prototypeConstructionMs: sample.prototypeConstructionMs,
        })),
      },
    };
  }

  function runChamberedLayout(widthMeters, depthMeters) {
    const configuration = makeConfiguration(widthMeters, depthMeters, true);
    const sizing = deriveTopologyDimensions(configuration);
    assert.equal(
      sizing.status,
      "selected",
      sizing.status === "selected" ? "" : sizing.message,
    );
    const { start, end } = endpoints(sizing);
    const samples = [];
    for (const seed of chamberSeeds) {
      const started = performance.now();
      const topology = createProductionTopology(sizing, seed);
      const topologyMs = performance.now() - started;
      if (topology.generationIssue) {
        samples.push({
          seed,
          topologyMs,
          topologyStatus: "unresolved",
          generationStatus: topology.generationStatus,
          failureClass:
            topology.generationStatus === "proven-infeasible"
              ? "certified graph obstruction"
              : "bounded Hamiltonian search exhaustion",
          reason: topology.generationIssue,
          fallback: "existing chamber-aware production constructor",
        });
        continue;
      }
      const path = pathFromTopology(topology, start, end);
      const adjacency = new Map(
        topology.nodes.map((node) => [node.id, new Set()]),
      );
      for (const edge of topology.edges) {
        adjacency.get(edge.from)?.add(edge.to);
        adjacency.get(edge.to)?.add(edge.from);
      }
      assertHamiltonPath(
        path,
        coordinates(topology),
        start,
        end,
        sizing.nodeCount,
        adjacency,
      );
      const validationStarted = performance.now();
      physicallyValidate(topology, configuration, sizing);
      samples.push({
        seed,
        topologyMs,
        topologyStatus: "valid",
        physicalValidationMs: performance.now() - validationStarted,
        edgeCount: topology.edges.length,
        uniquePathNodes: new Set(path).size,
        fallback: "existing chamber-aware production constructor",
      });
    }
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
      chamberNodes: sizing.allocation.chambers.map((chamber) => chamber.nodeId),
      chamberReservations: sizing.allocation.chambers.map((chamber) => ({
        nodeId: chamber.nodeId,
        gridCells: chamber.gridCells,
        reservedCells: chamber.reservedCells,
        usableAreaMetersSquared: chamber.areaMetersSquared,
      })),
      pathCycleSupport:
        "unsupported: chamber reservations are not complete 2x2/2x3 corridor tiles",
      fallbackStatus: `${samples.filter((sample) => sample.topologyStatus === "valid").length} valid and independently physically checked; ${samples.filter((sample) => sample.topologyStatus === "unresolved").length} unresolved`,
      samples,
    };
  }

  function runSmallPropertyCheck() {
    const result = fc.check(
      fc.property(
        fc.constantFrom(18, 38),
        fc.string({ maxLength: 18 }),
        (rows, seed) => {
          const columns = rows === 18 ? 19 : 39;
          const centerColumn = Math.floor(columns / 2);
          const start = idAt(rows - 1, centerColumn);
          const end = idAt(0, centerColumn);
          const effectiveSeed = deriveCandidateSeed(seed, 0);
          const first = pathCycleConstruction(
            rows,
            columns,
            start,
            end,
            effectiveSeed,
          );
          assert.ok(first.path, first.reason);
          const positions = new Map(
            Array.from({ length: rows * columns }, (_, index) => {
              const row = Math.floor(index / columns);
              const column = index % columns;
              return [idAt(row, column), { row, column }];
            }),
          );
          assertHamiltonPath(first.path, positions, start, end, rows * columns);
          const second = pathCycleConstruction(
            rows,
            columns,
            start,
            end,
            effectiveSeed,
          );
          assert.deepEqual(second.path, first.path);
        },
      ),
      { numRuns: 40, endOnFailure: true },
    );
    assert.equal(result.failed, false, JSON.stringify(result));
    return { status: "passed", runs: result.numRuns };
  }

  const report = {
    evidence:
      "topology-generator-v7 production outputs compared with frozen topology-generator-v5 measurements from baseline d95f887; every production edge set is checked against the independent mixed-width tiling prototype",
    productionAlgorithmVersion: TOPOLOGY_GENERATOR_ALGORITHM_VERSION,
    constructor:
      "F-133 five-column endpoint path; seeded randomized Prim trees attach mixed 2x2/2x3 perimeter cycles by checked two-edge splices",
    proofScope:
      "complete chamber-free rectangles with even row count >=4, odd column count >=9, opposite-side middle endpoints, complete orthogonal adjacency, and side width (columns-5)/2 expressible as a sum of widths 2 and 3; both sides are partitioned into 2x2/2x3 cycles, with actual interfaces checked at every splice",
    chamberPolicy:
      "contracted chamber layouts use the existing bounded chamber-aware search with a stable canonical search ordering; this is not a general chamber-feasibility claim",
    chamberFree: chamberedOnly
      ? "skipped by --chambered-only"
      : [runChamberFreeCase(40, 40), runChamberFreeCase(80, 80)],
    chambered: chamberFreeOnly
      ? "skipped by --chamber-free-only"
      : [runChamberedLayout(40, 40), runChamberedLayout(80, 80)],
    propertyCheck: runSmallPropertyCheck(),
  };
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await vite.close();
}
