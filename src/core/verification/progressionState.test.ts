import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ProgressionController,
  type ProgressionObjective,
} from "./progressionState";

describe("objective progression state", () => {
  it("gates ordered required objectives while allowing optional objectives to be skipped", () => {
    const progression = new ProgressionController("ordered", [
      { id: "required-1", required: true, dependencies: [] },
      { id: "optional", required: false, dependencies: [] },
      { id: "required-2", required: true, dependencies: [] },
    ]);
    const initial = progression.createInitialState();

    expect(progression.availableObjectiveIds(initial)).toEqual([
      "required-1",
      "optional",
    ]);
    const afterFirst = progression.completeObjective(initial, "required-1");
    expect(progression.availableObjectiveIds(afterFirst)).toEqual([
      "optional",
      "required-2",
    ]);
    expect(progression.requiredObjectivesComplete(afterFirst)).toBe(false);
    const completed = progression.completeObjective(afterFirst, "required-2");
    expect(progression.requiredObjectivesComplete(completed)).toBe(true);
    expect(completed.completionFlags.optional).toBe(false);
  });

  it("uses the explicit required sequence rather than objective declaration order", () => {
    const progression = new ProgressionController(
      "ordered",
      [
        { id: "later", required: true, dependencies: [] },
        { id: "optional", required: false, dependencies: [] },
        { id: "first", required: true, dependencies: [] },
      ],
      ["first", "later"],
    );
    const initial = progression.createInitialState();

    expect(progression.availableObjectiveIds(initial)).toEqual([
      "optional",
      "first",
    ]);
    const afterFirst = progression.completeObjective(initial, "first");
    expect(progression.availableObjectiveIds(afterFirst)).toEqual([
      "later",
      "optional",
    ]);
  });

  it("allows every dependency-ready objective in unordered progression", () => {
    const progression = new ProgressionController("unordered", [
      { id: "first", required: true, dependencies: [] },
      { id: "second", required: true, dependencies: ["first"] },
      { id: "optional", required: false, dependencies: [] },
    ]);

    expect(
      progression.availableObjectiveIds(progression.createInitialState()),
    ).toEqual(["first", "optional"]);
  });

  it("matches an independent mandatory-dependency availability oracle", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
        (count, requiredFlags) => {
          const objectives: ProgressionObjective[] = Array.from(
            { length: count },
            (_, index) => ({
              id: `o${index}`,
              required: requiredFlags[index],
              dependencies:
                index === 0 ? [] : index === 2 ? ["o0"] : [],
            }),
          );
          const controller = new ProgressionController(
            "unordered",
            objectives,
          );
          let state = controller.createInitialState();
          const completed = new Set<string>();

          for (const objective of objectives) {
            if (!completed.has(objective.id) &&
                objective.dependencies.every((id) => completed.has(id))) {
              const available = controller.availableObjectiveIds(state);
              expect(available).toContain(objective.id);
              state = controller.completeObjective(state, objective.id);
              completed.add(objective.id);
            }
          }

          for (const objective of objectives) {
            expect(
              state.completionFlags[objective.id] >=
                completed.has(objective.id),
            ).toBe(true);
            if (completed.has(objective.id))
              expect(state.completionFlags[objective.id]).toBe(true);
          }
        },
      ),
      { seed: 20261202, numRuns: 128 },
    );
  });

  it("keeps every completed flag set over arbitrary valid completion sequences", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 7 }), {
          minLength: 1,
          maxLength: 100,
        }),
        (indices) => {
          const objectives: ProgressionObjective[] = Array.from(
            { length: 8 },
            (_, index) => ({
              id: `optional-${index}`,
              required: false,
              dependencies: [],
            }),
          );
          const progression = new ProgressionController(
            "unordered",
            objectives,
          );
          let state = progression.createInitialState();

          for (const index of indices) {
            const id = `optional-${index}`;
            if (!state.completionFlags[id]) {
              const nextState = progression.completeObjective(state, id);
              for (const [completedId, wasComplete] of Object.entries(
                state.completionFlags,
              )) {
                if (wasComplete)
                  expect(nextState.completionFlags[completedId]).toBe(true);
              }
              state = nextState;
            }
          }
        },
      ),
    );
  });

  it("rejects duplicate IDs and invalid dependencies", () => {
    expect(
      () =>
        new ProgressionController("unordered", [
          { id: "duplicate", required: true, dependencies: [] },
          { id: "duplicate", required: false, dependencies: [] },
        ]),
    ).toThrow("IDs must be unique");
    expect(
      () =>
        new ProgressionController("unordered", [
          { id: "goal", required: true, dependencies: ["missing"] },
        ]),
    ).toThrow("invalid dependency");
  });
});
