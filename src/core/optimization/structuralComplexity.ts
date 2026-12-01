import { stableFingerprint } from "../config/seed";
import {
  CANDIDATE_GENERATOR_ALGORITHM_VERSION,
  ORTHOGONAL_CONSTRUCTION_ALGORITHM_VERSION,
  PHYSICAL_NAVIGATION_ALGORITHM_VERSION,
  STRUCTURAL_COMPLEXITY_ALGORITHM_VERSION,
  TOPOLOGY_SIZING_ALGORITHM_VERSION,
} from "../algorithmVersions";
import { isValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import {
  createValidatedPassageMetrics,
  deriveValidatedCorridorGroups,
} from "./validatedDifficultyEvidence";

export interface StructuralComplexityMetrics {
  junctionDensity: number;
  branchingDegree: number;
  deadEndDensity: number;
  totalCorridorLengthMeters: number;
  loopStructure: number;
  alternativeRouteAvailability: number;
  semanticVertexCount: number;
  corridorGroupCount: number;
}

export type StructuralComplexityResult =
  | { status: "complete"; metrics: StructuralComplexityMetrics }
  | {
      status: "incomplete";
      reason: "route-metrics-incomplete" | "invalid-corridor-lengths";
    }
  | {
      status: "invalid";
      reason:
        | "unvalidated-navigation"
        | "invalid-semantic-boundaries"
        | "invalid-corridor-groups"
        | "invalid-structural-graph"
        | "numeric-overflow";
    };

export interface StructuralGraphEdge {
  id: string;
  fromVertexId: string;
  toVertexId: string;
  lengthMeters: number;
}

export interface StructuralGraph {
  vertexIds: readonly string[];
  edges: readonly StructuralGraphEdge[];
  entranceVertexId: string;
  exitVertexId: string;
}

interface ResidualEdge {
  to: string;
  reverseIndex: number;
  capacity: number;
}

function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function countComponents(
  vertexIds: readonly string[],
  edges: readonly StructuralGraphEdge[],
): number {
  const adjacent = new Map(vertexIds.map((id) => [id, [] as string[]]));
  for (const edge of edges) {
    if (edge.fromVertexId !== edge.toVertexId) {
      adjacent.get(edge.fromVertexId)?.push(edge.toVertexId);
      adjacent.get(edge.toVertexId)?.push(edge.fromVertexId);
    }
  }
  const visited = new Set<string>();
  let count = 0;
  for (const start of vertexIds) {
    if (visited.has(start)) continue;
    count += 1;
    visited.add(start);
    const pending = [start];
    while (pending.length > 0) {
      const current = pending.pop()!;
      for (const next of adjacent.get(current)!) {
        if (visited.has(next)) continue;
        visited.add(next);
        pending.push(next);
      }
    }
  }
  return count;
}

function edgeDisjointPathCount(graph: StructuralGraph): number {
  if (graph.entranceVertexId === graph.exitVertexId) return 0;
  const residual = new Map(
    graph.vertexIds.map((id) => [id, [] as ResidualEdge[]]),
  );
  for (const edge of [...graph.edges].sort((a, b) =>
    compareOrdinal(a.id, b.id),
  )) {
    if (edge.fromVertexId === edge.toVertexId) continue;
    const from = residual.get(edge.fromVertexId)!;
    const to = residual.get(edge.toVertexId)!;
    from.push({ to: edge.toVertexId, reverseIndex: to.length, capacity: 1 });
    to.push({
      to: edge.fromVertexId,
      reverseIndex: from.length - 1,
      capacity: 1,
    });
  }

  let flow = 0;
  while (true) {
    const parent = new Map<string, { from: string; edgeIndex: number }>();
    const visited = new Set([graph.entranceVertexId]);
    const pending = [graph.entranceVertexId];
    while (pending.length > 0 && !visited.has(graph.exitVertexId)) {
      const current = pending.shift()!;
      const outgoing = residual.get(current)!;
      for (let index = 0; index < outgoing.length; index += 1) {
        const edge = outgoing[index];
        if (edge.capacity <= 0 || visited.has(edge.to)) continue;
        visited.add(edge.to);
        parent.set(edge.to, { from: current, edgeIndex: index });
        pending.push(edge.to);
      }
    }
    if (!visited.has(graph.exitVertexId)) return flow;
    let current = graph.exitVertexId;
    while (current !== graph.entranceVertexId) {
      const previous = parent.get(current)!;
      const edge = residual.get(previous.from)![previous.edgeIndex];
      edge.capacity -= 1;
      const reverse = residual.get(edge.to)![edge.reverseIndex];
      reverse.capacity += 1;
      current = previous.from;
    }
    flow += 1;
  }
}

export function calculateStructuralComplexity(
  graph: StructuralGraph,
): StructuralComplexityResult {
  const vertices = [...graph.vertexIds].sort(compareOrdinal);
  const vertexSet = new Set(vertices);
  const edges = [...graph.edges].sort((a, b) => compareOrdinal(a.id, b.id));
  if (
    vertices.length === 0 ||
    vertexSet.size !== vertices.length ||
    !vertexSet.has(graph.entranceVertexId) ||
    !vertexSet.has(graph.exitVertexId) ||
    edges.some(
      (edge) =>
        !edge.id ||
        !vertexSet.has(edge.fromVertexId) ||
        !vertexSet.has(edge.toVertexId) ||
        !Number.isFinite(edge.lengthMeters) ||
        edge.lengthMeters < 0,
    ) ||
    new Set(edges.map(({ id }) => id)).size !== edges.length
  )
    return { status: "invalid", reason: "invalid-structural-graph" };

  const degrees = new Map(vertices.map((id) => [id, 0]));
  for (const edge of edges) {
    degrees.set(edge.fromVertexId, degrees.get(edge.fromVertexId)! + 1);
    degrees.set(edge.toVertexId, degrees.get(edge.toVertexId)! + 1);
  }
  const junctions = vertices.filter((id) => degrees.get(id)! >= 3);
  const nonterminals = vertices.filter(
    (id) => id !== graph.entranceVertexId && id !== graph.exitVertexId,
  );
  const deadEnds = nonterminals.filter((id) => degrees.get(id) === 1);
  const length = edges.reduce((total, edge) => total + edge.lengthMeters, 0);
  const branchingDegree =
    junctions.length === 0
      ? 0
      : junctions.reduce((total, id) => total + degrees.get(id)!, 0) /
        junctions.length;
  const values = [
    length,
    branchingDegree,
    junctions.length / vertices.length,
    nonterminals.length === 0 ? 0 : deadEnds.length / nonterminals.length,
  ];
  if (values.some((value) => !Number.isFinite(value))) {
    return { status: "invalid", reason: "numeric-overflow" };
  }
  const components = countComponents(vertices, edges);
  const loopStructure = edges.length - vertices.length + components;
  const alternativeRouteAvailability = Math.max(
    0,
    edgeDisjointPathCount({ ...graph, vertexIds: vertices, edges }) - 1,
  );

  return {
    status: "complete",
    metrics: {
      junctionDensity: values[2],
      branchingDegree,
      deadEndDensity: values[3],
      totalCorridorLengthMeters: length,
      loopStructure,
      alternativeRouteAvailability,
      semanticVertexCount: vertices.length,
      corridorGroupCount: edges.length,
    },
  };
}

export function analyzeStructuralComplexity(
  navigation: unknown,
  semanticBoundaryRegionIds: readonly string[] = [],
): StructuralComplexityResult {
  if (!isValidatedNavigationArtifact(navigation)) {
    return { status: "invalid", reason: "unvalidated-navigation" };
  }
  if (
    new Set(semanticBoundaryRegionIds).size !==
      semanticBoundaryRegionIds.length ||
    semanticBoundaryRegionIds.some((id) => !navigation.regions.includes(id))
  ) {
    return { status: "invalid", reason: "invalid-semantic-boundaries" };
  }
  if (navigation.routeMetricStatus !== "complete") {
    return { status: "incomplete", reason: "route-metrics-incomplete" };
  }
  const portalById = new Map(
    navigation.portals.map((portal) => [portal.id, portal]),
  );
  const excludedConnectionIds = new Set<string>();
  for (const connection of navigation.connections) {
    if (!connection.portalId) continue;
    const portal = portalById.get(connection.portalId);
    if (!portal)
      return { status: "invalid", reason: "invalid-corridor-groups" };
    if (portal.type === "permanently-inaccessible") {
      excludedConnectionIds.add(connection.id);
    }
  }
  const grouping = deriveValidatedCorridorGroups(
    navigation,
    semanticBoundaryRegionIds,
    excludedConnectionIds,
  );
  if (!grouping)
    return { status: "invalid", reason: "invalid-corridor-groups" };
  const connectionGroups = new Map<string, string>();
  for (const group of grouping.groups) {
    for (const connectionId of group.connectionIds) {
      connectionGroups.set(connectionId, group.id);
    }
  }
  const passageMetrics = createValidatedPassageMetrics(
    navigation,
    connectionGroups,
  );
  if (!passageMetrics) {
    return { status: "incomplete", reason: "invalid-corridor-lengths" };
  }
  const graph: StructuralGraph = {
    vertexIds: grouping.semanticRegionIds,
    edges: grouping.groups.map((group) => ({
      id: group.id,
      fromVertexId: group.fromRegionId,
      toVertexId: group.toRegionId,
      lengthMeters: group.connectionIds.reduce(
        (total, id) =>
          total + (passageMetrics.get(id)?.passageLengthMeters ?? Number.NaN),
        0,
      ),
    })),
    entranceVertexId: navigation.entranceRegionId,
    exitVertexId: navigation.exitRegionId,
  };
  return calculateStructuralComplexity(graph);
}

export interface StructuralComplexityCacheKey {
  readonly fingerprint: string;
  readonly algorithmVersion: string;
}

export function createStructuralComplexityCacheKey(
  navigation: unknown,
  semanticBoundaryRegionIds: readonly string[] = [],
): StructuralComplexityCacheKey | null {
  if (
    !isValidatedNavigationArtifact(navigation) ||
    navigation.routeMetricStatus !== "complete" ||
    new Set(semanticBoundaryRegionIds).size !==
      semanticBoundaryRegionIds.length ||
    semanticBoundaryRegionIds.some((id) => !navigation.regions.includes(id))
  )
    return null;
  const payload = {
    algorithmVersions: [
      STRUCTURAL_COMPLEXITY_ALGORITHM_VERSION,
      CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      ORTHOGONAL_CONSTRUCTION_ALGORITHM_VERSION,
      PHYSICAL_NAVIGATION_ALGORITHM_VERSION,
      TOPOLOGY_SIZING_ALGORITHM_VERSION,
    ],
    candidateId: navigation.candidateId,
    minimumPassageWidthMeters: navigation.minimumPassageWidthMeters,
    regions: [...navigation.regions].sort(compareOrdinal),
    connections: [...navigation.connections].sort((a, b) =>
      compareOrdinal(a.id, b.id),
    ),
    portals: [...navigation.portals].sort((a, b) => compareOrdinal(a.id, b.id)),
    entranceRegionId: navigation.entranceRegionId,
    exitRegionId: navigation.exitRegionId,
    semanticBoundaryRegionIds: [...semanticBoundaryRegionIds].sort(
      compareOrdinal,
    ),
    boundaryEvidence: [...navigation.boundaryEvidence].sort((a, b) =>
      compareOrdinal(
        JSON.stringify([a.from, a.to]),
        JSON.stringify([b.from, b.to]),
      ),
    ),
    routeLocations: [...navigation.routeLocations].sort((a, b) =>
      compareOrdinal(a.id, b.id),
    ),
    routeTravel: [...navigation.routeTravel].sort((a, b) =>
      compareOrdinal(
        JSON.stringify([a.fromLocationId, a.toLocationId]),
        JSON.stringify([b.fromLocationId, b.toLocationId]),
      ),
    ),
    routePassages: [...navigation.routePassages].sort((a, b) =>
      compareOrdinal(a.connectionId, b.connectionId),
    ),
  };
  return {
    fingerprint: stableFingerprint(JSON.stringify(payload)),
    algorithmVersion: STRUCTURAL_COMPLEXITY_ALGORITHM_VERSION,
  };
}

export class StructuralComplexityCache {
  private readonly entries = new Map<string, StructuralComplexityMetrics>();
  private readonly maximumEntries: number;

  constructor(maximumEntries = 256) {
    if (!Number.isSafeInteger(maximumEntries) || maximumEntries < 1) {
      throw new RangeError(
        "Structural complexity cache capacity must be a positive safe integer.",
      );
    }
    this.maximumEntries = maximumEntries;
  }

  get(
    key: StructuralComplexityCacheKey,
  ): StructuralComplexityMetrics | undefined {
    return this.entries.get(this.keyFor(key));
  }

  set(
    key: StructuralComplexityCacheKey,
    result: StructuralComplexityResult,
  ): void {
    if (result.status !== "complete") return;
    const cacheKey = this.keyFor(key);
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, result.metrics);
    while (this.entries.size > this.maximumEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest!);
    }
  }

  private keyFor(key: StructuralComplexityCacheKey): string {
    return JSON.stringify([key.algorithmVersion, key.fingerprint]);
  }
}
