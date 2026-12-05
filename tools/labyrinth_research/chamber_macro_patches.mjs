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

const MAX_FRONTIER_WIDTH = 8;
const MAX_DP_STATES = 8_192;
const MAX_PATCHES_PER_CANDIDATE = 64;

function seededRandom(seed) {
  let state = 2166136261;
  for (const character of seed) {
    state ^= character.charCodeAt(0);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function canonicalEdge(first, second) {
  return [first, second].sort().join("|");
}

function edgeSet(path) {
  return new Set(
    path.slice(1).map((node, index) => canonicalEdge(path[index], node)),
  );
}

function signature(path) {
  return [...edgeSet(path)].sort().join(";");
}

function canonicalLabels(labels) {
  const indexes = new Map();
  return labels.map((label) => {
    if (!indexes.has(label)) indexes.set(label, indexes.size);
    return indexes.get(label);
  });
}

function shuffled(items, random) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [items[index], items[target]] = [items[target], items[index]];
  }
  return items;
}

function stateKey(degrees, components) {
  return `${degrees.join("")}/${canonicalLabels(components).join(",")}`;
}

function exactBinaryFraction(value) {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const sign = bits >> 63n ? -1n : 1n;
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  return exponentBits === 0
    ? { numerator: sign * fraction, exponent: -1074 }
    : {
        numerator: sign * ((1n << 52n) | fraction),
        exponent: exponentBits - 1023 - 52,
      };
}

function addBinaryFractions(first, second) {
  const exponent = Math.min(first.exponent, second.exponent);
  return {
    numerator:
      (first.numerator << BigInt(first.exponent - exponent)) +
      (second.numerator << BigInt(second.exponent - exponent)),
    exponent,
  };
}

function multiplyBinaryFractions(first, second) {
  return {
    numerator: first.numerator * second.numerator,
    exponent: first.exponent + second.exponent,
  };
}

function compareBinaryFractions(first, second) {
  const exponent = Math.min(first.exponent, second.exponent);
  const left = first.numerator << BigInt(first.exponent - exponent);
  const right = second.numerator << BigInt(second.exponent - exponent);
  return left < right ? -1 : left > right ? 1 : 0;
}

function frontierWidth(graph) {
  const ordered = [...graph.nodes].sort(
    (left, right) =>
      left.row - right.row ||
      left.column - right.column ||
      left.id.localeCompare(right.id),
  );
  const indexById = new Map(ordered.map((node, index) => [node.id, index]));
  const lastNeighbor = ordered.map(() => -1);
  for (const [first, second] of graph.edges) {
    const firstIndex = indexById.get(first);
    const secondIndex = indexById.get(second);
    if (firstIndex === undefined || secondIndex === undefined) continue;
    lastNeighbor[firstIndex] = Math.max(lastNeighbor[firstIndex] ?? -1, secondIndex);
    lastNeighbor[secondIndex] = Math.max(lastNeighbor[secondIndex] ?? -1, firstIndex);
  }
  for (let index = 0; index < ordered.length; index += 1) {
    lastNeighbor[index] = Math.max(lastNeighbor[index] ?? -1, index);
  }
  const changes = Array.from({ length: ordered.length + 1 }, () => 0);
  for (let index = 0; index < ordered.length; index += 1) {
    const last = lastNeighbor[index] ?? -1;
    if (last >= index) {
      changes[index] = (changes[index] ?? 0) + 1;
      changes[last + 1] = (changes[last + 1] ?? 0) - 1;
    }
  }
  let active = 0;
  let maximum = 0;
  for (const change of changes) {
    active += change;
    maximum = Math.max(maximum, active);
  }
  return maximum;
}

function frontierHamiltonPath(
  graph,
  startId,
  endId,
  {
    seed = "frontier",
    maximumWidth = MAX_FRONTIER_WIDTH,
    maximumStates = MAX_DP_STATES,
    excludedEdge = null,
    isCancelled = () => false,
  } = {},
) {
  const width = frontierWidth(graph);
  if (width > maximumWidth) {
    return {
      status: "unresolved",
      reason: `frontier width ${width} exceeds supported width ${maximumWidth}`,
      frontierWidth: width,
      statesVisited: 0,
    };
  }
  const nodes = [...graph.nodes].sort(
    (left, right) =>
      left.row - right.row ||
      left.column - right.column ||
      left.id.localeCompare(right.id),
  );
  const indexById = new Map(nodes.map((node, index) => [node.id, index]));
  const start = indexById.get(startId);
  const end = indexById.get(endId);
  if (start === undefined || end === undefined || start === end) {
    return {
      status: "proven-infeasible",
      reason: "fixed local endpoints are missing or identical",
      frontierWidth: width,
      statesVisited: 0,
    };
  }

  const edges = graph.edges
    .map(([first, second]) => {
      const firstIndex = indexById.get(first);
      const secondIndex = indexById.get(second);
      if (firstIndex === undefined || secondIndex === undefined) return null;
      const low = Math.min(firstIndex, secondIndex);
      const high = Math.max(firstIndex, secondIndex);
      return {
        first,
        second,
        low,
        high,
        key: canonicalEdge(first, second),
      };
    })
    .filter((edge) => edge && edge.key !== excludedEdge);
  const lastNeighbor = nodes.map(() => -1);
  const edgesByStage = nodes.map(() => []);
  for (const edge of edges) {
    lastNeighbor[edge.low] = Math.max(lastNeighbor[edge.low] ?? -1, edge.high);
    lastNeighbor[edge.high] = Math.max(lastNeighbor[edge.high] ?? -1, edge.low);
    edgesByStage[edge.high]?.push(edge);
  }
  for (let index = 0; index < nodes.length; index += 1) {
    lastNeighbor[index] = Math.max(lastNeighbor[index] ?? -1, index);
  }
  const random = seededRandom(seed);
  for (const stageEdges of edgesByStage) {
    for (let index = stageEdges.length - 1; index > 0; index -= 1) {
      const target = Math.floor(random() * (index + 1));
      [stageEdges[index], stageEdges[target]] = [
        stageEdges[target],
        stageEdges[index],
      ];
    }
  }
  const targetDegree = nodes.map((_, index) =>
    index === start || index === end ? 1 : 2,
  );
  let active = [];
  let states = new Map([
    ["", { degrees: [], components: [], chosen: [] }],
  ]);
  let statesVisited = 0;

  for (let current = 0; current < nodes.length; current += 1) {
    if (isCancelled()) {
      return {
        status: "cancelled",
        reason: "local frontier search was cancelled",
        frontierWidth: width,
        statesVisited,
      };
    }
    active = [...active, current];
    const introduced = new Map();
    for (const state of states.values()) {
      const components = canonicalLabels([
        ...state.components,
        state.components.length,
      ]);
      const degrees = [...state.degrees, 0];
      introduced.set(stateKey(degrees, components), {
        degrees,
        components,
        chosen: state.chosen,
      });
    }
    states = introduced;

    for (const edge of edgesByStage[current] ?? []) {
      const firstPosition = active.indexOf(edge.low);
      const secondPosition = active.indexOf(edge.high);
      if (firstPosition < 0 || secondPosition < 0) {
        return {
          status: "unresolved",
          reason: "edge endpoint disappeared from the frontier",
          frontierWidth: width,
          statesVisited,
        };
      }
      const next = new Map();
      for (const state of states.values()) {
        statesVisited += 1;
        const excludeKey = stateKey(state.degrees, state.components);
        if (!next.has(excludeKey)) next.set(excludeKey, state);

        const firstDegree = state.degrees[firstPosition] ?? 0;
        const secondDegree = state.degrees[secondPosition] ?? 0;
        const firstComponent = state.components[firstPosition];
        const secondComponent = state.components[secondPosition];
        if (
          firstDegree >= (targetDegree[edge.low] ?? 0) ||
          secondDegree >= (targetDegree[edge.high] ?? 0) ||
          firstComponent === secondComponent
        ) {
          continue;
        }
        const degrees = [...state.degrees];
        degrees[firstPosition] = firstDegree + 1;
        degrees[secondPosition] = secondDegree + 1;
        const components = state.components.map((component) =>
          component === secondComponent ? firstComponent : component,
        );
        const canonical = canonicalLabels(components);
        const includeKey = stateKey(degrees, canonical);
        if (!next.has(includeKey)) {
          next.set(includeKey, {
            degrees,
            components: canonical,
            chosen: [...state.chosen, edge],
          });
        }
      }
      states = next;
      if (states.size > maximumStates) {
        return {
          status: "unresolved",
          reason: "local frontier state limit reached",
          frontierWidth: width,
          statesVisited,
        };
      }
      if (states.size === 0) {
        return {
          status: "proven-infeasible",
          reason: "complete frontier search found no degree-compatible state",
          frontierWidth: width,
          statesVisited,
        };
      }
    }

    const forgotten = active.filter(
      (index) => lastNeighbor[index] === current,
    );
    const retained = active.filter(
      (index) => lastNeighbor[index] !== current,
    );
    const forgottenPositions = forgotten.map((index) => active.indexOf(index));
    const retainedPositions = retained.map((index) => active.indexOf(index));
    const next = new Map();
    for (const state of states.values()) {
      if (
        forgottenPositions.some(
          (position) =>
            state.degrees[position] !== targetDegree[active[position] ?? -1],
        )
      ) {
        continue;
      }
      const retainedComponents = retainedPositions.map(
        (position) => state.components[position],
      );
      if (
        current < nodes.length - 1 &&
        state.components.some(
          (component) => !retainedComponents.includes(component),
        )
      ) {
        continue;
      }
      if (
        current === nodes.length - 1 &&
        new Set(state.components).size !== 1
      ) {
        continue;
      }
      const degrees = retainedPositions.map(
        (position) => state.degrees[position] ?? 0,
      );
      const components = canonicalLabels(retainedComponents);
      const key = stateKey(degrees, components);
      if (!next.has(key)) {
        next.set(key, {
          degrees,
          components,
          chosen: state.chosen,
        });
      }
    }
    active = retained;
    states = next;
    if (states.size > maximumStates) {
      return {
        status: "unresolved",
        reason: "local frontier state limit reached",
        frontierWidth: width,
        statesVisited,
      };
    }
    if (states.size === 0) {
      return {
        status: "proven-infeasible",
        reason: "complete frontier search found no spanning path",
        frontierWidth: width,
        statesVisited,
      };
    }
  }

  const solution = states.values().next().value;
  if (!solution || solution.chosen.length !== nodes.length - 1) {
    return {
      status: "proven-infeasible",
      reason: "complete frontier search found no spanning path",
      frontierWidth: width,
      statesVisited,
    };
  }
  const adjacency = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of solution.chosen) {
    adjacency.get(edge.first)?.push(edge.second);
    adjacency.get(edge.second)?.push(edge.first);
  }
  const path = [startId];
  let previous = null;
  while (path.length < nodes.length) {
    const currentId = path[path.length - 1];
    const nextId = (adjacency.get(currentId) ?? []).find(
      (candidate) => candidate !== previous,
    );
    if (!nextId) break;
    previous = currentId;
    path.push(nextId);
  }
  if (
    path.length !== nodes.length ||
    path[path.length - 1] !== endId ||
    new Set(path).size !== nodes.length
  ) {
    return {
      status: "unresolved",
      reason: "frontier witness failed its independent path reconstruction",
      frontierWidth: width,
      statesVisited,
    };
  }
  return {
    status: "solved",
    path,
    frontierWidth: width,
    statesVisited,
  };
}

function graphFromGrid(rows, columns, gridNodeIds = null) {
  const nodeCoordinates = new Map();
  const edges = new Map();
  const grid = gridNodeIds ??
    Array.from({ length: rows }, (_, row) =>
      Array.from({ length: columns }, (_, column) => `node-${row}-${column}`),
    );
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const id = grid[row]?.[column];
      if (!id) continue;
      const coordinate = nodeCoordinates.get(id) ?? { rowTotal: 0, columnTotal: 0, count: 0 };
      coordinate.rowTotal += row;
      coordinate.columnTotal += column;
      coordinate.count += 1;
      nodeCoordinates.set(id, coordinate);
      for (const [nextRow, nextColumn] of [
        [row + 1, column],
        [row, column + 1],
      ]) {
        const neighbor = grid[nextRow]?.[nextColumn];
        if (neighbor && neighbor !== id) {
          edges.set(canonicalEdge(id, neighbor), [id, neighbor]);
        }
      }
    }
  }
  const nodes = [...nodeCoordinates.entries()]
    .map(([id, coordinate]) => ({
      id,
      row: coordinate.rowTotal / coordinate.count,
      column: coordinate.columnTotal / coordinate.count,
    }))
    .sort(
      (left, right) =>
        left.row - right.row ||
        left.column - right.column ||
        left.id.localeCompare(right.id),
    );
  return {
    nodes,
    edges: [...edges.values()],
    adjacency: new Map(nodes.map((node) => [node.id, new Set()])),
  };
}

function chamberMacroWitness() {
  const grid = Array.from({ length: 6 }, (_, row) =>
    Array.from({ length: 6 }, (_, column) =>
      row >= 2 && row <= 3 && column >= 2 && column <= 3
        ? "chamber-1"
        : `node-${row}-${column}`,
    ),
  );
  const graph = withAdjacency(graphFromGrid(6, 6, grid));
  const startId = "node-0-0";
  const endId = "node-0-1";
  const patchPath = [
    "node-1-1",
    "node-1-2",
    "chamber-1",
    "node-1-3",
    "node-1-4",
    "node-2-4",
    "node-3-4",
    "node-4-4",
    "node-4-3",
    "node-4-2",
    "node-4-1",
    "node-3-1",
    "node-2-1",
  ];
  const patchIds = new Set(patchPath);
  const hostGraph = withAdjacency({
    nodes: graph.nodes.filter((node) => !patchIds.has(node.id)),
    edges: graph.edges.filter(
      ([first, second]) =>
        !patchIds.has(first) && !patchIds.has(second),
    ),
  });
  const hostPath = [
    "node-0-0",
    ...Array.from({ length: 5 }, (_, index) => `node-${index + 1}-0`),
    ...Array.from({ length: 5 }, (_, index) => `node-5-${index + 1}`),
    ...Array.from({ length: 5 }, (_, index) => `node-${4 - index}-5`),
    ...Array.from({ length: 4 }, (_, index) => `node-0-${4 - index}`),
  ];
  const cycleEdgesArePresent = patchPath.every((node, index) =>
    graph.adjacency
      .get(node)
      ?.has(patchPath[(index + 1) % patchPath.length]),
  );
  const hostPathValid = validPath(hostPath, hostGraph, startId, endId);
  const composed = cycleEdgesArePresent && hostPathValid
    ? cycleSplice(hostPath, patchPath, graph, "f135-chamber-macro-witness")
    : null;
  const boundaryEdges = graph.edges.filter(
    ([first, second]) => patchIds.has(first) !== patchIds.has(second),
  ).length;
  return {
    status:
      composed &&
      validPath(composed.path, graph, startId, endId) &&
      composed.path.length === graph.nodes.length
        ? "solved"
        : "unresolved",
    hostNodeCount: hostGraph.nodes.length,
    patchNodeCount: patchIds.size,
    totalContractedNodes: graph.nodes.length,
    chamberNodeCount: graph.nodes.filter((node) =>
      node.id.startsWith("chamber-"),
    ).length,
    boundaryEdgeCount: boundaryEdges,
    fixedEndpoints: [startId, endId],
    endpointPreserved:
      composed?.path[0] === startId &&
      composed?.path.at(-1) === endId,
    uniqueCoverage:
      composed?.path.length === graph.nodes.length &&
      new Set(composed.path).size === graph.nodes.length,
    allPathEdgesAvailable:
      composed !== null && validPath(composed.path, graph, startId, endId),
    interface: composed?.interface ?? null,
    geometryScope:
      "synthetic 6x6 contracted adjacency witness; no physical-clearance claim",
  };
}

function withAdjacency(graph) {
  const adjacency = new Map(graph.nodes.map((node) => [node.id, new Set()]));
  for (const [first, second] of graph.edges) {
    adjacency.get(first)?.add(second);
    adjacency.get(second)?.add(first);
  }
  return { ...graph, adjacency };
}

function topologyPath(topology, startId, endId) {
  const graph = withAdjacency({
    nodes: topology.nodes.map((node) => ({
      id: node.id,
      row: node.row,
      column: node.column,
    })),
    edges: topology.edges.map((edge) => [edge.from, edge.to]),
  });
  if (
    topology.edges.length !== topology.nodes.length - 1 ||
    [...graph.adjacency.values()].some((neighbors) => neighbors.size > 2)
  ) {
    return null;
  }
  const path = [startId];
  let previous = null;
  while (path.length < topology.nodes.length) {
    const current = path[path.length - 1];
    const next = [...(graph.adjacency.get(current) ?? [])].find(
      (neighbor) => neighbor !== previous,
    );
    if (!next) return null;
    previous = current;
    path.push(next);
  }
  return path[path.length - 1] === endId && new Set(path).size === path.length
    ? path
    : null;
}

function validPath(path, graph, startId, endId) {
  if (
    path.length !== graph.nodes.length ||
    path[0] !== startId ||
    path[path.length - 1] !== endId ||
    new Set(path).size !== graph.nodes.length
  ) {
    return false;
  }
  const adjacency = graph.adjacency ?? withAdjacency(graph).adjacency;
  return path.slice(1).every((node, index) =>
    adjacency.get(path[index])?.has(node),
  );
}

function cycleSplice(path, cycle, graph, seed) {
  if (
    new Set(path).size !== path.length ||
    new Set(cycle).size !== cycle.length ||
    cycle.some((node) => path.includes(node))
  ) {
    return null;
  }
  const adjacency = graph.adjacency ?? withAdjacency(graph).adjacency;
  const random = seededRandom(seed);
  const hostEdges = path.slice(1).map((_, index) => index);
  const cycleEdges = cycle.map((_, index) => index);
  const shuffle = (items) => {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const target = Math.floor(random() * (index + 1));
      [items[index], items[target]] = [items[target], items[index]];
    }
    return items;
  };
  for (const hostIndex of shuffle(hostEdges)) {
    const first = path[hostIndex];
    const second = path[hostIndex + 1];
    if (!first || !second) continue;
    for (const cycleIndex of shuffle([...cycleEdges])) {
      const cycleFirst = cycle[cycleIndex];
      const cycleSecond = cycle[(cycleIndex + 1) % cycle.length];
      if (!cycleFirst || !cycleSecond) continue;
      if (
        adjacency.get(first)?.has(cycleFirst) &&
        adjacency.get(second)?.has(cycleSecond)
      ) {
        const arc = [cycleFirst];
        for (let offset = 1; offset < cycle.length; offset += 1) {
          arc.push(cycle[(cycleIndex - offset + cycle.length) % cycle.length]);
        }
        return {
          path: [
            ...path.slice(0, hostIndex + 1),
            ...arc,
            ...path.slice(hostIndex + 1),
          ],
          interface: {
            hostEdge: [first, second],
            cycleEdge: [cycleFirst, cycleSecond],
            crossEdges: [
              [first, cycleFirst],
              [second, cycleSecond],
            ],
          },
        };
      }
      if (
        adjacency.get(first)?.has(cycleSecond) &&
        adjacency.get(second)?.has(cycleFirst)
      ) {
        const arc = [cycleSecond];
        for (let offset = 2; offset <= cycle.length; offset += 1) {
          arc.push(cycle[(cycleIndex + offset) % cycle.length]);
        }
        return {
          path: [
            ...path.slice(0, hostIndex + 1),
            ...arc,
            ...path.slice(hostIndex + 1),
          ],
          interface: {
            hostEdge: [first, second],
            cycleEdge: [cycleFirst, cycleSecond],
            crossEdges: [
              [first, cycleSecond],
              [second, cycleFirst],
            ],
          },
        };
      }
    }
  }
  return null;
}

function rectangularPatches(allocation) {
  const dimensions = [
    [2, 2],
    [2, 3],
    [3, 2],
    [3, 3],
    [2, 4],
    [4, 2],
  ];
  const patches = new Map();
  for (const [height, width] of dimensions) {
    for (let row = 0; row + height <= allocation.rows; row += 1) {
      for (let column = 0; column + width <= allocation.columns; column += 1) {
        const ids = new Set();
        for (let dy = 0; dy < height; dy += 1) {
          for (let dx = 0; dx < width; dx += 1) {
            const id = allocation.gridNodeIds[row + dy]?.[column + dx];
            if (id) ids.add(id);
          }
        }
        if (ids.size < 4 || ids.size > 12) continue;
        const sortedIds = [...ids].sort();
        const key = sortedIds.join("|");
        if (!patches.has(key)) {
          patches.set(key, {
            ids: sortedIds,
            rectangle: { row, column, height, width },
          });
        }
      }
    }
  }
  return [...patches.values()];
}

function localPathReplacement(graph, allocation, baselinePath, seed) {
  const positionById = new Map(
    baselinePath.map((node, index) => [node, index]),
  );
  const random = seededRandom(`${seed}:patch-order`);
  const patches = shuffled(rectangularPatches(allocation), random);
  let attempts = 0;
  let statesVisited = 0;
  for (const patch of patches.slice(0, MAX_PATCHES_PER_CANDIDATE)) {
    const positions = patch.ids
      .map((id) => positionById.get(id))
      .filter((index) => index !== undefined)
      .sort((left, right) => left - right);
    if (
      positions.length !== patch.ids.length ||
      positions[positions.length - 1] - positions[0] + 1 !== patch.ids.length
    ) {
      continue;
    }
    const firstIndex = positions[0];
    const lastIndex = positions[positions.length - 1];
    const segment = baselinePath.slice(firstIndex, lastIndex + 1);
    if (
      new Set(segment).size !== patch.ids.length ||
      segment.some((id) => !patch.ids.includes(id))
    ) {
      continue;
    }
    const localGraph = withAdjacency({
      nodes: graph.nodes.filter((node) => patch.ids.includes(node.id)),
      edges: graph.edges.filter(
        ([first, second]) =>
          patch.ids.includes(first) && patch.ids.includes(second),
      ),
    });
    const segmentEdges = segment
      .slice(1)
      .map((node, index) => canonicalEdge(segment[index], node));
    for (const excludedEdge of segmentEdges) {
      attempts += 1;
      const result = frontierHamiltonPath(
        localGraph,
        segment[0],
        segment[segment.length - 1],
        {
          seed: `${seed}:${patch.ids.join(",")}:${excludedEdge}`,
          excludedEdge,
        },
      );
      statesVisited += result.statesVisited;
      if (result.status !== "solved" || signature(result.path) === signature(segment))
        continue;
      const candidate = [
        ...baselinePath.slice(0, firstIndex),
        ...result.path,
        ...baselinePath.slice(lastIndex + 1),
      ];
      if (validPath(candidate, graph, baselinePath[0], baselinePath.at(-1))) {
        return {
          path: candidate,
          attempts,
          statesVisited,
          patch: {
            vertexCount: patch.ids.length,
            chamberNodes: patch.ids.filter((id) => id.startsWith("chamber-")),
            rectangle: patch.rectangle,
            boundaryEdges: graph.edges.filter(
              ([first, second]) =>
                patch.ids.includes(first) !== patch.ids.includes(second),
            ).length,
            entryNode: candidate[firstIndex],
            exitNode: candidate[firstIndex + result.path.length - 1],
          },
        };
      }
    }
  }
  return {
    path: baselinePath,
    attempts,
    statesVisited,
    patch: null,
  };
}

function chamberPlacementAssignments(configuration, topology, seed, maximum = 64) {
  const enabled = configuration.chambers.filter((chamber) => chamber.enabled);
  if (enabled.length === 0) return [[]];
  const rows =
    topology.nodes.reduce((maximumRow, node) => Math.max(maximumRow, node.row), -1) +
    1;
  const columns =
    topology.nodes.reduce(
      (maximumColumn, node) => Math.max(maximumColumn, node.column),
      -1,
    ) + 1;
  const increment = configuration.config.constructionIncrementMeters;
  const minimumWidth =
    increment === null
      ? configuration.config.minimumPassageWidthMeters
      : Math.ceil(
          (configuration.config.minimumPassageWidthMeters - 1e-7) / increment,
        ) * increment;
  const maximumGridWidth = Math.min(
    (configuration.config.widthMeters - configuration.config.wallThicknessMeters) /
      columns -
      configuration.config.wallThicknessMeters,
    (configuration.config.depthMeters - configuration.config.wallThicknessMeters) /
      rows -
      configuration.config.wallThicknessMeters,
    configuration.config.uniformCorridorWidthMeters === null
      ? effectiveMaximumOrdinaryCorridorWidthMeters(configuration.config)
      : Number.POSITIVE_INFINITY,
    ...enabled.map((chamber) => Math.sqrt(chamber.areaMetersSquared)),
  );
  const corridorWidth =
    configuration.config.uniformCorridorWidthMeters ??
    (increment === null
      ? maximumGridWidth
      : Math.floor((maximumGridWidth + 1e-7) / increment) * increment);
  const cellPitch =
    Math.max(minimumWidth, corridorWidth) +
    configuration.config.wallThicknessMeters;
  const random = seededRandom(`${seed}:chamber-placements`);
  const options = enabled.map((chamber) => {
    const footprintHalfSpan =
      (Math.sqrt(2 * chamber.areaMetersSquared) +
        configuration.config.wallThicknessMeters) /
      2;
    const perimeterMargin = Math.max(
      1,
      Math.floor(0.5 + footprintHalfSpan / cellPitch) + 1,
    );
    return shuffled(
      topology.nodes
        .filter(
          (node) =>
            node.row >= perimeterMargin &&
            node.row < rows - perimeterMargin &&
            node.column >= perimeterMargin &&
            node.column < columns - perimeterMargin,
        )
        .map((node) => ({ nodeId: node.id, config: { ...chamber } })),
      random,
    );
  });
  const assignments = [];
  const used = new Set();
  const visit = (index, current) => {
    if (assignments.length >= maximum) return;
    if (index === enabled.length) {
      assignments.push([...current]);
      return;
    }
    for (const candidate of options[index] ?? []) {
      if (used.has(candidate.nodeId)) continue;
      used.add(candidate.nodeId);
      current.push(candidate);
      visit(index + 1, current);
      current.pop();
      used.delete(candidate.nodeId);
      if (assignments.length >= maximum) return;
    }
  };
  visit(0, []);
  return assignments;
}

function rowPartitions(allocation, maximumBandHeight = 4, maximumPartitions = 32) {
  const chamberSpans = allocation.chambers.map((chamber) => {
    const reservedRows = chamber.reservedCells.map((cell) => cell.row);
    return [
      Math.min(...reservedRows),
      Math.max(...reservedRows),
    ];
  });
  const partitions = [];
  const visit = (start, bounds) => {
    if (partitions.length >= maximumPartitions) return;
    if (start === allocation.rows) {
      partitions.push([...bounds]);
      return;
    }
    for (
      let end = Math.min(allocation.rows, start + maximumBandHeight);
      end > start;
      end -= 1
    ) {
      if (
        chamberSpans.some(
          ([first, last]) => first < end && last >= end,
        )
      ) {
        continue;
      }
      bounds.push(end);
      visit(end, bounds);
      bounds.pop();
      if (partitions.length >= maximumPartitions) return;
    }
  };
  visit(0, [0]);
  return partitions;
}

function bandGraph(graph, allocation, firstRow, endRow) {
  const positionsById = new Map();
  for (let row = firstRow; row < endRow; row += 1) {
    for (let column = 0; column < allocation.columns; column += 1) {
      const id = allocation.gridNodeIds[row]?.[column];
      if (!id) continue;
      const positions = positionsById.get(id) ?? [];
      positions.push({ row, column });
      positionsById.set(id, positions);
    }
  }
  for (const [id, positions] of positionsById) {
    const allPositions = [];
    for (let row = 0; row < allocation.rows; row += 1) {
      for (let column = 0; column < allocation.columns; column += 1) {
        if (allocation.gridNodeIds[row]?.[column] === id) {
          allPositions.push({ row, column });
        }
      }
    }
    if (allPositions.length !== positions.length) return null;
  }
  const ids = new Set(positionsById.keys());
  return withAdjacency({
    nodes: graph.nodes
      .filter((node) => ids.has(node.id))
      .map((node) => {
        const positions = positionsById.get(node.id) ?? [];
        return {
          id: node.id,
          row: Math.min(...positions.map((position) => position.column)),
          column: Math.min(...positions.map((position) => position.row)),
        };
      }),
    edges: graph.edges.filter(
      ([first, second]) => ids.has(first) && ids.has(second),
    ),
  });
}

function boundaryInterfaces(allocation, boundaryRow) {
  const edges = new Map();
  for (let column = 0; column < allocation.columns; column += 1) {
    const upper = allocation.gridNodeIds[boundaryRow - 1]?.[column];
    const lower = allocation.gridNodeIds[boundaryRow]?.[column];
    if (!upper || !lower || upper === lower) continue;
    const key = canonicalEdge(upper, lower);
    edges.set(key, { upper, lower, column });
  }
  return [...edges.values()];
}

function distributedBandPath(
  graph,
  allocation,
  startId,
  endId,
  seed,
  { maximumAttempts = 4, maximumSolverCalls = 64 } = {},
) {
  const random = seededRandom(`${seed}:band-interfaces`);
  let solverCalls = 0;
  let statesVisited = 0;
  let exactLocalInfeasible = 0;
  let unresolvedLocal = 0;
  let attemptedCompositions = 0;
  const partitions = shuffled(rowPartitions(allocation), random);
  for (const bounds of partitions) {
    const bands = [];
    let partitionValid = true;
    for (let index = 0; index + 1 < bounds.length; index += 1) {
      const firstRow = bounds[index];
      const endRow = bounds[index + 1];
      const local = bandGraph(graph, allocation, firstRow, endRow);
      if (!local || local.nodes.length === 0) {
        partitionValid = false;
        break;
      }
      bands.push({ firstRow, endRow, graph: local });
    }
    if (!partitionValid || bands.length === 0) continue;
    const interfaces = bounds
      .slice(1, -1)
      .map((boundary) =>
        shuffled(boundaryInterfaces(allocation, boundary), random),
      );
    if (interfaces.some((options) => options.length === 0)) continue;
    const interfaceOrders = interfaces.map((options) => {
      const ordered = [];
      const seen = new Set();
      for (const option of options) {
        const key = `${option.upper}|${option.lower}`;
        if (seen.has(key)) continue;
        seen.add(key);
        ordered.push(option);
      }
      return ordered;
    });
    const combinations = [];
    const choose = (index, current) => {
      if (combinations.length >= maximumAttempts) return;
      if (index === interfaceOrders.length) {
        combinations.push([...current]);
        return;
      }
      for (const option of interfaceOrders[index] ?? []) {
        current.push(option);
        choose(index + 1, current);
        current.pop();
        if (combinations.length >= maximumAttempts) return;
      }
    };
    choose(0, []);
    for (const selectedInterfaces of combinations) {
      attemptedCompositions += 1;
      const paths = [];
      let solved = true;
      for (let index = 0; index < bands.length; index += 1) {
        if (solverCalls >= maximumSolverCalls) {
          return {
            status: "unresolved",
            reason: "local solver-call budget reached",
            solverCalls,
            statesVisited,
            exactLocalInfeasible,
            unresolvedLocal,
            attemptedCompositions,
          };
        }
        const localStart =
          index === 0 ? endId : selectedInterfaces[index - 1]?.lower;
        const localEnd =
          index === bands.length - 1
            ? startId
            : selectedInterfaces[index]?.upper;
        const local = bands[index]?.graph;
        if (!local || !localStart || !localEnd || localStart === localEnd) {
          solved = false;
          exactLocalInfeasible += 1;
          break;
        }
        solverCalls += 1;
        const result = frontierHamiltonPath(
          local,
          localStart,
          localEnd,
          {
            seed: `${seed}:band-${index}:composition-${attemptedCompositions}`,
          },
        );
        statesVisited += result.statesVisited;
        if (result.status !== "solved") {
          solved = false;
          if (result.status === "proven-infeasible") exactLocalInfeasible += 1;
          else unresolvedLocal += 1;
          break;
        }
        paths.push(result.path);
      }
      if (!solved) continue;
      const northToSouth = [];
      for (let index = 0; index < paths.length; index += 1) {
        if (index > 0) {
          const previous = selectedInterfaces[index - 1];
          if (
            northToSouth.at(-1) !== previous?.upper ||
            paths[index]?.[0] !== previous?.lower
          ) {
            solved = false;
            break;
          }
        }
        northToSouth.push(...(paths[index] ?? []));
      }
      const path = northToSouth.reverse();
      if (!solved || !validPath(path, graph, startId, endId)) continue;
      return {
        status: "solved",
        path,
        solverCalls,
        statesVisited,
        exactLocalInfeasible,
        unresolvedLocal,
        attemptedCompositions,
        rowBands: bounds.slice(1).map((end, index) => ({
          firstRow: bounds[index],
          endRow: end,
          localNodes: bands[index]?.graph.nodes.length ?? 0,
          localFrontierWidth: frontierWidth(bands[index]?.graph ?? { nodes: [], edges: [] }),
        })),
        interfaceColumns: selectedInterfaces.map((item) => item.column),
      };
    }
  }
  return {
    status: "unresolved",
    reason: "no bounded band/interface composition produced a spanning path",
    solverCalls,
    statesVisited,
    exactLocalInfeasible,
    unresolvedLocal,
    attemptedCompositions,
  };
}

function pathMetrics(path, graph) {
  const positions = new Map(graph.nodes.map((node) => [node.id, node]));
  const directions = [];
  for (let index = 1; index < path.length; index += 1) {
    const first = positions.get(path[index - 1]);
    const second = positions.get(path[index]);
    if (!first || !second) continue;
    directions.push(
      `${Math.sign(second.row - first.row)},${Math.sign(second.column - first.column)}`,
    );
  }
  const straightRuns = [];
  let run = 0;
  let previous = null;
  let turns = 0;
  for (const direction of directions) {
    if (direction === previous) {
      run += 1;
    } else {
      if (run > 0) straightRuns.push(run);
      if (previous !== null) turns += 1;
      previous = direction;
      run = 1;
    }
  }
  if (run > 0) straightRuns.push(run);
  const motifsByBin = new Map();
  for (let index = 0; index + 8 <= directions.length; index += 1) {
    const node = positions.get(path[index]);
    if (!node) continue;
    const bin = `${Math.floor(node.row / 5)},${Math.floor(node.column / 5)}`;
    const motifs = motifsByBin.get(bin) ?? new Set();
    motifs.add(directions.slice(index, index + 8).join(";"));
    motifsByBin.set(bin, motifs);
  }
  const motifWindowsByBin = new Map();
  for (let index = 0; index + 8 <= directions.length; index += 1) {
    const node = positions.get(path[index]);
    if (!node) continue;
    const bin = `${Math.floor(node.row / 5)},${Math.floor(node.column / 5)}`;
    motifWindowsByBin.set(bin, (motifWindowsByBin.get(bin) ?? 0) + 1);
  }
  const localizedMotifRepetition = [...motifsByBin.entries()].reduce(
    (total, [bin, motifs]) =>
      total + (motifWindowsByBin.get(bin) ?? 0) - motifs.size,
    0,
  );
  return {
    turns,
    straightRuns,
    meanStraightRun:
      straightRuns.length === 0
        ? null
        : straightRuns.reduce((sum, length) => sum + length, 0) /
          straightRuns.length,
    maximumStraightRun: Math.max(0, ...straightRuns),
    localizedMotifRepetition,
  };
}

function jaccardDistance(first, second) {
  const left = edgeSet(first);
  const right = edgeSet(second);
  let intersection = 0;
  for (const edge of left) if (right.has(edge)) intersection += 1;
  return 1 - intersection / (left.size + right.size - intersection);
}

function verifyCompositionProperty() {
  const propertyResult = fc.check(
    fc.property(fc.boolean(), fc.integer({ min: 0, max: 3 }), (reverse, rotate) => {
      const host = reverse ? ["c", "b", "a"] : ["a", "b", "c"];
      const start = host[0];
      const end = host.at(-1);
      const cycleBase = ["u", "v", "w", "x"];
      const cycle = Array.from(
        { length: cycleBase.length },
        (_, index) => cycleBase[(index + rotate) % cycleBase.length],
      );
      if (reverse) cycle.reverse();
      const graph = withAdjacency({
        nodes: ["a", "b", "c", "u", "v", "w", "x"].map((id, index) => ({
          id,
          row: 0,
          column: index,
        })),
        edges: [
          ["a", "b"],
          ["b", "c"],
          ["u", "v"],
          ["v", "w"],
          ["w", "x"],
          ["x", "u"],
          ["b", "u"],
          ["c", "v"],
        ],
      });
      const composed = cycleSplice(host, cycle, graph, `${reverse}:${rotate}`);
      assert.ok(composed);
      assert.equal(composed.path[0], start);
      assert.equal(composed.path.at(-1), end);
      assert.equal(new Set(composed.path).size, 7);
      assert.equal(composed.path.length, 7);
      assert.ok(
        composed.path.slice(1).every((node, index) =>
          graph.adjacency.get(composed.path[index])?.has(node),
        ),
      );
      return true;
    }),
    { numRuns: 40, seed: 1_351_34 },
  );
  assert.equal(propertyResult.failed, false, propertyResult.error);
  return {
    runs: propertyResult.numRuns,
    seed: propertyResult.seed,
    counterexample: propertyResult.counterexample,
    proofScope:
      "finite generated rotations and orientations of a compatible host path plus one disjoint cycle",
  };
}

try {
  const load = (path) => vite.ssrLoadModule(resolve(root, path));
  const [
    { DEFAULT_CHAMBERS, DEFAULT_DIFFICULTY_WEIGHTS, DEFAULT_MAZE_CONFIG },
    { validateChambers, validateMazeConfig },
    { constructAllocatedGeometry },
    { enumeratePhysicalGridAllocations },
    { validatePhysicalCandidate },
    { assignChambersToTopology },
    { generateIntendedTopology },
    { deriveTopologyDimensions },
  ] = await Promise.all([
    load("src/core/config/defaults.ts"),
    load("src/core/config/validation.ts"),
    load("src/core/geometry/allocatedConstruction.ts"),
    load("src/core/geometry/physicalAllocation.ts"),
    load("src/core/navigation/physicalNavigation.ts"),
    load("src/core/generation/candidateWorker.ts"),
    load("src/core/topology/generator.ts"),
    load("src/core/topology/topologySizing.ts"),
  ]);

  function makeConfiguration(
    widthMeters,
    depthMeters,
    { chamberCount = 1, targetTopologyNodes = 100 } = {},
  ) {
    const chamberIds = new Set(
      DEFAULT_CHAMBERS.slice(0, chamberCount).map((chamber) => chamber.id),
    );
    return {
      config: {
        ...DEFAULT_MAZE_CONFIG,
        widthMeters,
        depthMeters,
        topology: "labyrinth",
        wallThicknessMeters: 1,
        minimumPassageWidthMeters: 1,
        uniformCorridorWidthMeters: 1,
        constructionIncrementMeters: 0.5,
        targetTopologyNodes,
        seed: "f135-macro-patch-research",
        entrancePlacement: { wall: "south", position: "middle" },
        exitPlacement: { wall: "north", position: "middle" },
      },
      chambers: DEFAULT_CHAMBERS.map((chamber) => ({
        ...chamber,
        enabled: chamberIds.has(chamber.id),
      })),
      difficultyWeights: { ...DEFAULT_DIFFICULTY_WEIGHTS },
      wallPlacementPreference: "automatic",
      progressionInput: { status: "absent" },
      editRevision: 0,
    };
  }

  const boundaryAreas = [
    1.710258489350407e301,
    1.7102584893504068e301,
    1.710258489350407e301,
  ];
  const boundaryWidth = 6.971336077656455e150;
  const boundaryDepth = 7.359816555818705e150;
  const boundaryConfiguration = makeConfiguration(
    boundaryWidth,
    boundaryDepth,
    { chamberCount: 3 },
  );
  boundaryConfiguration.chambers = boundaryAreas.map((area, index) => ({
    ...(DEFAULT_CHAMBERS[index] ?? DEFAULT_CHAMBERS[0]),
    enabled: true,
    areaMetersSquared: area,
  }));
  const exactChamberAreaSum = boundaryAreas
    .map(exactBinaryFraction)
    .reduce(addBinaryFractions);
  const exactDesignArea = multiplyBinaryFractions(
    exactBinaryFraction(boundaryWidth),
    exactBinaryFraction(boundaryDepth),
  );
  const boundarySizing = deriveTopologyDimensions(boundaryConfiguration);
  const f134AreaPrefilterAudit = {
    input: {
      widthMeters: boundaryWidth,
      depthMeters: boundaryDepth,
      chamberAreasMetersSquared: boundaryAreas,
      finiteValues:
        Number.isFinite(boundaryWidth) &&
        Number.isFinite(boundaryDepth) &&
        boundaryAreas.every(Number.isFinite),
      mazeConfigIssues: validateMazeConfig(boundaryConfiguration.config),
      chamberIssues: validateChambers(boundaryConfiguration.chambers),
    },
    floatingPoint: {
      computedChamberAreaSum: boundaryAreas.reduce(
        (sum, area) => sum + area,
        0,
      ),
      computedDesignArea: boundaryWidth * boundaryDepth,
      areaToleranceApplied: 0,
      lengthEpsilonAppliedToArea: false,
      exactBinaryAreasFit:
        compareBinaryFractions(exactChamberAreaSum, exactDesignArea) <= 0,
    },
    productionSizingOutcome: boundarySizing,
    finding:
      "The accepted finite inputs satisfy the exact necessary chamber-area bound, but rounded sum and product reverse the comparison before the safe-dimension guard; infeasible is therefore not justified by this prefilter. A later safe-dimension check would be resource-limit.",
  };

  function makeTopology(sizing, configuration, seed) {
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
      exitNodeId: sizing.allocation.endpointPlacement.resolved.exit.nodeId,
    });
  }

  function topologyWithPath(topology, path, allocation) {
    const existingEdges = new Map(
      topology.edges.map((edge) => [
        canonicalEdge(edge.from, edge.to),
        edge,
      ]),
    );
    return {
      ...topology,
      edges: path.slice(1).map((node, index) => {
        const from = path[index];
        const existing = existingEdges.get(canonicalEdge(from, node));
        return {
          id: `macro-patch-${index}`,
          from,
          to: node,
          kind: existing?.kind ?? "unicursal",
          interface:
            allocatedInterface(allocation, from, node) ??
            existing?.interface,
        };
      }),
    };
  }

  function allocatedInterface(allocation, fromId, toId) {
    for (let row = 0; row < allocation.gridNodeIds.length; row += 1) {
      for (let column = 0; column < (allocation.gridNodeIds[row]?.length ?? 0); column += 1) {
        if (allocation.gridNodeIds[row]?.[column] !== fromId) continue;
        for (const [nextRow, nextColumn] of [
          [row + 1, column],
          [row, column + 1],
          [row - 1, column],
          [row, column - 1],
        ]) {
          if (allocation.gridNodeIds[nextRow]?.[nextColumn] === toId) {
            return {
              first: { row, column },
              second: { row: nextRow, column: nextColumn },
            };
          }
        }
      }
    }
    return undefined;
  }

  function graphAtAllocation(sizing) {
    const graph = withAdjacency(
      graphFromGrid(
        sizing.rows,
        sizing.columns,
        sizing.allocation.gridNodeIds,
      ),
    );
    return graph;
  }

  function physicalValidation(topology, configuration, allocation) {
    const construction = constructAllocatedGeometry(
      topology,
      configuration.config,
      allocation,
      [],
    );
    if (!construction.geometry) {
      return { status: "invalid", reason: "physical construction failed" };
    }
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      configuration.config.minimumPassageWidthMeters,
    );
    return {
      status: validation.status,
      reason:
        validation.status === "valid"
          ? null
          : validation.navigation.issues.map((issue) => issue.message).join("; "),
    };
  }

  function boundedFrontierOutcome(graph, startId, endId) {
    const width = frontierWidth(graph);
    if (width > MAX_FRONTIER_WIDTH) {
      return {
        status: "unresolved",
        reason: `frontier width ${width} exceeds supported width ${MAX_FRONTIER_WIDTH}`,
        frontierWidth: width,
        statesVisited: 0,
      };
    }
    const result = frontierHamiltonPath(graph, startId, endId);
    return {
      status: result.status,
      reason: result.reason ?? null,
      frontierWidth: result.frontierWidth,
      statesVisited: result.statesVisited,
      validPath:
        result.status === "solved" &&
        validPath(result.path, graph, startId, endId),
    };
  }

  function analyzeOneCase(configuration, seeds) {
    const sizingStartedAt = performance.now();
    const sizing = deriveTopologyDimensions(configuration);
    const sizingMs = performance.now() - sizingStartedAt;
    if (sizing.status !== "selected") {
      return {
        allocation: sizing,
        sizingMs,
        outcomes: [],
      };
    }
    const graph = graphAtAllocation(sizing);
    const endpoints = sizing.allocation.endpointPlacement.resolved;
    const startId = endpoints.entrance.nodeId;
    const endId = endpoints.exit.nodeId;
    const outcomes = [];
    const publishedPaths = [];
    for (const seed of seeds) {
      const topologyStartedAt = performance.now();
      const baselineTopology = makeTopology(sizing, configuration, seed);
      const topologyMs = performance.now() - topologyStartedAt;
      if (baselineTopology.generationIssue) {
        outcomes.push({
          seed,
          status: baselineTopology.generationStatus ?? "unresolved",
          reason: baselineTopology.generationIssue,
          topologyMs,
          prototypeMs: 0,
        });
        continue;
      }
      const baselinePath = topologyPath(baselineTopology, startId, endId);
      if (
        !baselinePath ||
        !validPath(baselinePath, graph, startId, endId)
      ) {
        outcomes.push({
          seed,
          status: "unresolved",
          reason: "production result did not match the independently contracted graph",
          topologyMs,
          prototypeMs: 0,
        });
        continue;
      }
      const prototypeStartedAt = performance.now();
      const prototype = localPathReplacement(
        graph,
        sizing.allocation,
        baselinePath,
        seed,
      );
      const prototypeMs = performance.now() - prototypeStartedAt;
      const candidateTopology = topologyWithPath(
        baselineTopology,
        prototype.path,
        sizing.allocation,
      );
      const physical = physicalValidation(
        candidateTopology,
        configuration,
        sizing.allocation,
      );
      const repeated = localPathReplacement(
        graph,
        sizing.allocation,
        baselinePath,
        seed,
      );
      const deterministic = signature(repeated.path) === signature(prototype.path);
      const expectedChambers = configuration.chambers
        .filter((chamber) => chamber.enabled)
        .map((chamber) => chamber.areaMetersSquared)
        .sort((left, right) => left - right);
      const actualChambers = sizing.allocation.chambers
        .map((chamber) => chamber.areaMetersSquared)
        .sort((left, right) => left - right);
      const chamberContractPreserved =
        JSON.stringify(actualChambers) === JSON.stringify(expectedChambers) &&
        candidateTopology.nodes.filter((node) => node.kind === "chamber")
          .length === expectedChambers.length;
      const pathContractPreserved =
        validPath(prototype.path, graph, startId, endId) &&
        prototype.path[0] === startId &&
        prototype.path.at(-1) === endId;
      const changedFromBaseline =
        signature(prototype.path) !== signature(baselinePath);
      const eligibleForPublication =
        physical.status === "valid" &&
        chamberContractPreserved &&
        pathContractPreserved &&
        deterministic &&
        changedFromBaseline;
      outcomes.push({
        seed,
        status: eligibleForPublication ? "published" : "unresolved",
        reason:
          physical.reason ??
          (!chamberContractPreserved
            ? "chamber identity, count, or area changed"
            : !pathContractPreserved
              ? "fixed endpoint or Hamilton-path invariant failed"
              : !deterministic
                ? "seeded prototype did not reproduce deterministically"
                : !changedFromBaseline
                  ? "bounded patch search found no alternative to the baseline path"
                  : null),
        nodeCount: prototype.path.length,
        edgeSetHash: createHash("sha256")
          .update(signature(prototype.path))
          .digest("hex")
          .slice(0, 16),
        changedFromBaseline,
        prototypeApplied: prototype.patch !== null && changedFromBaseline,
        deterministic,
        physicalStatus: physical.status,
        chamberCount: candidateTopology.nodes.filter(
          (node) => node.kind === "chamber",
        ).length,
        chamberAreas: sizing.allocation.chambers.map(
          (chamber) => chamber.areaMetersSquared,
        ),
        chamberContractPreserved,
        endpointPreserved: pathContractPreserved,
        metrics: pathMetrics(prototype.path, graph),
        prototypePatch: prototype.patch,
        patchesExamined: prototype.attempts,
        frontierStatesVisited: prototype.statesVisited,
        topologyMs,
        prototypeMs,
      });
      if (eligibleForPublication) {
        publishedPaths.push(prototype.path);
      }
    }
    const published = outcomes.filter((outcome) => outcome.status === "published");
    const distances = [];
    for (let first = 0; first < publishedPaths.length; first += 1) {
      for (let second = first + 1; second < publishedPaths.length; second += 1) {
        distances.push(jaccardDistance(publishedPaths[first], publishedPaths[second]));
      }
    }
    return {
      allocation: {
        rows: sizing.rows,
        columns: sizing.columns,
        activeNodes: sizing.nodeCount,
        actualMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        requestedMeters: [
          configuration.config.widthMeters,
          configuration.config.depthMeters,
        ],
        areaUtilization:
          (sizing.allocation.widthMeters / configuration.config.widthMeters) *
          (sizing.allocation.depthMeters / configuration.config.depthMeters),
        allocationStatus: sizing.allocationOptimality,
        resolvedEndpoints: { startId, endId },
        chambers: sizing.allocation.chambers.map((chamber) => ({
          id: chamber.id,
          areaMetersSquared: chamber.areaMetersSquared,
          gridCells: chamber.gridCells,
        })),
        contractedAdjacencyEdges: graph.edges.length,
        contractedGraphFrontierWidth: frontierWidth(graph),
        metricCoordinateNote:
          "straight runs and localized motifs use contracted-node centroid directions; chamber-adjacent steps are not physical corridor lengths",
      },
      sizingMs,
      successRate:
        outcomes.length === 0 ? null : published.length / outcomes.length,
      baselinePhysicalPassCount: outcomes.filter(
        (outcome) => outcome.physicalStatus === "valid",
      ).length,
      deterministicRate:
        outcomes.length === 0
          ? null
          : outcomes.filter((outcome) => outcome.deterministic).length /
            outcomes.length,
      uniqueCanonicalEdgeSets: new Set(
        publishedPaths.map((path) => signature(path)),
      ).size,
      meanPairwiseJaccardDistance:
        distances.length === 0
          ? null
          : distances.reduce((sum, distance) => sum + distance, 0) /
            distances.length,
      outcomes,
      note:
        "prototype outputs are development-only; no replacement constructor is integrated",
    };
  }

  function directAllocation(configuration, rows, columns) {
    const openTopology = {
      mode: "labyrinth",
      seed: "macro-patch-allocation",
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
    const assignments = assignChambersToTopology(configuration, openTopology);
    if (!assignments) return { status: "unresolved", reason: "chamber assignment failed" };
    const allocations = enumeratePhysicalGridAllocations(
      openTopology,
      configuration.config,
      assignments,
      1,
    );
    const first = allocations.next();
    if (first.done) {
      return {
        status: "unresolved",
        reason: "physical allocation enumeration returned no allocation",
      };
    }
    return {
      status: "allocated",
      allocation: first.value,
      openTopology,
      enumeration: allocations.next().value,
    };
  }

  function runJointBandCase(
    label,
    configuration,
    rows,
    columns,
    seed,
    { maximumPlacementTrials = 8, maximumSolverCalls = 64 } = {},
  ) {
    const startedAt = performance.now();
    const openTopology = {
      mode: "labyrinth",
      seed,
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
    const assignments = chamberPlacementAssignments(
      configuration,
      openTopology,
      seed,
    );
    const baselineAssignments = assignChambersToTopology(
      configuration,
      openTopology,
    );
    const assignmentChoices = [];
    for (const assignment of [baselineAssignments, ...assignments]) {
      if (!assignment) continue;
      const key = assignment.map((item) => `${item.config.id}:${item.nodeId}`).join("|");
      if (!assignmentChoices.some((choice) => choice.key === key)) {
        assignmentChoices.push({ key, assignment });
      }
    }
    const failures = [];
    let placementsTried = 0;
    for (const choice of assignmentChoices.slice(0, maximumPlacementTrials)) {
      placementsTried += 1;
      const allocations = enumeratePhysicalGridAllocations(
        openTopology,
        configuration.config,
        choice.assignment,
        16,
      );
      const allocationResult = allocations.next();
      if (allocationResult.done) {
        failures.push({
          assignment: choice.key,
          reason: "production physical-allocation enumerator found no candidate",
          enumeration: allocationResult.value,
        });
        continue;
      }
      const allocation = allocationResult.value;
      const sizing = { rows, columns, allocation };
      const graph = graphAtAllocation(sizing);
      const endpoints = allocation.endpointPlacement.resolved;
      const startId = endpoints.entrance.nodeId;
      const endId = endpoints.exit.nodeId;
      const baseline = makeTopology(sizing, configuration, seed);
      const baselinePath =
        baseline.generationIssue === undefined
          ? topologyPath(baseline, startId, endId)
          : null;
      const constructor = distributedBandPath(
        graph,
        allocation,
        startId,
        endId,
        seed,
        { maximumAttempts: 4, maximumSolverCalls },
      );
      if (constructor.status !== "solved") {
        failures.push({
          assignment: choice.key,
          allocation: {
            activeNodes: allocation.activeNodeCount,
            actualMeters: [allocation.widthMeters, allocation.depthMeters],
            areaUtilization:
              (allocation.widthMeters / configuration.config.widthMeters) *
              (allocation.depthMeters / configuration.config.depthMeters),
          },
          reason: constructor.reason,
          constructor,
          baselineStatus: baseline.generationStatus ?? "generated",
        });
        continue;
      }
      const candidateTopology = topologyWithPath(
        baseline,
        constructor.path,
        allocation,
      );
      const physical = physicalValidation(
        candidateTopology,
        configuration,
        allocation,
      );
      const repeated = distributedBandPath(
        graph,
        allocation,
        startId,
        endId,
        seed,
        { maximumAttempts: 4, maximumSolverCalls },
      );
      const deterministic =
        repeated.status === "solved" &&
        signature(repeated.path) === signature(constructor.path);
      const expectedAreas = configuration.chambers
        .filter((chamber) => chamber.enabled)
        .map((chamber) => chamber.areaMetersSquared)
        .sort((left, right) => left - right);
      const actualAreas = allocation.chambers
        .map((chamber) => chamber.areaMetersSquared)
        .sort((left, right) => left - right);
      const chamberContractPreserved =
        JSON.stringify(actualAreas) === JSON.stringify(expectedAreas) &&
        candidateTopology.nodes.filter((node) => node.kind === "chamber")
          .length === expectedAreas.length;
      const pathContractPreserved = validPath(
        constructor.path,
        graph,
        startId,
        endId,
      );
      const published =
        physical.status === "valid" &&
        deterministic &&
        chamberContractPreserved &&
        pathContractPreserved;
      return {
        label,
        seed,
        status: published ? "published" : "unresolved",
        reason:
          physical.reason ??
          (!deterministic
            ? "seeded band composition did not reproduce the same edge set"
            : !chamberContractPreserved
              ? "physical allocation changed chamber count or exact areas"
              : !pathContractPreserved
                ? "band composition violated the fixed-endpoint Hamilton path contract"
                : null),
        assignment: choice.key,
        placementsTried,
        allocation: {
          rows,
          columns,
          activeNodes: allocation.activeNodeCount,
          actualMeters: [allocation.widthMeters, allocation.depthMeters],
          areaUtilization:
            (allocation.widthMeters / configuration.config.widthMeters) *
            (allocation.depthMeters / configuration.config.depthMeters),
          chambers: allocation.chambers.map((chamber) => ({
            id: chamber.id,
            areaMetersSquared: chamber.areaMetersSquared,
            reservedCells: chamber.reservedCells,
          })),
          resolvedEndpoints: { startId, endId },
          graphFrontierWidth: frontierWidth(graph),
        },
        baseline: {
          status: baseline.generationStatus ?? "generated",
          reason: baseline.generationIssue ?? null,
          validPath:
            baselinePath !== null &&
            validPath(baselinePath, graph, startId, endId),
          edgeSetHash: baselinePath ? signature(baselinePath) : null,
        },
        constructor: {
          ...constructor,
          edgeSetHash: signature(constructor.path),
          differsFromBaseline:
            baselinePath !== null &&
            signature(constructor.path) !== signature(baselinePath),
          pathMetrics: pathMetrics(constructor.path, graph),
        },
        repeatedConstructor: {
          status: repeated.status,
          edgeSetHash:
            repeated.status === "solved" ? signature(repeated.path) : null,
          solverCalls: repeated.solverCalls,
          statesVisited: repeated.statesVisited,
        },
        physicalStatus: physical.status,
        chamberContractPreserved,
        endpointPreserved: pathContractPreserved,
        deterministic,
        elapsedMs: performance.now() - startedAt,
        failureHistory: failures,
      };
    }
    return {
      label,
      seed,
      status: "unresolved",
      reason: "no bounded placement produced a physically validated path",
      placementsTried,
      failureHistory: failures,
      elapsedMs: performance.now() - startedAt,
    };
  }

  function auditPlacementEnumeration() {
    const dimensions = [
      { rows: 12, columns: 12 },
      { rows: 16, columns: 16 },
      { rows: 20, columns: 19 },
    ];
    const outcomes = [];
    for (let chamberCount = 1; chamberCount <= 3; chamberCount += 1) {
      for (const { rows, columns } of dimensions) {
        const configuration = makeConfiguration(
          columns * 2 + 1,
          rows * 2 + 1,
          { chamberCount },
        );
        const topology = {
          mode: "labyrinth",
          seed: "placement-completeness-audit",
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
        const productionAssignment = assignChambersToTopology(
          configuration,
          topology,
        );
        const assignments = chamberPlacementAssignments(
          configuration,
          topology,
          `placement-audit-${chamberCount}-${rows}-${columns}`,
          64,
        );
        const productionSearch = productionAssignment
          ? enumeratePhysicalGridAllocations(
              topology,
              configuration.config,
              productionAssignment,
              16,
            )
          : null;
        const productionFirst = productionSearch?.next();
        const productionCompleteNoAllocation =
          productionFirst?.done === true &&
          productionFirst.value.complete &&
          !productionFirst.value.budgetExceeded;
        if (!productionCompleteNoAllocation) {
          outcomes.push({
            chamberCount,
            rows,
            columns,
            productionAssignment: productionAssignment
              ?.map((item) => `${item.config.id}:${item.nodeId}`)
              .join("|"),
            productionCompleteNoAllocation,
            alternateAllocationFound: false,
            outcome:
              productionFirst?.done === false
                ? "production placement yielded an allocation"
                : productionAssignment
                  ? "production placement was incomplete"
                  : "production placement assignment missing (incomplete)",
          });
          continue;
        }
        let alternate = null;
        for (const assignment of assignments) {
          const key = assignment
            .map((item) => `${item.config.id}:${item.nodeId}`)
            .join("|");
          if (
            key ===
            productionAssignment
              .map((item) => `${item.config.id}:${item.nodeId}`)
              .join("|")
          ) {
            continue;
          }
          const search = enumeratePhysicalGridAllocations(
            topology,
            configuration.config,
            assignment,
            16,
          );
          const first = search.next();
          if (first.done) continue;
          alternate = {
            key,
            allocation: first.value,
            assignment,
          };
          break;
        }
        let physicalCandidate = null;
        if (alternate) {
          const sizing = {
            rows,
            columns,
            allocation: alternate.allocation,
          };
          const generated = makeTopology(
            sizing,
            configuration,
            "placement-completeness-audit",
          );
          const path =
            generated.generationIssue === undefined
              ? topologyPath(
                  generated,
                  alternate.allocation.endpointPlacement.resolved.entrance
                    .nodeId,
                  alternate.allocation.endpointPlacement.resolved.exit.nodeId,
                )
              : null;
          if (path) {
            const candidate = topologyWithPath(
              generated,
              path,
              alternate.allocation,
            );
            physicalCandidate = physicalValidation(
              candidate,
              configuration,
              alternate.allocation,
            ).status;
          }
        }
        outcomes.push({
          chamberCount,
          rows,
          columns,
          productionAssignment: productionAssignment
            .map((item) => `${item.config.id}:${item.nodeId}`)
            .join("|"),
          productionCompleteNoAllocation,
          alternateAllocationFound: alternate !== null,
          alternateAssignment: alternate?.key ?? null,
          alternateAllocation: alternate
            ? {
                activeNodes: alternate.allocation.activeNodeCount,
                actualMeters: [
                  alternate.allocation.widthMeters,
                  alternate.allocation.depthMeters,
                ],
              }
            : null,
          alternateProductionTopologyStatus:
            alternate?.allocation
              ? makeTopology(
                  {
                    rows,
                    columns,
                    allocation: alternate.allocation,
                  },
                  configuration,
                  "placement-completeness-audit",
                ).generationStatus ?? "generated"
              : null,
          alternatePhysicalValidationStatus: physicalCandidate,
          outcome: alternate
            ? "fixed placement would omit another physical allocation; prototype checked allocation and path separately"
            : "no alternate allocation found within 64 seeded placement tuples",
        });
      }
    }
    return outcomes;
  }

  function runMatrixCase(label, configuration, dimensions = null) {
    const startedAt = performance.now();
    let sizing;
    let topology;
    if (dimensions) {
      const direct = directAllocation(
        configuration,
        dimensions.rows,
        dimensions.columns,
      );
      if (direct.status !== "allocated") {
        return { label, ...direct, elapsedMs: performance.now() - startedAt };
      }
      sizing = {
        rows: dimensions.rows,
        columns: dimensions.columns,
        nodeCount: direct.allocation.activeNodeCount,
        allocation: direct.allocation,
      };
      topology = generateIntendedTopology({
        rows: dimensions.rows,
        columns: dimensions.columns,
        mode: "labyrinth",
        seed: configuration.config.seed,
        candidateIndex: 0,
        gridNodeIds: direct.allocation.gridNodeIds,
        chamberNodeIds: direct.allocation.chambers.map((room) => room.nodeId),
        nodeCentersById: direct.allocation.nodeCentersById,
        nodeBoundsById: direct.allocation.nodeBoundsById,
        corridorWidthMeters: direct.allocation.corridorWidthMeters,
        entranceNodeId:
          direct.allocation.endpointPlacement.resolved.entrance.nodeId,
        exitNodeId:
          direct.allocation.endpointPlacement.resolved.exit.nodeId,
      });
      const graph = graphAtAllocation(sizing);
      const endpoints = direct.allocation.endpointPlacement.resolved;
      const startId = endpoints.entrance.nodeId;
      const endId = endpoints.exit.nodeId;
      const frontierOutcome = boundedFrontierOutcome(graph, startId, endId);
      const hasGeneratedPath =
        !topology.generationIssue &&
        topologyPath(topology, startId, endId) !== null;
      const physical =
        hasGeneratedPath
          ? physicalValidation(topology, configuration, direct.allocation)
          : { status: "not-validated", reason: null };
      return {
        label,
        allocation: {
          rows: dimensions.rows,
          columns: dimensions.columns,
          activeNodes: direct.allocation.activeNodeCount,
          actualMeters: [
            direct.allocation.widthMeters,
            direct.allocation.depthMeters,
          ],
          corridorWidthsMeters: direct.allocation.corridorWidthRangeMeters,
          chambers: direct.allocation.chambers.map((chamber) => ({
            id: chamber.id,
            areaMetersSquared: chamber.areaMetersSquared,
          })),
          allocationEnumeration: direct.enumeration,
          resolvedEndpoints: direct.allocation.endpointPlacement.resolved,
          graphFrontierWidth: frontierWidth(graph),
          topologyOutcome: topology.generationStatus ?? "generated",
          physicalStatus: physical.status,
          physicalReason: physical.reason,
          frontierSolverOutcome: frontierOutcome,
        },
        reason: topology.generationIssue ?? null,
        elapsedMs: performance.now() - startedAt,
      };
    }
    sizing = deriveTopologyDimensions(configuration);
    if (sizing.status !== "selected") {
      return {
        label,
        sizing,
        elapsedMs: performance.now() - startedAt,
      };
    }
    topology = makeTopology(sizing, configuration, configuration.config.seed);
    const graph = graphAtAllocation(sizing);
    const endpoints = sizing.allocation.endpointPlacement.resolved;
    const startId = endpoints.entrance.nodeId;
    const endId = endpoints.exit.nodeId;
    const frontierOutcome = boundedFrontierOutcome(graph, startId, endId);
    const hasGeneratedPath =
      !topology.generationIssue &&
      topologyPath(topology, startId, endId) !== null;
    const physical =
      hasGeneratedPath
        ? physicalValidation(topology, configuration, sizing.allocation)
        : { status: "not-validated", reason: null };
    return {
      label,
      allocation: {
        rows: sizing.rows,
        columns: sizing.columns,
        activeNodes: sizing.nodeCount,
        actualMeters: [
          sizing.allocation.widthMeters,
          sizing.allocation.depthMeters,
        ],
        areaUtilization:
          (sizing.allocation.widthMeters / configuration.config.widthMeters) *
          (sizing.allocation.depthMeters / configuration.config.depthMeters),
        allocationStatus: sizing.allocationOptimality,
        chambers: sizing.allocation.chambers.map((chamber) => ({
          id: chamber.id,
          areaMetersSquared: chamber.areaMetersSquared,
        })),
        resolvedEndpoints: sizing.allocation.endpointPlacement.resolved,
        graphFrontierWidth: frontierWidth(graph),
        topologyOutcome: topology.generationStatus ?? "generated",
        physicalStatus: physical.status,
        physicalReason: physical.reason,
        frontierSolverOutcome: frontierOutcome,
      },
      reason: topology.generationIssue ?? null,
      elapsedMs: performance.now() - startedAt,
    };
  }

  const arguments_ = new Set(process.argv.slice(2));
  const runLocal = arguments_.has("--local-only") || arguments_.size === 0;
  const runSelected = arguments_.has("--f135-selected");
  const matrixAll = arguments_.has("--matrix");
  const runMatrixF135 =
    matrixAll || arguments_.has("--matrix-f135");
  const runMatrixTwoChamber =
    matrixAll || arguments_.has("--matrix-two-chamber");
  const runMatrix80120 =
    matrixAll ||
    arguments_.has("--matrix-representative") ||
    arguments_.has("--matrix-80x120");
  const runMatrix16080 =
    matrixAll ||
    arguments_.has("--matrix-representative") ||
    arguments_.has("--matrix-160x80");
  const runJointBands = arguments_.has("--joint-bands");
  const runExactLiveJointBand = arguments_.has("--joint-exact-live-three-chamber");
  const runPlacementAudit = arguments_.has("--audit-placement-coverage");
  const smallGraph = withAdjacency(graphFromGrid(6, 6));
  const smallStart = "node-0-2";
  const smallEnd = "node-5-2";
  const localStartedAt = performance.now();
  const smallPath = frontierHamiltonPath(
    smallGraph,
    smallStart,
    smallEnd,
    { seed: "f133-distributed-small-witness" },
  );
  const localReport = {
    compositionProperty: verifyCompositionProperty(),
    chamberMacroPatch: chamberMacroWitness(),
    f133SmallGraph: {
      status: smallPath.status,
      reason: smallPath.reason ?? null,
      frontierWidth: smallPath.frontierWidth,
      statesVisited: smallPath.statesVisited,
      nodeCount: smallPath.path?.length ?? 0,
      fixedEndpoints: [smallStart, smallEnd],
      validPath:
        smallPath.status === "solved" &&
        validPath(smallPath.path, smallGraph, smallStart, smallEnd),
      usedColumnCount: smallPath.path
        ? new Set(
            smallPath.path.map(
              (id) => smallGraph.nodes.find((node) => node.id === id)?.column,
            ),
          ).size
        : 0,
      distributionNote:
        "a bounded 6x6 witness only; no conclusion about large-grid F-133",
    },
    cancellationProbe: (() => {
      let checks = 0;
      const result = frontierHamiltonPath(
        smallGraph,
        smallStart,
        smallEnd,
        { isCancelled: () => (checks += 1) > 0 },
      );
      return {
        status: result.status,
        reason: result.reason ?? null,
        cancellationChecks: checks,
        statesVisited: result.statesVisited,
      };
    })(),
    localElapsedMs: performance.now() - localStartedAt,
    solverContract: {
      method:
        "edge-frontier DP with selected degree 0..2 and canonical connectivity partitions",
      maximumFrontierWidth: MAX_FRONTIER_WIDTH,
      maximumStatesPerSolve: MAX_DP_STATES,
      cyclePolicy:
        "same-component edge additions are rejected; a closed component is rejected before the final frontier",
      completeness:
        "exact for a finite input graph when its frontier width and state budget are within the declared limits",
      unsupportedOutcome: "unresolved",
      cancellation: "checked once per vertex frontier",
    },
    compositionArgument:
      "In a finite simple undirected graph, deleting one host-path edge splits the host into two path components, while deleting one edge from a vertex-disjoint cycle leaves a third path component. Adding two distinct available cross-edges, one from each cut host endpoint to a different cycle-path endpoint, joins the three components into one spanning path. The original host endpoints and internal degrees are preserved; the claim is conditional on both inputs already being valid and all interfaces existing in the actual graph.",
  };

  let selectedCases = [];
  if (runSelected) {
    const seeds = [
      "maze-default",
      ...Array.from({ length: 9 }, (_, index) => `f135-macro-seed-${String(index + 2).padStart(2, "0")}`),
    ];
    selectedCases = [
      analyzeOneCase(makeConfiguration(80, 80), seeds),
      analyzeOneCase(makeConfiguration(40, 80), seeds),
    ];
  }

  let matrix = [];
  if (
    runMatrixF135 ||
    runMatrixTwoChamber ||
    runMatrix80120 ||
    runMatrix16080
  ) {
    const chambered80 = makeConfiguration(80, 80);
    const chambered40 = makeConfiguration(40, 80);
    const cases = [];
    if (runMatrixF135) {
      cases.push(
      {
        label: "F-135 unresolved 1,513-node 80x80 allocation",
        configuration: chambered80,
        dimensions: { rows: 39, columns: 39 },
      },
      {
        label: "F-135 unresolved 733-node 40x80 allocation",
        configuration: chambered40,
        dimensions: { rows: 39, columns: 19 },
      });
    }
    if (runMatrixTwoChamber) {
      cases.push(
      {
        label: "existing two-chamber 80x80 fixture",
        configuration: makeConfiguration(80, 80, { chamberCount: 2 }),
      });
    }
    if (runMatrix80120) {
      cases.push(
      {
        label: "representative two-chamber 80x120 fixture",
        configuration: makeConfiguration(80, 120, { chamberCount: 2 }),
      });
    }
    if (runMatrix16080) {
      cases.push(
      {
        label: "representative two-chamber 160x80 fixture",
        configuration: makeConfiguration(160, 80, { chamberCount: 2 }),
      });
    }
    matrix = cases.map(({ label, configuration, dimensions }) =>
      runMatrixCase(label, configuration, dimensions),
    );
  }

  let jointBandCases = [];
  let exactLiveJointBandCase = null;
  if (runExactLiveJointBand) {
    const seed = "3ec0ee77a0d084e0359e26261cf2f172";
    const configuration = makeConfiguration(80, 80, {
      chamberCount: 3,
      targetTopologyNodes: 100,
    });
    configuration.config.seed = seed;
    configuration.chambers = DEFAULT_CHAMBERS.map((chamber) => ({
      ...chamber,
      enabled: true,
      areaMetersSquared: 16,
    }));
    exactLiveJointBandCase = runJointBandCase(
      "exact live three-chamber 80x80 regression",
      configuration,
      21,
      11,
      seed,
      { maximumPlacementTrials: 4, maximumSolverCalls: 64 },
    );
  }
  if (runJointBands) {
    jointBandCases = [
      runJointBandCase(
        "priority unresolved one-chamber 1,513-node 80x80 allocation",
        makeConfiguration(80, 80),
        39,
        39,
        "maze-default",
        { maximumPlacementTrials: 4, maximumSolverCalls: 64 },
      ),
      runJointBandCase(
        "priority unresolved one-chamber 733-node 40x80 allocation",
        makeConfiguration(40, 80),
        39,
        19,
        "maze-default",
        { maximumPlacementTrials: 4, maximumSolverCalls: 64 },
      ),
      runJointBandCase(
        "existing one-chamber 505-node selected allocation",
        makeConfiguration(80, 80),
        27,
        19,
        "maze-default",
        { maximumPlacementTrials: 4, maximumSolverCalls: 64 },
      ),
      runJointBandCase(
        "existing two-chamber 482-node 80x80 allocation",
        makeConfiguration(80, 80, { chamberCount: 2 }),
        21,
        24,
        "f135-macro-patch-research",
        { maximumPlacementTrials: 4, maximumSolverCalls: 64 },
      ),
      runJointBandCase(
        "three-chamber 39x41 live-regression footprint; exact seed unavailable",
        makeConfiguration(80, 80, { chamberCount: 3 }),
        20,
        19,
        "f135-macro-patch-research",
        { maximumPlacementTrials: 4, maximumSolverCalls: 64 },
      ),
    ];
  }

  const placementEnumerationAudit = runPlacementAudit
    ? auditPlacementEnumeration()
    : [];

  const memory = process.memoryUsage();
  const resourceUsage = process.resourceUsage();
  const report = {
    diagnostic: "F-135 chamber-aware macro-patch and bounded frontier prototype",
    productionIntegration: false,
    fixedSeeds: runSelected
      ? selectedCases.map((result) =>
          result.outcomes?.map((outcome) => outcome.seed) ?? [],
        )
      : [],
    localResearch: runLocal ? localReport : null,
    selectedChamberCases: selectedCases,
    matrix,
    jointBandCases,
    exactLiveJointBandCase,
    placementEnumerationAudit,
    f134AreaPrefilterAudit,
    runtimeResources: {
      processMemoryBytes: memory,
      maximumResidentSetSizePlatformUnits: resourceUsage.maxRSS,
      maximumResidentSetSizeUnits:
        process.platform === "win32" ? "kilobytes (Node process.resourceUsage)" : "kilobytes",
    },
    limits: {
      maximumFrontierWidth: MAX_FRONTIER_WIDTH,
      maximumDpStatesPerSolve: MAX_DP_STATES,
      maximumPatchCandidatesPerCandidate: MAX_PATCHES_PER_CANDIDATE,
      maximumJointPlacementTrials: 4,
      maximumJointLocalSolverCallsPerPlacement: 64,
      maximumJointBandHeight: 4,
    },
    unresolvedOutcomesAreNotInfeasibility: true,
  };
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await vite.close();
}
