import type { DoorType } from "../domain/types";
import type { IntendedTopology } from "../topology/generator";

export interface PortalAssignment {
  id: string;
  topologyEdgeId?: string;
  fromRegionId?: string;
  toRegionId?: string;
  type: DoorType;
  dependencies: readonly string[];
}

export interface PortalAssignmentIssue {
  code: "invalid-portal";
  message: string;
  entityId: string;
}

function canonicalPair(first: string, second: string): string {
  return [first, second].sort().join("|");
}

export function validatePortalAssignments(
  topology: IntendedTopology,
  assignments: readonly PortalAssignment[],
): PortalAssignmentIssue[] {
  const issues: PortalAssignmentIssue[] = [];
  const ids = new Set<string>();
  const usedPairs = new Set<string>();
  const nodes = new Set(topology.nodes.map(({ id }) => id));
  const edgesById = new Map(topology.edges.map((edge) => [edge.id, edge]));
  const basePairs = new Set(
    topology.edges.map((edge) => canonicalPair(edge.from, edge.to)),
  );

  for (const assignment of assignments) {
    let message: string | null = null;
    if (!assignment.id.trim() || ids.has(assignment.id)) {
      message = "Portals must have unique, non-empty identifiers.";
    } else if (
      assignment.type === "subgoal-dependent"
        ? assignment.dependencies.length === 0
        : assignment.dependencies.length !== 0
    ) {
      message =
        assignment.type === "subgoal-dependent"
          ? "Subgoal-dependent portals require an explicit objective prerequisite."
          : "Only subgoal-dependent portals may declare objective prerequisites.";
    }

    let fromRegionId: string | undefined;
    let toRegionId: string | undefined;
    if (!message && assignment.topologyEdgeId !== undefined) {
      const edge = edgesById.get(assignment.topologyEdgeId);
      if (!edge) {
        message = "A portal must reference an existing base-topology passage.";
      } else {
        fromRegionId = edge.from;
        toRegionId = edge.to;
        if (
          (assignment.fromRegionId === undefined) !==
            (assignment.toRegionId === undefined) ||
          (assignment.fromRegionId !== undefined &&
            canonicalPair(assignment.fromRegionId, assignment.toRegionId!) !==
              canonicalPair(edge.from, edge.to))
        ) {
          message =
            "A portal's declared endpoints must match its base-topology passage.";
        } else if (
          assignment.type === "secret" ||
          assignment.type === "permanently-inaccessible"
        ) {
          message =
            "Secret and permanently inaccessible portals must create a new physical connection.";
        }
      }
    } else if (!message) {
      fromRegionId = assignment.fromRegionId;
      toRegionId = assignment.toRegionId;
      if (
        assignment.type === "ordinary" ||
        !fromRegionId ||
        !toRegionId ||
        fromRegionId === toRegionId ||
        !nodes.has(fromRegionId) ||
        !nodes.has(toRegionId)
      ) {
        message =
          "A non-ordinary portal must connect two distinct topology locations.";
      } else {
        const isBasePassage = basePairs.has(
          canonicalPair(fromRegionId, toRegionId),
        );
        if (
          isBasePassage &&
          (assignment.type === "secret" ||
            assignment.type === "permanently-inaccessible")
        ) {
          message =
            "Secret and permanently inaccessible portals must create a new physical connection.";
        }
      }
    }

    if (!message && fromRegionId && toRegionId) {
      const pair = canonicalPair(fromRegionId, toRegionId);
      if (usedPairs.has(pair)) {
        message = "A physical passage may be assigned to only one portal.";
      } else {
        usedPairs.add(pair);
      }
    }
    if (message) {
      issues.push({
        code: "invalid-portal",
        message,
        entityId: assignment.id,
      });
      continue;
    }
    ids.add(assignment.id);
  }
  return issues;
}
