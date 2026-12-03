import type {
  ProgressionConfigurationV1,
  ProgressionPortalConfiguration,
} from "../domain/types";
import type { IntendedTopology, TopologyNode } from "../topology/generator";

export type PlacementEligibility =
  | { eligible: true }
  | { eligible: false; reason: "entrance-or-exit" | "no-eligible-location" };

export interface ObjectivePlacementPlan {
  anchorId: string;
  regionId: string;
  chamberPreferred: boolean;
  distinctFromOtherObjectives: boolean;
}

export function isObjectiveLocationEligible(
  node: TopologyNode,
  entranceNodeId: string | null,
  exitNodeId: string | null,
): PlacementEligibility {
  if (node.id === entranceNodeId || node.id === exitNodeId) {
    return { eligible: false, reason: "entrance-or-exit" };
  }
  return { eligible: true };
}

export function planDeterministicObjectiveLocations(
  configuration: ProgressionConfigurationV1,
  topology: IntendedTopology,
  candidateSeed: string,
  entranceNodeId: string | null = null,
  exitNodeId: string | null = null,
): ObjectivePlacementPlan[] | null {
  const anchorIds = [
    ...new Set(configuration.objectives.map(({ anchorId }) => anchorId)),
  ].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  const used = new Set<string>();
  const eligible = [...topology.nodes]
    .filter(
      (node) =>
        isObjectiveLocationEligible(node, entranceNodeId, exitNodeId).eligible,
    )
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
  if (eligible.length === 0 && anchorIds.length > 0) return null;

  const plans: ObjectivePlacementPlan[] = [];
  for (const anchorId of anchorIds) {
    const anchor = configuration.objectives.find(
      ({ anchorId: id }) => id === anchorId,
    );
    if (!anchor) continue;
    const distinct = eligible.filter((node) => !used.has(node.id));
    const chamberPool = distinct.filter((node) => node.kind === "chamber");
    const degreeByNode = new Map(
      eligible.map((node) => [
        node.id,
        topology.edges.filter(
          (edge) => edge.from === node.id || edge.to === node.id,
        ).length,
      ]),
    );
    const meaningfulNonchamberPool = distinct.filter(
      (node) =>
        node.kind !== "chamber" && (degreeByNode.get(node.id) ?? 0) !== 2,
    );
    const remainingPool = distinct.filter(
      (node) =>
        node.kind !== "chamber" && (degreeByNode.get(node.id) ?? 0) === 2,
    );
    const pool =
      chamberPool.length > 0
        ? chamberPool
        : meaningfulNonchamberPool.length > 0
          ? meaningfulNonchamberPool
          : remainingPool.length > 0
            ? remainingPool
            : distinct.length > 0
              ? distinct
              : eligible;
    if (pool.length === 0) return null;
    const hash = Array.from(
      `${candidateSeed}:${anchor.anchorId}:${anchor.id}`,
      (character) => character.charCodeAt(0),
    ).reduce((value, character) => (value * 33 + character) >>> 0, 5381);
    const node = pool[hash % pool.length];
    plans.push({
      anchorId: anchor.anchorId,
      regionId: node.id,
      chamberPreferred: node.kind === "chamber",
      distinctFromOtherObjectives: !used.has(node.id),
    });
    used.add(node.id);
  }
  return plans;
}

export function validatePortalSemantics(
  portal: ProgressionPortalConfiguration,
): string[] {
  if (portal.type === "subgoal-dependent" && portal.dependencies.length === 0) {
    return [
      "Subgoal-dependent portals require at least one objective prerequisite.",
    ];
  }
  if (portal.type !== "subgoal-dependent" && portal.dependencies.length !== 0) {
    return [
      "Only subgoal-dependent portals may declare objective prerequisites.",
    ];
  }
  return [];
}
