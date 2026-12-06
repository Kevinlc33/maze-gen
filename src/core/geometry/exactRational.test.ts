import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  compareExactRationals,
  exactRationalAdd,
  exactRationalDivide,
  exactRationalFromNumber,
  exactRationalMultiply,
  exactRationalToNumber,
  exactRationalToString,
} from "./exactRational";

describe("exact rational geometry arithmetic", () => {
  it("preserves the exact binary value of finite floating-point inputs", () => {
    expect(exactRationalToString(exactRationalFromNumber(0.5))).toBe("1/2");
    expect(exactRationalToString(exactRationalFromNumber(0.1))).toBe(
      "3602879701896397/36028797018963968",
    );
    expect(exactRationalFromNumber(Number.MIN_VALUE)).toEqual({
      numerator: 1n,
      denominator: 1n << 1074n,
    });
  });

  it("derives exact medians and target areas without rounding intermediate values", () => {
    const first = exactRationalFromNumber(0.1);
    const second = exactRationalFromNumber(0.3);
    const median = exactRationalDivide(
      exactRationalAdd(first, second),
      exactRationalFromNumber(2),
    );
    const targetSide = exactRationalMultiply(
      exactRationalFromNumber(3),
      median,
    );
    const targetArea = exactRationalMultiply(targetSide, targetSide);

    expect(exactRationalToNumber(median)).toBeCloseTo(0.2, 15);
    expect(exactRationalToNumber(targetArea)).toBeCloseTo(0.36, 15);
    expect(exactRationalToString(targetArea)).toBe(
      "1869226869072537894389510971211121/5192296858534827628530496329220096",
    );
  });

  it("matches an independent cross-product oracle over positive integer ratios", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (a, b, c, d) => {
          const expectedLeft = BigInt(a) * BigInt(d);
          const expectedRight = BigInt(c) * BigInt(b);
          const expected =
            expectedLeft < expectedRight
              ? -1
              : expectedLeft > expectedRight
                ? 1
                : 0;
          return (
            compareExactRationals(
              exactRationalDivide(
                exactRationalFromNumber(a),
                exactRationalFromNumber(b),
              ),
              exactRationalDivide(
                exactRationalFromNumber(c),
                exactRationalFromNumber(d),
              ),
            ) === expected
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it("rejects non-finite inputs and zero divisors explicitly", () => {
    expect(() => exactRationalFromNumber(Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
    expect(() =>
      exactRationalDivide(
        exactRationalFromNumber(1),
        exactRationalFromNumber(0),
      ),
    ).toThrow(RangeError);
  });
});
