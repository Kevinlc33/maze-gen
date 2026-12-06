const GEOMETRY_EPSILON = 1e-7;
const MAX_REGION_INTERVALS = 2_000_000;
const MAX_SELECTIONS = 16_384;

const CATEGORY_FACTORS = {
  standard: 2,
  larger: 3,
  grand: 4,
};

function cellKey(cell) {
  return `${cell.row},${cell.column}`;
}

function compareNumbers(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function cellsById(allocation) {
  const result = new Map();
  for (let row = 0; row < allocation.gridNodeIds.length; row += 1) {
    for (
      let column = 0;
      column < (allocation.gridNodeIds[row]?.length ?? 0);
      column += 1
    ) {
      const id = allocation.gridNodeIds[row][column];
      if (!id) continue;
      if (result.has(id)) return null;
      result.set(id, { row, column });
    }
  }
  return result;
}

function physicalGridPath(topology, allocation) {
  if (
    topology.generationIssue ||
    topology.nodes.length !== allocation.activeNodeCount ||
    topology.edges.length !== topology.nodes.length - 1
  )
    return { status: "invalid-host-path", reason: "host topology is not a spanning path" };

  const cellById = cellsById(allocation);
  if (!cellById || cellById.size !== topology.nodes.length)
    return { status: "invalid-host-path", reason: "host allocation is not an uncontracted grid" };

  const entranceId = allocation.endpointPlacement.resolved.entrance.nodeId;
  const exitId = allocation.endpointPlacement.resolved.exit.nodeId;
  if (
    entranceId === exitId ||
    !topology.nodes.some((node) => node.id === entranceId) ||
    !topology.nodes.some((node) => node.id === exitId)
  )
    return { status: "invalid-host-path", reason: "fixed endpoints are missing or identical" };

  const adjacency = new Map(topology.nodes.map((node) => [node.id, new Set()]));
  const edgePairs = new Set();
  for (const edge of topology.edges) {
    const pair = [edge.from, edge.to].sort().join("|");
    if (
      edge.from === edge.to ||
      !adjacency.has(edge.from) ||
      !adjacency.has(edge.to) ||
      edgePairs.has(pair)
    )
      return { status: "invalid-host-path", reason: "host path has an invalid or repeated edge" };
    edgePairs.add(pair);
    adjacency.get(edge.from).add(edge.to);
    adjacency.get(edge.to).add(edge.from);
  }

  const path = [entranceId];
  let previous = null;
  while (path.at(-1) !== exitId && path.length <= topology.nodes.length) {
    const current = path.at(-1);
    const next = [...adjacency.get(current)].filter((id) => id !== previous);
    if (next.length !== 1)
      return { status: "invalid-host-path", reason: "host path branches or terminates early" };
    previous = current;
    path.push(next[0]);
  }
  if (
    path.at(-1) !== exitId ||
    path.length !== topology.nodes.length ||
    new Set(path).size !== topology.nodes.length
  )
    return { status: "invalid-host-path", reason: "host path does not cover every active node" };

  for (let index = 1; index < path.length; index += 1) {
    const first = cellById.get(path[index - 1]);
    const second = cellById.get(path[index]);
    if (
      !first ||
      !second ||
      Math.abs(first.row - second.row) + Math.abs(first.column - second.column) !== 1
    )
      return { status: "invalid-host-path", reason: "a host edge lacks an actual grid interface" };
  }
  return { status: "valid", path, cellById };
}

export function uncontractedGridParityObstruction(allocation) {
  const cellById = cellsById(allocation);
  if (!cellById || cellById.size !== allocation.rows * allocation.columns)
    return { proven: false, reason: "allocation is not a complete uncontracted rectangle" };
  const endpoints = [
    allocation.endpointPlacement.resolved.entrance.nodeId,
    allocation.endpointPlacement.resolved.exit.nodeId,
  ].map((id) => cellById.get(id));
  if (endpoints.some((cell) => !cell))
    return { proven: false, reason: "fixed endpoints are missing from the grid" };
  const colorSizes = [0, 0];
  for (const cell of cellById.values())
    colorSizes[(cell.row + cell.column) % 2] += 1;
  const colors = endpoints.map((cell) => (cell.row + cell.column) % 2);
  const pathParitySatisfied =
    cellById.size % 2 === 0
      ? colors[0] !== colors[1]
      : colors[0] === colors[1] &&
        colors[0] === (colorSizes[0] > colorSizes[1] ? 0 : 1);
  return {
    proven: !pathParitySatisfied,
    nodeCount: cellById.size,
    colorClassSizes: colorSizes,
    endpointCoordinates: endpoints,
    endpointColors: colors,
    requiredEndpointColors:
      cellById.size % 2 === 0
        ? "opposite colors"
        : `both color ${(colorSizes[0] > colorSizes[1] ? 0 : 1)}, the majority class`,
    theorem:
      "A Hamilton path in a finite bipartite graph alternates colors; an odd-order rectangular grid requires both endpoints in its larger color class.",
  };
}

export function contractedGridParity(allocation) {
  const cells = allocation.gridNodeIds;
  const adjacency = new Map(
    [...new Set(cells.flat().filter(Boolean))].map((id) => [id, new Set()]),
  );
  for (let row = 0; row < cells.length; row += 1) {
    for (let column = 0; column < (cells[row]?.length ?? 0); column += 1) {
      const id = cells[row][column];
      if (!id) continue;
      for (const [nextRow, nextColumn] of [
        [row + 1, column],
        [row, column + 1],
      ]) {
        const nextId = cells[nextRow]?.[nextColumn];
        if (!nextId || nextId === id) continue;
        adjacency.get(id)?.add(nextId);
        adjacency.get(nextId)?.add(id);
      }
    }
  }

  const edgeCount = [...adjacency.values()].reduce(
    (total, neighbors) => total + neighbors.size,
    0,
  ) / 2;
  const colors = new Map();
  const colorSizes = [0, 0];
  let componentCount = 0;
  for (const start of adjacency.keys()) {
    if (colors.has(start)) continue;
    componentCount += 1;
    colors.set(start, 0);
    const pending = [start];
    while (pending.length > 0) {
      const current = pending.pop();
      const color = colors.get(current);
      colorSizes[color] += 1;
      for (const next of adjacency.get(current)) {
        if (!colors.has(next)) {
          colors.set(next, 1 - color);
          pending.push(next);
        } else if (colors.get(next) === color) {
          return {
            applicable: false,
            bipartite: false,
            nodeCount: adjacency.size,
            edgeCount,
            reason:
              "contracted adjacency contains an odd cycle; rectangular-grid parity does not apply",
          };
        }
      }
    }
  }

  const endpoints = [
    allocation.endpointPlacement.resolved.entrance.nodeId,
    allocation.endpointPlacement.resolved.exit.nodeId,
  ];
  const endpointColors = endpoints.map((id) => colors.get(id) ?? null);
  if (endpointColors.some((color) => color === null))
    return {
      applicable: false,
      bipartite: true,
      nodeCount: adjacency.size,
      edgeCount,
      componentCount,
      connected: componentCount === 1,
      colorClassSizes: colorSizes,
      endpointColors,
      reason: "a resolved endpoint is absent from the contracted graph",
    };

  const pathParitySatisfied =
    adjacency.size % 2 === 0
      ? colorSizes[0] === colorSizes[1] &&
        endpointColors[0] !== endpointColors[1]
      : Math.abs(colorSizes[0] - colorSizes[1]) === 1 &&
        endpointColors[0] === endpointColors[1] &&
      colorSizes[endpointColors[0]] > colorSizes[1 - endpointColors[0]];
  return {
    applicable: true,
    bipartite: true,
    nodeCount: adjacency.size,
    edgeCount,
    componentCount,
    connected: componentCount === 1,
    colorClassSizes: colorSizes,
    endpointColors,
    pathParitySatisfied,
    provenObstruction: !pathParitySatisfied,
    theorem:
      "A Hamilton path in a bipartite graph alternates color classes; even order requires equal classes and opposite-color endpoints, while odd order requires a one-vertex majority class containing both endpoints.",
  };
}

function onIncrement(value, increment) {
  if (increment === null) return true;
  if (!Number.isFinite(increment) || increment <= 0) return false;
  const scaled = value / increment;
  const nearest = Math.round(scaled);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 8;
  return Number.isSafeInteger(nearest) && Math.abs(scaled - nearest) <= tolerance;
}

function cellsTouchingRectangle(allocation, rectangle, expandBy = 0) {
  const halfPitchX =
    (allocation.verticalCorridorWidthMeters + allocation.wallThicknessMeters) / 2;
  const halfPitchY =
    (allocation.horizontalCorridorWidthMeters + allocation.wallThicknessMeters) / 2;
  const minimumX = rectangle.minX - expandBy;
  const maximumX = rectangle.maxX + expandBy;
  const minimumY = rectangle.minY - expandBy;
  const maximumY = rectangle.maxY + expandBy;
  const cells = [];

  for (let row = 0; row < allocation.rowCenters.length; row += 1) {
    const centerY = allocation.rowCenters[row];
    if (
      centerY + halfPitchY <= minimumY + GEOMETRY_EPSILON ||
      centerY - halfPitchY >= maximumY - GEOMETRY_EPSILON
    )
      continue;
    for (let column = 0; column < allocation.columnCenters.length; column += 1) {
      const centerX = allocation.columnCenters[column];
      if (
        centerX + halfPitchX > minimumX + GEOMETRY_EPSILON &&
        centerX - halfPitchX < maximumX - GEOMETRY_EPSILON
      )
        cells.push({ row, column });
    }
  }
  return cells;
}

function sameCellSet(left, right) {
  if (left.length !== right.length) return false;
  const keys = new Set(left.map(cellKey));
  return right.every((cell) => keys.has(cellKey(cell)));
}

function interfaceWidth(allocation, first, second) {
  return first.row === second.row
    ? allocation.horizontalCorridorWidthMeters
    : allocation.verticalCorridorWidthMeters;
}

function makeRegion(allocation, config, path, cellById, start, end, bounds) {
  const rows = bounds.maxRow - bounds.minRow + 1;
  const columns = bounds.maxColumn - bounds.minColumn + 1;
  const topLeftBounds =
    allocation.nodeBoundsById[`node-${bounds.minRow}-${bounds.minColumn}`];
  const topRightBounds =
    allocation.nodeBoundsById[`node-${bounds.minRow}-${bounds.maxColumn}`];
  const bottomLeftBounds =
    allocation.nodeBoundsById[`node-${bounds.maxRow}-${bounds.minColumn}`];
  if (!topLeftBounds || !topRightBounds || !bottomLeftBounds) return null;
  const rectangle = {
    minX: topLeftBounds.minX,
    maxX: topRightBounds.maxX,
    minY: topLeftBounds.minY,
    maxY: bottomLeftBounds.maxY,
  };
  if (
    !Number.isFinite(rectangle.minX) ||
    !Number.isFinite(rectangle.maxX) ||
    !Number.isFinite(rectangle.minY) ||
    !Number.isFinite(rectangle.maxY)
  )
    return null;

  const widthMeters = rectangle.maxX - rectangle.minX;
  const depthMeters = rectangle.maxY - rectangle.minY;
  const areaMetersSquared = widthMeters * depthMeters;
  const ratio = Math.max(widthMeters, depthMeters) / Math.min(widthMeters, depthMeters);
  const firstRoomId = path[start];
  const lastRoomId = path[end];
  const firstOutside = cellById.get(path[start - 1]);
  const firstInside = cellById.get(firstRoomId);
  const lastInside = cellById.get(lastRoomId);
  const lastOutside = cellById.get(path[end + 1]);
  if (!firstOutside || !firstInside || !lastInside || !lastOutside) return null;
  const adjacentWidths = [
    interfaceWidth(allocation, firstOutside, firstInside),
    interfaceWidth(allocation, lastInside, lastOutside),
  ];
  const referenceWidthMeters =
    (adjacentWidths[0] + adjacentWidths[1]) / 2;
  const recognitionWidthMeters = Math.max(...adjacentWidths);
  const footprint = {
    minX: rectangle.minX - allocation.wallThicknessMeters / 2,
    maxX: rectangle.maxX + allocation.wallThicknessMeters / 2,
    minY: rectangle.minY - allocation.wallThicknessMeters / 2,
    maxY: rectangle.maxY + allocation.wallThicknessMeters / 2,
  };
  const selectedCells = [];
  for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
    for (
      let column = bounds.minColumn;
      column <= bounds.maxColumn;
      column += 1
    ) {
      selectedCells.push({ row, column });
    }
  }

  if (
    bounds.minRow <= 0 ||
    bounds.maxRow >= allocation.rows - 1 ||
    bounds.minColumn <= 0 ||
    bounds.maxColumn >= allocation.columns - 1 ||
    start === 0 ||
    end === path.length - 1 ||
    Math.min(widthMeters, depthMeters) + GEOMETRY_EPSILON <
      2 * recognitionWidthMeters ||
    ratio > 2 + GEOMETRY_EPSILON ||
    !onIncrement(widthMeters, config.constructionIncrementMeters) ||
    !onIncrement(depthMeters, config.constructionIncrementMeters) ||
    !onIncrement(rectangle.minX, config.constructionIncrementMeters) ||
    !onIncrement(rectangle.maxX, config.constructionIncrementMeters) ||
    !onIncrement(rectangle.minY, config.constructionIncrementMeters) ||
    !onIncrement(rectangle.maxY, config.constructionIncrementMeters) ||
    footprint.minX < allocation.wallThicknessMeters - GEOMETRY_EPSILON ||
    footprint.maxX >
      allocation.widthMeters - allocation.wallThicknessMeters + GEOMETRY_EPSILON ||
    footprint.minY < allocation.wallThicknessMeters - GEOMETRY_EPSILON ||
    footprint.maxY >
      allocation.depthMeters - allocation.wallThicknessMeters + GEOMETRY_EPSILON
  )
    return null;

  const floorCells = cellsTouchingRectangle(allocation, rectangle);
  const reservedCells = cellsTouchingRectangle(
    allocation,
    rectangle,
    allocation.wallThicknessMeters / 2,
  );
  if (
    !sameCellSet(floorCells, selectedCells) ||
    !sameCellSet(reservedCells, selectedCells)
  )
    return null;

  return {
    start,
    end,
    cells: selectedCells,
    bounds: {
      minRow: bounds.minRow,
      maxRow: bounds.maxRow,
      minColumn: bounds.minColumn,
      maxColumn: bounds.maxColumn,
    },
    rectangle,
    widthMeters,
    depthMeters,
    areaMetersSquared,
    ratio,
    referenceWidthMeters,
    recognitionWidthMeters,
    adjacentWidthsMeters: adjacentWidths,
    pathInterfaceCells: [
      [firstOutside, firstInside],
      [lastInside, lastOutside],
    ],
    reservedCells: selectedCells,
    firstRoomId,
    lastRoomId,
  };
}

function enumerateRegions(allocation, config, path, cellById) {
  const nodeCount = path.length;
  const intervalCount = ((nodeCount - 1) * (nodeCount - 2)) / 2;
  if (intervalCount > MAX_REGION_INTERVALS)
    return { status: "resource-limit", regions: [], examinedIntervals: 0 };

  const regions = [];
  for (let start = 1; start < path.length - 1; start += 1) {
    const first = cellById.get(path[start]);
    if (!first) continue;
    let minRow = first.row;
    let maxRow = first.row;
    let minColumn = first.column;
    let maxColumn = first.column;
    for (let end = start; end < path.length - 1; end += 1) {
      const cell = cellById.get(path[end]);
      if (!cell) break;
      minRow = Math.min(minRow, cell.row);
      maxRow = Math.max(maxRow, cell.row);
      minColumn = Math.min(minColumn, cell.column);
      maxColumn = Math.max(maxColumn, cell.column);
      const intervalLength = end - start + 1;
      const rectangleArea =
        (maxRow - minRow + 1) * (maxColumn - minColumn + 1);
      if (rectangleArea !== intervalLength || intervalLength < 4) continue;
      const region = makeRegion(
        allocation,
        config,
        path,
        cellById,
        start,
        end,
        { minRow, maxRow, minColumn, maxColumn },
      );
      if (region) regions.push(region);
    }
  }
  return { status: "complete", regions, examinedIntervals: intervalCount };
}

function preferenceForRegion(region, category, chamberId, categoryIndex) {
  const categoryKey = String(category).toLowerCase();
  const factor = CATEGORY_FACTORS[categoryKey];
  if (!factor) return null;
  const targetSideMeters = factor * region.referenceWidthMeters;
  const targetAreaMetersSquared = targetSideMeters ** 2;
  return {
    ...region,
    category: categoryKey,
    categoryIndex,
    chamberId,
    targetFactor: factor,
    targetReferenceWidthMeters: region.referenceWidthMeters,
    targetAreaMetersSquared,
    logAreaDeviation: Math.abs(
      Math.log(region.areaMetersSquared / targetAreaMetersSquared),
    ),
  };
}

function regionsConflict(left, right) {
  if (!(left.end < right.start || right.end < left.start)) return true;
  const rowGap = Math.max(
    0,
    left.bounds.minRow - right.bounds.maxRow,
    right.bounds.minRow - left.bounds.maxRow,
  );
  const columnGap = Math.max(
    0,
    left.bounds.minColumn - right.bounds.maxColumn,
    right.bounds.minColumn - left.bounds.maxColumn,
  );
  return rowGap + columnGap <= 1;
}

function selectionComparator(left, right, allocation) {
  const leftDeviations = left
    .map((room) => room.logAreaDeviation)
    .sort((a, b) => b - a);
  const rightDeviations = right
    .map((room) => room.logAreaDeviation)
    .sort((a, b) => b - a);
  const leftActiveNodes =
    allocation.activeNodeCount -
    left.reduce((sum, room) => sum + room.cells.length - 1, 0);
  const rightActiveNodes =
    allocation.activeNodeCount -
    right.reduce((sum, room) => sum + room.cells.length - 1, 0);
  return (
    leftDeviations.reduce(
      (order, value, index) =>
        order || compareNumbers(value, rightDeviations[index]),
      0,
    ) ||
    compareNumbers(rightActiveNodes, leftActiveNodes) ||
    (() => {
      const leftKey = left
        .map((room) => `${room.categoryIndex}:${room.start}:${room.end}`)
        .join("|");
      const rightKey = right
        .map((room) => `${room.categoryIndex}:${room.start}:${room.end}`)
        .join("|");
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
    })()
  );
}

function selectRegions(
  allocation,
  config,
  regions,
  categories,
  minimumActiveNodes,
) {
  if (categories.length < 1 || categories.length > 3)
    return { status: "unsupported-chamber-count", selections: [], complete: true, examined: 0 };

  const choices = categories.map((preference, categoryIndex) => {
    const category = typeof preference === "string" ? preference : preference.category;
    const chamberId =
      typeof preference === "string"
        ? `research-chamber-${categoryIndex + 1}`
        : preference.id ?? `research-chamber-${categoryIndex + 1}`;
    return regions
      .map((region) =>
        preferenceForRegion(region, category, chamberId, categoryIndex),
      )
      .filter(Boolean)
      .sort(
        (left, right) =>
          left.logAreaDeviation - right.logAreaDeviation ||
          left.start - right.start ||
          left.end - right.end,
      );
  });
  if (choices.some((items) => items.length === 0))
    return {
      status: "unsupported-on-host-path",
      selections: [],
      complete: true,
      examined: 0,
    };

  const selections = [];
  let examined = 0;
  let complete = true;
  const selected = [];
  const search = (categoryIndex, contractedNodeReduction) => {
    if (!complete) return;
    if (categoryIndex === choices.length) {
      examined += 1;
      if (examined > MAX_SELECTIONS) {
        complete = false;
        return;
      }
      selections.push([...selected]);
      return;
    }
    for (const candidate of choices[categoryIndex]) {
      if (
        selected.some((existing) => regionsConflict(existing, candidate)) ||
        allocation.activeNodeCount -
          contractedNodeReduction -
          (candidate.cells.length - 1) <
          minimumActiveNodes
      )
        continue;
      selected.push(candidate);
      search(
        categoryIndex + 1,
        contractedNodeReduction + candidate.cells.length - 1,
      );
      selected.pop();
      if (!complete) return;
    }
  };
  search(0, 0);
  selections.sort((left, right) =>
    selectionComparator(left, right, allocation),
  );
  if (selections.length === 0)
    return {
      status: "no-compatible-region-set-on-host-path",
      selections,
      complete,
      examined,
    };
  return {
    status: complete ? "selected" : "resource-limit",
    selections,
    complete,
    examined: Math.min(examined, MAX_SELECTIONS),
  };
}

function materializeSelection(allocation, hostPath, regions, seed) {
  const gridNodeIds = allocation.gridNodeIds.map((row) => [...row]);
  const nodeCentersById = { ...allocation.nodeCentersById };
  const nodeBoundsById = { ...allocation.nodeBoundsById };
  const chambers = regions.map((region) => {
    for (const cell of region.cells)
      gridNodeIds[cell.row][cell.column] = region.chamberId;
    const { minRow, maxRow, minColumn, maxColumn } = region.bounds;
    const chamber = {
      id: region.chamberId,
      nodeId: region.chamberId,
      row: minRow,
      column: minColumn,
      minX: region.rectangle.minX,
      maxX: region.rectangle.maxX,
      minY: region.rectangle.minY,
      maxY: region.rectangle.maxY,
      widthMeters: region.widthMeters,
      depthMeters: region.depthMeters,
      areaMetersSquared: region.areaMetersSquared,
      gridCells: region.cells.map((cell) => ({ ...cell })),
      reservedCells: region.reservedCells.map((cell) => ({ ...cell })),
    };
    nodeCentersById[region.chamberId] = {
      x: (chamber.minX + chamber.maxX) / 2,
      y: (chamber.minY + chamber.maxY) / 2,
    };
    nodeBoundsById[region.chamberId] = {
      minX: chamber.minX,
      maxX: chamber.maxX,
      minY: chamber.minY,
      maxY: chamber.maxY,
    };
    return chamber;
  });
  const activeIds = new Set(gridNodeIds.flat().filter(Boolean));
  for (const id of Object.keys(nodeCentersById)) {
    if (!activeIds.has(id)) {
      delete nodeCentersById[id];
      delete nodeBoundsById[id];
    }
  }
  const contractedAllocation = {
    ...allocation,
    gridNodeIds,
    nodeCentersById,
    nodeBoundsById,
    activeNodeCount: activeIds.size,
    chambers,
  };

  const cellsForNode = new Map();
  for (let row = 0; row < gridNodeIds.length; row += 1) {
    for (let column = 0; column < gridNodeIds[row].length; column += 1) {
      const id = gridNodeIds[row][column];
      if (!id) continue;
      const cells = cellsForNode.get(id) ?? [];
      cells.push({ row, column });
      cellsForNode.set(id, cells);
    }
  }
  const chamberIds = new Set(chambers.map((room) => room.nodeId));
  const nodes = [...cellsForNode].map(([id, cells]) => ({
    id,
    row: cells[0].row,
    column: cells[0].column,
    kind: chamberIds.has(id) ? "chamber" : "corridor",
    region: "unicursal",
    footprintCells: cells,
  }));
  nodes.sort(
    (left, right) =>
      left.row - right.row ||
      left.column - right.column ||
      left.id.localeCompare(right.id),
  );

  const cellById = cellsById(allocation);
  const collapsed = [];
  for (let index = 0; index < hostPath.length; index += 1) {
    const cell = cellById.get(hostPath[index]);
    const id = gridNodeIds[cell.row][cell.column];
    const last = collapsed.at(-1);
    if (last?.id === id) {
      last.endIndex = index;
    } else {
      collapsed.push({ id, startIndex: index, endIndex: index });
    }
  }
  const contractedPath = collapsed.map((entry) => entry.id);
  const edges = [];
  for (let index = 1; index < collapsed.length; index += 1) {
    const previous = collapsed[index - 1];
    const current = collapsed[index];
    const first = cellById.get(hostPath[previous.endIndex]);
    const second = cellById.get(hostPath[current.startIndex]);
    const [from, to] = [previous.id, current.id].sort();
    edges.push({
      id: `edge-${from}-${to}`,
      from,
      to,
      kind: "unicursal",
      interface: { first: { ...first }, second: { ...second } },
    });
  }
  const topology = {
    mode: "labyrinth",
    seed,
    nodes,
    edges,
    gridNodeIds,
  };
  return { allocation: contractedAllocation, topology, path: contractedPath };
}

export function verifyContractedPath(topology, allocation, path) {
  const nodeById = new Map(topology.nodes.map((node) => [node.id, node]));
  const entranceId = allocation.endpointPlacement.resolved.entrance.nodeId;
  const exitId = allocation.endpointPlacement.resolved.exit.nodeId;
  if (
    nodeById.size !== topology.nodes.length ||
    topology.nodes.length !== allocation.activeNodeCount ||
    path.length !== topology.nodes.length ||
    new Set(path).size !== path.length ||
    path[0] !== entranceId ||
    path.at(-1) !== exitId ||
    topology.edges.length !== topology.nodes.length - 1
  )
    return { valid: false, reason: "coverage, identity, endpoint, or edge-count invariant failed" };

  const firstCellById = new Map();
  const cellsByNode = new Map();
  for (let row = 0; row < allocation.gridNodeIds.length; row += 1) {
    for (
      let column = 0;
      column < allocation.gridNodeIds[row].length;
      column += 1
    ) {
      const id = allocation.gridNodeIds[row][column];
      if (!id) continue;
      if (!nodeById.has(id))
        return { valid: false, reason: "grid references an unknown node" };
      if (!firstCellById.has(id)) firstCellById.set(id, { row, column });
      const cells = cellsByNode.get(id) ?? [];
      cells.push({ row, column });
      cellsByNode.set(id, cells);
    }
  }
  for (const node of topology.nodes) {
    const first = firstCellById.get(node.id);
    const cells = cellsByNode.get(node.id);
    if (
      !first ||
      node.row !== first.row ||
      node.column !== first.column ||
      node.footprintCells.length !== cells.length ||
      node.footprintCells.some(
        (cell, index) =>
          cell.row !== cells[index].row || cell.column !== cells[index].column,
      )
    )
      return { valid: false, reason: "node footprint does not match the grid" };
  }

  const degree = new Map(topology.nodes.map((node) => [node.id, 0]));
  const seenEdges = new Set();
  const adjacency = new Map(topology.nodes.map((node) => [node.id, new Set()]));
  for (const edge of topology.edges) {
    const pair = [edge.from, edge.to].sort().join("|");
    const firstId = allocation.gridNodeIds[edge.interface?.first.row]?.[
      edge.interface?.first.column
    ];
    const secondId = allocation.gridNodeIds[edge.interface?.second.row]?.[
      edge.interface?.second.column
    ];
    if (
      seenEdges.has(pair) ||
      !degree.has(edge.from) ||
      !degree.has(edge.to) ||
      Math.abs(edge.interface.first.row - edge.interface.second.row) +
        Math.abs(edge.interface.first.column - edge.interface.second.column) !==
        1 ||
      ![firstId, secondId].includes(edge.from) ||
      ![firstId, secondId].includes(edge.to) ||
      firstId === secondId
    )
      return { valid: false, reason: "edge lacks a unique actual contracted interface" };
    seenEdges.add(pair);
    degree.set(edge.from, degree.get(edge.from) + 1);
    degree.set(edge.to, degree.get(edge.to) + 1);
    adjacency.get(edge.from).add(edge.to);
    adjacency.get(edge.to).add(edge.from);
  }
  for (const node of topology.nodes) {
    const expected = node.id === entranceId || node.id === exitId ? 1 : 2;
    if (degree.get(node.id) !== expected)
      return { valid: false, reason: "endpoint or interior degree invariant failed" };
  }
  const visited = new Set([entranceId]);
  const pending = [entranceId];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const next of adjacency.get(current)) {
      if (visited.has(next)) continue;
      visited.add(next);
      pending.push(next);
    }
  }
  return visited.size === topology.nodes.length
    ? { valid: true }
    : { valid: false, reason: "contracted graph is disconnected" };
}

function rectangleBounds(cells) {
  return {
    minRow: Math.min(...cells.map((cell) => cell.row)),
    maxRow: Math.max(...cells.map((cell) => cell.row)),
    minColumn: Math.min(...cells.map((cell) => cell.column)),
    maxColumn: Math.max(...cells.map((cell) => cell.column)),
  };
}

function isFilledRectangle(cells, bounds) {
  return (
    cells.length ===
    (bounds.maxRow - bounds.minRow + 1) *
      (bounds.maxColumn - bounds.minColumn + 1)
  );
}

function reservationOptions(
  allocation,
  config,
  category,
  categoryIndex,
  seed,
  additionalSideMeters = [],
) {
  const categoryKey = String(category).toLowerCase();
  const factor = CATEGORY_FACTORS[categoryKey];
  if (!factor) return [];
  const increment = config.constructionIncrementMeters;
  const referenceWidths = [
    allocation.horizontalCorridorWidthMeters,
    allocation.verticalCorridorWidthMeters,
    (allocation.horizontalCorridorWidthMeters +
      allocation.verticalCorridorWidthMeters) /
      2,
  ];
  const sides = new Set();
  for (const reference of referenceWidths) {
    const desired = factor * reference;
    if (increment === null) {
      sides.add(desired);
      continue;
    }
    for (const step of [
      Math.floor(desired / increment),
      Math.round(desired / increment),
      Math.ceil(desired / increment),
    ]) {
      if (step > 0) sides.add(step * increment);
    }
  }
  for (const sideMeters of additionalSideMeters)
    if (Number.isFinite(sideMeters) && sideMeters > 0) sides.add(sideMeters);
  const options = [];
  const seen = new Set();
  for (const sideMeters of [...sides].sort((a, b) => a - b)) {
    if (
      sideMeters + GEOMETRY_EPSILON <
      2 *
        Math.min(
          allocation.horizontalCorridorWidthMeters,
          allocation.verticalCorridorWidthMeters,
        ) ||
      !onIncrement(sideMeters, increment)
    )
      continue;
    for (let row = 1; row < allocation.rows - 1; row += 1) {
      for (let column = 1; column < allocation.columns - 1; column += 1) {
        const centerX = allocation.columnCenters[column];
        const centerY = allocation.rowCenters[row];
        const minX =
          increment === null
            ? centerX - sideMeters / 2
            : Math.round((centerX - sideMeters / 2) / increment) *
              increment;
        const minY =
          increment === null
            ? centerY - sideMeters / 2
            : Math.round((centerY - sideMeters / 2) / increment) *
              increment;
        const room = {
          minX,
          maxX: minX + sideMeters,
          minY,
          maxY: minY + sideMeters,
        };
        const footprint = {
          minX: room.minX - allocation.wallThicknessMeters / 2,
          maxX: room.maxX + allocation.wallThicknessMeters / 2,
          minY: room.minY - allocation.wallThicknessMeters / 2,
          maxY: room.maxY + allocation.wallThicknessMeters / 2,
        };
        if (
          footprint.minX < allocation.wallThicknessMeters - GEOMETRY_EPSILON ||
          footprint.maxX >
            allocation.widthMeters -
              allocation.wallThicknessMeters +
              GEOMETRY_EPSILON ||
          footprint.minY < allocation.wallThicknessMeters - GEOMETRY_EPSILON ||
          footprint.maxY >
            allocation.depthMeters -
              allocation.wallThicknessMeters +
              GEOMETRY_EPSILON
        )
          continue;
        const floorCells = cellsTouchingRectangle(allocation, room);
        const reservedCells = cellsTouchingRectangle(
          allocation,
          room,
          allocation.wallThicknessMeters / 2,
        );
        const floorBounds = rectangleBounds(floorCells);
        const reservedBounds = rectangleBounds(reservedCells);
        if (
          floorCells.length === 0 ||
          reservedCells.length === 0 ||
          !isFilledRectangle(floorCells, floorBounds) ||
          !isFilledRectangle(reservedCells, reservedBounds) ||
          floorCells.some(
            (cell) =>
              !reservedCells.some(
                (reserved) => cellKey(reserved) === cellKey(cell),
              ),
          ) ||
          reservedCells.some(
            (cell) =>
              cell.row <= 0 ||
              cell.row >= allocation.rows - 1 ||
              cell.column <= 0 ||
              cell.column >= allocation.columns - 1,
          )
        )
          continue;
        const placementKey = `${sideMeters}:${reservedCells
          .map(cellKey)
          .sort()
          .join(";")}`;
        if (seen.has(placementKey)) continue;
        seen.add(placementKey);
        const categoryPreference = preferenceForRegion(
          {
            widthMeters: sideMeters,
            depthMeters: sideMeters,
            areaMetersSquared: sideMeters * sideMeters,
            referenceWidthMeters:
              (allocation.horizontalCorridorWidthMeters +
                allocation.verticalCorridorWidthMeters) /
              2,
            recognitionWidthMeters:
              Math.max(
                allocation.horizontalCorridorWidthMeters,
                allocation.verticalCorridorWidthMeters,
              ),
            adjacentWidthsMeters: [],
          },
          categoryKey,
          `research-chamber-${categoryIndex + 1}`,
          categoryIndex,
        );
        options.push({
          ...categoryPreference,
          room,
          footprint,
          gridCells: floorCells,
          reservedCells,
          bounds: floorBounds,
        });
      }
    }
  }
  const seedHash = (value) => {
    let hash = 2166136261;
    for (const character of `${seed}|${value}`) {
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };
  return options.sort(
    (left, right) =>
      left.logAreaDeviation - right.logAreaDeviation ||
      seedHash(`${left.categoryIndex}:${left.room.minX}:${left.room.minY}`) -
        seedHash(`${right.categoryIndex}:${right.room.minX}:${right.room.minY}`),
  );
}

function reservationConflict(left, right) {
  return left.reservedCells.some((first) =>
    right.reservedCells.some(
      (second) =>
        Math.abs(first.row - second.row) +
          Math.abs(first.column - second.column) <=
        1,
    ),
  );
}

function materializeReservation(allocation, options) {
  const gridNodeIds = allocation.gridNodeIds.map((row) => [...row]);
  const nodeCentersById = { ...allocation.nodeCentersById };
  const nodeBoundsById = { ...allocation.nodeBoundsById };
  const chambers = options.map((option) => {
    const id = option.chamberId;
    for (const cell of option.reservedCells)
      gridNodeIds[cell.row][cell.column] = null;
    for (const cell of option.gridCells)
      gridNodeIds[cell.row][cell.column] = id;
    const room = {
      id,
      nodeId: id,
      row: option.bounds.minRow,
      column: option.bounds.minColumn,
      minX: option.room.minX,
      maxX: option.room.maxX,
      minY: option.room.minY,
      maxY: option.room.maxY,
      widthMeters: option.widthMeters,
      depthMeters: option.depthMeters,
      areaMetersSquared: option.areaMetersSquared,
      gridCells: option.gridCells.map((cell) => ({ ...cell })),
      reservedCells: option.reservedCells.map((cell) => ({ ...cell })),
    };
    nodeCentersById[id] = {
      x: (room.minX + room.maxX) / 2,
      y: (room.minY + room.maxY) / 2,
    };
    nodeBoundsById[id] = {
      minX: room.minX,
      maxX: room.maxX,
      minY: room.minY,
      maxY: room.maxY,
    };
    return room;
  });
  const activeIds = new Set(gridNodeIds.flat().filter(Boolean));
  for (const id of Object.keys(nodeCentersById)) {
    if (!activeIds.has(id)) {
      delete nodeCentersById[id];
      delete nodeBoundsById[id];
    }
  }
  const result = {
    ...allocation,
    gridNodeIds,
    nodeCentersById,
    nodeBoundsById,
    activeNodeCount: activeIds.size,
    chambers,
  };
  return result;
}

function pathFromContractedTopology(topology, allocation) {
  const start = allocation.endpointPlacement.resolved.entrance.nodeId;
  const end = allocation.endpointPlacement.resolved.exit.nodeId;
  const neighbors = new Map(topology.nodes.map((node) => [node.id, new Set()]));
  for (const edge of topology.edges) {
    neighbors.get(edge.from)?.add(edge.to);
    neighbors.get(edge.to)?.add(edge.from);
  }
  const path = [start];
  let previous = null;
  while (path.at(-1) !== end && path.length <= topology.nodes.length) {
    const next = [...(neighbors.get(path.at(-1)) ?? [])].filter(
      (id) => id !== previous,
    );
    if (next.length !== 1) return null;
    previous = path.at(-1);
    path.push(next[0]);
  }
  return path.at(-1) === end &&
    path.length === topology.nodes.length &&
    new Set(path).size === topology.nodes.length
    ? path
    : null;
}

export function constructReservedRectangles({
  allocation,
  config,
  categories,
  seed,
  minimumActiveNodes,
  generateTopology,
  constructGeometry,
  validatePhysicalCandidate,
}) {
  const choices = categories.map((preference, categoryIndex) => {
    const category =
      typeof preference === "string" ? preference : preference.category;
    const source = reservationOptions(
      allocation,
      config,
      category,
      categoryIndex,
      seed,
    );
    const chamberId =
      typeof preference === "string"
        ? `research-chamber-${categoryIndex + 1}`
        : preference.id ?? `research-chamber-${categoryIndex + 1}`;
    return source.map((option) => ({ ...option, chamberId }));
  });
  if (choices.some((items) => items.length === 0))
    return {
      status: "unsupported-reservation-class",
      reason: "No increment-aligned internal chamber reservation was found for a requested category.",
      allocation,
      topology: null,
      geometry: null,
      chambers: [],
      diagnostics: { placementTrials: 0, selectionSearchComplete: true },
    };

  const placementTuples = [];
  let selectionSearchComplete = true;
  const selected = [];
  const search = (categoryIndex) => {
    if (placementTuples.length > 4) return;
    if (categoryIndex === choices.length) {
      placementTuples.push([...selected]);
      if (placementTuples.length > 4) selectionSearchComplete = false;
      return;
    }
    for (const option of choices[categoryIndex]) {
      if (selected.some((existing) => reservationConflict(existing, option)))
        continue;
      selected.push(option);
      search(categoryIndex + 1);
      selected.pop();
      if (placementTuples.length > 4) return;
    }
  };
  search(0);
  if (placementTuples.length > 4) placementTuples.pop();
  if (placementTuples.length === 0)
    return {
      status: "no-compatible-reservation-on-allocation",
      reason: "The enumerated target-adjacent reservations overlap or violate spacing.",
      allocation,
      topology: null,
      geometry: null,
      chambers: [],
      diagnostics: { placementTrials: 0, selectionSearchComplete: true },
    };

  const failures = [];
  const endpointCells = cellsById(allocation);
  const terminalCells = [
    endpointCells.get(allocation.endpointPlacement.resolved.entrance.nodeId),
    endpointCells.get(allocation.endpointPlacement.resolved.exit.nodeId),
  ];
  for (const options of placementTuples) {
    const reservedAllocation = materializeReservation(allocation, options);
    const parity = contractedGridParity(reservedAllocation);
    if (
      reservedAllocation.activeNodeCount < minimumActiveNodes ||
      options.some((option) =>
        option.reservedCells.some((cell) =>
          terminalCells.some(
            (terminal) =>
              terminal &&
              terminal.row === cell.row &&
              terminal.column === cell.column,
          ),
        ),
      )
    ) {
      failures.push({
        status: "hard-constraint-failed",
        contractedGraphParity: parity,
      });
      continue;
    }
    const topology = generateTopology(reservedAllocation, seed);
    if (topology.generationIssue) {
      failures.push({
        status: "host-path-unresolved",
        reason: topology.generationIssue,
        generationStatus: topology.generationStatus ?? "unresolved",
        contractedGraphParity: parity,
      });
      continue;
    }
    const path = pathFromContractedTopology(topology, reservedAllocation);
    const invariant = path
      ? verifyContractedPath(topology, reservedAllocation, path)
      : { valid: false, reason: "reserved topology is not a fixed-endpoint spanning path" };
    if (!invariant.valid) {
      failures.push({
        status: "invariant-failed",
        reason: invariant.reason,
        contractedGraphParity: parity,
      });
      continue;
    }
    const preferences = reservedAllocation.chambers.map((room, index) => {
      const incident = topology.edges.filter(
        (edge) => edge.from === room.nodeId || edge.to === room.nodeId,
      );
      const widths = incident.map((edge) => {
        const first = edge.interface.first;
        const second = edge.interface.second;
        return interfaceWidth(allocation, first, second);
      });
      const reference = (widths[0] + widths[1]) / 2;
      const factor = CATEGORY_FACTORS[
        String(
          typeof categories[index] === "string"
            ? categories[index]
            : categories[index].category,
        ).toLowerCase()
      ];
      const targetArea = (factor * reference) ** 2;
      const area = room.widthMeters * room.depthMeters;
      return {
        id: room.id,
        category: String(
          typeof categories[index] === "string"
            ? categories[index]
            : categories[index].category,
        ).toLowerCase(),
        targetFactor: factor,
        targetReferenceWidthMeters: reference,
        recognitionReferenceWidthMeters: Math.max(...widths),
        targetClearAreaSquareMeters: targetArea,
        actualClearDimensionsMeters: [room.widthMeters, room.depthMeters],
        actualClearAreaSquareMeters: area,
        logAreaDeviation: Math.abs(Math.log(area / targetArea)),
        adjacentInterfaceWidthsMeters: widths,
      };
    });
    if (
      reservedAllocation.chambers.some(
        (room, index) =>
          Math.min(room.widthMeters, room.depthMeters) + GEOMETRY_EPSILON <
          2 * preferences[index].recognitionReferenceWidthMeters,
      )
    ) {
      failures.push({
        status: "recognizability-failed",
        contractedGraphParity: parity,
      });
      continue;
    }

    const construction = constructGeometry(
      topology,
      config,
      reservedAllocation,
    );
    if (!construction.geometry) {
      failures.push({
        status: "construction-invalid",
        reasons: construction.issues.map((issue) => issue.message),
        contractedGraphParity: parity,
      });
      continue;
    }
    const validation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      config.minimumPassageWidthMeters,
    );
    if (validation.status !== "valid") {
      failures.push({
        status: validation.status,
        reasons: validation.navigation.issues.map((issue) => issue.message),
        contractedGraphParity: parity,
      });
      continue;
    }
    return {
      status: "best-known",
      constructionMethod: "construction-time-reservation",
      reason:
        "A physically valid candidate was found, but bounded placement exploration does not establish global preference optimality.",
      allocation: reservedAllocation,
      topology,
      path,
      geometry: construction.geometry,
      physicalValidation: validation,
      chambers: preferences,
      contractedGraphParity: parity,
      candidateFound: true,
      searchStatus: "resource-limit",
      diagnostics: {
        placementTrials: placementTuples.indexOf(options) + 1,
        selectionSearchComplete,
        placementTupleEnumerationComplete: selectionSearchComplete,
        dimensionSearchComplete: false,
        triedReservationTuples: placementTuples.map((tuple) =>
          tuple.map(({ chamberId, room }) => ({
            chamberId,
            minX: room.minX,
            minY: room.minY,
            widthMeters: room.maxX - room.minX,
            depthMeters: room.maxY - room.minY,
          })),
        ),
        failures,
      },
    };
  }
  return {
    status: "resource-limit",
    constructionMethod: "construction-time-reservation",
    reason: "Bounded placement exploration ended without a physically validated candidate.",
    allocation,
    topology: null,
    geometry: null,
    chambers: [],
    candidateFound: false,
    searchStatus: "resource-limit",
    diagnostics: {
      placementTrials: placementTuples.length,
      selectionSearchComplete: false,
      placementTupleEnumerationComplete: selectionSearchComplete,
      dimensionSearchComplete: false,
      triedReservationTuples: placementTuples.map((tuple) =>
        tuple.map(({ chamberId, room }) => ({
          chamberId,
          minX: room.minX,
          minY: room.minY,
          widthMeters: room.maxX - room.minX,
          depthMeters: room.maxY - room.minY,
        })),
      ),
      failures,
    },
  };
}

export function constructParityAwareCentralChamber({
  allocation,
  config,
  category,
  seed,
  minimumActiveNodes,
  generateRectangularPath,
  constructGeometry,
  validatePhysicalCandidate,
}) {
  const rows = allocation.rows;
  const columns = allocation.columns;
  const middleColumn = Math.floor(columns / 2);
  const chamberHeight = 3;
  const chamberWidth = 3;
  if (
    rows < 2 * 4 + chamberHeight ||
    columns < 2 * 2 + chamberWidth ||
    rows % 2 !== 1 ||
    columns % 2 !== 1 ||
    middleColumn < 2 ||
    columns - middleColumn - 1 < 2
  )
    return {
      status: "unsupported-constructive-domain",
      candidateFound: false,
      allocation,
      topology: null,
      geometry: null,
      diagnostics: { reservationTrials: 0, globalPostReservationSearch: false },
    };

  const minimumThreeCellSpan = Math.max(
    allocation.verticalCorridorWidthMeters + allocation.wallThicknessMeters,
    allocation.horizontalCorridorWidthMeters + allocation.wallThicknessMeters,
  );
  const patchSideMeters =
    config.constructionIncrementMeters === null
      ? minimumThreeCellSpan + GEOMETRY_EPSILON
      : Math.ceil(
          (minimumThreeCellSpan + GEOMETRY_EPSILON) /
            config.constructionIncrementMeters,
        ) *
          config.constructionIncrementMeters +
        config.constructionIncrementMeters;
  const options = reservationOptions(
    allocation,
    config,
    category,
    0,
    seed,
    [patchSideMeters],
  );
  const isComposablePlacement = (option) => {
    const { minRow, maxRow, minColumn, maxColumn } = option.bounds;
    const topBandHeight = minRow;
    const bottomBandHeight = rows - maxRow - 1;
    const leftWidth = minColumn;
    const rightWidth = columns - maxColumn - 1;
    return (
      maxRow - minRow + 1 === chamberHeight &&
      maxColumn - minColumn + 1 === chamberWidth &&
      topBandHeight >= 4 &&
      topBandHeight % 2 === 0 &&
      bottomBandHeight >= 4 &&
      bottomBandHeight % 2 === 0 &&
      leftWidth >= 2 &&
      leftWidth % 2 === 0 &&
      rightWidth >= 2 &&
      rightWidth % 2 === 0 &&
      middleColumn >= minColumn &&
      middleColumn <= maxColumn &&
      option.gridCells.length === chamberHeight * chamberWidth &&
      option.gridCells.every((cell) =>
        option.reservedCells.some(
          (reserved) => cellKey(cell) === cellKey(reserved),
        ),
      )
    );
  };
  const selected = options.find(isComposablePlacement);
  if (!selected)
    return {
      status: "unresolved",
      reason:
        "No increment-aligned central 3x3 floor footprint meets the wall-reservation constraints.",
      candidateFound: false,
      allocation,
      topology: null,
      geometry: null,
      diagnostics: {
        reservationTrials: 1,
        globalPostReservationSearch: false,
        availableThreeByThreeFootprints: options
          .filter(({ gridCells }) => gridCells.length === 9)
          .slice(0, 12)
          .map(({ bounds, gridCells }) => ({
            bounds,
            cellCount: gridCells.length,
          })),
      },
    };

  const chamberBounds = selected.bounds;
  const topBandHeight = chamberBounds.minRow;
  const bottomBandHeight = rows - chamberBounds.maxRow - 1;
  const leftWidth = chamberBounds.minColumn;
  const rightWidth = columns - chamberBounds.maxColumn - 1;
  const reservedAllocation = materializeReservation(allocation, [selected]);
  const chamber = reservedAllocation.chambers[0];
  if (
    reservedAllocation.activeNodeCount < minimumActiveNodes ||
    chamber.gridCells.some(
      (cell) => reservedAllocation.gridNodeIds[cell.row][cell.column] !== chamber.nodeId,
    )
  )
    return {
      status: "unresolved",
      reason: "The fixed chamber patch violates the active-node or reservation invariant.",
      candidateFound: false,
      allocation: reservedAllocation,
      topology: null,
      geometry: null,
      diagnostics: { reservationTrials: 1, globalPostReservationSearch: false },
    };

  const localStart = `node-0-${middleColumn}`;
  const createBasePath = (rowOffset, bandHeight, label) => {
    const generated = generateRectangularPath({
      rows: bandHeight,
      columns,
      start: localStart,
      end: `node-${bandHeight - 1}-${middleColumn}`,
      seed: `${seed}:${label}`,
    });
    if (generated.status !== "found" || !generated.path)
      return { status: generated.status ?? "unresolved", path: null };
    const path = [];
    for (const id of generated.path) {
      const match = /^node-(\d+)-(\d+)$/.exec(id);
      if (!match) return { status: "invalid", path: null };
      const row = rowOffset + Number(match[1]);
      const column = Number(match[2]);
      const nodeId = reservedAllocation.gridNodeIds[row]?.[column];
      if (!nodeId) return { status: "invalid", path: null };
      path.push({ id: nodeId, row, column });
    }
    return { status: "found", path };
  };

  const topBase = createBasePath(0, topBandHeight, "top");
  const bottomBase = createBasePath(
    chamberBounds.maxRow + 1,
    bottomBandHeight,
    "bottom",
  );
  if (topBase.status !== "found" || bottomBase.status !== "found")
    return {
      status: "unresolved",
      reason: "A fixed-endpoint rectangular band path was not established.",
      candidateFound: false,
      allocation: reservedAllocation,
      topology: null,
      geometry: null,
      diagnostics: {
        reservationTrials: 1,
        globalPostReservationSearch: false,
        topBandPathStatus: topBase.status,
        bottomBandPathStatus: bottomBase.status,
      },
    };

  const makeCycle = (rowOffset, columnOffset, width) => {
    const local = [
      [0, 0],
      [0, 1],
      [1, 1],
    ];
    for (let column = 2; column < width; column += 1) {
      if (column % 2 === 0)
        local.push([1, column], [0, column]);
      else local.push([0, column], [1, column]);
    }
    local.push([2, width - 1]);
    for (let column = width - 2; column >= 0; column -= 1)
      local.push([2, column]);
    local.push([1, 0]);
    return local.map(([row, column]) => ({
      row: rowOffset + row,
      column: columnOffset + column,
      id: reservedAllocation.gridNodeIds[rowOffset + row][columnOffset + column],
    }));
  };

  const spliceCycle = (path, cycle, attachmentRow) => {
    for (let cycleIndex = 0; cycleIndex < cycle.length; cycleIndex += 1) {
      const first = cycle[cycleIndex];
      const second = cycle[(cycleIndex + 1) % cycle.length];
      if (
        first.row !== attachmentRow ||
        second.row !== attachmentRow ||
        Math.abs(first.column - second.column) !== 1
      )
        continue;
      const hostIndex = path.findIndex(
        (cell, index) =>
          index + 1 < path.length &&
          cell.row === attachmentRow + (attachmentRow === chamberBounds.minRow ? -1 : 1) &&
          path[index + 1].row === cell.row &&
          new Set([cell.column, path[index + 1].column]).size === 2 &&
          Math.min(cell.column, path[index + 1].column) ===
            Math.min(first.column, second.column) &&
          Math.max(cell.column, path[index + 1].column) ===
            Math.max(first.column, second.column),
      );
      if (hostIndex < 0) continue;

      const hostFirst = path[hostIndex];
      const hostSecond = path[hostIndex + 1];
      const cycleFirst = first.column === hostFirst.column ? first : second;
      const cycleSecond = first.column === hostSecond.column ? first : second;
      const firstIndex = cycle.indexOf(cycleFirst);
      const secondIndex = cycle.indexOf(cycleSecond);
      const step =
        (firstIndex + 1) % cycle.length === secondIndex ? -1 : 1;
      const detour = [cycleFirst];
      let index = firstIndex;
      while (index !== secondIndex) {
        index = (index + step + cycle.length) % cycle.length;
        detour.push(cycle[index]);
      }
      return [
        ...path.slice(0, hostIndex + 1),
        ...detour,
        ...path.slice(hostIndex + 1),
      ];
    }
    return null;
  };

  const topCycleOffset = chamberBounds.maxColumn + 1;
  const topCycle = makeCycle(
    chamberBounds.minRow,
    topCycleOffset,
    rightWidth,
  );
  const bottomCycle = makeCycle(
    chamberBounds.minRow,
    0,
    leftWidth,
  );
  const topWithPatch = spliceCycle(
    topBase.path,
    topCycle,
    chamberBounds.minRow,
  );
  const bottomWithPatch = spliceCycle(
    bottomBase.path,
    bottomCycle,
    chamberBounds.maxRow,
  );
  if (!topWithPatch || !bottomWithPatch)
    return {
      status: "unresolved",
      reason:
        "No compatible boundary-edge splice joins both rectangular bands to their chamber-side cycles.",
      candidateFound: false,
      allocation: reservedAllocation,
      topology: null,
      geometry: null,
      diagnostics: {
        reservationTrials: 1,
        globalPostReservationSearch: false,
        topBandPathStatus: "found",
        bottomBandPathStatus: "found",
      },
    };

  const path = [
    ...topWithPatch.map((cell) => cell.id),
    chamber.nodeId,
    ...bottomWithPatch.map((cell) => cell.id),
  ];
  const entranceNodeId =
    reservedAllocation.endpointPlacement.resolved.entrance.nodeId;
  const exitNodeId = reservedAllocation.endpointPlacement.resolved.exit.nodeId;
  if (path[0] === exitNodeId && path.at(-1) === entranceNodeId)
    path.reverse();

  const cellsByNode = new Map();
  for (let row = 0; row < reservedAllocation.gridNodeIds.length; row += 1) {
    for (
      let column = 0;
      column < reservedAllocation.gridNodeIds[row].length;
      column += 1
    ) {
      const id = reservedAllocation.gridNodeIds[row][column];
      if (!id) continue;
      const cells = cellsByNode.get(id) ?? [];
      cells.push({ row, column });
      cellsByNode.set(id, cells);
    }
  }
  const nodes = [...cellsByNode].map(([id, footprintCells]) => ({
    id,
    row: footprintCells[0].row,
    column: footprintCells[0].column,
    kind: id === chamber.nodeId ? "chamber" : "corridor",
    region: "unicursal",
    footprintCells,
  }));
  const edges = [];
  for (let index = 1; index < path.length; index += 1) {
    const firstId = path[index - 1];
    const secondId = path[index];
    let interfaceCells = null;
    for (const first of cellsByNode.get(firstId) ?? []) {
      for (const second of cellsByNode.get(secondId) ?? []) {
        if (
          Math.abs(first.row - second.row) +
            Math.abs(first.column - second.column) ===
          1
        ) {
          interfaceCells = [first, second];
          break;
        }
      }
      if (interfaceCells) break;
    }
    if (!interfaceCells)
      return {
        status: "invariant-failed",
        reason: "A composed path step lacks an actual contracted grid interface.",
        candidateFound: false,
        allocation: reservedAllocation,
        topology: null,
        geometry: null,
        diagnostics: {
          reservationTrials: 1,
          globalPostReservationSearch: false,
          invalidStep: {
            from: firstId,
            to: secondId,
            fromCells: cellsByNode.get(firstId),
            toCells: cellsByNode.get(secondId),
            chamberBounds,
          },
        },
      };
    const [from, to] = [firstId, secondId].sort();
    edges.push({
      id: `edge-${from}-${to}`,
      from,
      to,
      kind: "unicursal",
      interface: {
        first: { ...interfaceCells[0] },
        second: { ...interfaceCells[1] },
      },
    });
  }
  const topology = { mode: "labyrinth", seed, nodes, edges, gridNodeIds: reservedAllocation.gridNodeIds };
  const invariant = verifyContractedPath(topology, reservedAllocation, path);
  if (!invariant.valid)
    return {
      status: "invariant-failed",
      reason: invariant.reason,
      candidateFound: false,
      allocation: reservedAllocation,
      topology,
      path,
      geometry: null,
      diagnostics: {
        reservationTrials: 1,
        globalPostReservationSearch: false,
        invariantDiagnostics: {
          nodeCount: nodes.length,
          pathLength: path.length,
          uniquePathNodes: new Set(path).size,
          edgeCount: edges.length,
          entranceNodeId:
            reservedAllocation.endpointPlacement.resolved.entrance.nodeId,
          pathStart: path[0],
          exitNodeId:
            reservedAllocation.endpointPlacement.resolved.exit.nodeId,
          pathEnd: path.at(-1),
        },
      },
    };

  const incident = edges.filter(
    (edge) => edge.from === chamber.nodeId || edge.to === chamber.nodeId,
  );
  const widths = incident.map((edge) =>
    interfaceWidth(
      reservedAllocation,
      edge.interface.first,
      edge.interface.second,
    ),
  );
  const factor = CATEGORY_FACTORS[String(category).toLowerCase()];
  const reference = widths.reduce((sum, width) => sum + width, 0) / widths.length;
  const targetArea = (factor * reference) ** 2;
  const preference = {
    id: chamber.id,
    category: String(category).toLowerCase(),
    targetFactor: factor,
    targetReferenceWidthMeters: reference,
    recognitionReferenceWidthMeters: Math.max(...widths),
    targetClearAreaSquareMeters: targetArea,
    actualClearDimensionsMeters: [chamber.widthMeters, chamber.depthMeters],
    actualClearAreaSquareMeters: chamber.areaMetersSquared,
    logAreaDeviation: Math.abs(
      Math.log(chamber.areaMetersSquared / targetArea),
    ),
    adjacentInterfaceWidthsMeters: widths,
  };
  if (
    Math.min(chamber.widthMeters, chamber.depthMeters) + GEOMETRY_EPSILON <
    2 * preference.recognitionReferenceWidthMeters
  )
    return {
      status: "unresolved",
      reason: "The central chamber does not meet the adjacent-interface recognition constraint.",
      candidateFound: false,
      allocation: reservedAllocation,
      topology,
      geometry: null,
      diagnostics: { reservationTrials: 1, globalPostReservationSearch: false },
    };

  const construction = constructGeometry(topology, config, reservedAllocation);
  if (!construction.geometry)
    return {
      status: "construction-invalid",
      reason: construction.issues.map((issue) => issue.message).join("; "),
      candidateFound: false,
      allocation: reservedAllocation,
      topology,
      geometry: null,
      diagnostics: { reservationTrials: 1, globalPostReservationSearch: false },
    };
  const physicalValidation = validatePhysicalCandidate(
    topology,
    construction.geometry,
    config.minimumPassageWidthMeters,
  );
  if (physicalValidation.status !== "valid")
    return {
      status: physicalValidation.status,
      reason: physicalValidation.navigation.issues
        .map((issue) => issue.message)
        .join("; "),
      candidateFound: false,
      allocation: reservedAllocation,
      topology,
      geometry: construction.geometry,
      physicalValidation,
      diagnostics: {
        reservationTrials: 1,
        globalPostReservationSearch: false,
        physicalChecks: 1,
      },
    };

  return {
    status: "best-known",
    reason:
      "A physically validated candidate was found by the seeded central-chamber composition; other placements and preference rankings were not searched.",
    constructionMethod: "parity-aware-central-chamber-composition",
    candidateFound: true,
    allocation: reservedAllocation,
    topology,
    path,
    geometry: construction.geometry,
    physicalValidation,
    chambers: [preference],
    contractedGraphParity: contractedGridParity(reservedAllocation),
    searchStatus: "bounded-template",
    diagnostics: {
      reservationTrials: 1,
      globalPostReservationSearch: false,
      topBandPathStatus: "found",
      bottomBandPathStatus: "found",
      localCycleSplices: 2,
      physicalChecks: 1,
      activeNodes: nodes.length,
      invariant,
    },
  };
}

function cycleEdges(cycle) {
  return cycle.map((cell, index) => {
    const next = cycle[(index + 1) % cycle.length];
    return [cell, next];
  });
}

function coordinateKey(cell) {
  return `${cell.row},${cell.column}`;
}

function edgeKey(first, second) {
  return [coordinateKey(first), coordinateKey(second)].sort().join("|");
}

function cycleFromEdges(edges, expectedNodeCount) {
  const adjacency = new Map();
  for (const [first, second] of edges) {
    const firstKey = coordinateKey(first);
    const secondKey = coordinateKey(second);
    const firstNeighbors = adjacency.get(firstKey) ?? new Set();
    const secondNeighbors = adjacency.get(secondKey) ?? new Set();
    firstNeighbors.add(secondKey);
    secondNeighbors.add(firstKey);
    adjacency.set(firstKey, firstNeighbors);
    adjacency.set(secondKey, secondNeighbors);
  }
  if (
    adjacency.size !== expectedNodeCount ||
    [...adjacency.values()].some((neighbors) => neighbors.size !== 2)
  )
    return null;

  const cellsByKey = new Map();
  for (const [first, second] of edges) {
    cellsByKey.set(coordinateKey(first), first);
    cellsByKey.set(coordinateKey(second), second);
  }
  const start = coordinateKey(edges[0][0]);
  const result = [];
  let previous = null;
  let current = start;
  while (result.length <= expectedNodeCount) {
    result.push(cellsByKey.get(current));
    const next = [...adjacency.get(current)].find((key) => key !== previous);
    previous = current;
    current = next;
    if (current === start) break;
  }
  if (current !== start || result.length !== expectedNodeCount) return null;
  return result;
}

function twoRowCycle(rowOffset, width) {
  const cycle = [];
  for (let column = 0; column < width; column += 1)
    cycle.push({ row: rowOffset, column });
  for (let column = width - 1; column >= 0; column -= 1)
    cycle.push({ row: rowOffset + 1, column });
  return cycle;
}

function threeRowCycle(rowOffset, width) {
  const cycle = [
    { row: rowOffset, column: 0 },
    { row: rowOffset, column: 1 },
    { row: rowOffset + 1, column: 1 },
  ];
  for (let column = 2; column < width; column += 1) {
    if (column % 2 === 0)
      cycle.push(
        { row: rowOffset + 1, column },
        { row: rowOffset, column },
      );
    else
      cycle.push(
        { row: rowOffset, column },
        { row: rowOffset + 1, column },
      );
  }
  cycle.push({ row: rowOffset + 2, column: width - 1 });
  for (let column = width - 2; column >= 0; column -= 1)
    cycle.push({ row: rowOffset + 2, column });
  cycle.push({ row: rowOffset + 1, column: 0 });
  return cycle;
}

export function rectangularCycleCoordinates(rows, columns) {
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(columns) ||
    rows < 2 ||
    columns < 2 ||
    (rows * columns) % 2 !== 0
  )
    return null;

  const firstHeight = rows % 2 === 1 ? 3 : 2;
  let cycle =
    firstHeight === 3
      ? threeRowCycle(0, columns)
      : twoRowCycle(0, columns);
  for (let rowOffset = firstHeight; rowOffset < rows; rowOffset += 2) {
    const lower = twoRowCycle(rowOffset, columns);
    const upperEdges = cycleEdges(cycle);
    const lowerEdges = cycleEdges(lower);
    let spliceColumns = -1;
    for (let column = 0; column + 1 < columns; column += 1) {
      const upperEdge = edgeKey(
        { row: rowOffset - 1, column },
        { row: rowOffset - 1, column: column + 1 },
      );
      const lowerEdge = edgeKey(
        { row: rowOffset, column },
        { row: rowOffset, column: column + 1 },
      );
      if (
        upperEdges.some(([first, second]) => edgeKey(first, second) === upperEdge) &&
        lowerEdges.some(([first, second]) => edgeKey(first, second) === lowerEdge)
      ) {
        spliceColumns = column;
        break;
      }
    }
    if (spliceColumns < 0) return null;
    const upperRemoved = edgeKey(
      { row: rowOffset - 1, column: spliceColumns },
      { row: rowOffset - 1, column: spliceColumns + 1 },
    );
    const lowerRemoved = edgeKey(
      { row: rowOffset, column: spliceColumns },
      { row: rowOffset, column: spliceColumns + 1 },
    );
    const edges = [
      ...upperEdges.filter(
        ([first, second]) => edgeKey(first, second) !== upperRemoved,
      ),
      ...lowerEdges.filter(
        ([first, second]) => edgeKey(first, second) !== lowerRemoved,
      ),
      [
        { row: rowOffset - 1, column: spliceColumns },
        { row: rowOffset, column: spliceColumns },
      ],
      [
        { row: rowOffset - 1, column: spliceColumns + 1 },
        { row: rowOffset, column: spliceColumns + 1 },
      ],
    ];
    cycle = cycleFromEdges(edges, (rowOffset + 2) * columns);
    if (!cycle) return null;
  }

  const unique = new Set(cycle.map(coordinateKey));
  const validEdges = cycle.every((cell, index) => {
    const next = cycle[(index + 1) % cycle.length];
    return (
      Math.abs(cell.row - next.row) +
        Math.abs(cell.column - next.column) ===
      1
    );
  });
  const hasTopBoundaryEdge = cycleEdges(cycle).some(
    ([first, second]) =>
      first.row === 0 &&
      second.row === 0 &&
      Math.abs(first.column - second.column) === 1,
  );
  const hasBottomBoundaryEdge = cycleEdges(cycle).some(
    ([first, second]) =>
      first.row === rows - 1 &&
      second.row === rows - 1 &&
      Math.abs(first.column - second.column) === 1,
  );
  return unique.size === rows * columns &&
    validEdges &&
    hasTopBoundaryEdge &&
    hasBottomBoundaryEdge
    ? cycle
    : null;
}

function spliceCycleIntoBandPath(
  path,
  cycle,
  cycleBoundaryRow,
  hostRow,
  minColumn,
  maxColumn,
) {
  for (let cycleIndex = 0; cycleIndex < cycle.length; cycleIndex += 1) {
    const first = cycle[cycleIndex];
    const second = cycle[(cycleIndex + 1) % cycle.length];
    if (
      first.row !== cycleBoundaryRow ||
      second.row !== cycleBoundaryRow ||
      Math.abs(first.column - second.column) !== 1 ||
      first.column < minColumn ||
      first.column > maxColumn ||
      second.column < minColumn ||
      second.column > maxColumn
    )
      continue;

    const hostIndex = path.findIndex(
      (cell, index) =>
        index + 1 < path.length &&
        cell.row === hostRow &&
        path[index + 1].row === hostRow &&
        Math.min(cell.column, path[index + 1].column) ===
          Math.min(first.column, second.column) &&
        Math.max(cell.column, path[index + 1].column) ===
          Math.max(first.column, second.column),
    );
    if (hostIndex < 0) continue;

    const hostFirst = path[hostIndex];
    const hostSecond = path[hostIndex + 1];
    const cycleFirst =
      first.column === hostFirst.column ? first : second;
    const cycleSecond =
      first.column === hostSecond.column ? first : second;
    const firstIndex = cycle.indexOf(cycleFirst);
    const secondIndex = cycle.indexOf(cycleSecond);
    const step =
      (firstIndex + 1) % cycle.length === secondIndex ? -1 : 1;
    const detour = [cycleFirst];
    let index = firstIndex;
    while (index !== secondIndex) {
      index = (index + step + cycle.length) % cycle.length;
      detour.push(cycle[index]);
    }
    if (
      Math.abs(hostFirst.row - detour[0].row) +
        Math.abs(hostFirst.column - detour[0].column) !==
        1 ||
      Math.abs(hostSecond.row - detour.at(-1).row) +
        Math.abs(hostSecond.column - detour.at(-1).column) !==
        1
    )
      continue;
    return [
      ...path.slice(0, hostIndex + 1),
      ...detour,
      ...path.slice(hostIndex + 1),
    ];
  }
  return null;
}

function moduleSeedHash(seed, value) {
  let hash = 2166136261;
  for (const character of `${seed}|${value}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function moduleRoomOption({
  allocation,
  config,
  category,
  categoryIndex,
  seed,
  minRow,
  centerColumn,
  height,
  width,
  widthMeters,
  depthMeters,
}) {
  const minColumn = centerColumn - Math.floor(width / 2);
  const maxColumn = minColumn + width - 1;
  const maxRow = minRow + height - 1;
  if (
    minRow <= 0 ||
    maxRow >= allocation.rows - 1 ||
    minColumn <= 0 ||
    maxColumn >= allocation.columns - 1
  )
    return null;

  const expectedCells = [];
  for (let row = minRow; row <= maxRow; row += 1)
    for (let column = minColumn; column <= maxColumn; column += 1)
      expectedCells.push({ row, column });
  const pitchX =
    allocation.verticalCorridorWidthMeters + allocation.wallThicknessMeters;
  const pitchY =
    allocation.horizontalCorridorWidthMeters + allocation.wallThicknessMeters;
  const increment = config.constructionIncrementMeters;
  if (
    !onIncrement(widthMeters, increment) ||
    !onIncrement(depthMeters, increment)
  )
    return null;

  const centerX =
    (allocation.columnCenters[minColumn] +
      allocation.columnCenters[maxColumn]) /
    2;
  const centerY =
    (allocation.rowCenters[minRow] + allocation.rowCenters[maxRow]) / 2;
  const quantize = (value) =>
    increment === null ? value : Math.round(value / increment) * increment;
  const minX = quantize(centerX - widthMeters / 2);
  const minY = quantize(centerY - depthMeters / 2);
  if (!onIncrement(minX, increment) || !onIncrement(minY, increment))
    return null;
  const room = {
    minX,
    maxX: minX + widthMeters,
    minY,
    maxY: minY + depthMeters,
  };
  const footprint = {
    minX: room.minX - allocation.wallThicknessMeters / 2,
    maxX: room.maxX + allocation.wallThicknessMeters / 2,
    minY: room.minY - allocation.wallThicknessMeters / 2,
    maxY: room.maxY + allocation.wallThicknessMeters / 2,
  };
  if (
    footprint.minX < allocation.wallThicknessMeters - GEOMETRY_EPSILON ||
    footprint.maxX >
      allocation.widthMeters -
        allocation.wallThicknessMeters +
        GEOMETRY_EPSILON ||
    footprint.minY < allocation.wallThicknessMeters - GEOMETRY_EPSILON ||
    footprint.maxY >
      allocation.depthMeters -
        allocation.wallThicknessMeters +
        GEOMETRY_EPSILON
  )
    return null;

  const floorCells = cellsTouchingRectangle(allocation, room);
  const reservedCells = cellsTouchingRectangle(
    allocation,
    room,
    allocation.wallThicknessMeters / 2,
  );
  if (
    !sameCellSet(floorCells, expectedCells) ||
    !sameCellSet(reservedCells, expectedCells) ||
    !isFilledRectangle(floorCells, {
      minRow,
      maxRow,
      minColumn,
      maxColumn,
    })
  )
    return null;

  const categoryKey = String(category).toLowerCase();
  const chamberId = `research-chamber-${categoryIndex + 1}`;
  const referenceWidthMeters =
    (allocation.horizontalCorridorWidthMeters +
      allocation.verticalCorridorWidthMeters) /
    2;
  const region = {
    widthMeters,
    depthMeters,
    areaMetersSquared: widthMeters * depthMeters,
    referenceWidthMeters,
    recognitionWidthMeters: Math.max(
      allocation.horizontalCorridorWidthMeters,
      allocation.verticalCorridorWidthMeters,
    ),
    adjacentWidthsMeters: [],
    ratio: Math.max(widthMeters, depthMeters) / Math.min(widthMeters, depthMeters),
  };
  const preference = preferenceForRegion(
    region,
    categoryKey,
    chamberId,
    categoryIndex,
  );
  if (!preference || region.ratio > 2) return null;
  return {
    ...preference,
    chamberId,
    room: {
      ...room,
      widthMeters,
      depthMeters,
      areaMetersSquared: widthMeters * depthMeters,
    },
    bounds: { minRow, maxRow, minColumn, maxColumn },
    gridCells: floorCells,
    reservedCells,
    height,
    width,
    centerColumn,
    tieBreak: moduleSeedHash(
      seed,
      `${categoryIndex}:${minRow}:${centerColumn}:${height}:${width}`,
    ),
  };
}

function moduleRoomOptions(allocation, config, category, categoryIndex, seed) {
  const centerColumns =
    allocation.columns % 2 === 1
      ? [Math.floor(allocation.columns / 2)]
      : [allocation.columns / 2 - 1, allocation.columns / 2];
  const byClass = new Map();
  const factor = CATEGORY_FACTORS[String(category).toLowerCase()];
  if (!factor) return { options: [], truncated: false, available: 0 };
  const referenceWidth =
    (allocation.horizontalCorridorWidthMeters +
      allocation.verticalCorridorWidthMeters) /
    2;
  const targetSide = factor * referenceWidth;
  const dimensionOptions = (cellCount, pitch) => {
    const base =
      (cellCount - 1) * pitch - allocation.wallThicknessMeters;
    const increment = config.constructionIncrementMeters;
    const step =
      increment ??
      Math.min(
        allocation.horizontalCorridorWidthMeters,
        allocation.verticalCorridorWidthMeters,
        allocation.wallThicknessMeters,
      ) /
        2;
    const values = new Set();
    for (let offset = 0; offset <= 4; offset += 1)
      values.add(base + step * offset);
    if (increment === null) values.add(targetSide);
    else {
      for (const rounded of [
        Math.floor(targetSide / increment),
        Math.round(targetSide / increment),
        Math.ceil(targetSide / increment),
      ])
        values.add(rounded * increment);
    }
    return [...values].filter(
      (value) =>
        value + GEOMETRY_EPSILON >= base &&
        onIncrement(value, increment),
    );
  };
  for (const height of [3, 4, 5, 6, 7]) {
    for (const width of [3, 5, 7]) {
      const widths = dimensionOptions(
        width,
        allocation.verticalCorridorWidthMeters +
          allocation.wallThicknessMeters,
      );
      const depths = dimensionOptions(
        height,
        allocation.horizontalCorridorWidthMeters +
          allocation.wallThicknessMeters,
      );
      for (const centerColumn of centerColumns) {
        const leftWidth = centerColumn - Math.floor(width / 2);
        const rightWidth = allocation.columns - leftWidth - width;
        if (
          leftWidth < 2 ||
          rightWidth < 2 ||
          (height * leftWidth) % 2 !== 0 ||
          (height * rightWidth) % 2 !== 0
        )
          continue;
        for (let minRow = 1; minRow + height < allocation.rows - 1; minRow += 1) {
          for (const widthMeters of widths) {
            for (const depthMeters of depths) {
              const option = moduleRoomOption({
                allocation,
                config,
                category,
                categoryIndex,
                seed,
                minRow,
                centerColumn,
                height,
                width,
                widthMeters,
                depthMeters,
              });
              if (!option) continue;
              const key = `${height % 2}:${centerColumn}`;
              const options = byClass.get(key) ?? [];
              options.push(option);
              byClass.set(key, options);
            }
          }
        }
      }
    }
  }
  const compareOptions = (left, right) =>
    left.logAreaDeviation - right.logAreaDeviation ||
    left.tieBreak - right.tieBreak;
  const allOptions = [...byClass.values()].flat();
  for (const options of byClass.values()) options.sort(compareOptions);
  const retained = [];
  let truncated = false;
  for (const options of byClass.values()) {
    retained.push(...options.slice(0, 8));
    if (options.length > 8) truncated = true;
  }
  retained.sort(compareOptions);
  return {
    options: retained,
    truncated,
    available: allOptions.length,
  };
}

function rectangularBandParityAllows(rows, columns, startColumn, endColumn) {
  const nodeCount = rows * columns;
  const startColor = startColumn % 2;
  const endColor = ((rows - 1) + endColumn) % 2;
  if (nodeCount % 2 === 0) return startColor !== endColor;
  const colorSizes = [0, 0];
  for (let row = 0; row < rows; row += 1)
    for (let column = 0; column < columns; column += 1)
      colorSizes[(row + column) % 2] += 1;
  const majority = colorSizes[0] > colorSizes[1] ? 0 : 1;
  return startColor === majority && endColor === majority;
}

function orderedPortColumns(columns, seed, label) {
  return [...columns].sort(
    (left, right) =>
      moduleSeedHash(seed, `${label}:${left}`) -
        moduleSeedHash(seed, `${label}:${right}`) ||
      left - right,
  );
}

function selectBandPorts(rows, columns, starts, ends, seed, label) {
  const startColumns = orderedPortColumns(starts, seed, `${label}:start`);
  const endColumns = orderedPortColumns(ends, seed, `${label}:end`);
  for (const startColumn of startColumns) {
    for (const endColumn of endColumns) {
      if (
        rectangularBandParityAllows(
          rows,
          columns,
          startColumn,
          endColumn,
        )
      )
        return { startColumn, endColumn };
    }
  }
  return null;
}

function chamberModulePortColumns(allocation, room) {
  const minimumX = room.room.minX;
  const maximumX = room.room.maxX;
  const halfWidth = allocation.verticalCorridorWidthMeters / 2;
  return Array.from(
    {
      length:
        room.bounds.maxColumn - room.bounds.minColumn + 1,
    },
    (_, offset) => room.bounds.minColumn + offset,
  ).filter((column) => {
    const center = allocation.columnCenters[column];
    return (
      center - halfWidth >= minimumX - GEOMETRY_EPSILON &&
      center + halfWidth <= maximumX + GEOMETRY_EPSILON
    );
  });
}

function moduleBands(allocation, rooms, seed) {
  const cellById = cellsById(allocation);
  const entrance = cellById.get(
    allocation.endpointPlacement.resolved.entrance.nodeId,
  );
  const exit = cellById.get(
    allocation.endpointPlacement.resolved.exit.nodeId,
  );
  if (!entrance || !exit) return null;
  const topTerminal = entrance.row === 0 ? entrance : exit;
  const bottomTerminal =
    entrance.row === allocation.rows - 1 ? entrance : exit;
  const descriptors = [];
  for (let index = 0; index <= rooms.length; index += 1) {
    const previous = index === 0 ? null : rooms[index - 1];
    const next = index === rooms.length ? null : rooms[index];
    const rowOffset = previous ? previous.bounds.maxRow + 1 : 0;
    const endRow = next ? next.bounds.minRow - 1 : allocation.rows - 1;
    const height = endRow - rowOffset + 1;
    if (height < 2 || (allocation.columns % 2 === 1 && height < 4))
      return null;
    const starts = previous
      ? chamberModulePortColumns(allocation, previous)
      : [topTerminal.column];
    const ends = next
      ? chamberModulePortColumns(allocation, next)
      : [bottomTerminal.column];
    if (starts.length === 0 || ends.length === 0) return null;
    const ports = selectBandPorts(
      height,
      allocation.columns,
      starts,
      ends,
      seed,
      `band-${index}-${rowOffset}-${height}`,
    );
    if (!ports) return null;
    descriptors.push({
      index,
      rowOffset,
      height,
      startColumn: ports.startColumn,
      endColumn: ports.endColumn,
      startId:
        index === 0
          ? topTerminal === entrance
            ? allocation.endpointPlacement.resolved.entrance.nodeId
            : allocation.endpointPlacement.resolved.exit.nodeId
          : rooms[index - 1].chamberId,
      endId:
        index === rooms.length
          ? bottomTerminal === entrance
            ? allocation.endpointPlacement.resolved.entrance.nodeId
            : allocation.endpointPlacement.resolved.exit.nodeId
          : rooms[index].chamberId,
    });
  }
  return descriptors;
}

function modulePlacementComparator(left, right, seed) {
  const leftDeviations = left
    .map((option) => option.logAreaDeviation)
    .sort((a, b) => b - a);
  const rightDeviations = right
    .map((option) => option.logAreaDeviation)
    .sort((a, b) => b - a);
  for (let index = 0; index < leftDeviations.length; index += 1) {
    if (leftDeviations[index] !== rightDeviations[index])
      return leftDeviations[index] - rightDeviations[index];
  }
  const leftKey = left
    .map((option) => `${option.chamberId}:${option.bounds.minRow}:${option.centerColumn}`)
    .join("|");
  const rightKey = right
    .map((option) => `${option.chamberId}:${option.bounds.minRow}:${option.centerColumn}`)
    .join("|");
  return moduleSeedHash(seed, leftKey) - moduleSeedHash(seed, rightKey);
}

function modulePlacementTuples(allocation, config, categories, seed) {
  const choices = categories.map((preference, index) =>
    moduleRoomOptions(
      allocation,
      config,
      typeof preference === "string" ? preference : preference.category,
      index,
      seed,
    ),
  );
  if (choices.some(({ options }) => options.length === 0))
    return {
      tuples: [],
      complete: choices.every(({ truncated }) => !truncated),
      choices: choices.map(({ available }) => available),
      unsupported: true,
    };

  const tuples = [];
  let compatibleTupleCount = 0;
  const selected = [];
  const enumerate = (categoryIndex) => {
    if (categoryIndex === choices.length) {
      const rooms = [...selected].sort(
        (left, right) =>
          left.bounds.minRow - right.bounds.minRow ||
          left.bounds.minColumn - right.bounds.minColumn,
      );
      const bands = moduleBands(allocation, rooms, seed);
      if (!bands) return;
      compatibleTupleCount += 1;
      tuples.push({ options: [...selected], rooms, bands });
      return;
    }
    for (const option of choices[categoryIndex].options) {
      if (selected.some((existing) => reservationConflict(existing, option)))
        continue;
      selected.push(option);
      enumerate(categoryIndex + 1);
      selected.pop();
    }
  };
  enumerate(0);
  tuples.sort((left, right) =>
    modulePlacementComparator(left.options, right.options, seed),
  );
  const complete =
    compatibleTupleCount <= 4 &&
    choices.every(({ truncated }) => !truncated);
  return {
    tuples: tuples.slice(0, 4),
    complete,
    choices: choices.map(({ available }) => available),
    unsupported: false,
  };
}

function bandBasePath(
  descriptor,
  allocation,
  seed,
  generateRectangularPath,
) {
  const generated = generateRectangularPath({
    rows: descriptor.height,
    columns: allocation.columns,
    start: `node-0-${descriptor.startColumn}`,
    end: `node-${descriptor.height - 1}-${descriptor.endColumn}`,
    seed: `${seed}:module-band-${descriptor.index}`,
  });
  if (generated.status !== "found" || !generated.path)
    return {
      status: generated.status ?? "unresolved",
      path: null,
    };
  const path = [];
  for (const id of generated.path) {
    const match = /^node-(\d+)-(\d+)$/.exec(id);
    if (!match) return { status: "invalid", path: null };
    const row = descriptor.rowOffset + Number(match[1]);
    const column = Number(match[2]);
    const nodeId = allocation.gridNodeIds[row]?.[column];
    if (!nodeId)
      return { status: "invalid", path: null };
    path.push({ id: nodeId, row, column });
  }
  if (
    path.length !== descriptor.height * allocation.columns ||
    new Set(path.map(({ id }) => id)).size !== path.length ||
    path[0].column !== descriptor.startColumn ||
    path.at(-1).column !== descriptor.endColumn
  )
    return { status: "invalid", path: null };
  for (let index = 1; index < path.length; index += 1)
    if (
      Math.abs(path[index - 1].row - path[index].row) +
        Math.abs(path[index - 1].column - path[index].column) !==
      1
    )
      return { status: "invalid", path: null };
  return { status: "found", path };
}

function chamberSideCycle(allocation, room, side) {
  const { minRow, maxRow, minColumn, maxColumn } = room.bounds;
  const minSideColumn = side === "left" ? 0 : maxColumn + 1;
  const maxSideColumn = side === "left" ? minColumn - 1 : allocation.columns - 1;
  const width = maxSideColumn - minSideColumn + 1;
  const height = maxRow - minRow + 1;
  const coordinates = rectangularCycleCoordinates(height, width);
  if (!coordinates) return null;
  return coordinates.map(({ row, column }) => ({
    row: minRow + row,
    column: minSideColumn + column,
    id: allocation.gridNodeIds[minRow + row]?.[minSideColumn + column],
  }));
}

function spliceChamberPatches(path, allocation, room, side, boundary) {
  const cycle = chamberSideCycle(allocation, room, side);
  if (!cycle || cycle.some(({ id }) => !id)) return null;
  const { minRow, maxRow, minColumn, maxColumn } = room.bounds;
  const minColumnForSide =
    side === "left" ? 0 : maxColumn + 1;
  const maxColumnForSide =
    side === "left" ? minColumn - 1 : allocation.columns - 1;
  return spliceCycleIntoBandPath(
    path,
    cycle,
    boundary === "top" ? minRow : maxRow,
    boundary === "top" ? minRow - 1 : maxRow + 1,
    minColumnForSide,
    maxColumnForSide,
  );
}

function composeChamberModulePath(
  allocation,
  rooms,
  bands,
  seed,
  generateRectangularPath,
) {
  const bandPaths = [];
  for (const band of bands) {
    const generated = bandBasePath(
      band,
      allocation,
      seed,
      generateRectangularPath,
    );
    if (generated.status !== "found")
      return { status: generated.status, path: null, failedBand: band.index };
    let path = generated.path;
    if (band.index > 0) {
      const upperRoom = rooms[band.index - 1];
      path = spliceChamberPatches(
        path,
        allocation,
        upperRoom,
        "right",
        "bottom",
      );
      if (!path)
        return {
          status: "incompatible-interface",
          path: null,
          failedBand: band.index,
        };
    }
    if (band.index < rooms.length) {
      const lowerRoom = rooms[band.index];
      path = spliceChamberPatches(
        path,
        allocation,
        lowerRoom,
        "left",
        "top",
      );
      if (!path)
        return {
          status: "incompatible-interface",
          path: null,
          failedBand: band.index,
        };
    }
    bandPaths.push(path);
  }

  const path = [];
  for (let index = 0; index < rooms.length; index += 1) {
    path.push(...bandPaths[index].map(({ id }) => id));
    path.push(rooms[index].chamberId);
  }
  path.push(...bandPaths.at(-1).map(({ id }) => id));
  const interfaces = new Map();
  const rememberInterface = (chamberId, corridorCell, chamberCell) => {
    const key = [chamberId, corridorCell.id].sort().join("|");
    interfaces.set(key, {
      first: { row: corridorCell.row, column: corridorCell.column },
      second: chamberCell,
    });
  };
  for (let index = 0; index < rooms.length; index += 1) {
    const room = rooms[index];
    const above = bandPaths[index].at(-1);
    const aboveColumn = bands[index].endColumn;
    rememberInterface(
      room.chamberId,
      above,
      { row: room.bounds.minRow, column: aboveColumn },
    );
    const below = bandPaths[index + 1][0];
    const belowColumn = bands[index + 1].startColumn;
    rememberInterface(
      room.chamberId,
      below,
      { row: room.bounds.maxRow, column: belowColumn },
    );
  }
  return { status: "found", path, interfaces };
}

function topologyFromModulePath(allocation, path, seed, interfaces) {
  const cellsByNode = new Map();
  for (let row = 0; row < allocation.gridNodeIds.length; row += 1) {
    for (let column = 0; column < allocation.gridNodeIds[row].length; column += 1) {
      const id = allocation.gridNodeIds[row][column];
      if (!id) continue;
      const cells = cellsByNode.get(id) ?? [];
      cells.push({ row, column });
      cellsByNode.set(id, cells);
    }
  }
  const chamberIds = new Set(allocation.chambers.map((room) => room.nodeId));
  const nodes = [...cellsByNode].map(([id, footprintCells]) => ({
    id,
    row: footprintCells[0].row,
    column: footprintCells[0].column,
    kind: chamberIds.has(id) ? "chamber" : "corridor",
    region: "unicursal",
    footprintCells,
  }));
  const edges = [];
  for (let index = 1; index < path.length; index += 1) {
    const firstId = path[index - 1];
    const secondId = path[index];
    let interfaceCells = null;
    const explicit = interfaces.get([firstId, secondId].sort().join("|"));
    if (explicit) {
      interfaceCells = [explicit.first, explicit.second];
    } else {
      for (const first of cellsByNode.get(firstId) ?? []) {
        for (const second of cellsByNode.get(secondId) ?? []) {
          if (
            Math.abs(first.row - second.row) +
              Math.abs(first.column - second.column) ===
            1
          ) {
            interfaceCells = [first, second];
            break;
          }
        }
        if (interfaceCells) break;
      }
    }
    if (!interfaceCells)
      return {
        topology: null,
        reason: "A composed path step lacks an actual contracted grid interface.",
      };
    const [from, to] = [firstId, secondId].sort();
    edges.push({
      id: `edge-${from}-${to}`,
      from,
      to,
      kind: "unicursal",
      interface: {
        first: { ...interfaceCells[0] },
        second: { ...interfaceCells[1] },
      },
    });
  }
  return {
    topology: {
      mode: "labyrinth",
      seed,
      nodes,
      edges,
      gridNodeIds: allocation.gridNodeIds,
    },
    reason: null,
  };
}

export function constructParityAwareChamberModules({
  allocation,
  config,
  categories,
  seed,
  minimumActiveNodes,
  generateRectangularPath,
  constructGeometry,
  validatePhysicalCandidate,
}) {
  const endpointCells = cellsById(allocation);
  const entrance = endpointCells?.get(
    allocation.endpointPlacement.resolved.entrance.nodeId,
  );
  const exit = endpointCells?.get(
    allocation.endpointPlacement.resolved.exit.nodeId,
  );
  const supportedEndpoints =
    (entrance?.row === 0 && exit?.row === allocation.rows - 1) ||
    (exit?.row === 0 && entrance?.row === allocation.rows - 1);
  if (
    !Array.isArray(categories) ||
    categories.length < 2 ||
    categories.length > 3 ||
    allocation.columns < 7 ||
    !supportedEndpoints
  )
    return {
      status: "unsupported-constructive-domain",
      reason:
        "The bounded module template supports two or three chambers on a width-at-least-seven grid with opposite top/bottom boundary endpoints.",
      candidateFound: false,
      allocation,
      topology: null,
      geometry: null,
      diagnostics: {
        placementTrials: 0,
        globalPostReservationSearch: false,
      },
    };

  if (
    allocation.columns % 2 === 1 &&
    allocation.rows <
      3 * categories.length + 4 * (categories.length + 1)
  )
    return {
      status: "unsupported-constructive-domain",
      reason:
        "The odd-width full-band template requires at least three chamber rows and four rows per intermediate band; this allocation cannot fit that supported construction class.",
      candidateFound: false,
      allocation,
      topology: null,
      geometry: null,
      diagnostics: {
        placementTrials: 0,
        globalPostReservationSearch: false,
        requiredRows:
          3 * categories.length + 4 * (categories.length + 1),
        availableRows: allocation.rows,
      },
    };

  const placements = modulePlacementTuples(
    allocation,
    config,
    categories,
    seed,
  );
  if (placements.unsupported)
    return {
      status: "unsupported-constructive-domain",
      reason:
        "No increment-aligned rectangular chamber footprint satisfies the bounded side-cycle module constraints.",
      candidateFound: false,
      allocation,
      topology: null,
      geometry: null,
      diagnostics: {
        placementTrials: 0,
        globalPostReservationSearch: false,
        availableRoomOptionsByCategory: placements.choices,
      },
    };
  if (placements.tuples.length === 0)
    return {
      status: "unresolved",
      reason:
        "No bounded chamber placement tuple has separated bands with parity-compatible ports.",
      candidateFound: false,
      allocation,
      topology: null,
      geometry: null,
      diagnostics: {
        placementTrials: 0,
        globalPostReservationSearch: false,
        availableRoomOptionsByCategory: placements.choices,
      },
    };

  const failures = [];
  for (const [tupleIndex, tuple] of placements.tuples.entries()) {
    const reservedAllocation = materializeReservation(
      allocation,
      tuple.options,
    );
    if (reservedAllocation.activeNodeCount < minimumActiveNodes) {
      failures.push({
        status: "minimum-active-nodes-not-met",
        activeNodeCount: reservedAllocation.activeNodeCount,
      });
      continue;
    }
    const composed = composeChamberModulePath(
      reservedAllocation,
      tuple.rooms,
      tuple.bands,
      seed,
      generateRectangularPath,
    );
    if (composed.status !== "found") {
      failures.push({
        status: composed.status,
        failedBand: composed.failedBand,
        localPathStatus: composed.status,
        rooms: tuple.rooms.map((room) => ({
          bounds: room.bounds,
          widthMeters: room.widthMeters,
          depthMeters: room.depthMeters,
        })),
        bands: tuple.bands,
      });
      continue;
    }
    const path = composed.path;
    const entranceId =
      reservedAllocation.endpointPlacement.resolved.entrance.nodeId;
    const exitId =
      reservedAllocation.endpointPlacement.resolved.exit.nodeId;
    if (path[0] === exitId && path.at(-1) === entranceId) path.reverse();
    const built = topologyFromModulePath(
      reservedAllocation,
      path,
      seed,
      composed.interfaces,
    );
    if (!built.topology)
      return {
        status: "invariant-failed",
        reason: built.reason,
        candidateFound: false,
        allocation: reservedAllocation,
        topology: null,
        geometry: null,
        diagnostics: {
          placementTrials: tupleIndex + 1,
          globalPostReservationSearch: false,
        },
      };
    const topology = built.topology;
    const invariant = verifyContractedPath(topology, reservedAllocation, path);
    if (!invariant.valid)
      return {
        status: "invariant-failed",
        reason: invariant.reason,
        candidateFound: false,
        allocation: reservedAllocation,
        topology,
        geometry: null,
        diagnostics: {
          placementTrials: tupleIndex + 1,
          globalPostReservationSearch: false,
          invariant,
        },
      };

    const preferences = reservedAllocation.chambers.map((room, index) => {
      const incident = topology.edges.filter(
        (edge) => edge.from === room.nodeId || edge.to === room.nodeId,
      );
      const widths = incident.map((edge) =>
        interfaceWidth(
          reservedAllocation,
          edge.interface.first,
          edge.interface.second,
        ),
      );
      const reference = widths.reduce((sum, width) => sum + width, 0) / widths.length;
      const category =
        typeof categories[index] === "string"
          ? categories[index]
          : categories[index].category;
      const factor = CATEGORY_FACTORS[String(category).toLowerCase()];
      const targetArea = (factor * reference) ** 2;
      return {
        id: room.id,
        category: String(category).toLowerCase(),
        targetFactor: factor,
        targetReferenceWidthMeters: reference,
        recognitionReferenceWidthMeters: Math.max(...widths),
        targetClearAreaSquareMeters: targetArea,
        actualClearDimensionsMeters: [room.widthMeters, room.depthMeters],
        actualClearAreaSquareMeters: room.areaMetersSquared,
        logAreaDeviation: Math.abs(
          Math.log(room.areaMetersSquared / targetArea),
        ),
        adjacentInterfaceWidthsMeters: widths,
      };
    });
    if (
      reservedAllocation.chambers.some(
        (room, index) =>
          preferences[index].adjacentInterfaceWidthsMeters.length !== 2 ||
          Math.min(room.widthMeters, room.depthMeters) + GEOMETRY_EPSILON <
            2 * preferences[index].recognitionReferenceWidthMeters,
      )
    ) {
      failures.push({ status: "chamber-recognition-or-degree-failed" });
      continue;
    }

    const construction = constructGeometry(
      topology,
      config,
      reservedAllocation,
    );
    if (!construction.geometry) {
      failures.push({
        status: "construction-invalid",
        rooms: reservedAllocation.chambers.map((room) => ({
          id: room.id,
          widthMeters: room.widthMeters,
          depthMeters: room.depthMeters,
          gridCells: room.gridCells.length,
          cells: room.gridCells.map((cell) => ({
            ...cell,
            centerX: reservedAllocation.columnCenters[cell.column],
            centerY: reservedAllocation.rowCenters[cell.row],
            bounds: reservedAllocation.nodeBoundsById[
              reservedAllocation.gridNodeIds[cell.row][cell.column]
            ],
          })),
        })),
        reasons: construction.issues.map((issue) => issue.message),
      });
      continue;
    }
    const physicalValidation = validatePhysicalCandidate(
      topology,
      construction.geometry,
      config.minimumPassageWidthMeters,
    );
    if (physicalValidation.status !== "valid") {
      failures.push({
        status: physicalValidation.status,
        rooms: reservedAllocation.chambers.map((room) => ({
          id: room.id,
          bounds: {
            minX: room.minX,
            maxX: room.maxX,
            minY: room.minY,
            maxY: room.maxY,
          },
          widthMeters: room.widthMeters,
          depthMeters: room.depthMeters,
          gridCells: room.gridCells.length,
          cells: room.gridCells.map((cell) => ({
            ...cell,
            centerX: reservedAllocation.columnCenters[cell.column],
            centerY: reservedAllocation.rowCenters[cell.row],
            bounds: reservedAllocation.nodeBoundsById[
              reservedAllocation.gridNodeIds[cell.row][cell.column]
            ],
          })),
        })),
        overlappingWalls: reservedAllocation.chambers.map((room) => ({
          chamberId: room.id,
          walls: construction.geometry.walls
            .filter((wall) => {
              const half = wall.thicknessMeters / 2;
              return (
                Math.min(wall.start.x, wall.end.x) - half <
                  room.maxX - GEOMETRY_EPSILON &&
                Math.max(wall.start.x, wall.end.x) + half >
                  room.minX + GEOMETRY_EPSILON &&
                Math.min(wall.start.y, wall.end.y) - half <
                  room.maxY - GEOMETRY_EPSILON &&
                Math.max(wall.start.y, wall.end.y) + half >
                  room.minY + GEOMETRY_EPSILON
              );
            })
            .map((wall) => ({
              id: wall.id,
              start: wall.start,
              end: wall.end,
              thicknessMeters: wall.thicknessMeters,
            })),
        })),
        reasons: physicalValidation.navigation.issues.map(
          (issue) => issue.message,
        ),
      });
      continue;
    }
    return {
      status: "best-known",
      reason:
        "A physically validated candidate was found by bounded chamber-module composition; chamber placement and preference ranking are not exhaustive.",
      constructionMethod: "parity-aware-chamber-module-composition",
      candidateFound: true,
      allocation: reservedAllocation,
      topology,
      path,
      geometry: construction.geometry,
      physicalValidation,
      chambers: preferences,
      contractedGraphParity: contractedGridParity(reservedAllocation),
      searchStatus: "bounded-template",
      diagnostics: {
        placementTrials: tupleIndex + 1,
        placementTupleEnumerationComplete: placements.complete,
        availableRoomOptionsByCategory: placements.choices,
        globalPostReservationSearch: false,
        localPathBandCount: tuple.bands.length,
        localCycleSplices: categories.length * 2,
        physicalChecks: 1,
        activeNodes: topology.nodes.length,
        invariant,
        bands: tuple.bands.map(
          ({ index, rowOffset, height, startColumn, endColumn }) => ({
            index,
            rowOffset,
            height,
            startColumn,
            endColumn,
          }),
        ),
        chamberGridFootprints: tuple.rooms.map(
          ({ chamberId, bounds }) => ({ chamberId, ...bounds }),
        ),
        failures,
      },
    };
  }

  return {
    status: placements.complete ? "unresolved" : "resource-limit",
    reason:
      "The bounded compatible chamber-module placements did not produce a physically validated candidate; no infeasibility is established.",
    candidateFound: false,
    allocation,
    topology: null,
    geometry: null,
    chambers: [],
    searchStatus: placements.complete ? "bounded-template" : "resource-limit",
    diagnostics: {
      placementTrials: placements.tuples.length,
      placementTupleEnumerationComplete: placements.complete,
      availableRoomOptionsByCategory: placements.choices,
      globalPostReservationSearch: false,
      failures,
    },
  };
}

export function collapsePathIntervals(path, intervals) {
  const ordered = [...intervals].sort((left, right) => left.start - right.start);
  let previousEnd = 0;
  for (const interval of ordered) {
    if (
      interval.start <= 0 ||
      interval.end >= path.length - 1 ||
      interval.start > interval.end ||
      interval.start <= previousEnd
    )
      return null;
    previousEnd = interval.end;
  }
  const chamberAt = new Map();
  for (const interval of ordered) {
    for (let index = interval.start; index <= interval.end; index += 1)
      chamberAt.set(index, interval.chamberId);
  }
  const result = [];
  for (let index = 0; index < path.length; index += 1) {
    const id = chamberAt.get(index) ?? path[index];
    if (result.at(-1) !== id) result.push(id);
  }
  return result;
}

export function constructVariableRectangles({
  allocation,
  hostTopology,
  config,
  categories,
  minimumActiveNodes,
  constructGeometry,
  validatePhysicalCandidate,
}) {
  const host = physicalGridPath(hostTopology, allocation);
  if (host.status !== "valid") {
    return {
      status: hostTopology.generationStatus
        ? `host-path-${hostTopology.generationStatus}`
        : host.status,
      reason:
        hostTopology.generationIssue ?? host.reason,
      allocation,
      topology: null,
      geometry: null,
      candidate: null,
      diagnostics: { examinedIntervals: 0, selectionSearchComplete: true, physicalChecks: 0 },
    };
  }

  const enumeration = enumerateRegions(
    allocation,
    config,
    host.path,
    host.cellById,
  );
  if (enumeration.status !== "complete") {
    return {
      status: enumeration.status,
      allocation,
      topology: null,
      geometry: null,
      candidate: null,
      diagnostics: {
        examinedIntervals: enumeration.examinedIntervals,
        selectionSearchComplete: false,
        physicalChecks: 0,
      },
    };
  }
  const selection = selectRegions(
    allocation,
    config,
    enumeration.regions,
    categories,
    minimumActiveNodes,
  );
  if (selection.selections.length === 0) {
    return {
      status: selection.status,
      allocation,
      topology: null,
      geometry: null,
      candidate: null,
      diagnostics: {
        rectangularPathRegions: enumeration.regions.length,
        examinedIntervals: enumeration.examinedIntervals,
        selectionSearchComplete: selection.complete,
        selectionTuplesExamined: selection.examined,
        physicalChecks: 0,
      },
    };
  }

  const failures = [];
  let physicalChecks = 0;
  let bestValidated = null;
  for (const regions of selection.selections) {
    physicalChecks += 1;
    const materialized = materializeSelection(
      allocation,
      host.path,
      regions,
      hostTopology.seed,
    );
    const invariant = verifyContractedPath(
      materialized.topology,
      materialized.allocation,
      materialized.path,
    );
    if (!invariant.valid) {
      return {
        status: "invariant-failed",
        reason: invariant.reason,
        allocation: materialized.allocation,
        topology: materialized.topology,
        geometry: null,
        candidate: null,
        diagnostics: {
          rectangularPathRegions: enumeration.regions.length,
          examinedIntervals: enumeration.examinedIntervals,
          selectionSearchComplete: selection.complete,
          selectionTuplesExamined: selection.examined,
          physicalChecks,
        },
      };
    }

    const construction = constructGeometry(
      materialized.topology,
      config,
      materialized.allocation,
    );
    if (!construction.geometry) {
      failures.push({
        status: "construction-invalid",
        reasons: construction.issues.map((issue) => issue.message),
      });
      continue;
    }
    const validation = validatePhysicalCandidate(
      materialized.topology,
      construction.geometry,
      config.minimumPassageWidthMeters,
    );
    if (validation.status !== "valid") {
      failures.push({
        status: validation.status,
        reasons: validation.navigation.issues.map((issue) => issue.message),
      });
      continue;
    }

    bestValidated = {
      allocation: materialized.allocation,
      topology: materialized.topology,
      path: materialized.path,
      geometry: construction.geometry,
      physicalValidation: validation,
      chambers: regions.map((region) => ({
        id: region.chamberId,
        category: region.category,
        targetFactor: region.targetFactor,
        targetReferenceWidthMeters: region.targetReferenceWidthMeters,
        recognitionReferenceWidthMeters: region.recognitionWidthMeters,
        targetClearAreaSquareMeters: region.targetAreaMetersSquared,
        actualClearDimensionsMeters: [
          region.widthMeters,
          region.depthMeters,
        ],
        actualClearAreaSquareMeters: region.areaMetersSquared,
        logAreaDeviation: region.logAreaDeviation,
        pathInterval: [region.start, region.end],
        adjacentInterfaceWidthsMeters: region.adjacentWidthsMeters,
        ratio: region.ratio,
      })),
      ranking: {
        minimumAxisUtilization: Math.min(
          allocation.widthMeters / config.widthMeters,
          allocation.depthMeters / config.depthMeters,
        ),
        areaUtilization:
          (allocation.widthMeters * allocation.depthMeters) /
          (config.widthMeters * config.depthMeters),
        worstFirstDeviationVector: regions
          .map((region) => region.logAreaDeviation)
          .sort((left, right) => right - left),
        activeNodes: materialized.allocation.activeNodeCount,
        corridorWidthDisparity:
          allocation.corridorWidthRangeMeters[1] -
          allocation.corridorWidthRangeMeters[0],
        footprintAspectRatioDeviation: Math.abs(
          Math.log(allocation.widthMeters / allocation.depthMeters) -
            Math.log(config.widthMeters / config.depthMeters),
        ),
      },
    };
    break;
  }

  const searchComplete = selection.complete;
  const diagnostics = {
    rectangularPathRegions: enumeration.regions.length,
    examinedIntervals: enumeration.examinedIntervals,
    selectionSearchComplete: searchComplete,
    selectionTuplesExamined: selection.examined,
    physicalChecks,
    physicalFailures: failures,
  };
  if (bestValidated) {
    return {
      status: searchComplete ? "constructed" : "best-known",
      reason: searchComplete
        ? null
        : "A physically valid best-known candidate was found, but region-set enumeration reached its bound.",
      ...bestValidated,
      candidateFound: true,
      searchStatus: searchComplete ? "complete" : "resource-limit",
      diagnostics,
    };
  }
  return {
    status: searchComplete ? "no-physically-valid-candidate-on-host-path" : "resource-limit",
    reason: searchComplete
      ? "Every ranked compatible rectangle set on this seeded host path failed construction or independent physical validation."
      : "Region-set enumeration reached its bound before a physically valid ranked candidate was established.",
    candidateFound: false,
    searchStatus: searchComplete ? "complete" : "resource-limit",
    allocation,
    topology: null,
    geometry: null,
    candidate: null,
    diagnostics,
  };
}
