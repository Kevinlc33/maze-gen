import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { DoorPortal } from "../geometry/models";
import { evaluateDoorAccess } from "./doorAccess";

function portal(
  type: DoorPortal["type"],
  dependencies: string[] = [],
  widthMeters = 1,
): DoorPortal {
  return {
    id: `door-${type}`,
    kind: "portal",
    type,
    position: { x: 5, y: 5 },
    widthMeters,
    connectedRegionIds: ["region-a", "region-b"],
    dependencies,
  };
}

describe("physical and logical door access", () => {
  it.each(["ordinary", "secret"] as const)(
    "%s doors are traversable when their physical opening is clear",
    (type) => {
      expect(evaluateDoorAccess(portal(type), new Set(), 1)).toEqual({
        traversable: true,
        reason: "available",
      });
    },
  );

  it("keeps permanently inaccessible doors closed in every progression state", () => {
    expect(
      evaluateDoorAccess(
        portal("permanently-inaccessible"),
        new Set(["subgoal-1"]),
        1,
      ),
    ).toEqual({ traversable: false, reason: "permanently-inaccessible" });
  });

  it("opens dependent doors only after every required objective is complete", () => {
    const door = portal("subgoal-dependent", ["subgoal-1", "subgoal-2"]);
    expect(evaluateDoorAccess(door, new Set(["subgoal-1"]), 1)).toEqual({
      traversable: false,
      reason: "unsatisfied-dependencies",
    });
    expect(
      evaluateDoorAccess(door, new Set(["subgoal-1", "subgoal-2"]), 1),
    ).toEqual({
      traversable: true,
      reason: "available",
    });
  });

  it("rejects undersized door portals before logical access is considered", () => {
    expect(
      evaluateDoorAccess(
        portal("subgoal-dependent", ["subgoal-1"], 0.9),
        new Set(["subgoal-1"]),
        1,
      ),
    ).toEqual({ traversable: false, reason: "insufficient-clearance" });
  });

  it("separates full-candidate secret availability from secret-free policy", () => {
    const secret = portal("secret");
    expect(
      evaluateDoorAccess(secret, new Set(), 1, "configured-secrets-available"),
    ).toEqual({ traversable: true, reason: "available" });
    expect(
      evaluateDoorAccess(secret, new Set(), 1, "all-secrets-unavailable"),
    ).toEqual({
      traversable: false,
      reason: "secret-unavailable",
    });
  });

  it("matches independent conjunctive and policy availability properties", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("a", "b", "c"), {
          minLength: 0,
          maxLength: 3,
        }),
        fc.array(fc.constantFrom("a", "b", "c"), {
          minLength: 0,
          maxLength: 3,
        }),
        fc.constantFrom(
          "ordinary",
          "secret",
          "permanently-inaccessible",
          "subgoal-dependent",
        ),
        fc.constantFrom(
          "configured-secrets-available",
          "all-secrets-unavailable",
        ),
        (dependencies, completed, type, policy) => {
          const uniqueDependencies = [...new Set(dependencies)];
          const completedSet = new Set(completed);
          const result = evaluateDoorAccess(
            portal(type, uniqueDependencies),
            completedSet,
            1,
            policy,
          );

          const independent =
            type === "permanently-inaccessible"
              ? false
              : type === "secret" && policy === "all-secrets-unavailable"
                ? false
                : type === "subgoal-dependent"
                  ? uniqueDependencies.every((id) => completedSet.has(id))
                  : true;
          expect(result.traversable).toBe(independent);
        },
      ),
      { seed: 20261202, numRuns: 256 },
    );
  });
});
