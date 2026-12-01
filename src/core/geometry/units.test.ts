import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  areaToSquareMeters,
  feetToMeters,
  lengthToMeters,
  metersToFeet,
  metersToLength,
  METERS_PER_FOOT,
  quantizeMeters,
  squareMetersToArea,
} from "./units";

describe("metric unit conversion", () => {
  it("round trips feet and meters", () => {
    expect(feetToMeters(1)).toBe(METERS_PER_FOOT);
    expect(metersToFeet(METERS_PER_FOOT)).toBeCloseTo(1);
  });

  it("quantizes values to a construction increment", () => {
    expect(quantizeMeters(1.24, 0.5)).toBe(1);
    expect(quantizeMeters(1.26, 0.5)).toBe(1.5);
  });

  it("preserves positive dimensions through unit conversion", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.001, max: 1000, noNaN: true }),
        (meters) => {
          expect(metersToFeet(feetToMeters(meters))).toBeCloseTo(meters);
        },
      ),
    );
  });

  it("converts every supported display unit to canonical metric lengths and areas", () => {
    const expectedMeters = [
      0.001, 0.01, 1, 1000, 0.0254, 0.3048, 0.9144, 1609.344,
    ];
    const units = ["mm", "cm", "m", "km", "in", "ft", "yd", "mi"] as const;
    for (const [index, unit] of units.entries()) {
      const meterValue = expectedMeters[index];
      expect(lengthToMeters(1, unit)).toBe(meterValue);
      expect(metersToLength(meterValue, unit)).toBeCloseTo(1);
      expect(areaToSquareMeters(1, unit)).toBe(meterValue ** 2);
      expect(squareMetersToArea(meterValue ** 2, unit)).toBeCloseTo(1);
    }
  });

  it("canonicalizes equivalent metric and imperial input values", () => {
    for (const value of [0.001, 0.5, 1, 16, 40, 1000]) {
      expect(lengthToMeters(metersToLength(value, "ft"), "ft")).toBe(value);
      expect(areaToSquareMeters(squareMetersToArea(value, "ft"), "ft")).toBe(
        value,
      );
    }
  });
});
