import type { TopologyMode } from "../domain/types";
import { deriveCandidateSeed } from "../config/seed";

export { TOPOLOGY_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";

export interface TopologyNode {
  id: string;
  row: number;
  column: number;
  kind: "corridor" | "chamber";
  region: "branching" | "unicursal";
  footprintCells?: Array<{ row: number; column: number }>;
}

export interface TopologyCell {
  row: number;
  column: number;
}

export interface TopologyCellInterface {
  first: TopologyCell;
  second: TopologyCell;
  wrapColumns?: boolean;
}

export interface TopologyEdge {
  id: string;
  from: string;
  to: string;
  kind: "corridor" | "unicursal";
  interface?: TopologyCellInterface;
}

export interface IntendedTopology {
  mode: TopologyMode;
  seed: string;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  gridNodeIds?: Array<Array<string | null>>;
  wrapColumns?: boolean;
  generationIssue?: string;
}

export interface TopologyRequest {
  rows: number;
  columns: number;
  mode: TopologyMode;
  seed: string;
  candidateIndex?: number;
  loopChance?: number;
  gridNodeIds?: Array<Array<string | null>>;
  chamberNodeIds?: readonly string[];
  nodeCentersById?: Record<string, { x: number; y: number }>;
  nodeBoundsById?: Record<
    string,
    { minX: number; maxX: number; minY: number; maxY: number }
  >;
  corridorWidthMeters?: number;
  entranceNodeId?: string;
  exitNodeId?: string;
  wrapColumns?: boolean;
  polarLayout?: import("../geometry/models").PolarGridLayout;
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function nodeId(row: number, column: number): string {
  return `node-${row}-${column}`;
}

function canonicalEdge(from: string, to: string): string {
  return [from, to].sort().join("|");
}

function gridAdjacency(
  gridNodeIds: Array<Array<string | null>>,
  request: TopologyRequest,
) {
  const adjacency = new Map<string, Map<string, TopologyCellInterface>>();
  const chamberNodeIds = new Set(request.chamberNodeIds ?? []);
  const interfaceFitsChambers = (
    firstId: string,
    secondId: string,
    first: TopologyCell,
    second: TopologyCell,
  ) => {
    const width = request.corridorWidthMeters;
    if (!width || !request.nodeCentersById || !request.nodeBoundsById)
      return true;
    const candidates = [
      { id: firstId, cell: first },
      { id: secondId, cell: second },
    ];
    for (const candidate of candidates) {
      if (!chamberNodeIds.has(candidate.id)) continue;
      const bounds = request.nodeBoundsById[candidate.id];
      const otherId = candidate.id === firstId ? secondId : firstId;
      const otherCenter = request.nodeCentersById[otherId];
      if (!bounds || !otherCenter) return false;
      const along = first.row === second.row ? otherCenter.y : otherCenter.x;
      const minimum = first.row === second.row ? bounds.minY : bounds.minX;
      const maximum = first.row === second.row ? bounds.maxY : bounds.maxX;
      if (
        along < minimum + width / 2 - 1e-7 ||
        along > maximum - width / 2 + 1e-7
      ) {
        return false;
      }
    }
    return true;
  };
  const rows = gridNodeIds.length;
  for (let row = 0; row < rows; row += 1) {
    const rowLength = gridNodeIds[row]?.length ?? 0;
    for (let column = 0; column < rowLength; column += 1) {
      const from = gridNodeIds[row]?.[column];
      if (!from) continue;
      const rowLength = gridNodeIds[row]?.length ?? 0;
      const neighbors: Array<TopologyCell & { wrapColumns?: boolean }> = [
        { row, column: column + 1, wrapColumns: false },
        ...(request.wrapColumns && column === rowLength - 1
          ? [{ row, column: 0, wrapColumns: true }]
          : []),
      ];
      if (row + 1 < rows) {
        const polar = request.polarLayout;
        if (polar?.ringAngularBoundariesRadians) {
          if (row === 0) {
            const outerRow = gridNodeIds[row + 1];
            if (outerRow) {
              for (
                let outerColumn = 0;
                outerColumn < outerRow.length;
                outerColumn += 1
              ) {
                neighbors.push({
                  row: row + 1,
                  column: outerColumn,
                  wrapColumns: false,
                });
              }
            }
          } else {
            const innerBoundaries =
              polar.ringAngularBoundariesRadians[row - 1];
            const outerBoundaries =
              polar.ringAngularBoundariesRadians[row];
            const outerRow = gridNodeIds[row + 1];
            if (innerBoundaries && outerBoundaries && outerRow) {
              const innerMid =
                ((innerBoundaries[column] ?? -Math.PI) +
                  (innerBoundaries[column + 1] ??
                    innerBoundaries[column] ??
                    Math.PI)) /
                2;
              for (
                let outerColumn = 0;
                outerColumn < outerRow.length;
                outerColumn += 1
              ) {
                const outerStart = outerBoundaries[outerColumn];
                const outerEnd = outerBoundaries[outerColumn + 1];
                if (outerStart === undefined || outerEnd === undefined)
                  continue;
                const outerMid = (outerStart + outerEnd) / 2;
                if (
                  Math.abs(
                    Math.atan2(
                      Math.sin(innerMid - outerMid),
                      Math.cos(innerMid - outerMid),
                    ),
                  ) <=
                  (innerBoundaries[column + 1] - innerBoundaries[column]) /
                    2 +
                    (outerEnd - outerStart) / 2
                ) {
                  neighbors.push({
                    row: row + 1,
                    column: outerColumn,
                    wrapColumns: false,
                  });
                }
              }
            }
          }
        } else {
          neighbors.push({ row: row + 1, column });
        }
      }
      for (const neighbor of neighbors) {
        const to = gridNodeIds[neighbor.row]?.[neighbor.column];
        if (!to || to === from) continue;
        const first = { row, column };
        const second = { row: neighbor.row, column: neighbor.column };
        if (!interfaceFitsChambers(from, to, first, second)) continue;
        const pair = adjacency.get(from) ?? new Map();
        const reverse = adjacency.get(to) ?? new Map();
        if (!pair.has(to)) {
          pair.set(to, {
            first,
            second,
            ...(neighbor.wrapColumns ? { wrapColumns: true } : {}),
          });
          reverse.set(from, {
            first,
            second,
            ...(neighbor.wrapColumns ? { wrapColumns: true } : {}),
          });
          adjacency.set(to, reverse);
        }
        adjacency.set(from, pair);
      }
    }
  }
  return adjacency;
}

function addEdge(
  edges: TopologyEdge[],
  from: string,
  to: string,
  kind: TopologyEdge["kind"],
  interfaceCells?: TopologyCellInterface,
): void {
  const key = canonicalEdge(from, to);
  if (!edges.some((edge) => canonicalEdge(edge.from, edge.to) === key)) {
    const [first, second] = [from, to].sort();
    edges.push({
      id: `edge-${first}-${second}`,
      from: first,
      to: second,
      kind,
      ...(interfaceCells ? { interface: interfaceCells } : {}),
    });
  }
}

function addSpanningTree(
  edges: TopologyEdge[],
  nodeIds: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  start: string,
  kind: TopologyEdge["kind"],
  random: () => number,
): void {
  const visited = new Set<string>();
  if (!nodeIds.includes(start)) return;
  visited.add(start);
  const stack = [start];

  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const unvisited = [...(adjacency.get(current)?.keys() ?? [])].filter(
      (neighbor) => nodeIds.includes(neighbor) && !visited.has(neighbor),
    );
    for (let index = unvisited.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [unvisited[index], unvisited[swapIndex]] = [
        unvisited[swapIndex],
        unvisited[index],
      ];
    }

    if (unvisited.length === 0) {
      stack.pop();
      continue;
    }

    const next = unvisited[0];
    const interfaceCells = adjacency.get(current)?.get(next);
    addEdge(edges, current, next, kind, interfaceCells);
    visited.add(next);
    stack.push(next);
  }
}

function addOptionalLoops(
  edges: TopologyEdge[],
  nodeIds: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  chance: number,
  random: () => number,
): void {
  const existing = new Set(
    edges.map((edge) => canonicalEdge(edge.from, edge.to)),
  );
  for (const from of nodeIds) {
    for (const [to, interfaceCells] of adjacency.get(from) ?? []) {
      const key = canonicalEdge(from, to);
      if (!existing.has(key) && random() < chance) {
        addEdge(edges, from, to, "corridor", interfaceCells);
        existing.add(key);
      }
    }
  }
}

function createHamiltonPath(
  nodeIds: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  start: string,
  end: string,
  seed: string,
): string[] | null {
  if (nodeIds.length === 1)
    return nodeIds[0] === start && start === end ? [start] : null;
  const random = seededRandom(seed);
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const visited = new Set([start]);
    const path = [start];
    while (path.length < nodeIds.length) {
      const current = path[path.length - 1];
      const choices = [...(adjacency.get(current)?.keys() ?? [])]
        .filter((neighbor) => !visited.has(neighbor))
        .filter(
          (neighbor) => neighbor !== end || path.length === nodeIds.length - 1,
        )
        .sort((left, right) => {
          const leftDegree = [...(adjacency.get(left)?.keys() ?? [])].filter(
            (neighbor) => !visited.has(neighbor),
          ).length;
          const rightDegree = [...(adjacency.get(right)?.keys() ?? [])].filter(
            (neighbor) => !visited.has(neighbor),
          ).length;
          return (
            leftDegree - rightDegree ||
            (left < right ? -1 : left > right ? 1 : 0)
          );
        });
      if (choices.length === 0) break;
      const tied = choices.filter((choice) => {
        const firstDegree = [
          ...(adjacency.get(choices[0])?.keys() ?? []),
        ].filter((neighbor) => !visited.has(neighbor)).length;
        const choiceDegree = [...(adjacency.get(choice)?.keys() ?? [])].filter(
          (neighbor) => !visited.has(neighbor),
        ).length;
        return choiceDegree === firstDegree;
      });
      const next = tied[Math.floor(random() * tied.length)];
      if (!next) break;
      visited.add(next);
      path.push(next);
    }
    if (path.length === nodeIds.length && path[path.length - 1] === end)
      return path;
  }
  return null;
}

function chooseNodeId(
  nodeIds: readonly string[],
  random: () => number,
  excludedNodeId?: string,
): string | undefined {
  const choices = nodeIds.filter((id) => id !== excludedNodeId);
  return choices[Math.floor(random() * choices.length)];
}

export function generateIntendedTopology(
  request: TopologyRequest,
): IntendedTopology {
  const rows = Math.max(1, Math.floor(request.rows));
  const columns = Math.max(1, Math.floor(request.columns));
  const seed = deriveCandidateSeed(request.seed, request.candidateIndex ?? 0);
  const random = seededRandom(seed);
  const gridNodeIds = request.gridNodeIds
    ? request.gridNodeIds.map((row) => [...row])
    : Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (_, column) => nodeId(row, column)),
      );
  if (
    gridNodeIds.length !== rows ||
    (!request.polarLayout &&
      !request.wrapColumns &&
      gridNodeIds.some((row) => row.length !== columns))
  ) {
    return {
      mode: request.mode,
      seed,
      nodes: [],
      edges: [],
      gridNodeIds,
      generationIssue:
        "Reserved topology cells do not form a complete valid allocation.",
    };
  }
  const chamberNodeIds = new Set(request.chamberNodeIds ?? []);
  const nodes: TopologyNode[] = [];
  const cellsByNode = new Map<string, TopologyCell[]>();
  for (let row = 0; row < rows; row += 1) {
    const rowLength = gridNodeIds[row]?.length ?? 0;
    for (let column = 0; column < rowLength; column += 1) {
      const id = gridNodeIds[row][column];
      if (!id) continue;
      const cells = cellsByNode.get(id) ?? [];
      cells.push({ row, column });
      cellsByNode.set(id, cells);
    }
  }
  for (const [id, footprintCells] of cellsByNode) {
    const first = footprintCells[0];
    if (!first) continue;
    nodes.push({
      id,
      row: first.row,
      column: first.column,
      kind: chamberNodeIds.has(id) ? "chamber" : "corridor",
      region:
        request.mode === "hybrid" && first.row === 0
          ? "unicursal"
          : "branching",
      footprintCells,
    });
  }
  nodes.sort(
    (left, right) =>
      left.row - right.row ||
      left.column - right.column ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  );
  const adjacency = gridAdjacency(gridNodeIds, request);
  const edges: TopologyEdge[] = [];
  if (request.mode === "labyrinth") {
    const sequence: string[] = [];
    const seen = new Set<string>();
    for (let row = 0; row < rows; row += 1) {
      const rowLength = gridNodeIds[row]?.length ?? 0;
      const columnsInTraversal = Array.from(
        { length: rowLength },
        (_, index) => index,
      );
      if (row % 2 === 1) columnsInTraversal.reverse();
      for (const column of columnsInTraversal) {
        const id = gridNodeIds[row][column];
        if (!id) continue;
        if (!seen.has(id)) {
          sequence.push(id);
          seen.add(id);
        }
      }
    }
    const nodeIds = nodes.map((node) => node.id);
    const start = request.entranceNodeId ?? chooseNodeId(nodeIds, random);
    const end = request.exitNodeId ?? chooseNodeId(nodeIds, random, start);
    if (!start || !end || start === end) {
      return {
        mode: request.mode,
        seed,
        nodes,
        edges: [],
        gridNodeIds,
        generationIssue:
          "Reserved topology cells cannot place both perimeter endpoints on corridors.",
      };
    }
    const directPath =
      sequence.every(
        (id, index) =>
          index === 0 || adjacency.get(sequence[index - 1])?.has(id),
      ) &&
      sequence[0] === start &&
      sequence[sequence.length - 1] === end
        ? sequence
        : createHamiltonPath(
            nodes.map((node) => node.id),
            adjacency,
            start,
            end,
            seed,
          );
    if (!directPath) {
      return {
        mode: request.mode,
        seed,
        nodes,
        edges: [],
        gridNodeIds,
        generationIssue:
          "A deterministic single-route topology could not be established for the reserved chamber layout.",
      };
    }
    for (let index = 0; index < directPath.length - 1; index += 1) {
      const from = directPath[index];
      const to = directPath[index + 1];
      addEdge(edges, from, to, "unicursal", adjacency.get(from)?.get(to));
    }
  } else if (request.mode === "hybrid") {
    const nodeIds = nodes.map((node) => node.id);
    const start = request.entranceNodeId ?? chooseNodeId(nodeIds, random);
    const end = request.exitNodeId ?? chooseNodeId(nodeIds, random, start);
    if (!start || !end || !nodeIds.includes(start) || !nodeIds.includes(end)) {
      return {
        mode: request.mode,
        seed,
        nodes,
        edges: [],
        gridNodeIds,
        generationIssue:
          "Hybrid topology cannot resolve its configured perimeter endpoints.",
      };
    }
    addSpanningTree(edges, nodeIds, adjacency, start, "corridor", random);
    const treeAdjacency = new Map<string, string[]>();
    for (const edge of edges) {
      const fromNeighbors = treeAdjacency.get(edge.from) ?? [];
      const toNeighbors = treeAdjacency.get(edge.to) ?? [];
      fromNeighbors.push(edge.to);
      toNeighbors.push(edge.from);
      treeAdjacency.set(edge.from, fromNeighbors);
      treeAdjacency.set(edge.to, toNeighbors);
    }
    const parent = new Map<string, string>();
    const pending = [start];
    const visited = new Set([start]);
    while (pending.length > 0 && !visited.has(end)) {
      const current = pending.shift();
      if (!current) continue;
      for (const neighbor of treeAdjacency.get(current) ?? []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        parent.set(neighbor, current);
        pending.push(neighbor);
      }
    }
    if (!visited.has(end)) {
      return {
        mode: request.mode,
        seed,
        nodes,
        edges: [],
        gridNodeIds,
        generationIssue:
          "Hybrid topology cannot connect its configured perimeter endpoints.",
      };
    }
    const routeEdgeIds = new Set<string>();
    const routeNodeIds = new Set([end]);
    let current = end;
    while (current !== start) {
      const previous = parent.get(current);
      if (!previous) break;
      const edge = edges.find(
        (candidate) =>
          canonicalEdge(candidate.from, candidate.to) ===
          canonicalEdge(previous, current),
      );
      if (edge) routeEdgeIds.add(edge.id);
      routeNodeIds.add(previous);
      current = previous;
    }
    for (const edge of edges) {
      if (routeEdgeIds.has(edge.id)) edge.kind = "unicursal";
    }
    for (const node of nodes) {
      node.region = routeNodeIds.has(node.id) ? "unicursal" : "branching";
    }
    addOptionalLoops(
      edges,
      nodeIds,
      adjacency,
      request.loopChance ?? 0,
      random,
    );
  } else {
    const nodeIds = nodes.map((node) => node.id);
    const start = request.entranceNodeId ?? chooseNodeId(nodeIds, random);
    if (!start) {
      return {
        mode: request.mode,
        seed,
        nodes,
        edges: [],
        gridNodeIds,
        generationIssue:
          "Reserved topology cells cannot place the entrance on an ordinary corridor.",
      };
    }
    addSpanningTree(edges, nodeIds, adjacency, start, "corridor", random);
    addOptionalLoops(
      edges,
      nodeIds,
      adjacency,
      request.loopChance ?? 0,
      random,
    );
  }

  const connected = new Set<string>();
  const pending = nodes.length > 0 ? [nodes[0].id] : [];
  const topologyNeighbors = new Map<string, string[]>();
  for (const edge of edges) {
    const fromNeighbors = topologyNeighbors.get(edge.from) ?? [];
    const toNeighbors = topologyNeighbors.get(edge.to) ?? [];
    fromNeighbors.push(edge.to);
    toNeighbors.push(edge.from);
    topologyNeighbors.set(edge.from, fromNeighbors);
    topologyNeighbors.set(edge.to, toNeighbors);
  }
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || connected.has(current)) continue;
    connected.add(current);
    for (const neighbor of topologyNeighbors.get(current) ?? []) {
      if (!connected.has(neighbor)) pending.push(neighbor);
    }
  }
  if (connected.size !== nodes.length) {
    return {
      mode: request.mode,
      seed,
      nodes,
      edges: [],
      gridNodeIds,
      generationIssue:
        "Reserved corridor and chamber nodes do not form a connected physical topology.",
    };
  }

  return {
    mode: request.mode,
    seed,
    nodes,
    edges,
    gridNodeIds,
    ...(request.wrapColumns ? { wrapColumns: true } : {}),
  };
}
