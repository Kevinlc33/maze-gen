import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { generateIntendedTopology, type IntendedTopology } from "./generator";

function isConnected(topology: IntendedTopology): boolean {
  const adjacent = new Map(
    topology.nodes.map((node) => [node.id, new Set<string>()]),
  );
  for (const edge of topology.edges) {
    adjacent.get(edge.from)?.add(edge.to);
    adjacent.get(edge.to)?.add(edge.from);
  }
  const visited = new Set<string>();
  const pending = [topology.nodes[0]?.id];
  while (pending.length > 0) {
    const nodeId = pending.pop();
    if (!nodeId || visited.has(nodeId)) continue;
    visited.add(nodeId);
    for (const neighbor of adjacent.get(nodeId) ?? []) pending.push(neighbor);
  }
  return visited.size === topology.nodes.length;
}

function nodePosition(topology: IntendedTopology, id: string) {
  return topology.nodes.find((node) => node.id === id);
}

function topologyPath(topology: IntendedTopology, start: string): string[] {
  const adjacent = new Map(
    topology.nodes.map((node) => [node.id, new Set<string>()]),
  );
  for (const edge of topology.edges) {
    adjacent.get(edge.from)?.add(edge.to);
    adjacent.get(edge.to)?.add(edge.from);
  }
  const path = [start];
  let previous: string | undefined;
  while (path.length < topology.nodes.length) {
    const current = path[path.length - 1];
    const next = [...(adjacent.get(current ?? "") ?? [])].find(
      (candidate) => candidate !== previous,
    );
    if (!current || !next) break;
    previous = current;
    path.push(next);
  }
  return path;
}

function turnsInPath(topology: IntendedTopology, path: readonly string[]) {
  let turns = 0;
  for (let index = 1; index < path.length - 1; index += 1) {
    const previous = nodePosition(topology, path[index - 1] ?? "");
    const current = nodePosition(topology, path[index] ?? "");
    const next = nodePosition(topology, path[index + 1] ?? "");
    if (!previous || !current || !next) continue;
    if (
      current.row - previous.row !== next.row - current.row ||
      current.column - previous.column !== next.column - current.column
    ) {
      turns += 1;
    }
  }
  return turns;
}

function pathShape(topology: IntendedTopology, path: readonly string[]) {
  const directions = [];
  for (let index = 1; index < path.length; index += 1) {
    const previous = nodePosition(topology, path[index - 1] ?? "");
    const current = nodePosition(topology, path[index] ?? "");
    if (!previous || !current) continue;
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
  const straightRuns: number[] = [];
  let runLength = 0;
  for (let index = 0; index < directions.length; index += 1) {
    if (index > 0 && directions[index] !== directions[index - 1]) {
      straightRuns.push(runLength);
      runLength = 0;
    }
    runLength += 1;
  }
  if (runLength > 0) straightRuns.push(runLength);
  const motifCounts = new Map<string, number>();
  for (let index = 0; index + 7 < directions.length; index += 1) {
    const motif = directions.slice(index, index + 8).join("");
    motifCounts.set(motif, (motifCounts.get(motif) ?? 0) + 1);
  }
  return {
    straightRuns,
    repeatedDirectionMotifs: [...motifCounts.values()].reduce(
      (total, count) => total + Math.max(0, count - 1),
      0,
    ),
    distinctDirectionMotifs: motifCounts.size,
  };
}

function canonicalEdgeSet(topology: IntendedTopology): Set<string> {
  return new Set(
    topology.edges.map((edge) => [edge.from, edge.to].sort().join("|")),
  );
}

function meanPairwiseJaccardDistance(edgeSets: readonly Set<string>[]): number {
  const distances: number[] = [];
  for (let first = 0; first < edgeSets.length; first += 1) {
    for (let second = first + 1; second < edgeSets.length; second += 1) {
      const left = edgeSets[first];
      const right = edgeSets[second];
      if (!left || !right) continue;
      const intersection = [...left].filter((edge) => right.has(edge)).length;
      distances.push(
        1 - intersection / (left.size + right.size - intersection),
      );
    }
  }
  return (
    distances.reduce((total, value) => total + value, 0) / distances.length
  );
}

describe("intended orthogonal topology", () => {
  it("reproduces identical topology for identical parameters", () => {
    const request = {
      rows: 6,
      columns: 8,
      mode: "maze" as const,
      seed: "repeatable",
      candidateIndex: 3,
    };
    expect(generateIntendedTopology(request)).toEqual(
      generateIntendedTopology(request),
    );
  });

  it("creates a continuous orthogonally adjacent unicursal sequence", () => {
    const topology = generateIntendedTopology({
      rows: 5,
      columns: 4,
      mode: "labyrinth",
      seed: "lab",
      entranceNodeId: "node-0-0",
      exitNodeId: "node-4-3",
    });
    expect(topology.edges).toHaveLength(topology.nodes.length - 1);
    expect(isConnected(topology)).toBe(true);
    for (const edge of topology.edges) {
      const from = nodePosition(topology, edge.from);
      const to = nodePosition(topology, edge.to);
      expect(from).toBeDefined();
      expect(to).toBeDefined();
      expect(
        Math.abs(from!.row - to!.row) + Math.abs(from!.column - to!.column),
      ).toBe(1);
    }
    const degrees = new Map<string, number>();
    for (const edge of topology.edges) {
      degrees.set(edge.from, (degrees.get(edge.from) ?? 0) + 1);
      degrees.set(edge.to, (degrees.get(edge.to) ?? 0) + 1);
    }
    expect([...degrees.values()].every((degree) => degree <= 2)).toBe(true);
  });

  it("reports when fixed perimeter endpoints cannot form a unicursal path", () => {
    const topology = generateIntendedTopology({
      rows: 19,
      columns: 19,
      mode: "labyrinth",
      seed: "parity-obstruction",
      entranceNodeId: "node-18-9",
      exitNodeId: "node-0-9",
    });

    expect(topology.generationIssue).toContain("single-route topology");
    expect(topology.generationStatus).toBe("proven-infeasible");
  });

  it("proves the higher-ranked 39-by-39 middle-endpoint grid impossible by parity", () => {
    const topology = generateIntendedTopology({
      rows: 39,
      columns: 39,
      mode: "labyrinth",
      seed: "primary-regression-parity",
      entranceNodeId: "node-38-19",
      exitNodeId: "node-0-19",
    });

    expect(topology.generationIssue).toContain("single-route topology");
    expect(topology.generationStatus).toBe("proven-infeasible");
  });

  it("constructs the independently validated 3-by-4 fixed-endpoint witness", () => {
    const topology = generateIntendedTopology({
      rows: 3,
      columns: 4,
      mode: "labyrinth",
      seed: "physical-witness-1",
      entranceNodeId: "node-0-1",
      exitNodeId: "node-2-0",
    });

    expect(topology.generationIssue).toBeUndefined();
    expect(topology.edges).toHaveLength(11);
    expect(isConnected(topology)).toBe(true);
    expect(topologyPath(topology, "node-0-1")).toHaveLength(12);
    expect(topologyPath(topology, "node-0-1").at(-1)).toBe("node-2-0");
    expect(topology.edges.every((edge) => edge.interface !== undefined)).toBe(
      true,
    );
  });

  it("constructs the odd-square strip witness in linear output size", () => {
    const topology = generateIntendedTopology({
      rows: 39,
      columns: 39,
      mode: "labyrinth",
      seed: "witness-1",
      entranceNodeId: "node-0-0",
      exitNodeId: "node-0-38",
    });

    expect(topology.generationIssue).toBeUndefined();
    expect(topology.edges).toHaveLength(1_520);
    expect(topologyPath(topology, "node-0-0").at(-1)).toBe("node-0-38");
    expect(topology.edges.every((edge) => edge.interface !== undefined)).toBe(
      true,
    );
  });

  it("constructs the parity-compatible 38-by-39 middle-endpoint path", () => {
    const request = {
      rows: 38,
      columns: 39,
      mode: "labyrinth" as const,
      seed: "south-north-middle",
      entranceNodeId: "node-37-19",
      exitNodeId: "node-0-19",
    };
    const topology = generateIntendedTopology(request);
    const path = topologyPath(topology, request.entranceNodeId);
    const shape = pathShape(topology, path);

    expect(topology.generationIssue).toBeUndefined();
    expect(topology.nodes).toHaveLength(38 * 39);
    expect(topology.edges).toHaveLength(38 * 39 - 1);
    expect(path).toHaveLength(38 * 39);
    expect(path[0]).toBe(request.entranceNodeId);
    expect(path.at(-1)).toBe(request.exitNodeId);
    expect(new Set(path).size).toBe(path.length);
    for (let index = 1; index < path.length; index += 1) {
      const previous = nodePosition(topology, path[index - 1] ?? "");
      const current = nodePosition(topology, path[index] ?? "");
      expect(previous).toBeDefined();
      expect(current).toBeDefined();
      expect(
        Math.abs(previous!.row - current!.row) +
          Math.abs(previous!.column - current!.column),
      ).toBe(1);
    }
    const straightRunHistogram = shape.straightRuns.reduce<
      Record<number, number>
    >((histogram, length) => {
      histogram[length] = (histogram[length] ?? 0) + 1;
      return histogram;
    }, {});
    expect(
      shape.straightRuns.reduce((total, length) => total + length, 0),
    ).toBe(path.length - 1);
    expect(Object.values(straightRunHistogram).reduce((a, b) => a + b, 0)).toBe(
      shape.straightRuns.length,
    );
    expect(shape.distinctDirectionMotifs).toBeGreaterThan(0);
  });

  it("reproduces a seeded path-cycle output exactly", () => {
    const request = {
      rows: 18,
      columns: 19,
      mode: "labyrinth" as const,
      seed: "repeatable-path-cycle",
      entranceNodeId: "node-17-9",
      exitNodeId: "node-0-9",
    };
    expect(generateIntendedTopology(request)).toEqual(
      generateIntendedTopology(request),
    );
  });

  it.each([
    [18, 19, 0.81],
    [38, 39, 0.953],
  ] as const)(
    "keeps seeded %ix%i path-cycle outputs distinct and lowers motif repetition",
    (rows, columns, baselineRepeatRate) => {
      const middleColumn = Math.floor(columns / 2);
      const start = `node-${rows - 1}-${middleColumn}`;
      const end = `node-0-${middleColumn}`;
      const samples = ["labyrinth-diversity-01", "labyrinth-diversity-02"].map(
        (seed) => {
          const topology = generateIntendedTopology({
            rows,
            columns,
            mode: "labyrinth",
            seed,
            entranceNodeId: start,
            exitNodeId: end,
          });
          const path = topologyPath(topology, start);
          const shape = pathShape(topology, path);
          expect(topology.generationIssue).toBeUndefined();
          expect(path).toHaveLength(rows * columns);
          expect(path.at(-1)).toBe(end);
          expect(new Set(path).size).toBe(path.length);
          expect(topology.edges).toHaveLength(path.length - 1);
          return {
            edgeSet: canonicalEdgeSet(topology),
            repeatRate:
              shape.repeatedDirectionMotifs / Math.max(1, path.length - 1 - 7),
          };
        },
      );

      expect(
        new Set(samples.map((sample) => [...sample.edgeSet].sort().join(";")))
          .size,
      ).toBe(samples.length);
      expect(
        meanPairwiseJaccardDistance(samples.map((sample) => sample.edgeSet)),
      ).toBeGreaterThanOrEqual(0.15);
      expect(
        samples.reduce((total, sample) => total + sample.repeatRate, 0) /
          samples.length,
      ).toBeLessThan(baselineRepeatRate - 0.15);
    },
  );

  it("preserves Hamilton-path invariants across supported fixed-endpoint rectangles", () => {
    fc.assert(
      fc.property(
        fc.constant(18),
        fc.string({ maxLength: 12 }),
        (rows, seed) => {
          const columns = 19;
          const middleColumn = Math.floor(columns / 2);
          const start = `node-${rows - 1}-${middleColumn}`;
          const end = `node-0-${middleColumn}`;
          const request = {
            rows,
            columns,
            mode: "labyrinth" as const,
            seed,
            entranceNodeId: start,
            exitNodeId: end,
          };
          const topology = generateIntendedTopology(request);
          const path = topologyPath(topology, start);

          expect(topology.generationIssue).toBeUndefined();
          expect(path).toHaveLength(rows * columns);
          expect(path.at(-1)).toBe(end);
          expect(new Set(path).size).toBe(rows * columns);
          expect(topology.edges).toHaveLength(rows * columns - 1);
          expect(isConnected(topology)).toBe(true);

          const degrees = new Map<string, number>();
          for (const edge of topology.edges) {
            degrees.set(edge.from, (degrees.get(edge.from) ?? 0) + 1);
            degrees.set(edge.to, (degrees.get(edge.to) ?? 0) + 1);
            const from = nodePosition(topology, edge.from);
            const to = nodePosition(topology, edge.to);
            expect(from).toBeDefined();
            expect(to).toBeDefined();
            expect(
              Math.abs(from!.row - to!.row) +
                Math.abs(from!.column - to!.column),
            ).toBe(1);
          }
          expect([...degrees.values()].every((degree) => degree <= 2)).toBe(
            true,
          );
        },
      ),
      { numRuns: 6 },
    );
  });

  it("constructs endpoint-compatible paths over even-height rectangles", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 6 }).map((value) => value * 2),
        fc.integer({ min: 2, max: 6 }).map((value) => value * 2 + 1),
        fc.string({ maxLength: 16 }),
        (rows, columns, seed) => {
          const middleColumn = Math.floor(columns / 2);
          const start = `node-${rows - 1}-${middleColumn}`;
          const end = `node-0-${middleColumn}`;
          const topology = generateIntendedTopology({
            rows,
            columns,
            mode: "labyrinth",
            seed,
            entranceNodeId: start,
            exitNodeId: end,
          });
          const path = topologyPath(topology, start);

          expect(topology.generationIssue).toBeUndefined();
          expect(path).toHaveLength(rows * columns);
          expect(path.at(-1)).toBe(end);
          expect(new Set(path).size).toBe(path.length);
          expect(topology.edges).toHaveLength(rows * columns - 1);
          for (let index = 1; index < path.length; index += 1) {
            const previous = nodePosition(topology, path[index - 1] ?? "");
            const current = nodePosition(topology, path[index] ?? "");
            expect(previous).toBeDefined();
            expect(current).toBeDefined();
            expect(
              Math.abs(previous!.row - current!.row) +
                Math.abs(previous!.column - current!.column),
            ).toBe(1);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it("constructs a deterministic high-winding path on a large odd rectangle", () => {
    const request = {
      rows: 59,
      columns: 39,
      mode: "labyrinth" as const,
      seed: "winding-rectangle",
      entranceNodeId: "node-0-0",
      exitNodeId: "node-58-38",
    };
    const first = generateIntendedTopology(request);
    const path = topologyPath(first, request.entranceNodeId);

    expect(first.generationIssue).toBeUndefined();
    expect(path).toHaveLength(request.rows * request.columns);
    expect(path.at(-1)).toBe(request.exitNodeId);
    expect(new Set(path).size).toBe(path.length);
    expect(turnsInPath(first, path)).toBeGreaterThan(2_000);
    expect(first.edges).toHaveLength(path.length - 1);
    expect(isConnected(first)).toBe(true);
    expect(first.edges.every((edge) => edge.interface !== undefined)).toBe(
      true,
    );
  });

  it("returns unresolved rather than declaring unsupported large search infeasible", () => {
    const topology = generateIntendedTopology({
      rows: 100,
      columns: 100,
      mode: "labyrinth",
      seed: "unsupported-large-layout",
      entranceNodeId: "node-49-0",
      exitNodeId: "node-49-99",
    });

    expect(topology.generationIssue).toContain("single-route topology");
    expect(topology.generationStatus).toBe("unresolved");
  });

  it("improves winding without changing the fixed endpoints or path invariant", () => {
    const request = {
      rows: 8,
      columns: 8,
      mode: "labyrinth" as const,
      seed: "winding-quality",
      entranceNodeId: "node-0-0",
      exitNodeId: "node-7-0",
    };
    const first = generateIntendedTopology(request);
    const second = generateIntendedTopology(request);
    const path = topologyPath(first, request.entranceNodeId);

    expect(first).toEqual(second);
    expect(path).toHaveLength(64);
    expect(path.at(-1)).toBe(request.exitNodeId);
    expect(turnsInPath(first, path)).toBeGreaterThan(7);
    expect(isConnected(first)).toBe(true);
  });

  it("preserves the path invariant over generated rectangular dimensions", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 12 }),
        fc.integer({ min: 2, max: 12 }),
        fc.string({ maxLength: 16 }),
        (rows, columns, seed) => {
          const endRow = rows - 1;
          const endColumn = rows % 2 === 0 ? 0 : columns - 1;
          const topology = generateIntendedTopology({
            rows,
            columns,
            mode: "labyrinth",
            seed,
            entranceNodeId: "node-0-0",
            exitNodeId: `node-${endRow}-${endColumn}`,
          });
          const path = topologyPath(topology, "node-0-0");
          expect(topology.generationIssue).toBeUndefined();
          expect(path).toHaveLength(rows * columns);
          expect(path.at(-1)).toBe(`node-${endRow}-${endColumn}`);
          expect(new Set(path).size).toBe(rows * columns);
          expect(topology.edges).toHaveLength(rows * columns - 1);
          expect(isConnected(topology)).toBe(true);
          expect(
            topology.edges.every((edge) => edge.interface !== undefined),
          ).toBe(true);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("generates connected maze and hybrid graphs", () => {
    for (const mode of ["maze", "hybrid"] as const) {
      const topology = generateIntendedTopology({
        rows: 5,
        columns: 5,
        mode,
        seed: "connected",
      });
      expect(isConnected(topology)).toBe(true);
      expect(topology.nodes).toHaveLength(25);
    }
  });

  it("creates both unicursal and branching regions in hybrid mode", () => {
    const topology = generateIntendedTopology({
      rows: 5,
      columns: 5,
      mode: "hybrid",
      seed: "hybrid",
      entranceNodeId: "node-0-0",
      exitNodeId: "node-4-4",
    });
    expect(topology.mode).toBe("hybrid");
    const unicursalCount = topology.nodes.filter(
      (node) => node.region === "unicursal",
    ).length;
    expect(unicursalCount).toBeGreaterThan(0);
    expect(unicursalCount).toBeLessThan(topology.nodes.length);
    expect(topology.edges.some((edge) => edge.kind === "unicursal")).toBe(true);
    expect(topology.nodes.some((node) => node.region === "branching")).toBe(
      true,
    );
  });

  it("adds only configured optional loops", () => {
    const tree = generateIntendedTopology({
      rows: 8,
      columns: 8,
      mode: "maze",
      seed: "loops",
      loopChance: 0,
    });
    const loopy = generateIntendedTopology({
      rows: 8,
      columns: 8,
      mode: "maze",
      seed: "loops",
      loopChance: 1,
    });
    expect(tree.edges).toHaveLength(tree.nodes.length - 1);
    expect(loopy.edges.length).toBeGreaterThan(tree.edges.length);
  });
});
