import type { Point2D } from "../domain/types";
import type { PolarGridLayout } from "./models";

export interface PolarGridCell {
  row: number;
  column: number;
}

function coordinateIndex(values: readonly number[], value: number): number {
  if (
    values.length < 2 ||
    !Number.isFinite(value) ||
    value < (values[0] ?? Number.POSITIVE_INFINITY) ||
    value > (values[values.length - 1] ?? Number.NEGATIVE_INFINITY)
  ) {
    return -1;
  }
  if (value >= (values[values.length - 1] ?? value)) return values.length - 2;
  for (let index = 0; index < values.length - 1; index += 1) {
    const start = values[index];
    const end = values[index + 1];
    if (
      start !== undefined &&
      end !== undefined &&
      value >= start &&
      value < end
    )
      return index;
  }
  return -1;
}

export function polarGridCellAtPoint(
  point: Point2D,
  grid: PolarGridLayout,
): PolarGridCell | null {
  const { radialBoundariesMeters, angularBoundariesRadians, gridNodeIds } =
    grid;
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(grid.center.x) ||
    !Number.isFinite(grid.center.y) ||
    radialBoundariesMeters.length < 2 ||
    angularBoundariesRadians.length < 2 ||
    gridNodeIds.length !== radialBoundariesMeters.length - 1 ||
    ![...radialBoundariesMeters, ...angularBoundariesRadians].every(
      Number.isFinite,
    ) ||
    radialBoundariesMeters.some(
      (radius, index) =>
        radius < 0 ||
        (index > 0 && radius <= (radialBoundariesMeters[index - 1] ?? radius)),
    ) ||
    angularBoundariesRadians.some(
      (angle, index) =>
        index > 0 && angle <= (angularBoundariesRadians[index - 1] ?? angle),
    ) ||
    Math.abs(
      (angularBoundariesRadians[angularBoundariesRadians.length - 1] ?? 0) -
        (angularBoundariesRadians[0] ?? 0) -
        2 * Math.PI,
    ) > 1e-8
  ) {
    return null;
  }
  const radius = Math.hypot(point.x - grid.center.x, point.y - grid.center.y);
  const row = coordinateIndex(radialBoundariesMeters, radius);
  if (row < 0) return null;
  if (row === 0 && grid.ringAngularBoundariesRadians) {
    return { row: 0, column: 0 };
  }
  const ringBoundaries =
    grid.ringAngularBoundariesRadians?.[row - 1] ??
    angularBoundariesRadians;
  const startAngle = ringBoundaries[0];
  if (startAngle === undefined) return null;
  const angle = Math.atan2(point.y - grid.center.y, point.x - grid.center.x);
  const normalizedAngle =
    startAngle +
    ((((angle - startAngle) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
  const column = coordinateIndex(ringBoundaries, normalizedAngle);
  return column < 0 ? null : { row, column };
}
