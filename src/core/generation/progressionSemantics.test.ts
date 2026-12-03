import { describe, expect, it } from "vitest";
import type { ProgressionConfigurationV1 } from "../domain/types";
import type { IntendedTopology } from "../topology/generator";
import {
  isObjectiveLocationEligible,
  planDeterministicObjectiveLocations,
  validatePortalSemantics,
} from "./progressionSemantics";

describe("progression semantic planning", () => {
  const topology: IntendedTopology = {
    mode: "maze",
    seed: "fixture",
    nodes: [
      {
        id: "entrance",
        row: 0,
        column: 1,
        kind: "corridor",
        region: "unicursal",
      },
      {
        id: "chamber-a",
        row: 1,
        column: 1,
        kind: "chamber",
        region: "branching",
      },
      {
        id: "corridor-a",
        row: 1,
        column: 2,
        kind: "corridor",
        region: "branching",
      },
      {
        id: "corridor-b",
        row: 2,
        column: 1,
        kind: "corridor",
        region: "branching",
      },
      { id: "exit", row: 3, column: 1, kind: "corridor", region: "unicursal" },
    ],
    edges: [],
  };

  it("excludes entrances and exits and prefers chamber interiors", () => {
    expect(
      isObjectiveLocationEligible(topology.nodes[0], "entrance", "exit")
        .eligible,
    ).toBe(false);
    expect(
      isObjectiveLocationEligible(topology.nodes[1], "entrance", "exit")
        .eligible,
    ).toBe(true);
    const configuration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [
        { id: "objective-a-anchor", kind: "objective-location" },
        { id: "objective-b-anchor", kind: "objective-location" },
      ],
      objectives: [
        {
          id: "objective-a",
          anchorId: "objective-a-anchor",
          required: true,
          dependencies: [],
        },
        {
          id: "objective-b",
          anchorId: "objective-b-anchor",
          required: false,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: [],
    };
    const plan = planDeterministicObjectiveLocations(
      configuration,
      topology,
      "candidate",
      "entrance",
      "exit",
    );
    expect(plan).not.toBeNull();
    expect(plan?.map(({ regionId }) => regionId)).not.toContain("entrance");
    expect(plan?.map(({ regionId }) => regionId)).not.toContain("exit");
  });

  it("preserves co-location as a fallback and deterministic mappings", () => {
    const configuration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [{ id: "shared-anchor", kind: "objective-location" }],
      objectives: [
        {
          id: "objective-a",
          anchorId: "shared-anchor",
          required: true,
          dependencies: [],
        },
        {
          id: "objective-b",
          anchorId: "shared-anchor",
          required: false,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: [],
    };
    const first = planDeterministicObjectiveLocations(
      configuration,
      topology,
      "candidate",
      "entrance",
      "exit",
    );
    const second = planDeterministicObjectiveLocations(
      configuration,
      topology,
      "candidate",
      "entrance",
      "exit",
    );
    expect(first).toEqual(second);
  });

  it("prefers meaningful nonchamber locations when chambers are unavailable", () => {
    const noChambers: IntendedTopology = {
      mode: "maze",
      seed: "nonchamber",
      nodes: [
        {
          id: "entrance",
          row: 0,
          column: 0,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "junction",
          row: 0,
          column: 1,
          kind: "corridor",
          region: "branching",
        },
        {
          id: "trunk",
          row: 0,
          column: 2,
          kind: "corridor",
          region: "unicursal",
        },
        {
          id: "exit",
          row: 1,
          column: 2,
          kind: "corridor",
          region: "unicursal",
        },
      ],
      edges: [
        { id: "e-j", from: "entrance", to: "junction", kind: "corridor" },
        { id: "j-t", from: "junction", to: "trunk", kind: "corridor" },
        { id: "t-x", from: "trunk", to: "exit", kind: "corridor" },
        { id: "j-x", from: "junction", to: "exit", kind: "corridor" },
      ],
    };
    const configuration: ProgressionConfigurationV1 = {
      schemaVersion: 1,
      mode: "unordered",
      anchors: [{ id: "goal-anchor", kind: "objective-location" }],
      objectives: [
        {
          id: "goal",
          anchorId: "goal-anchor",
          required: true,
          dependencies: [],
        },
      ],
      portals: [],
      exitDependencies: ["goal"],
    };
    const plan = planDeterministicObjectiveLocations(
      configuration,
      noChambers,
      "nonchamber-candidate",
      "entrance",
      "exit",
    );
    expect(plan?.[0].regionId).not.toBe("entrance");
    expect(plan?.[0].regionId).not.toBe("exit");
  });

  it("rejects nondependent portal types with dependencies and empty dependent prerequisites", () => {
    expect(
      validatePortalSemantics({
        id: "dependent",
        anchorId: "dependent-anchor",
        type: "subgoal-dependent",
        dependencies: [],
      }),
    ).not.toEqual([]);
    expect(
      validatePortalSemantics({
        id: "secret",
        anchorId: "secret-anchor",
        type: "secret",
        dependencies: ["objective-a"],
      }),
    ).not.toEqual([]);
  });
});
