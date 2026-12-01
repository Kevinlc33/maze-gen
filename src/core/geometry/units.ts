import type { UnitSystem } from "../domain/types";

export const METERS_PER_UNIT: Readonly<Record<UnitSystem, number>> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
};

function canonicalMetricValue(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(15)) : value;
}

export function lengthToMeters(value: number, unit: UnitSystem): number {
  return canonicalMetricValue(value * METERS_PER_UNIT[unit]);
}

export function metersToLength(meters: number, unit: UnitSystem): number {
  return meters / METERS_PER_UNIT[unit];
}

export function areaToSquareMeters(value: number, unit: UnitSystem): number {
  return canonicalMetricValue(value * METERS_PER_UNIT[unit] ** 2);
}

export function squareMetersToArea(
  areaMetersSquared: number,
  unit: UnitSystem,
): number {
  return areaMetersSquared / METERS_PER_UNIT[unit] ** 2;
}

export function unitLabel(unit: UnitSystem, squared = false): string {
  const label = unit === "mm" ? "mm" : unit;
  return squared ? `${label}²` : label;
}

export const METERS_PER_FOOT = METERS_PER_UNIT.ft;

export function feetToMeters(feet: number): number {
  return lengthToMeters(feet, "ft");
}

export function metersToFeet(meters: number): number {
  return metersToLength(meters, "ft");
}

export function quantizeMeters(
  valueMeters: number,
  incrementMeters: number | null,
): number {
  if (incrementMeters === null || incrementMeters <= 0) {
    return valueMeters;
  }

  return Math.round(valueMeters / incrementMeters) * incrementMeters;
}
