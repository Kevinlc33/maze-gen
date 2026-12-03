import { describe, expect, it } from "vitest";
import type { IntendedTopology } from "../topology/generator";
import {
  validatePortalAssignments,
  type PortalAssignment,
} from "./portalAssignments";

const topology: IntendedTopology = {
  mode: "maze",
  seed: "portal-assignment-validation",
  nodes: [0, 1, 2, 3].map((index) => ({
    id: `node-${index}`,
    row: Math.floor(index / 2),
    column: index % 2,
    kind: "corridor",
    region: "branching",
  })),
  edges: [
    {
      id: "base-passage",
      from: "node-0",
      to: "node-1",
      kind: "corridor",
    },
  ],
};

function assignment(
  overrides: Partial<PortalAssignment> = {},
): PortalAssignment {
  return {
    id: "portal",
    type: "secret",
    dependencies: [],
    fromRegionId: "node-0",
    toRegionId: "node-2",
    ...overrides,
  };
}

describe("validatePortalAssignments", () => {
  it("accepts base-passage ordinary portals and new typed physical connections", () => {
    expect(
      validatePortalAssignments(topology, [
        assignment({
          id: "ordinary",
          type: "ordinary",
          topologyEdgeId: "base-passage",
          fromRegionId: "node-1",
          toRegionId: "node-0",
        }),
      ]),
    ).toEqual([]);
    expect(
      validatePortalAssignments(topology, [
        assignment({
          id: "dependent-on-base",
          type: "subgoal-dependent",
          topologyEdgeId: "base-passage",
          dependencies: ["key"],
          fromRegionId: "node-0",
          toRegionId: "node-1",
        }),
      ]),
    ).toEqual([]);
    expect(
      validatePortalAssignments(topology, [
        assignment({
          id: "dependent",
          type: "subgoal-dependent",
          dependencies: ["key"],
        }),
      ]),
    ).toEqual([]);
    expect(
      validatePortalAssignments(topology, [assignment({ type: "secret" })]),
    ).toEqual([]);
    expect(
      validatePortalAssignments(topology, [
        assignment({ type: "permanently-inaccessible" }),
      ]),
    ).toEqual([]);
  });

  it.each([
    ["empty identifier", [assignment({ id: " " })]],
    ["duplicate identifier", [assignment(), assignment()]],
    [
      "dependent portal without prerequisites",
      [assignment({ type: "subgoal-dependent" })],
    ],
    [
      "ordinary portal with prerequisites",
      [
        assignment({
          type: "ordinary",
          topologyEdgeId: "base-passage",
          dependencies: ["key"],
        }),
      ],
    ],
    ["unknown base passage", [assignment({ topologyEdgeId: "missing" })]],
    [
      "mismatched base-passage endpoints",
      [
        assignment({
          type: "ordinary",
          topologyEdgeId: "base-passage",
          fromRegionId: "node-0",
          toRegionId: "node-2",
        }),
      ],
    ],
    [
      "partially specified base-passage endpoints",
      [
        assignment({
          type: "ordinary",
          topologyEdgeId: "base-passage",
          fromRegionId: "node-0",
          toRegionId: undefined,
        }),
      ],
    ],
    [
      "typed portal on a base passage",
      [
        assignment({
          type: "secret",
          topologyEdgeId: "base-passage",
          fromRegionId: "node-0",
          toRegionId: "node-1",
        }),
      ],
    ],
    [
      "ordinary portal without a base passage",
      [assignment({ type: "ordinary" })],
    ],
    [
      "missing typed endpoints",
      [assignment({ fromRegionId: undefined, toRegionId: undefined })],
    ],
    [
      "same endpoint twice",
      [assignment({ fromRegionId: "node-0", toRegionId: "node-0" })],
    ],
    [
      "unknown endpoint",
      [assignment({ fromRegionId: "node-0", toRegionId: "missing" })],
    ],
    [
      "secret connector on an existing pair",
      [
        assignment({
          fromRegionId: "node-1",
          toRegionId: "node-0",
        }),
      ],
    ],
    [
      "permanently inaccessible connector on an existing pair",
      [
        assignment({
          type: "permanently-inaccessible",
          fromRegionId: "node-1",
          toRegionId: "node-0",
        }),
      ],
    ],
    [
      "duplicate physical passage",
      [
        assignment({ id: "first" }),
        assignment({
          id: "second",
          type: "subgoal-dependent",
          dependencies: ["key"],
        }),
      ],
    ],
  ] satisfies Array<[string, PortalAssignment[]]>)(
    "rejects %s",
    (_label, assignments) => {
      expect(validatePortalAssignments(topology, assignments)).toHaveLength(1);
    },
  );
});
