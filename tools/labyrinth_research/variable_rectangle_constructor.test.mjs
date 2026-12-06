import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  collapsePathIntervals,
  contractedGridParity,
  rectangularCycleCoordinates,
  uncontractedGridParityObstruction,
  verifyContractedPath,
} from "./variable_rectangle_constructor.mjs";

function snakePath(rows, columns, reverse) {
  const path = [];
  for (let row = 0; row < rows; row += 1) {
    const columnOrder = Array.from({ length: columns }, (_, column) => column);
    if (row % 2 === 1) columnOrder.reverse();
    for (const column of columnOrder)
      path.push({ id: `node-${row}-${column}`, row, column });
  }
  return reverse ? path.reverse() : path;
}

function checkPathQuotient(originalPath, intervals, quotient) {
  const roomByIndex = new Map();
  for (const interval of intervals) {
    for (let index = interval.start; index <= interval.end; index += 1)
      roomByIndex.set(index, interval.chamberId);
  }
  const labels = originalPath.map(
    (node, index) => roomByIndex.get(index) ?? node.id,
  );
  const expected = labels.filter(
    (label, index) => index === 0 || label !== labels[index - 1],
  );
  if (expected.length !== quotient.length) return false;
  if (new Set(quotient).size !== quotient.length) return false;
  if (quotient.some((node, index) => node !== expected[index])) return false;

  const degree = new Map(quotient.map((node) => [node, 0]));
  for (let index = 1; index < quotient.length; index += 1) {
    const previousIndex = labels.lastIndexOf(quotient[index - 1]);
    const nextIndex = labels.indexOf(quotient[index], previousIndex + 1);
    if (nextIndex !== previousIndex + 1) return false;
    const first = originalPath[previousIndex];
    const second = originalPath[nextIndex];
    if (Math.abs(first.row - second.row) + Math.abs(first.column - second.column) !== 1)
      return false;
    degree.set(quotient[index - 1], degree.get(quotient[index - 1]) + 1);
    degree.set(quotient[index], degree.get(quotient[index]) + 1);
  }
  return quotient.every(
    (node, index) =>
      degree.get(node) ===
      (index === 0 || index === quotient.length - 1 ? 1 : 2),
  );
}

test("contiguous rectangle contraction preserves fixed-endpoint path invariants", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 4, max: 12 }),
      fc.integer({ min: 2, max: 8 }),
      fc.boolean(),
      (rows, columns, reverse) => {
        const path = snakePath(rows, columns, reverse);
        const intervals = [
          {
            start: columns,
            end: columns * 2 - 1,
            chamberId: "room-a",
          },
          {
            start: columns * (rows - 2),
            end: columns * (rows - 1) - 1,
            chamberId: "room-b",
          },
        ].map((interval) =>
          reverse
            ? {
                ...interval,
                start: path.length - 1 - interval.end,
                end: path.length - 1 - interval.start,
              }
            : interval,
        );
        const quotient = collapsePathIntervals(
          path.map((node) => node.id),
          intervals,
        );
        const expectedNodeCount =
          path.length - intervals.reduce(
            (sum, interval) => sum + interval.end - interval.start,
            0,
          );
        return (
          quotient !== null &&
          quotient.length === expectedNodeCount &&
          checkPathQuotient(path, intervals, quotient)
        );
      },
    ),
    { numRuns: 100 },
  );
});

test("interval contraction rejects terminal, overlapping, and invalid intervals", () => {
  const path = ["a", "b", "c", "d", "e", "f"];
  assert.equal(
    collapsePathIntervals(path, [{ start: 0, end: 1, chamberId: "room" }]),
    null,
  );
  assert.equal(
    collapsePathIntervals(path, [
      { start: 1, end: 3, chamberId: "room-a" },
      { start: 3, end: 4, chamberId: "room-b" },
    ]),
    null,
  );
  assert.equal(
    collapsePathIntervals(path, [{ start: 4, end: 2, chamberId: "room" }]),
    null,
  );
});

test("checkerboard parity certifies the 27x19 fixed-endpoint host obstruction", () => {
  const rows = 27;
  const columns = 19;
  const gridNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from(
      { length: columns },
      (_, column) => `node-${row}-${column}`,
    ),
  );
  const allocation = {
    rows,
    columns,
    gridNodeIds,
    activeNodeCount: rows * columns,
    endpointPlacement: {
      resolved: {
        entrance: { nodeId: `node-${rows - 1}-${Math.floor(columns / 2)}` },
        exit: { nodeId: `node-0-${Math.floor(columns / 2)}` },
      },
    },
  };
  const witness = uncontractedGridParityObstruction(allocation);
  const classes = [0, 0];
  for (let row = 0; row < rows; row += 1)
    for (let column = 0; column < columns; column += 1)
      classes[(row + column) % 2] += 1;
  const endpointColors = [
    ((rows - 1) + Math.floor(columns / 2)) % 2,
    Math.floor(columns / 2) % 2,
  ];

  assert.equal(witness.proven, true);
  assert.deepEqual(witness.colorClassSizes, classes);
  assert.deepEqual(witness.endpointColors, endpointColors);
  assert.equal(classes[0] > classes[1], true);
  assert.equal(endpointColors[0], 1);
  assert.equal(endpointColors[1], 1);
});

test("rectangular-grid parity reports exactly the necessary endpoint condition", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2, max: 12 }),
      fc.integer({ min: 2, max: 12 }),
      fc.nat(),
      fc.nat(),
      (rows, columns, startValue, offsetValue) => {
        const nodeCount = rows * columns;
        const startIndex = startValue % nodeCount;
        const endIndex =
          (startIndex + 1 + (offsetValue % (nodeCount - 1))) % nodeCount;
        const start = {
          row: Math.floor(startIndex / columns),
          column: startIndex % columns,
        };
        const end = {
          row: Math.floor(endIndex / columns),
          column: endIndex % columns,
        };
        const gridNodeIds = Array.from({ length: rows }, (_, row) =>
          Array.from(
            { length: columns },
            (_, column) => `node-${row}-${column}`,
          ),
        );
        const allocation = {
          rows,
          columns,
          gridNodeIds,
          activeNodeCount: nodeCount,
          endpointPlacement: {
            resolved: {
              entrance: { nodeId: gridNodeIds[start.row][start.column] },
              exit: { nodeId: gridNodeIds[end.row][end.column] },
            },
          },
        };
        const colors = [
          (start.row + start.column) % 2,
          (end.row + end.column) % 2,
        ];
        const majorityColor = nodeCount % 2 === 0 ? null : 0;
        const parityAllowsPath =
          nodeCount % 2 === 0
            ? colors[0] !== colors[1]
            : colors[0] === colors[1] &&
              colors[0] === majorityColor;

        assert.equal(
          uncontractedGridParityObstruction(allocation).proven,
          !parityAllowsPath,
        );
      },
    ),
    { numRuns: 200 },
  );
});

test("contracting a central rectangle can destroy bipartiteness", () => {
  const rows = 4;
  const columns = 4;
  const gridNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) =>
      row >= 1 && row <= 2 && column >= 1 && column <= 2
        ? "chamber"
        : `node-${row}-${column}`,
    ),
  );
  const allocation = {
    rows,
    columns,
    gridNodeIds,
    activeNodeCount: 13,
    endpointPlacement: {
      resolved: {
        entrance: { nodeId: "node-0-0" },
        exit: { nodeId: "node-0-3" },
      },
    },
  };
  const parity = contractedGridParity(allocation);

  assert.equal(parity.applicable, false);
  assert.equal(parity.bipartite, false);
  assert.equal(parity.nodeCount, 13);
  assert.equal(parity.edgeCount, 20);
  assert.match(parity.reason, /odd cycle/);
});

test("contracted-graph parity remains exact when the graph stays bipartite", () => {
  const gridNodeIds = [
    ["node-0-0", "node-0-1"],
    ["node-1-0", "node-1-1"],
  ];
  const allocation = {
    rows: 2,
    columns: 2,
    gridNodeIds,
    endpointPlacement: {
      resolved: {
        entrance: { nodeId: "node-0-0" },
        exit: { nodeId: "node-1-1" },
      },
    },
  };
  const parity = contractedGridParity(allocation);

  assert.equal(parity.applicable, true);
  assert.equal(parity.bipartite, true);
  assert.equal(parity.nodeCount, 4);
  assert.equal(parity.edgeCount, 4);
  assert.equal(parity.connected, true);
  assert.equal(parity.pathParitySatisfied, false);
  assert.equal(parity.provenObstruction, true);
});

test("a contracted chamber path need not lift through every chamber cell", () => {
  const rows = 4;
  const columns = 4;
  const gridNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) =>
      row >= 1 && row <= 2 && column >= 1 && column <= 2
        ? "chamber"
        : `r${row}c${column}`,
    ),
  );
  const path = [
    "r0c0",
    "r1c0",
    "r2c0",
    "r3c0",
    "r3c1",
    "r3c2",
    "chamber",
    "r0c1",
    "r0c2",
    "r0c3",
    "r1c3",
    "r2c3",
    "r3c3",
  ];
  const allocation = {
    rows,
    columns,
    gridNodeIds,
    activeNodeCount: 13,
    endpointPlacement: {
      resolved: {
        entrance: { nodeId: path[0] },
        exit: { nodeId: path.at(-1) },
      },
    },
  };
  const cellsByNode = new Map();
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const id = gridNodeIds[row][column];
      const cells = cellsByNode.get(id) ?? [];
      cells.push({ row, column });
      cellsByNode.set(id, cells);
    }
  }
  const nodes = [...cellsByNode].map(([id, footprintCells]) => ({
    id,
    row: footprintCells[0].row,
    column: footprintCells[0].column,
    footprintCells,
  }));
  const edges = [];
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1];
    const to = path[index];
    let interfaceCells = null;
    for (let row = 0; row < rows && !interfaceCells; row += 1) {
      for (let column = 0; column < columns && !interfaceCells; column += 1) {
        if (gridNodeIds[row][column] !== from) continue;
        for (const [nextRow, nextColumn] of [
          [row + 1, column],
          [row - 1, column],
          [row, column + 1],
          [row, column - 1],
        ]) {
          if (gridNodeIds[nextRow]?.[nextColumn] === to) {
            interfaceCells = [
              { row, column },
              { row: nextRow, column: nextColumn },
            ];
            break;
          }
        }
      }
    }
    assert.ok(interfaceCells);
    const [edgeFrom, edgeTo] = [from, to].sort();
    edges.push({
      id: `edge-${edgeFrom}-${edgeTo}`,
      from: edgeFrom,
      to: edgeTo,
      interface: { first: interfaceCells[0], second: interfaceCells[1] },
    });
  }
  const topology = { nodes, edges };
  const roomPorts = edges
    .filter((edge) => edge.from === "chamber" || edge.to === "chamber")
    .map((edge) => {
      const { first, second } = edge.interface;
      const chamberCell =
        gridNodeIds[first.row][first.column] === "chamber" ? first : second;
      return (chamberCell.row + chamberCell.column) % 2;
    });

  assert.deepEqual(roomPorts, [0, 0]);
  assert.deepEqual(verifyContractedPath(topology, allocation, path), {
    valid: true,
  });
  assert.equal(contractedGridParity(allocation).bipartite, false);
});

test("rectangular side modules are exact cycles for every even-area footprint", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 6 }),
      fc.integer({ min: 2, max: 12 }),
      fc.boolean(),
      (evenHalf, otherDimension, transpose) => {
        const evenDimension = evenHalf * 2;
        const rows = transpose ? otherDimension : evenDimension;
        const columns = transpose ? evenDimension : otherDimension;
        const cycle = rectangularCycleCoordinates(rows, columns);

        assert.ok(cycle);
        assert.equal(cycle.length, rows * columns);
        assert.equal(
          new Set(cycle.map(({ row, column }) => `${row},${column}`)).size,
          rows * columns,
        );
        for (let index = 0; index < cycle.length; index += 1) {
          const first = cycle[index];
          const second = cycle[(index + 1) % cycle.length];
          assert.equal(
            Math.abs(first.row - second.row) +
              Math.abs(first.column - second.column),
            1,
          );
        }
        assert.ok(
          cycle.some(
            (first, index) =>
              first.row === 0 &&
              cycle[(index + 1) % cycle.length].row === 0 &&
              Math.abs(
                first.column - cycle[(index + 1) % cycle.length].column,
              ) === 1,
          ),
        );
        assert.ok(
          cycle.some(
            (first, index) =>
              first.row === rows - 1 &&
              cycle[(index + 1) % cycle.length].row === rows - 1 &&
              Math.abs(
                first.column - cycle[(index + 1) % cycle.length].column,
              ) === 1,
          ),
        );
      },
    ),
    { numRuns: 200 },
  );
});

test("rectangular side modules decline odd-area and degenerate footprints", () => {
  assert.equal(rectangularCycleCoordinates(3, 3), null);
  assert.equal(rectangularCycleCoordinates(1, 4), null);
  assert.equal(rectangularCycleCoordinates(4, 1), null);
});
