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
  generationIssue?: string;
  generationStatus?: "proven-infeasible" | "unresolved";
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
}

const CHAMBER_HAMILTON_SEARCH_SEED = deriveCandidateSeed("maze-default", 0);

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
    const currentRowLength = gridNodeIds[row]?.length ?? 0;
    for (let column = 0; column < currentRowLength; column += 1) {
      const from = gridNodeIds[row]?.[column];
      if (!from) continue;
      const neighbors: TopologyCell[] = [{ row, column: column + 1 }];
      if (row + 1 < rows) {
        neighbors.push({ row: row + 1, column });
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
          });
          reverse.set(from, {
            first,
            second,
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
  windingSeed = seed,
): { path: string[] | null; status: "proven-infeasible" | "unresolved" } {
  if (!nodeIds.includes(start) || !nodeIds.includes(end) || start === end) {
    return { path: null, status: "proven-infeasible" };
  }
  if (nodeIds.length === 1) {
    return nodeIds[0] === start && start === end
      ? { path: [start], status: "proven-infeasible" }
      : { path: null, status: "proven-infeasible" };
  }

  const component = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || component.has(current)) continue;
    component.add(current);
    for (const neighbor of adjacency.get(current)?.keys() ?? []) {
      if (!component.has(neighbor)) pending.push(neighbor);
    }
  }
  if (component.size !== nodeIds.length || !component.has(end)) {
    return { path: null, status: "proven-infeasible" };
  }

  const graphColor = new Map<string, number>();
  const colorSizes = [0, 0];
  for (const root of nodeIds) {
    if (graphColor.has(root)) continue;
    graphColor.set(root, 0);
    const pending = [root];
    while (pending.length > 0) {
      const current = pending.pop();
      if (!current) continue;
      const color = graphColor.get(current) ?? 0;
      colorSizes[color] += 1;
      for (const neighbor of adjacency.get(current)?.keys() ?? []) {
        const neighborColor = graphColor.get(neighbor);
        if (neighborColor === undefined) {
          graphColor.set(neighbor, 1 - color);
          pending.push(neighbor);
        } else if (neighborColor === color) {
          graphColor.clear();
          break;
        }
      }
      if (graphColor.size === 0) break;
    }
    if (graphColor.size === 0) break;
  }
  if (
    graphColor.size > 0 &&
    ((nodeIds.length % 2 === 0 &&
      (colorSizes[0] !== colorSizes[1] ||
        graphColor.get(start) === graphColor.get(end))) ||
      (nodeIds.length % 2 === 1 &&
        (Math.abs(colorSizes[0] - colorSizes[1]) !== 1 ||
          graphColor.get(start) !== graphColor.get(end) ||
          graphColor.get(start) !== (colorSizes[0] > colorSizes[1] ? 0 : 1))))
  ) {
    return { path: null, status: "proven-infeasible" };
  }

  const narrowPathCycle = narrowRandomizedPathCycleHamiltonPath(
    nodeIds,
    adjacency,
    start,
    end,
    seed,
  );
  if (narrowPathCycle) {
    return { path: narrowPathCycle, status: "unresolved" };
  }

  const pathCycle = randomizedPathCycleHamiltonPath(
    nodeIds,
    adjacency,
    start,
    end,
    seed,
  );
  if (pathCycle) {
    return {
      path: improvePathWinding(pathCycle, adjacency, windingSeed),
      status: "unresolved",
    };
  }

  const constructive = rectangularHamiltonPath(nodeIds, start, end, seed);
  if (constructive) {
    return {
      path: improvePathWinding(constructive, adjacency, windingSeed),
      status: "unresolved",
    };
  }

  if (nodeIds.length > 512) {
    return { path: null, status: "unresolved" };
  }

  const greedy = greedyHamiltonPath(nodeIds, adjacency, start, end, seed);
  if (greedy) {
    return {
      path: improvePathWinding(greedy, adjacency, windingSeed),
      status: "unresolved",
    };
  }

  const random = seededRandom(`${seed}:residual-hamilton-search`);
  const randomRank = new Map(nodeIds.map((id) => [id, random()]));
  const visited = new Set([start]);
  const path = [start];
  const maximumVisits = nodeIds.length <= 64 ? 1_000_000 : 100_000;
  let visits = 0;
  let exhausted = false;
  const remainingIsConnected = (current: string): boolean => {
    if (nodeIds.length > 512 || path.length % 8 !== 0) return true;
    const remaining = new Set(
      nodeIds.filter((id) => !visited.has(id) || id === current),
    );
    const reached = new Set<string>();
    const pending = [current];
    while (pending.length > 0) {
      const currentId = pending.pop();
      if (!currentId || reached.has(currentId)) continue;
      reached.add(currentId);
      for (const neighbor of adjacency.get(currentId)?.keys() ?? []) {
        if (remaining.has(neighbor) && !reached.has(neighbor)) {
          pending.push(neighbor);
        }
      }
    }
    return reached.size === remaining.size;
  };
  const search = (current: string): boolean => {
    visits += 1;
    if (visits > maximumVisits) {
      exhausted = true;
      return false;
    }
    if (path.length === nodeIds.length) return current === end;
    if (!remainingIsConnected(current)) return false;

    const choices = [...(adjacency.get(current)?.keys() ?? [])]
      .filter((neighbor) => !visited.has(neighbor))
      .filter(
        (neighbor) => neighbor !== end || path.length === nodeIds.length - 1,
      )
      .map((neighbor) => ({
        neighbor,
        onward: [...(adjacency.get(neighbor)?.keys() ?? [])].filter(
          (next) => !visited.has(next) && next !== current,
        ).length,
      }))
      .sort(
        (left, right) =>
          left.onward - right.onward ||
          (randomRank.get(left.neighbor) ?? 0) -
            (randomRank.get(right.neighbor) ?? 0) ||
          left.neighbor.localeCompare(right.neighbor),
      );

    for (const { neighbor } of choices) {
      visited.add(neighbor);
      path.push(neighbor);
      if (search(neighbor)) return true;
      path.pop();
      visited.delete(neighbor);
      if (exhausted) return false;
    }
    return false;
  };

  if (search(start)) {
    return {
      path: improvePathWinding(path, adjacency, windingSeed),
      status: "unresolved",
    };
  }
  return {
    path: null,
    status: exhausted ? "unresolved" : "proven-infeasible",
  };
}

function greedyHamiltonPath(
  nodeIds: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  start: string,
  end: string,
  seed: string,
): string[] | null {
  if (nodeIds.length > 4096) return null;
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
        .map((neighbor) => ({
          neighbor,
          onward: [...(adjacency.get(neighbor)?.keys() ?? [])].filter(
            (next) => !visited.has(next),
          ).length,
        }))
        .sort(
          (left, right) =>
            left.onward - right.onward ||
            left.neighbor.localeCompare(right.neighbor),
        );
      if (choices.length === 0) break;
      const minimumDegree = choices[0]?.onward;
      const tied = choices.filter((choice) => choice.onward === minimumDegree);
      const next = tied[Math.floor(random() * tied.length)]?.neighbor;
      if (!next) break;
      visited.add(next);
      path.push(next);
    }
    if (path.length === nodeIds.length && path[path.length - 1] === end) {
      return path;
    }
  }
  return null;
}

function rectangularHamiltonPath(
  nodeIds: readonly string[],
  start: string,
  end: string,
  seed: string,
): string[] | null {
  const rows = Math.max(...nodeIds.map((id) => Number(id.split("-")[1]))) + 1;
  const columns =
    Math.max(...nodeIds.map((id) => Number(id.split("-")[2]))) + 1;
  if (
    rows < 2 ||
    columns < 2 ||
    rows * columns !== nodeIds.length ||
    new Set(nodeIds).size !== nodeIds.length ||
    nodeIds.some((id) => !/^node-\d+-\d+$/.test(id))
  ) {
    return null;
  }
  const idAt = (row: number, column: number) => `node-${row}-${column}`;
  const candidates: string[][] = [];
  const rowSnake: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const columnsInRow = Array.from({ length: columns }, (_, index) => index);
    if (row % 2 === 1) columnsInRow.reverse();
    for (const column of columnsInRow) rowSnake.push(idAt(row, column));
  }
  candidates.push(rowSnake);

  const columnSnake: string[] = [];
  for (let column = 0; column < columns; column += 1) {
    const rowsInColumn = Array.from({ length: rows }, (_, index) => index);
    if (column % 2 === 1) rowsInColumn.reverse();
    for (const row of rowsInColumn) columnSnake.push(idAt(row, column));
  }
  candidates.push(columnSnake);

  const topSideStrip = (height: number, width: number) => {
    const stripPath: string[] = [];
    for (let row = 0; row < height; row += 1) {
      stripPath.push(idAt(row, 0));
    }
    for (let row = height - 1; row >= 0; row -= 1) {
      const columnsInRow = Array.from(
        { length: width - 1 },
        (_, index) => index + 1,
      );
      if ((height - 1 - row) % 2 === 1) columnsInRow.reverse();
      for (const column of columnsInRow) stripPath.push(idAt(row, column));
    }
    return stripPath;
  };
  if (rows % 2 === 1) {
    candidates.push(topSideStrip(rows, columns));
  }
  if (columns % 2 === 1) {
    const swappedStrip = topSideStrip(columns, rows).map((id) => {
      const [, rowText, columnText] = id.split("-");
      return idAt(Number(columnText), Number(rowText));
    });
    candidates.push(swappedStrip);
  }
  if (rows >= 7 && rows % 4 === 3 && columns % 2 === 1) {
    const windingPath: string[] = [];
    for (let topRow = 0; topRow < rows - 3; topRow += 2) {
      const mirrored = (topRow / 2) % 2 === 1;
      const band: string[] = [idAt(topRow, 0), idAt(topRow + 1, 0)];
      for (let column = 1; column < columns; column += 1) {
        const rowOrder =
          column % 2 === 1 ? [topRow + 1, topRow] : [topRow, topRow + 1];
        band.push(
          idAt(rowOrder[0] ?? topRow, column),
          idAt(rowOrder[1] ?? topRow + 1, column),
        );
      }
      if (mirrored) {
        for (let index = 0; index < band.length; index += 1) {
          const id = band[index];
          if (!id) continue;
          const [, rowText, columnText] = id.split("-");
          band[index] = idAt(Number(rowText), columns - 1 - Number(columnText));
        }
      }
      windingPath.push(...band);
    }
    for (let row = rows - 3; row < rows; row += 1) {
      const columnsInRow = Array.from({ length: columns }, (_, index) => index);
      if ((row - (rows - 3)) % 2 === 1) columnsInRow.reverse();
      for (const column of columnsInRow) {
        windingPath.push(idAt(row, column));
      }
    }
    candidates.push(windingPath);
  }
  const endpointAwarePath = rectangularBoundaryPath(
    rows,
    columns,
    start,
    end,
    seed,
  );
  if (endpointAwarePath) candidates.push(endpointAwarePath);

  const transformed = new Map<string, string[]>();
  const transforms = [
    (row: number, column: number) => [row, column] as const,
    (row: number, column: number) => [row, columns - 1 - column] as const,
    (row: number, column: number) => [rows - 1 - row, column] as const,
    (row: number, column: number) =>
      [rows - 1 - row, columns - 1 - column] as const,
  ];
  if (rows === columns) {
    transforms.push(
      (row, column) => [column, row],
      (row, column) => [column, rows - 1 - row],
      (row, column) => [columns - 1 - column, row],
      (row, column) => [columns - 1 - column, rows - 1 - row],
    );
  }
  for (const path of candidates) {
    for (const transform of transforms) {
      const mapped = path.map((id) => {
        const [, rowText, columnText] = id.split("-");
        const [row, column] = transform(Number(rowText), Number(columnText));
        return idAt(row, column);
      });
      transformed.set(mapped.join("|"), mapped);
      transformed.set([...mapped].reverse().join("|"), [...mapped].reverse());
    }
  }
  const matching = [...transformed.values()].filter(
    (path) => path[0] === start && path[path.length - 1] === end,
  );
  if (matching.length === 0) return null;
  const pathQuality = (path: readonly string[]) => {
    const directions: string[] = [];
    for (let index = 1; index < path.length; index += 1) {
      const previous = path[index - 1]?.split("-");
      const current = path[index]?.split("-");
      if (!previous || !current) continue;
      const rowDelta = Number(current[1]) - Number(previous[1]);
      const columnDelta = Number(current[2]) - Number(previous[2]);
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

    const straightRuns: number[] = [];
    let runLength = 0;
    let turns = 0;
    for (let index = 0; index < directions.length; index += 1) {
      if (index > 0 && directions[index] !== directions[index - 1]) {
        straightRuns.push(runLength);
        runLength = 0;
        turns += 1;
      }
      runLength += 1;
    }
    if (runLength > 0) straightRuns.push(runLength);
    const meanRunLength =
      straightRuns.reduce((sum, length) => sum + length, 0) /
      Math.max(1, straightRuns.length);
    const runLengthVariance =
      straightRuns.reduce(
        (sum, length) => sum + (length - meanRunLength) ** 2,
        0,
      ) / Math.max(1, straightRuns.length);
    const motifCounts = new Map<string, number>();
    for (let index = 0; index + 7 < directions.length; index += 1) {
      const motif = directions.slice(index, index + 8).join("");
      motifCounts.set(motif, (motifCounts.get(motif) ?? 0) + 1);
    }
    const repeatedDirectionMotifs = [...motifCounts.values()].reduce(
      (total, count) => total + Math.max(0, count - 1),
      0,
    );
    return {
      turns,
      maximumStraightRun: Math.max(0, ...straightRuns),
      runLengthVariance,
      repeatedDirectionMotifs,
    };
  };
  const comparePathQuality = (
    left: readonly string[],
    right: readonly string[],
  ) => {
    const leftQuality = pathQuality(left);
    const rightQuality = pathQuality(right);
    return (
      rightQuality.turns - leftQuality.turns ||
      leftQuality.maximumStraightRun - rightQuality.maximumStraightRun ||
      leftQuality.runLengthVariance - rightQuality.runLengthVariance ||
      leftQuality.repeatedDirectionMotifs - rightQuality.repeatedDirectionMotifs
    );
  };
  matching.sort(
    (left, right) =>
      comparePathQuality(left, right) ||
      left.join("|").localeCompare(right.join("|")),
  );
  const bestPathQuality = matching[0];
  if (!bestPathQuality) return null;
  const highestQualityPaths = matching.filter(
    (path) => comparePathQuality(path, bestPathQuality) === 0,
  );
  const random = seededRandom(`${seed}:rectangular-construction`);
  return (
    highestQualityPaths[Math.floor(random() * highestQualityPaths.length)] ??
    null
  );
}

interface CycleTile {
  row: number;
  column: number;
  columnOffset: number;
}

interface TileTreeEdge {
  parent: CycleTile;
  child: CycleTile;
}

interface CycleSpliceInterface {
  hostEdge: readonly [string, string];
  cycleEdge: readonly [string, string];
  matchingPairs: readonly (readonly [string, string])[];
}

function tilePerimeterCycle(tile: CycleTile): string[] {
  const firstRow = tile.row * 2;
  const firstColumn = tile.column * 3 + tile.columnOffset;
  return [
    nodeId(firstRow, firstColumn),
    nodeId(firstRow, firstColumn + 1),
    nodeId(firstRow, firstColumn + 2),
    nodeId(firstRow + 1, firstColumn + 2),
    nodeId(firstRow + 1, firstColumn + 1),
    nodeId(firstRow + 1, firstColumn),
  ];
}

function tileCycleTree(
  tileRows: number,
  tileColumns: number,
  root: CycleTile,
  random: () => number,
): TileTreeEdge[] {
  const visited = new Set([`${root.row},${root.column}`]);
  const tree: TileTreeEdge[] = [];
  const frontier: TileTreeEdge[] = [];
  const addFrontier = (tile: CycleTile) => {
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
        column < tileColumns &&
        !visited.has(key)
      ) {
        frontier.push({
          parent: tile,
          child: { row, column, columnOffset: root.columnOffset },
        });
      }
    }
  };
  addFrontier(root);
  while (visited.size < tileRows * tileColumns) {
    if (frontier.length === 0) {
      throw new Error("The randomized tile-tree frontier emptied prematurely.");
    }
    const index = Math.floor(random() * frontier.length);
    const [edge] = frontier.splice(index, 1);
    if (!edge) {
      throw new Error("The randomized tile-tree frontier selected no edge.");
    }
    const key = `${edge.child.row},${edge.child.column}`;
    if (visited.has(key)) continue;
    visited.add(key);
    tree.push(edge);
    addFrontier(edge.child);
  }
  if (tree.length !== tileRows * tileColumns - 1) {
    throw new Error("The randomized tile tree is not spanning.");
  }
  return tree;
}

function tileCycleSpliceInterface(
  parent: CycleTile,
  child: CycleTile,
  random: () => number,
): CycleSpliceInterface {
  if (parent.row === child.row) {
    const left = parent.column < child.column ? parent : child;
    const right = parent.column < child.column ? child : parent;
    const row = parent.row * 2;
    const leftBoundary = left.column * 3 + left.columnOffset + 2;
    const rightBoundary = right.column * 3 + right.columnOffset;
    const upperLeft = nodeId(row, leftBoundary);
    const lowerLeft = nodeId(row + 1, leftBoundary);
    const upperRight = nodeId(row, rightBoundary);
    const lowerRight = nodeId(row + 1, rightBoundary);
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
    parent.column * 3 + parent.columnOffset + Math.floor(random() * 2);
  const upperFirst = nodeId(upper.row * 2 + 1, column);
  const upperLast = nodeId(upper.row * 2 + 1, column + 1);
  const lowerFirst = nodeId(lower.row * 2, column);
  const lowerLast = nodeId(lower.row * 2, column + 1);
  const parentIsUpper = parent === upper;
  return {
    hostEdge: parentIsUpper ? [upperFirst, upperLast] : [lowerFirst, lowerLast],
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

function spliceCycleIntoPath(
  path: readonly string[],
  cycle: readonly string[],
  splice: CycleSpliceInterface,
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
): string[] {
  const pathSet = new Set(path);
  if (
    pathSet.size !== path.length ||
    cycle.length === 0 ||
    new Set(cycle).size !== cycle.length ||
    cycle.some((node) => pathSet.has(node))
  ) {
    throw new Error("A cycle splice requires disjoint simple components.");
  }
  const edgeExists = (first: string, second: string) =>
    adjacency.get(first)?.has(second) ?? false;
  const hostIndex = path.findIndex(
    (node, index) =>
      index < path.length - 1 &&
      canonicalEdge(node, path[index + 1] ?? "") ===
        canonicalEdge(splice.hostEdge[0], splice.hostEdge[1]),
  );
  if (hostIndex < 0) {
    throw new Error(
      "The selected cycle splice host edge is absent from the path.",
    );
  }
  const cycleEdgeIndex = cycle.indexOf(splice.cycleEdge[0]);
  if (
    cycleEdgeIndex < 0 ||
    (cycle[(cycleEdgeIndex + 1) % cycle.length] !== splice.cycleEdge[1] &&
      cycle[(cycleEdgeIndex - 1 + cycle.length) % cycle.length] !==
        splice.cycleEdge[1])
  ) {
    throw new Error("The selected cycle splice edge is absent from the cycle.");
  }

  const hostFirst = path[hostIndex];
  const hostLast = path[hostIndex + 1];
  if (!hostFirst || !hostLast) {
    throw new Error("The selected cycle splice has incomplete host endpoints.");
  }
  const firstPair = splice.matchingPairs.find(([host]) => host === hostFirst);
  const lastPair = splice.matchingPairs.find(([host]) => host === hostLast);
  if (!firstPair || !lastPair) {
    throw new Error(
      "The cycle splice interfaces do not match the path orientation.",
    );
  }
  const cycleFirst = firstPair[1];
  const cycleLast = lastPair[1];
  if (
    canonicalEdge(cycleFirst, cycleLast) !==
      canonicalEdge(splice.cycleEdge[0], splice.cycleEdge[1]) ||
    !edgeExists(hostFirst, hostLast) ||
    !edgeExists(splice.cycleEdge[0], splice.cycleEdge[1]) ||
    splice.matchingPairs.some(([host, cell]) => !edgeExists(host, cell))
  ) {
    throw new Error("A cycle splice uses an unavailable adjacency interface.");
  }

  const firstCycleIndex = cycle.indexOf(cycleFirst);
  const forwardNeighbor = cycle[(firstCycleIndex + 1) % cycle.length];
  const backwardNeighbor =
    cycle[(firstCycleIndex - 1 + cycle.length) % cycle.length];
  if (forwardNeighbor !== cycleLast && backwardNeighbor !== cycleLast) {
    throw new Error("A cycle splice must remove an actual cycle edge.");
  }
  const step = forwardNeighbor === cycleLast ? -1 : 1;
  const arc = [cycleFirst];
  let cycleIndex = (firstCycleIndex + step + cycle.length) % cycle.length;
  while (cycle[cycleIndex] !== cycleLast) {
    arc.push(cycle[cycleIndex] ?? "");
    cycleIndex = (cycleIndex + step + cycle.length) % cycle.length;
  }
  arc.push(cycleLast);
  if (arc.length !== cycle.length || arc.some((node) => !node)) {
    throw new Error("Removing one cycle edge did not produce a spanning path.");
  }

  const result = [
    ...path.slice(0, hostIndex + 1),
    ...arc,
    ...path.slice(hostIndex + 1),
  ];
  if (
    result.length !== path.length + cycle.length ||
    new Set(result).size !== result.length ||
    result[0] !== path[0] ||
    result[result.length - 1] !== path[path.length - 1]
  ) {
    throw new Error(
      "A cycle splice did not preserve the spanning path invariant.",
    );
  }
  return result;
}

interface MixedCycleTile {
  row: number;
  column: number;
  columnOffset: number;
  width: 2 | 3;
}

function mixedCycleTileWidths(width: number): Array<2 | 3> | null {
  if (width < 2) return null;
  const twoTileCount = width % 3 === 1 ? 2 : width % 3 === 2 ? 1 : 0;
  const threeTileCount = (width - 2 * twoTileCount) / 3;
  const widths: Array<2 | 3> = [];
  for (let index = 0; index < threeTileCount; index += 1) widths.push(3);
  for (let index = 0; index < twoTileCount; index += 1) widths.push(2);
  return widths;
}

function mixedCycleTile(
  row: number,
  column: number,
  columnOffset: number,
  width: 2 | 3,
): MixedCycleTile {
  return { row, column, columnOffset, width };
}

function mixedTilePerimeterCycle(tile: MixedCycleTile): string[] {
  const firstRow = tile.row * 2;
  return [
    ...Array.from({ length: tile.width }, (_, index) =>
      nodeId(firstRow, tile.columnOffset + index),
    ),
    ...Array.from({ length: tile.width }, (_, index) =>
      nodeId(firstRow + 1, tile.columnOffset + tile.width - 1 - index),
    ),
  ];
}

function mixedTileCycleTree(
  tileRows: number,
  columnWidths: readonly (2 | 3)[],
  root: MixedCycleTile,
  baseColumn: number,
  random: () => number,
): Array<{ parent: MixedCycleTile; child: MixedCycleTile }> {
  const offsets = columnWidths.map((_, column) =>
    columnWidths
      .slice(0, column)
      .reduce((total, width) => total + width, baseColumn),
  );
  const tileAt = (row: number, column: number) => {
    const columnOffset = offsets[column];
    const width = columnWidths[column];
    if (columnOffset === undefined || width === undefined) {
      throw new Error("A mixed-width cycle tile is outside its partition.");
    }
    return mixedCycleTile(row, column, columnOffset, width);
  };
  const tileKey = (tile: MixedCycleTile) => `${tile.row},${tile.column}`;
  const visited = new Set([tileKey(root)]);
  const tree: Array<{ parent: MixedCycleTile; child: MixedCycleTile }> = [];
  const frontier: Array<{ parent: MixedCycleTile; child: MixedCycleTile }> = [];
  const addFrontier = (tile: MixedCycleTile) => {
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
        column < columnWidths.length &&
        !visited.has(key)
      ) {
        frontier.push({ parent: tile, child: tileAt(row, column) });
      }
    }
  };
  addFrontier(root);
  while (visited.size < tileRows * columnWidths.length) {
    if (frontier.length === 0) {
      throw new Error(
        "The mixed-width cycle-tree frontier emptied prematurely.",
      );
    }
    const index = Math.floor(random() * frontier.length);
    const [edge] = frontier.splice(index, 1);
    if (!edge) {
      throw new Error("The mixed-width cycle tree selected no edge.");
    }
    const key = tileKey(edge.child);
    if (visited.has(key)) continue;
    visited.add(key);
    tree.push(edge);
    addFrontier(edge.child);
  }
  if (tree.length !== tileRows * columnWidths.length - 1) {
    throw new Error("The mixed-width cycle tree is not spanning.");
  }
  return tree;
}

function mixedTileSpliceInterface(
  parent: MixedCycleTile,
  child: MixedCycleTile,
  random: () => number,
): CycleSpliceInterface {
  if (parent.row === child.row) {
    const left = parent.column < child.column ? parent : child;
    const right = parent.column < child.column ? child : parent;
    const row = parent.row * 2;
    const leftBoundary = left.columnOffset + left.width - 1;
    const rightBoundary = right.columnOffset;
    const upperLeft = nodeId(row, leftBoundary);
    const lowerLeft = nodeId(row + 1, leftBoundary);
    const upperRight = nodeId(row, rightBoundary);
    const lowerRight = nodeId(row + 1, rightBoundary);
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
  const upperFirst = nodeId(upper.row * 2 + 1, column);
  const upperLast = nodeId(upper.row * 2 + 1, column + 1);
  const lowerFirst = nodeId(lower.row * 2, column);
  const lowerLast = nodeId(lower.row * 2, column + 1);
  const parentIsUpper = parent === upper;
  return {
    hostEdge: parentIsUpper ? [upperFirst, upperLast] : [lowerFirst, lowerLast],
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

function narrowRandomizedPathCycleHamiltonPath(
  nodeIds: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  start: string,
  end: string,
  seed: string,
): string[] | null {
  const coordinates = nodeIds.map((id) => {
    const match = /^node-(\d+)-(\d+)$/.exec(id);
    return match
      ? { id, row: Number(match[1]), column: Number(match[2]) }
      : null;
  });
  if (coordinates.some((coordinate) => coordinate === null)) return null;
  const rows = Math.max(...coordinates.map((cell) => cell?.row ?? -1)) + 1;
  const columns =
    Math.max(...coordinates.map((cell) => cell?.column ?? -1)) + 1;
  if (
    rows < 4 ||
    rows % 2 !== 0 ||
    columns % 2 !== 1 ||
    rows * columns !== nodeIds.length ||
    new Set(nodeIds).size !== nodeIds.length
  ) {
    return null;
  }
  const nodeSet = new Set(nodeIds);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const current = nodeId(row, column);
      if (!nodeSet.has(current)) return null;
      if (
        (column + 1 < columns &&
          !adjacency.get(current)?.has(nodeId(row, column + 1))) ||
        (row + 1 < rows &&
          !adjacency.get(current)?.has(nodeId(row + 1, column)))
      ) {
        return null;
      }
    }
  }

  const startMatch = /^node-(\d+)-(\d+)$/.exec(start);
  const endMatch = /^node-(\d+)-(\d+)$/.exec(end);
  if (!startMatch || !endMatch) return null;
  const startRow = Number(startMatch[1]);
  const startColumn = Number(startMatch[2]);
  const endRow = Number(endMatch[1]);
  if (
    startColumn !== Math.floor(columns / 2) ||
    Number(endMatch[2]) !== startColumn ||
    (startRow !== 0 && startRow !== rows - 1) ||
    endRow !== rows - 1 - startRow
  ) {
    return null;
  }

  const sideWidth = (columns - 5) / 2;
  const baseTileWidths = mixedCycleTileWidths(sideWidth);
  if (!baseTileWidths || !Number.isInteger(sideWidth)) return null;
  const stripStart = sideWidth;
  const stripCenter = 2;
  const stripStartId = nodeId(startRow, stripCenter);
  const stripEndId = nodeId(endRow, stripCenter);
  const stripNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: 5 }, (_, column) => nodeId(row, column)),
  ).flat();
  const stripSeed = deriveCandidateSeed(`${seed}:endpoint-strip`, 0);
  const endpointStripPath = rectangularHamiltonPath(
    stripNodeIds,
    stripStartId,
    stripEndId,
    stripSeed,
  );
  if (!endpointStripPath) return null;
  const random = seededRandom(`${seed}:narrow-path-cycle-splice`);
  let stripPath = improvePathWinding(
    endpointStripPath.map((id) => {
      const match = /^node-(\d+)-(\d+)$/.exec(id);
      if (!match) {
        throw new Error("The narrow endpoint strip produced a malformed ID.");
      }
      return nodeId(Number(match[1]), Number(match[2]) + stripStart);
    }),
    adjacency,
    stripSeed,
  );
  const tileRows = rows / 2;
  for (const side of ["left", "right"] as const) {
    const tileWidths = [...baseTileWidths];
    for (let index = tileWidths.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      const currentWidth = tileWidths[index];
      const otherWidth = tileWidths[swapIndex];
      if (currentWidth === undefined || otherWidth === undefined) {
        throw new Error("The mixed-width cycle partition cannot be shuffled.");
      }
      [tileWidths[index], tileWidths[swapIndex]] = [otherWidth, currentWidth];
    }
    const hostColumn = side === "left" ? stripStart : stripStart + 4;
    const availableRootRows: number[] = [];
    for (let tileRow = 0; tileRow < tileRows; tileRow += 1) {
      const upper = nodeId(tileRow * 2, hostColumn);
      const lower = nodeId(tileRow * 2 + 1, hostColumn);
      if (
        adjacency.get(upper)?.has(lower) &&
        stripPath.some(
          (node, index) =>
            index < stripPath.length - 1 &&
            canonicalEdge(node, stripPath[index + 1] ?? "") ===
              canonicalEdge(upper, lower),
        )
      ) {
        availableRootRows.push(tileRow);
      }
    }
    if (availableRootRows.length === 0) return null;
    const rootRow =
      availableRootRows[Math.floor(random() * availableRootRows.length)];
    if (rootRow === undefined) return null;
    const baseColumn = side === "left" ? 0 : stripStart + 5;
    const rootColumn = side === "left" ? tileWidths.length - 1 : 0;
    const offsets = tileWidths.map((_, column) =>
      tileWidths
        .slice(0, column)
        .reduce((total, width) => total + width, baseColumn),
    );
    const rootOffset = offsets[rootColumn];
    const rootWidth = tileWidths[rootColumn];
    if (rootOffset === undefined || rootWidth === undefined) return null;
    const root = mixedCycleTile(rootRow, rootColumn, rootOffset, rootWidth);
    const cycle = mixedTilePerimeterCycle(root);
    const cycleColumn = side === "left" ? stripStart - 1 : stripStart + 5;
    const hostUpper = nodeId(rootRow * 2, hostColumn);
    const hostLower = nodeId(rootRow * 2 + 1, hostColumn);
    const cycleUpper = nodeId(rootRow * 2, cycleColumn);
    const cycleLower = nodeId(rootRow * 2 + 1, cycleColumn);
    stripPath = spliceCycleIntoPath(
      stripPath,
      cycle,
      {
        hostEdge: [hostUpper, hostLower],
        cycleEdge: [cycleUpper, cycleLower],
        matchingPairs: [
          [hostUpper, cycleUpper],
          [hostLower, cycleLower],
        ],
      },
      adjacency,
    );

    for (const { parent, child } of mixedTileCycleTree(
      tileRows,
      tileWidths,
      root,
      baseColumn,
      random,
    )) {
      stripPath = spliceCycleIntoPath(
        stripPath,
        mixedTilePerimeterCycle(child),
        mixedTileSpliceInterface(parent, child, random),
        adjacency,
      );
    }
  }
  return stripPath.length === nodeIds.length &&
    new Set(stripPath).size === nodeIds.length &&
    stripPath[0] === start &&
    stripPath[stripPath.length - 1] === end &&
    stripPath.every(
      (node, index) =>
        index === stripPath.length - 1 ||
        adjacency.get(node)?.has(stripPath[index + 1] ?? "") === true,
    )
    ? stripPath
    : null;
}

function randomizedPathCycleHamiltonPath(
  nodeIds: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  start: string,
  end: string,
  seed: string,
): string[] | null {
  const coordinates = nodeIds.map((id) => {
    const match = /^node-(\d+)-(\d+)$/.exec(id);
    return match
      ? { id, row: Number(match[1]), column: Number(match[2]) }
      : null;
  });
  if (coordinates.some((coordinate) => coordinate === null)) return null;
  const rows = Math.max(...coordinates.map((cell) => cell?.row ?? -1)) + 1;
  const columns =
    Math.max(...coordinates.map((cell) => cell?.column ?? -1)) + 1;
  if (
    rows < 4 ||
    rows % 2 !== 0 ||
    columns % 2 !== 1 ||
    rows * columns !== nodeIds.length ||
    new Set(nodeIds).size !== nodeIds.length
  ) {
    return null;
  }
  const nodeSet = new Set(nodeIds);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (!nodeSet.has(nodeId(row, column))) return null;
    }
  }

  const startMatch = /^node-(\d+)-(\d+)$/.exec(start);
  const endMatch = /^node-(\d+)-(\d+)$/.exec(end);
  if (!startMatch || !endMatch) return null;
  const startRow = Number(startMatch[1]);
  const startColumn = Number(startMatch[2]);
  const endRow = Number(endMatch[1]);
  if (
    startColumn !== Math.floor(columns / 2) ||
    Number(endMatch[2]) !== startColumn ||
    (startRow !== 0 && startRow !== rows - 1) ||
    endRow !== rows - 1 - startRow
  ) {
    return null;
  }

  let stripWidth = 5;
  while (stripWidth <= columns && (columns - stripWidth) % 6 !== 0) {
    stripWidth += 2;
  }
  if (stripWidth > columns) return null;
  const sideWidth = (columns - stripWidth) / 2;
  if (!Number.isInteger(sideWidth) || sideWidth < 3 || sideWidth % 3 !== 0) {
    return null;
  }

  const stripStart = sideWidth;
  const stripCenter = Math.floor(stripWidth / 2);
  const stripStartId = nodeId(startRow, stripCenter);
  const stripEndId = nodeId(endRow, stripCenter);
  const stripNodeIds = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: stripWidth }, (_, column) => nodeId(row, column)),
  ).flat();
  const stripSeed = deriveCandidateSeed(`${seed}:endpoint-strip`, 0);
  const endpointStripPath = rectangularHamiltonPath(
    stripNodeIds,
    stripStartId,
    stripEndId,
    stripSeed,
  );
  if (!endpointStripPath) return null;
  let stripPath = improvePathWinding(
    endpointStripPath,
    adjacency,
    stripSeed,
  ).map((id) => {
    const match = /^node-(\d+)-(\d+)$/.exec(id);
    if (!match) {
      throw new Error("The endpoint strip produced a malformed node ID.");
    }
    return nodeId(Number(match[1]), Number(match[2]) + stripStart);
  });

  const random = seededRandom(`${seed}:random-path-cycle-splice`);
  const tileRows = rows / 2;
  const tileColumns = sideWidth / 3;
  for (const side of ["left", "right"] as const) {
    const hostColumn =
      side === "left" ? stripStart : stripStart + stripWidth - 1;
    const availableRootRows: number[] = [];
    for (let tileRow = 0; tileRow < tileRows; tileRow += 1) {
      const upper = nodeId(tileRow * 2, hostColumn);
      const lower = nodeId(tileRow * 2 + 1, hostColumn);
      if (
        adjacency.get(upper)?.has(lower) &&
        stripPath.some(
          (node, index) =>
            index < stripPath.length - 1 &&
            canonicalEdge(node, stripPath[index + 1] ?? "") ===
              canonicalEdge(upper, lower),
        )
      ) {
        availableRootRows.push(tileRow);
      }
    }
    if (availableRootRows.length === 0) return null;
    const rootRow =
      availableRootRows[Math.floor(random() * availableRootRows.length)];
    if (rootRow === undefined) return null;
    const rightColumnOffset = stripStart + stripWidth;
    const root: CycleTile = {
      row: rootRow,
      column: side === "left" ? tileColumns - 1 : 0,
      columnOffset: side === "left" ? 0 : rightColumnOffset,
    };
    const cycle = tilePerimeterCycle(root);
    const cycleColumn =
      side === "left" ? stripStart - 1 : stripStart + stripWidth;
    const hostUpper = nodeId(rootRow * 2, hostColumn);
    const hostLower = nodeId(rootRow * 2 + 1, hostColumn);
    const cycleUpper = nodeId(rootRow * 2, cycleColumn);
    const cycleLower = nodeId(rootRow * 2 + 1, cycleColumn);
    stripPath = spliceCycleIntoPath(
      stripPath,
      cycle,
      {
        hostEdge: [hostUpper, hostLower],
        cycleEdge: [cycleUpper, cycleLower],
        matchingPairs: [
          [hostUpper, cycleUpper],
          [hostLower, cycleLower],
        ],
      },
      adjacency,
    );

    for (const { parent, child } of tileCycleTree(
      tileRows,
      tileColumns,
      root,
      random,
    )) {
      const childCycle = tilePerimeterCycle(child);
      const splice = tileCycleSpliceInterface(parent, child, random);
      stripPath = spliceCycleIntoPath(stripPath, childCycle, splice, adjacency);
    }
  }

  if (
    stripPath.length !== nodeIds.length ||
    new Set(stripPath).size !== nodeIds.length ||
    stripPath[0] !== start ||
    stripPath[stripPath.length - 1] !== end ||
    stripPath.some(
      (node, index) =>
        index < stripPath.length - 1 &&
        !adjacency.get(node)?.has(stripPath[index + 1] ?? ""),
    )
  ) {
    throw new Error(
      "Randomized path-cycle construction violated its final path invariant.",
    );
  }
  return stripPath;
}

function rectangularBoundaryPath(
  rows: number,
  columns: number,
  start: string,
  end: string,
  seed: string,
): string[] | null {
  const startMatch = /^node-(\d+)-(\d+)$/.exec(start);
  const endMatch = /^node-(\d+)-(\d+)$/.exec(end);
  if (!startMatch || !endMatch || rows < 4 || rows % 2 !== 0) return null;
  const startRow = Number(startMatch[1]);
  const startColumn = Number(startMatch[2]);
  const endRow = Number(endMatch[1]);
  const endColumn = Number(endMatch[2]);
  if (
    startColumn !== endColumn ||
    (startRow !== 0 && startRow !== rows - 1) ||
    endRow !== rows - 1 - startRow ||
    startColumn < 2 ||
    columns - startColumn - 1 < 2
  ) {
    return null;
  }

  const idAt = (row: number, column: number) => `node-${row}-${column}`;
  const path = Array.from({ length: rows }, (_, row) => idAt(row, startColumn));
  const insertCycleDetour = (
    offset: number,
    width: number,
    innerSide: "left" | "right",
    attachColumn: number,
    verticalFlip: boolean,
    label: string,
  ): boolean => {
    const cycle: string[] = [];
    const cycleColumn = (column: number) =>
      offset + (innerSide === "left" ? column : width - 1 - column);
    const cycleRow = (row: number) => (verticalFlip ? rows - 1 - row : row);
    for (let row = 0; row < rows; row += 1) {
      cycle.push(idAt(cycleRow(row), cycleColumn(0)));
    }
    for (let column = 1; column < width; column += 1) {
      cycle.push(idAt(cycleRow(rows - 1), cycleColumn(column)));
    }
    for (let row = rows - 2; row >= 0; row -= 1) {
      const columnsInRow = Array.from(
        { length: width - 1 },
        (_, index) => index + 1,
      );
      if (row % 2 === 0) columnsInRow.reverse();
      for (const column of columnsInRow) {
        cycle.push(idAt(cycleRow(row), cycleColumn(column)));
      }
    }

    const innerColumn = cycleColumn(0);
    const random = seededRandom(`${seed}:rectangular-detour:${label}`);
    const preferredRow = Math.floor((rows - 1) / 2);
    const firstRow = Math.max(
      0,
      Math.min(rows - 2, preferredRow + Math.floor(random() * 9) - 4),
    );
    for (let offsetRow = 0; offsetRow < rows - 1; offsetRow += 1) {
      const row = (firstRow + offsetRow) % (rows - 1);
      const upper = idAt(row, attachColumn);
      const lower = idAt(row + 1, attachColumn);
      const edgeIndex = path.findIndex(
        (id, index) =>
          (id === upper && path[index + 1] === lower) ||
          (id === lower && path[index + 1] === upper),
      );
      if (edgeIndex < 0) continue;

      const innerUpper = idAt(row, innerColumn);
      const innerLower = idAt(row + 1, innerColumn);
      const upperIndex = cycle.indexOf(innerUpper);
      const lowerIndex = cycle.indexOf(innerLower);
      if (upperIndex < 0 || lowerIndex < 0) continue;
      const nextIndex = (upperIndex + 1) % cycle.length;
      const previousIndex = (upperIndex - 1 + cycle.length) % cycle.length;
      const step =
        cycle[nextIndex] === innerLower
          ? -1
          : cycle[previousIndex] === innerLower
            ? 1
            : 0;
      if (step === 0) continue;

      const detour = [innerUpper];
      let cycleIndex = upperIndex;
      while (cycleIndex !== lowerIndex) {
        cycleIndex = (cycleIndex + step + cycle.length) % cycle.length;
        detour.push(cycle[cycleIndex] ?? "");
      }
      if (detour.some((id) => !id)) continue;
      if (path[edgeIndex] === lower) detour.reverse();
      path.splice(edgeIndex + 1, 0, ...detour);
      return true;
    }
    return false;
  };

  const bands = (width: number) => {
    const remainder = width % 3;
    const result = Array.from(
      { length: Math.floor(width / 3) + Number(remainder > 0) },
      () => 3,
    );
    if (remainder === 1) {
      result[Math.floor(result.length / 3)] = 2;
      result[Math.floor((2 * result.length) / 3)] = 2;
    } else if (remainder === 2) {
      result[Math.floor(result.length / 2)] = 2;
    }
    return result;
  };
  for (const side of ["left", "right"] as const) {
    const widths = bands(
      side === "left" ? startColumn : columns - startColumn - 1,
    );
    let covered = 0;
    for (const [index, width] of widths.entries()) {
      const offset =
        side === "left"
          ? startColumn - covered - width
          : startColumn + 1 + covered;
      if (
        !insertCycleDetour(
          offset,
          width,
          side === "left" ? "right" : "left",
          startColumn + (side === "left" ? -covered : covered),
          (index + Number(side === "right")) % 2 === 1,
          `${side}:${index}`,
        )
      ) {
        return null;
      }
      covered += width;
    }
  }
  return startRow === 0 ? path : path.reverse();
}

function direction(
  from: Pick<TopologyNode, "row" | "column">,
  to: Pick<TopologyNode, "row" | "column">,
): readonly [number, number] {
  return [to.row - from.row, to.column - from.column];
}

function isTurningAt(
  path: readonly string[],
  index: number,
  nodeById: ReadonlyMap<string, Pick<TopologyNode, "row" | "column">>,
  reverseRange?: readonly [number, number],
): boolean {
  if (index <= 0 || index >= path.length - 1) return false;
  const valueAt = (position: number) => {
    if (
      reverseRange &&
      position >= reverseRange[0] &&
      position <= reverseRange[1]
    ) {
      return path[reverseRange[1] - (position - reverseRange[0])];
    }
    return path[position];
  };
  const previous = nodeById.get(valueAt(index - 1) ?? "");
  const current = nodeById.get(valueAt(index) ?? "");
  const next = nodeById.get(valueAt(index + 1) ?? "");
  if (!previous || !current || !next) return false;
  const incoming = direction(previous, current);
  const outgoing = direction(current, next);
  return incoming[0] !== outgoing[0] || incoming[1] !== outgoing[1];
}

function turningGain(
  path: readonly string[],
  indices: readonly number[],
  nodeById: ReadonlyMap<string, Pick<TopologyNode, "row" | "column">>,
  valueAt: (position: number) => string | undefined,
): number {
  const isTurning = (index: number) => {
    if (index <= 0 || index >= path.length - 1) return false;
    const previous = nodeById.get(valueAt(index - 1) ?? "");
    const current = nodeById.get(valueAt(index) ?? "");
    const next = nodeById.get(valueAt(index + 1) ?? "");
    if (!previous || !current || !next) return false;
    const incoming = direction(previous, current);
    const outgoing = direction(current, next);
    return incoming[0] !== outgoing[0] || incoming[1] !== outgoing[1];
  };
  const affected = new Set(indices);
  let before = 0;
  let after = 0;
  for (const index of affected) {
    before += Number(isTurningAt(path, index, nodeById));
    after += Number(isTurning(index));
  }
  return after - before;
}

function improvePathWinding(
  initialPath: readonly string[],
  adjacency: Map<string, Map<string, TopologyCellInterface>>,
  seed: string,
): string[] {
  const path = [...initialPath];
  const nodeById = new Map(
    path.map((id) => {
      const [, row, column] = id.split("-");
      return [id, { row: Number(row), column: Number(column) }];
    }),
  );
  if (
    nodeById.size !== path.length ||
    [...nodeById.values()].some(
      (node) =>
        !Number.isSafeInteger(node.row) || !Number.isSafeInteger(node.column),
    )
  ) {
    return path;
  }
  let initialTurns = 0;
  for (let index = 1; index < path.length - 1; index += 1) {
    initialTurns += Number(isTurningAt(path, index, nodeById));
  }
  if (initialTurns >= (path.length - 2) * 0.9) return path;

  const random = seededRandom(`${seed}:winding-repair`);
  const maximumMoves = Math.min(256, Math.max(16, Math.floor(path.length / 8)));
  const visitedPaths = new Set([path.join("|")]);
  let neutralMoves = 0;
  const maximumNeutralMoves = Math.min(
    64,
    Math.max(8, Math.floor(path.length / 32)),
  );
  for (let move = 0; move < maximumMoves && path.length >= 4; move += 1) {
    const indexById = new Map(path.map((id, index) => [id, index]));
    let bestGain = 0;
    let bestMove:
      | { kind: "two"; firstEdge: number; secondEdge: number }
      | {
          kind: "three";
          firstEdge: number;
          secondEdge: number;
          thirdEdge: number;
        }
      | null = null;
    let bestTieRank = Number.POSITIVE_INFINITY;
    const neutralMovesAvailable: Array<{
      firstEdge: number;
      secondEdge: number;
      tieRank: number;
    }> = [];
    for (let firstEdge = 0; firstEdge < path.length - 2; firstEdge += 1) {
      const first = path[firstEdge];
      const firstNext = path[firstEdge + 1];
      if (!first || !firstNext) continue;
      for (const second of adjacency.get(first)?.keys() ?? []) {
        const secondEdge = indexById.get(second);
        if (
          secondEdge === undefined ||
          secondEdge < firstEdge + 2 ||
          secondEdge >= path.length - 1
        ) {
          continue;
        }
        const secondNext = path[secondEdge + 1];
        if (!secondNext || !adjacency.get(firstNext)?.has(secondNext)) continue;

        const gain = turningGain(
          path,
          [firstEdge, firstEdge + 1, secondEdge, secondEdge + 1],
          nodeById,
          (position) =>
            position >= firstEdge + 1 && position <= secondEdge
              ? path[secondEdge - (position - firstEdge - 1)]
              : path[position],
        );
        const tieRank = random();
        if (gain > bestGain || (gain === bestGain && tieRank < bestTieRank)) {
          bestGain = gain;
          bestMove = { kind: "two", firstEdge, secondEdge };
          bestTieRank = tieRank;
        }
        if (gain === 0) {
          neutralMovesAvailable.push({ firstEdge, secondEdge, tieRank });
        }
      }

      for (const secondId of adjacency.get(first)?.keys() ?? []) {
        const secondEdge = indexById.get(secondId);
        if (
          secondEdge === undefined ||
          secondEdge < firstEdge + 2 ||
          secondEdge >= path.length - 3
        ) {
          continue;
        }
        const secondNext = path[secondEdge + 1];
        if (!secondNext) continue;
        for (const thirdId of adjacency.get(firstNext)?.keys() ?? []) {
          const thirdEdge = indexById.get(thirdId);
          if (
            thirdEdge === undefined ||
            thirdEdge < secondEdge + 2 ||
            thirdEdge >= path.length - 1
          ) {
            continue;
          }
          const third = path[thirdEdge];
          const thirdNext = path[thirdEdge + 1];
          if (
            !third ||
            !thirdNext ||
            !adjacency.get(secondNext)?.has(thirdNext)
          ) {
            continue;
          }
          const gain = turningGain(
            path,
            [
              firstEdge,
              firstEdge + 1,
              secondEdge,
              secondEdge + 1,
              thirdEdge,
              thirdEdge + 1,
            ],
            nodeById,
            (position) => {
              if (position >= firstEdge + 1 && position <= secondEdge) {
                return path[secondEdge - (position - firstEdge - 1)];
              }
              if (position >= secondEdge + 1 && position <= thirdEdge) {
                return path[thirdEdge - (position - secondEdge - 1)];
              }
              return path[position];
            },
          );
          const tieRank = random();
          if (gain > bestGain || (gain === bestGain && tieRank < bestTieRank)) {
            bestGain = gain;
            bestMove = {
              kind: "three",
              firstEdge,
              secondEdge,
              thirdEdge,
            };
            bestTieRank = tieRank;
          }
        }
      }
    }
    if (bestGain <= 0) {
      if (
        neutralMoves >= maximumNeutralMoves ||
        neutralMovesAvailable.length === 0
      ) {
        break;
      }
      neutralMovesAvailable.sort((left, right) => left.tieRank - right.tieRank);
      let foundNewPath = false;
      for (const candidate of neutralMovesAvailable) {
        path.splice(
          candidate.firstEdge + 1,
          candidate.secondEdge - candidate.firstEdge,
          ...path
            .slice(candidate.firstEdge + 1, candidate.secondEdge + 1)
            .reverse(),
        );
        const key = path.join("|");
        if (!visitedPaths.has(key)) {
          visitedPaths.add(key);
          neutralMoves += 1;
          foundNewPath = true;
          break;
        }
        path.splice(
          candidate.firstEdge + 1,
          candidate.secondEdge - candidate.firstEdge,
          ...path
            .slice(candidate.firstEdge + 1, candidate.secondEdge + 1)
            .reverse(),
        );
      }
      if (!foundNewPath) break;
      continue;
    }
    if (!bestMove) break;
    if (bestMove.kind === "two") {
      path.splice(
        bestMove.firstEdge + 1,
        bestMove.secondEdge - bestMove.firstEdge,
        ...path
          .slice(bestMove.firstEdge + 1, bestMove.secondEdge + 1)
          .reverse(),
      );
    } else {
      const firstSegment = path
        .slice(bestMove.firstEdge + 1, bestMove.secondEdge + 1)
        .reverse();
      const secondSegment = path
        .slice(bestMove.secondEdge + 1, bestMove.thirdEdge + 1)
        .reverse();
      path.splice(
        bestMove.firstEdge + 1,
        bestMove.thirdEdge - bestMove.firstEdge,
        ...firstSegment,
        ...secondSegment,
      );
    }
    visitedPaths.add(path.join("|"));
  }
  return path;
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
    gridNodeIds.some((row) => row.length !== columns)
  ) {
    return {
      mode: request.mode,
      seed,
      nodes: [],
      edges: [],
      gridNodeIds,
      generationIssue:
        "Reserved topology cells do not form a complete valid allocation.",
      generationStatus: "proven-infeasible",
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
        generationStatus: "proven-infeasible",
      };
    }
    const directPath =
      sequence.every(
        (id, index) =>
          index === 0 || adjacency.get(sequence[index - 1])?.has(id),
      ) &&
      sequence[0] === start &&
      sequence[sequence.length - 1] === end
        ? {
            path: improvePathWinding(sequence, adjacency, seed),
            status: "unresolved" as const,
          }
        : null;
    const hasContractedNode = nodes.some((node) => node.kind === "chamber");
    // Keep contracted-graph search order stable across candidate seeds; seed
    // still controls path-preserving winding after a route is found.
    const chamberSearchSeed = hasContractedNode
      ? CHAMBER_HAMILTON_SEARCH_SEED
      : seed;
    const pathResult =
      directPath && hasContractedNode
        ? directPath
        : createHamiltonPath(
            nodes.map((node) => node.id),
            adjacency,
            start,
            end,
            chamberSearchSeed,
            seed,
          );
    if (!pathResult.path) {
      return {
        mode: request.mode,
        seed,
        nodes,
        edges: [],
        gridNodeIds,
        generationIssue:
          "A deterministic single-route topology could not be established for the reserved chamber layout.",
        generationStatus: pathResult.status,
      };
    }
    for (let index = 0; index < pathResult.path.length - 1; index += 1) {
      const from = pathResult.path[index];
      const to = pathResult.path[index + 1];
      const [first, second] = [from, to].sort();
      const interfaceCells = adjacency.get(from)?.get(to);
      edges.push({
        id: `edge-${first}-${second}`,
        from: first,
        to: second,
        kind: "unicursal",
        ...(interfaceCells ? { interface: interfaceCells } : {}),
      });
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
        generationStatus: "proven-infeasible",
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
        generationStatus: "proven-infeasible",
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
        generationStatus: "proven-infeasible",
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
      generationStatus: "proven-infeasible",
    };
  }

  return {
    mode: request.mode,
    seed,
    nodes,
    edges,
    gridNodeIds,
  };
}
