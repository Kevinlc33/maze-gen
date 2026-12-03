import type {
  CandidateAnchorMapping,
  ProgressionAnchorProvenance,
  ProgressionConfigurationV1,
  ProgressionMode,
  ResolvedProgressionAnchorMapping,
} from "../domain/types";
import type { OrthogonalPortalAssignment } from "../geometry/orthogonalConstruction";
import { isValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import type { IntendedTopology } from "../topology/generator";
import { stableFingerprint } from "../config/seed";
import {
  planDeterministicObjectiveLocations,
  validatePortalSemantics,
} from "./progressionSemantics";

export type AnchorPlanningFailureReason =
  | "no-navigable-topology-location"
  | "no-available-passage"
  | "missing-portal-configuration"
  | "insufficient-passage-capacity"
  | "invalid-portal-semantics";

export type AnchorPlanningResult =
  | {
      status: "resolved";
      mappings: readonly CandidateAnchorMapping[];
      portalAssignments: readonly OrthogonalPortalAssignment[];
    }
  | {
      status: "unresolved";
      anchorId: string;
      reason: AnchorPlanningFailureReason;
    };

export interface ResolvedProgressionConfiguration {
  progressionMode: ProgressionMode;
  orderedRequiredObjectiveIds?: string[];
  objectives: Array<{
    id: string;
    anchorId: string;
    regionId: string;
    required: boolean;
    dependencies: string[];
  }>;
  exitDependencies: string[];
  provenance: ProgressionAnchorProvenance;
}

export type AnchorResolutionFailureReason =
  | "unvalidated-navigation"
  | "missing-anchor-mapping"
  | "duplicate-anchor-mapping"
  | "unknown-progression-anchor"
  | "mapping-kind-mismatch"
  | "missing-navigation-region"
  | "missing-portal-configuration"
  | "missing-validated-portal"
  | "missing-physical-passage"
  | "portal-evidence-mismatch"
  | "missing-objective-anchor";

export type AnchorResolutionResult =
  | {
      status: "resolved";
      mappings: readonly ResolvedProgressionAnchorMapping[];
      progression: ResolvedProgressionConfiguration;
    }
  | {
      status: "unresolved";
      anchorId: string | null;
      reason: AnchorResolutionFailureReason;
    };

export interface OrdinaryPortalFinalizationResult {
  status: "resolved";
  mappings: readonly CandidateAnchorMapping[];
  portalAssignments: readonly OrthogonalPortalAssignment[];
}

export interface OrdinaryPortalFinalizationFailure {
  status: "unresolved";
  portalId: string;
  reason: "ordinary-not-on-canonical-route";
}

export function finalizeOrdinaryPortalMappings(
  configuration: ProgressionConfigurationV1,
  plannedMappings: readonly CandidateAnchorMapping[],
  topology: IntendedTopology,
  canonicalRouteConnectionIds: ReadonlySet<string>,
  navigation: {
    readonly connections: readonly {
      id: string;
      fromRegionId: string;
      toRegionId: string;
    }[];
  },
): OrdinaryPortalFinalizationResult | OrdinaryPortalFinalizationFailure {
  const mappingsByAnchor = new Map(
    plannedMappings.map((mapping) => [mapping.anchorId, mapping]),
  );
  const usedPassageIds = new Set<string>();
  const mappings = [...plannedMappings];
  const assignments: OrthogonalPortalAssignment[] = [];

  for (const portal of [...configuration.portals].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  )) {
    if (portal.type !== "ordinary") continue;
    const anchor = configuration.anchors.find(
      (candidate) => candidate.id === portal.anchorId,
    );
    if (!anchor) {
      return {
        status: "unresolved",
        portalId: portal.id,
        reason: "ordinary-not-on-canonical-route",
      };
    }
    let selected: CandidateAnchorMapping | null = null;
    for (const connectionId of [...canonicalRouteConnectionIds].sort()) {
      if (usedPassageIds.has(connectionId)) continue;
      const connection = navigation.connections.find(
        (candidate) => candidate.id === connectionId,
      );
      if (!connection) continue;
      const edge = topology.edges.find(
        (candidate) =>
          compareOrdinal(
            [candidate.from, candidate.to].sort(compareOrdinal).join("|"),
            [connection.fromRegionId, connection.toRegionId]
              .sort(compareOrdinal)
              .join("|"),
          ) === 0,
      );
      if (!edge || usedPassageIds.has(edge.id)) continue;
      usedPassageIds.add(edge.id);
      usedPassageIds.add(connectionId);
      selected = {
        anchorId: anchor.id,
        kind: "portal-location",
        portalId: portal.id,
        passageId: edge.id,
        fromRegionId: edge.from,
        toRegionId: edge.to,
      };
      assignments.push({
        id: portal.id,
        topologyEdgeId: edge.id,
        type: portal.type,
        dependencies: [],
      });
      break;
    }
    if (!selected) {
      return {
        status: "unresolved",
        portalId: portal.id,
        reason: "ordinary-not-on-canonical-route",
      };
    }
    const index = mappings.findIndex(
      (mapping) =>
        mapping.kind === "portal-location" && mapping.portalId === portal.id,
    );
    if (index >= 0) mappings[index] = selected;
    else mappings.push(selected);
    mappingsByAnchor.set(anchor.id, selected);
  }

  for (const mapping of mappings) {
    if (mapping.kind !== "portal-location") continue;
    const portal = configuration.portals.find(
      (candidate) => candidate.id === mapping.portalId,
    );
    if (!portal || portal.type === "ordinary") continue;
    assignments.push({
      id: portal.id,
      fromRegionId: mapping.fromRegionId,
      toRegionId: mapping.toRegionId,
      type: portal.type,
      dependencies: [...portal.dependencies],
    });
  }
  return { status: "resolved", mappings, portalAssignments: assignments };
}

function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function selectIndex(
  seed: string,
  anchorId: string,
  kind: string,
  length: number,
): number {
  const hash = BigInt(
    `0x${stableFingerprint(JSON.stringify([seed, anchorId, kind]))}`,
  );
  return Number(hash % BigInt(length));
}

function sortedIds(values: readonly string[]): string[] {
  return [...values].sort(compareOrdinal);
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return JSON.stringify(sortedIds(left)) === JSON.stringify(sortedIds(right));
}

export function planCandidateAnchorMappings(
  configuration: ProgressionConfigurationV1,
  topology: IntendedTopology,
  candidateSeed: string,
  entranceNodeId: string | null = null,
  exitNodeId: string | null = null,
): AnchorPlanningResult {
  const anchors = [...configuration.anchors].sort(
    (left, right) =>
      compareOrdinal(left.id, right.id) ||
      compareOrdinal(left.kind, right.kind),
  );
  const edges = [...topology.edges].sort((left, right) =>
    compareOrdinal(left.id, right.id),
  );
  const nodes = [...topology.nodes].sort((left, right) =>
    compareOrdinal(left.id, right.id),
  );
  const mappings: CandidateAnchorMapping[] = [];
  const portalAssignments: OrthogonalPortalAssignment[] = [];
  const usedPassageIds = new Set<string>();
  const usedPortalPairs = new Set<string>();
  const objectivePlans =
    configuration.objectives.length > 0
      ? planDeterministicObjectiveLocations(
          configuration,
          topology,
          candidateSeed,
          entranceNodeId,
          exitNodeId,
        )
      : [];
  if (configuration.objectives.length > 0 && objectivePlans === null) {
    return {
      status: "unresolved",
      anchorId:
        configuration.anchors.find(
          (anchor) => anchor.kind === "objective-location",
        )?.id ?? "objective",
      reason: "no-navigable-topology-location",
    };
  }

  for (const anchor of anchors) {
    if (anchor.kind === "objective-location") {
      const plan = objectivePlans?.find(
        (candidate) => candidate.anchorId === anchor.id,
      );
      if (!plan) {
        return {
          status: "unresolved",
          anchorId: anchor.id,
          reason: "no-navigable-topology-location",
        };
      }
      const regionId = plan.regionId;
      mappings.push({ anchorId: anchor.id, kind: anchor.kind, regionId });
      continue;
    }

    const portal = configuration.portals.find(
      ({ anchorId }) => anchorId === anchor.id,
    );
    if (!portal) {
      return {
        status: "unresolved",
        anchorId: anchor.id,
        reason: "missing-portal-configuration",
      };
    }
    if (validatePortalSemantics(portal).length > 0) {
      return {
        status: "unresolved",
        anchorId: anchor.id,
        reason: "invalid-portal-semantics",
      };
    }
    if (portal.type === "ordinary") {
      if (edges.length === 0) {
        return {
          status: "unresolved",
          anchorId: anchor.id,
          reason: "no-available-passage",
        };
      }
      const startIndex = selectIndex(
        candidateSeed,
        anchor.id,
        anchor.kind,
        edges.length,
      );
      let selectedEdge: (typeof edges)[number] | undefined;
      for (let offset = 0; offset < edges.length; offset += 1) {
        const edge = edges[(startIndex + offset) % edges.length];
        if (!usedPassageIds.has(edge.id)) {
          selectedEdge = edge;
          break;
        }
      }
      if (!selectedEdge) {
        return {
          status: "unresolved",
          anchorId: anchor.id,
          reason: "insufficient-passage-capacity",
        };
      }
      usedPassageIds.add(selectedEdge.id);
      mappings.push({
        anchorId: anchor.id,
        kind: anchor.kind,
        portalId: portal.id,
        passageId: selectedEdge.id,
        fromRegionId: selectedEdge.from,
        toRegionId: selectedEdge.to,
      });
      portalAssignments.push({
        id: portal.id,
        topologyEdgeId: selectedEdge.id,
        type: portal.type,
        dependencies: [...portal.dependencies],
      });
      continue;
    }

    const basePairs = new Set(
      edges.map((edge) => [edge.from, edge.to].sort(compareOrdinal).join("|")),
    );
    const missingPairs = nodes
      .flatMap((from) =>
        nodes
          .filter(
            (to) =>
              Math.abs(from.row - to.row) +
                Math.abs(from.column - to.column) ===
              1,
          )
          .map((to) => [from.id, to.id].sort(compareOrdinal).join("|")),
      )
      .map((pair) => pair)
      .filter(
        (pair, index, pairs) =>
          pairs.indexOf(pair) === index &&
          !basePairs.has(pair) &&
          !usedPortalPairs.has(pair),
      )
      .sort(compareOrdinal);
    if (missingPairs.length === 0) {
      return {
        status: "unresolved",
        anchorId: anchor.id,
        reason: "no-available-passage",
      };
    }
    const startIndex = selectIndex(
      candidateSeed,
      anchor.id,
      portal.type,
      missingPairs.length,
    );
    const pair = missingPairs[startIndex];
    const [fromRegionId, toRegionId] = pair.split("|");
    usedPortalPairs.add(pair);
    mappings.push({
      anchorId: anchor.id,
      kind: anchor.kind,
      portalId: portal.id,
      passageId: `typed-${portal.id}`,
      fromRegionId,
      toRegionId,
    });
    portalAssignments.push({
      id: portal.id,
      fromRegionId,
      toRegionId,
      type: portal.type,
      dependencies: [...portal.dependencies],
    });
  }

  return {
    status: "resolved",
    mappings,
    portalAssignments,
  };
}

function resolutionFailure(
  anchorId: string | null,
  reason: AnchorResolutionFailureReason,
): AnchorResolutionResult {
  return { status: "unresolved", anchorId, reason };
}

export function resolveCandidateAnchorMappings(
  configuration: ProgressionConfigurationV1,
  plannedMappings: readonly CandidateAnchorMapping[],
  navigation: unknown,
): AnchorResolutionResult {
  if (!isValidatedNavigationArtifact(navigation)) {
    return resolutionFailure(null, "unvalidated-navigation");
  }
  const anchorIds = new Set(configuration.anchors.map(({ id }) => id));
  const mappingsById = new Map<string, CandidateAnchorMapping>();
  for (const mapping of plannedMappings) {
    if (!anchorIds.has(mapping.anchorId)) {
      return resolutionFailure(mapping.anchorId, "unknown-progression-anchor");
    }
    if (mappingsById.has(mapping.anchorId)) {
      return resolutionFailure(mapping.anchorId, "duplicate-anchor-mapping");
    }
    mappingsById.set(mapping.anchorId, mapping);
  }

  const resolvedMappings: ResolvedProgressionAnchorMapping[] = [];
  const anchors = [...configuration.anchors].sort(
    (left, right) =>
      compareOrdinal(left.id, right.id) ||
      compareOrdinal(left.kind, right.kind),
  );
  for (const anchor of anchors) {
    const mapping = mappingsById.get(anchor.id);
    if (!mapping) return resolutionFailure(anchor.id, "missing-anchor-mapping");
    if (mapping.kind !== anchor.kind) {
      return resolutionFailure(anchor.id, "mapping-kind-mismatch");
    }
    if (mapping.kind === "objective-location") {
      const nodeMapping = navigation.nodeMappings.find(
        ({ nodeId }) => nodeId === mapping.regionId,
      );
      if (
        !navigation.regions.includes(mapping.regionId) ||
        !nodeMapping ||
        nodeMapping.physicalComponentId === null
      ) {
        return resolutionFailure(anchor.id, "missing-navigation-region");
      }
      resolvedMappings.push({
        anchorId: anchor.id,
        kind: "objective-location",
        regionId: mapping.regionId,
        position: { x: nodeMapping.anchor.x, y: nodeMapping.anchor.y },
      });
      continue;
    }

    const portalConfiguration = configuration.portals.find(
      ({ anchorId }) => anchorId === anchor.id,
    );
    if (!portalConfiguration) {
      return resolutionFailure(anchor.id, "missing-portal-configuration");
    }
    const portal = navigation.portals.find(({ id }) => id === mapping.portalId);
    if (!portal)
      return resolutionFailure(anchor.id, "missing-validated-portal");
    const connection = navigation.connections.find(
      ({ portalId, fromRegionId, toRegionId }) =>
        portalId === mapping.portalId &&
        sameIds(
          [fromRegionId, toRegionId],
          [mapping.fromRegionId, mapping.toRegionId],
        ),
    );
    const evidence = navigation.boundaryEvidence.find(
      ({ edgeId }) => edgeId === mapping.passageId,
    );
    const typedEvidence = !evidence
      ? navigation.boundaryEvidence.find((candidate) =>
          sameIds(
            [candidate.from, candidate.to],
            [mapping.fromRegionId, mapping.toRegionId],
          ),
        )
      : evidence;
    const typed = mapping.passageId.startsWith("typed-");
    if (
      !connection ||
      (!typed &&
        (!evidence ||
          !evidence.expectedTraversable ||
          !evidence.physicallyTraversable)) ||
      (typed && !typedEvidence)
    ) {
      return resolutionFailure(anchor.id, "missing-physical-passage");
    }
    if (
      portal.type !== portalConfiguration.type ||
      !sameIds(portal.dependencies, portalConfiguration.dependencies) ||
      !sameIds(portal.connectedRegionIds, [
        mapping.fromRegionId,
        mapping.toRegionId,
      ])
    ) {
      return resolutionFailure(anchor.id, "portal-evidence-mismatch");
    }
    if (portal.type === "ordinary") {
      const onCanonicalRoute =
        navigation.routePassages.some(
          (passage) =>
            passage.portalId === portal.id ||
            passage.connectionId === connection.id ||
            passage.connectionId === mapping.passageId,
        ) ||
        navigation.routePassages.some(
          (passage) =>
            passage.fromLocationId === connection.fromRegionId &&
            passage.toLocationId === connection.toRegionId,
        );
      if (!onCanonicalRoute) {
        return resolutionFailure(anchor.id, "missing-physical-passage");
      }
    }
    resolvedMappings.push({
      anchorId: anchor.id,
      kind: "portal-location",
      portalId: portal.id,
      passageId: mapping.passageId,
      connectionId: connection.id,
      position: { x: portal.position.x, y: portal.position.y },
    });
  }

  const resolvedByAnchor = new Map(
    resolvedMappings.map((mapping) => [mapping.anchorId, mapping]),
  );
  const resolvedObjectives: ResolvedProgressionConfiguration["objectives"] = [];
  for (const objective of configuration.objectives) {
    const mapping = resolvedByAnchor.get(objective.anchorId);
    if (!mapping || mapping.kind !== "objective-location") {
      return resolutionFailure(objective.anchorId, "missing-objective-anchor");
    }
    resolvedObjectives.push({
      id: objective.id,
      anchorId: objective.anchorId,
      regionId: mapping.regionId,
      required: objective.required,
      dependencies: [...objective.dependencies],
    });
  }

  return {
    status: "resolved",
    mappings: resolvedMappings,
    progression: {
      progressionMode: configuration.mode,
      ...(configuration.orderedRequiredObjectiveIds
        ? {
            orderedRequiredObjectiveIds: [
              ...configuration.orderedRequiredObjectiveIds,
            ],
          }
        : {}),
      objectives: resolvedObjectives,
      exitDependencies: [...configuration.exitDependencies],
      provenance: {
        schemaVersion: 1,
        anchorMappings: resolvedMappings,
      },
    },
  };
}
