import { describe, expect, it } from "vitest";
import {
  cloneProgressionConfigurationInput,
  parseProgressionConfigurationJson,
  preflightProgressionResourceLimitJson,
  progressionResourceLimitIssues,
  PROGRESSION_RESOURCE_BUDGETS,
  validateProgressionConfiguration,
} from "./progressionConfiguration";
import type { ProgressionConfigurationV1 } from "../domain/types";

const validOrderedConfiguration: ProgressionConfigurationV1 = {
  schemaVersion: 1,
  mode: "ordered",
  anchors: [
    { id: "shared", kind: "objective-location" },
    { id: "portal-anchor", kind: "portal-location" },
  ],
  objectives: [
    { id: "first", anchorId: "shared", required: true, dependencies: [] },
    {
      id: "second",
      anchorId: "shared",
      required: true,
      dependencies: ["first", "optional"],
    },
    { id: "optional", anchorId: "shared", required: false, dependencies: [] },
  ],
  portals: [
    {
      id: "shared",
      anchorId: "portal-anchor",
      type: "subgoal-dependent",
      dependencies: ["first"],
    },
  ],
  exitDependencies: ["second"],
  orderedRequiredObjectiveIds: ["first", "second"],
};

function resourceBudgetConfiguration(
  objectiveCount: number = PROGRESSION_RESOURCE_BUDGETS.objectives,
  portalCount: number = PROGRESSION_RESOURCE_BUDGETS.portals,
  dependencyCount: number = PROGRESSION_RESOURCE_BUDGETS.dependencies,
): ProgressionConfigurationV1 {
  return {
    schemaVersion: 1,
    mode: "unordered",
    anchors: Array.from(
      { length: objectiveCount + portalCount },
      (_, index) => ({
        id: `anchor-${index}`,
        kind: index < objectiveCount ? "objective-location" : "portal-location",
      }),
    ),
    objectives: Array.from({ length: objectiveCount }, (_, index) => ({
      id: `objective-${index}`,
      anchorId: `anchor-${index}`,
      required: false,
      dependencies:
        index === 0 ? Array(dependencyCount).fill("objective-0") : [],
    })),
    portals: Array.from({ length: portalCount }, (_, index) => ({
      id: `portal-${index}`,
      anchorId: `anchor-${objectiveCount + index}`,
      type: "ordinary",
      dependencies: [],
    })),
    exitDependencies: [],
  };
}

describe("progression configuration", () => {
  it("accepts shared objective locations and equal IDs in distinct typed namespaces", () => {
    expect(validateProgressionConfiguration(validOrderedConfiguration)).toEqual(
      [],
    );
  });

  it("rejects duplicate and empty identifiers within each namespace", () => {
    const configuration = {
      ...validOrderedConfiguration,
      anchors: [
        { id: " ", kind: "objective-location" },
        { id: "same", kind: "objective-location" },
        { id: "same", kind: "portal-location" },
      ],
      objectives: [
        { id: "same", anchorId: "same", required: true, dependencies: [] },
        { id: "same", anchorId: "same", required: true, dependencies: [] },
      ],
      portals: [],
    };

    const fields = validateProgressionConfiguration(configuration).map(
      ({ field }) => field,
    );
    expect(
      fields.some((field) => field.startsWith("progression.anchors")),
    ).toBe(true);
    expect(
      fields.some((field) => field.startsWith("progression.objectives")),
    ).toBe(true);
  });

  it("rejects malformed configuration roots, arrays, and entity records", () => {
    expect(validateProgressionConfiguration(null)).toMatchObject([
      { field: "progression", message: expect.stringContaining("object") },
    ]);
    const invalidCollections = validateProgressionConfiguration({
      schemaVersion: 2,
      mode: "diagonal",
      anchors: null,
      objectives: null,
      portals: null,
      exitDependencies: null,
      orderedRequiredObjectiveIds: null,
    });
    expect(invalidCollections.length).toBeGreaterThanOrEqual(7);
    expect(
      parseProgressionConfigurationJson(
        JSON.stringify({
          ...validOrderedConfiguration,
          anchors: [null],
        }),
      ).status,
    ).toBe("invalid");
    expect(
      parseProgressionConfigurationJson(
        JSON.stringify({
          ...validOrderedConfiguration,
          objectives: [null],
        }),
      ).status,
    ).toBe("invalid");
    expect(
      parseProgressionConfigurationJson(
        JSON.stringify({
          ...validOrderedConfiguration,
          portals: [null],
        }),
      ).status,
    ).toBe("invalid");

    const malformedEntities = validateProgressionConfiguration({
      schemaVersion: 1,
      mode: "unordered",
      anchors: [null],
      objectives: [
        null,
        { id: "objective", anchorId: 3, required: "yes", dependencies: [1] },
      ],
      portals: [
        null,
        { id: 3, anchorId: false, type: "ordinary", dependencies: [1] },
      ],
      exitDependencies: [""],
    });
    expect(malformedEntities.length).toBeGreaterThanOrEqual(7);
    expect(
      validateProgressionConfiguration({
        schemaVersion: 1,
        mode: "unordered",
        anchors: [
          { id: "objective", kind: "objective-location" },
          { id: "portal", kind: "portal-location" },
        ],
        objectives: [
          {
            id: "key",
            anchorId: "objective",
            required: true,
            dependencies: [1],
          },
        ],
        portals: [
          {
            id: "door",
            anchorId: "objective",
            type: "ordinary",
            dependencies: [1],
          },
        ],
        exitDependencies: [1],
      }).length,
    ).toBeGreaterThan(0);
  });

  it("rejects unsupported kinds and portal types and references with the wrong anchor kind", () => {
    const configuration = {
      ...validOrderedConfiguration,
      anchors: [
        { id: "objective", kind: "unknown" },
        { id: "portal", kind: "portal-location" },
      ],
      objectives: [
        { id: "first", anchorId: "portal", required: true, dependencies: [] },
        {
          id: "second",
          anchorId: "objective",
          required: true,
          dependencies: ["first"],
        },
        {
          id: "optional",
          anchorId: "objective",
          required: false,
          dependencies: [],
        },
      ],
      portals: [
        {
          id: "door",
          anchorId: "portal",
          type: "hidden-forever",
          dependencies: [],
        },
      ],
    };

    const messages = validateProgressionConfiguration(configuration).map(
      ({ message }) => message,
    );
    expect(messages.some((message) => message.includes("Anchor kind"))).toBe(
      true,
    );
    expect(messages.some((message) => message.includes("Portal type"))).toBe(
      true,
    );
  });

  it("rejects portal anchor sharing and objective references in the portal namespace", () => {
    const configuration = {
      ...validOrderedConfiguration,
      anchors: [
        { id: "objective", kind: "objective-location" },
        { id: "portal", kind: "portal-location" },
      ],
      objectives: [
        {
          id: "first",
          anchorId: "objective",
          required: true,
          dependencies: [],
        },
        {
          id: "second",
          anchorId: "objective",
          required: true,
          dependencies: ["first"],
        },
        {
          id: "optional",
          anchorId: "objective",
          required: false,
          dependencies: [],
        },
      ],
      portals: [
        {
          id: "door-1",
          anchorId: "portal",
          type: "ordinary",
          dependencies: [],
        },
        { id: "door-2", anchorId: "portal", type: "secret", dependencies: [] },
      ],
    };
    const objectiveReferencesPortal = {
      ...configuration,
      objectives: [
        { id: "first", anchorId: "portal", required: true, dependencies: [] },
        ...configuration.objectives.slice(1),
      ],
    };

    expect(
      validateProgressionConfiguration(configuration).some(({ message }) =>
        message.includes("exactly one portal"),
      ),
    ).toBe(true);
    expect(
      validateProgressionConfiguration(objectiveReferencesPortal).some(
        ({ message }) => message.includes("objective-location"),
      ),
    ).toBe(true);
    expect(
      validateProgressionConfiguration({
        ...validOrderedConfiguration,
        portals: [
          {
            id: "door",
            anchorId: "objective",
            type: "ordinary",
            dependencies: [],
          },
        ],
      }).some(({ message }) => message.includes("portal-location")),
    ).toBe(true);
    expect(
      validateProgressionConfiguration({
        ...validOrderedConfiguration,
        anchors: [{ id: "unused-portal", kind: "portal-location" }],
        objectives: [],
        portals: [],
        exitDependencies: [],
        orderedRequiredObjectiveIds: [],
      }).some(({ message }) => message.includes("exactly one portal")),
    ).toBe(true);
  });

  it("rejects unknown, duplicate, self, and cyclic objective dependencies", () => {
    const configuration = {
      ...validOrderedConfiguration,
      objectives: [
        {
          id: "first",
          anchorId: "shared",
          required: true,
          dependencies: ["missing", "first", "first"],
        },
        {
          id: "second",
          anchorId: "shared",
          required: true,
          dependencies: ["first"],
        },
        {
          id: "optional",
          anchorId: "shared",
          required: false,
          dependencies: ["second"],
        },
      ],
      portals: [
        {
          id: "door",
          anchorId: "portal-anchor",
          type: "ordinary",
          dependencies: ["missing", "missing"],
        },
      ],
      exitDependencies: ["missing", "missing"],
    };
    const cyclicConfiguration = {
      ...validOrderedConfiguration,
      objectives: [
        {
          id: "first",
          anchorId: "shared",
          required: true,
          dependencies: ["second"],
        },
        {
          id: "second",
          anchorId: "shared",
          required: true,
          dependencies: ["first"],
        },
        {
          id: "optional",
          anchorId: "shared",
          required: false,
          dependencies: [],
        },
      ],
    };

    expect(
      validateProgressionConfiguration(configuration).length,
    ).toBeGreaterThan(0);
    expect(
      validateProgressionConfiguration(cyclicConfiguration).some(
        ({ message }) => message.includes("cycle"),
      ),
    ).toBe(true);
    expect(
      validateProgressionConfiguration({
        ...validOrderedConfiguration,
        objectives: [
          {
            id: "first",
            anchorId: "shared",
            required: true,
            dependencies: ["first"],
          },
        ],
        portals: [],
        exitDependencies: [],
        orderedRequiredObjectiveIds: ["first"],
      }).some(({ message }) => message.includes("cannot depend on itself")),
    ).toBe(true);
  });

  it("distinguishes authored dependency cycles from candidate-specific portal deadlocks", () => {
    const authoredCycle: ProgressionConfigurationV1 = {
      ...validOrderedConfiguration,
      objectives: [
        {
          id: "first",
          anchorId: "shared",
          required: true,
          dependencies: ["second"],
        },
        {
          id: "second",
          anchorId: "shared",
          required: true,
          dependencies: ["first"],
        },
      ],
      orderedRequiredObjectiveIds: ["first", "second"],
      exitDependencies: ["second"],
    };
    const candidateSpecificGate: ProgressionConfigurationV1 = {
      ...validOrderedConfiguration,
      objectives: [
        {
          id: "key",
          anchorId: "shared",
          required: true,
          dependencies: [],
        },
      ],
      portals: [
        {
          id: "gate",
          anchorId: "portal-anchor",
          type: "subgoal-dependent",
          dependencies: ["key"],
        },
      ],
      orderedRequiredObjectiveIds: ["key"],
      exitDependencies: ["key"],
    };

    expect(
      validateProgressionConfiguration(authoredCycle).some(({ message }) =>
        message.includes("cycle"),
      ),
    ).toBe(true);
    expect(validateProgressionConfiguration(candidateSpecificGate)).toEqual([]);
  });

  it("requires an exact required-objective order and respects required dependencies", () => {
    const missingSequence = {
      ...validOrderedConfiguration,
      orderedRequiredObjectiveIds: ["first"],
    };
    const wrongOrder = {
      ...validOrderedConfiguration,
      orderedRequiredObjectiveIds: ["second", "first"],
    };

    expect(
      validateProgressionConfiguration(missingSequence).some(({ message }) =>
        message.includes("exact permutation"),
      ),
    ).toBe(true);
    expect(
      validateProgressionConfiguration(wrongOrder).some(({ message }) =>
        message.includes("before"),
      ),
    ).toBe(true);
    expect(
      validateProgressionConfiguration({
        ...validOrderedConfiguration,
        mode: "unordered",
      }).some(({ message }) => message.includes("omit")),
    ).toBe(true);
    expect(
      validateProgressionConfiguration({
        ...validOrderedConfiguration,
        orderedRequiredObjectiveIds: ["first", 2],
      }).some(({ message }) => message.includes("exact permutation")),
    ).toBe(true);
  });

  it("accepts aggregate progression budgets at their exact boundaries", () => {
    const configuration = resourceBudgetConfiguration();

    expect(progressionResourceLimitIssues(configuration)).toEqual([]);
    expect(
      preflightProgressionResourceLimitJson(
        JSON.stringify(configuration),
        "configuration",
      ),
    ).toBeNull();
  });

  it("scopes project preflight limits to persisted progression configuration", () => {
    const projectText = JSON.stringify({
      candidate: {
        progression: resourceBudgetConfiguration(
          PROGRESSION_RESOURCE_BUDGETS.objectives + 1,
          0,
          0,
        ),
      },
      snapshot: { progressionInput: { status: "absent" } },
    });

    expect(
      preflightProgressionResourceLimitJson(projectText, "project"),
    ).toBeNull();
  });

  it("reports resource limits before cloning, dependency traversal, or generation", () => {
    const cases = [
      resourceBudgetConfiguration(
        PROGRESSION_RESOURCE_BUDGETS.objectives + 1,
        0,
        0,
      ),
      resourceBudgetConfiguration(
        0,
        PROGRESSION_RESOURCE_BUDGETS.portals + 1,
        0,
      ),
      resourceBudgetConfiguration(
        1,
        0,
        PROGRESSION_RESOURCE_BUDGETS.dependencies + 1,
      ),
    ];

    for (const configuration of cases) {
      expect(progressionResourceLimitIssues(configuration)[0]).toMatchObject({
        field: "progression.resource-limit",
        message: expect.stringContaining("Progression resource limit exceeded"),
      });
      expect(() =>
        cloneProgressionConfigurationInput({
          status: "configured",
          configuration,
        }),
      ).toThrow("Progression resource limit exceeded");
    }

    const overBudget = resourceBudgetConfiguration(
      PROGRESSION_RESOURCE_BUDGETS.objectives + 1,
      0,
      0,
    );
    expect(
      preflightProgressionResourceLimitJson(
        JSON.stringify(overBudget),
        "configuration",
      ),
    ).toMatchObject({
      message: expect.stringContaining("Progression resource limit exceeded"),
    });
    expect(
      parseProgressionConfigurationJson(JSON.stringify(overBudget)),
    ).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("Progression resource limit exceeded"),
    });
  });

  it("distinguishes genuinely absent input from malformed or semantically invalid input", () => {
    expect(parseProgressionConfigurationJson("")).toMatchObject({
      status: "invalid",
    });
    expect(parseProgressionConfigurationJson("{")).toMatchObject({
      status: "invalid",
    });
    expect(parseProgressionConfigurationJson("null")).toMatchObject({
      status: "invalid",
    });

    const parsed = parseProgressionConfigurationJson(
      JSON.stringify({
        ...validOrderedConfiguration,
        exitDependencies: ["unknown-objective"],
      }),
    );
    expect(parsed.status).toBe("configured");
    if (parsed.status !== "configured") return;
    expect(validateProgressionConfiguration(parsed.configuration)).toHaveLength(
      1,
    );
  });
});
