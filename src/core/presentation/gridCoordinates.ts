import type { UnitSystem } from "../domain/types";
import { metersToLength, unitLabel } from "../geometry/units";

const COORDINATE_FONT_PIXELS = 12;
const MIN_LABEL_GAP_PIXELS = 42;
const MAX_LABELS_PER_AXIS = 80;

export interface GridCoordinateTick {
  positionMeters: number;
  label: string;
}

export interface GridCoordinateLayout {
  xTicks: GridCoordinateTick[];
  yTicks: GridCoordinateTick[];
  xIntervalMeters: number;
  yIntervalMeters: number;
  fontSizeMeters: number;
  paddingXMeters: number;
  paddingYMeters: number;
}

function formatCoordinate(
  positionMeters: number,
  displayUnit: UnitSystem,
): string {
  const value = metersToLength(positionMeters, displayUnit);
  return `${Number(value.toPrecision(12))} ${unitLabel(displayUnit)}`;
}

function niceCeiling(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const multiple =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return multiple * magnitude;
}

function minimumLabelGapPixels(longestLabelLength: number): number {
  return Math.max(
    MIN_LABEL_GAP_PIXELS,
    longestLabelLength * COORDINATE_FONT_PIXELS * 0.62 + 12,
  );
}

function longestAxisLabelLength(
  boundsMeters: number,
  intervalMeters: number,
  displayUnit: UnitSystem,
): number {
  let longestLabelLength = formatCoordinate(boundsMeters, displayUnit).length;
  const lastIndex = Math.min(
    Math.floor(boundsMeters / intervalMeters),
    MAX_LABELS_PER_AXIS - 1,
  );
  for (let index = 0; index <= lastIndex; index += 1) {
    longestLabelLength = Math.max(
      longestLabelLength,
      formatCoordinate(index * intervalMeters, displayUnit).length,
    );
  }
  return longestLabelLength;
}

function axisInterval(
  boundsMeters: number,
  gridSpacingMeters: number,
  displayUnit: UnitSystem,
  pixelsPerMeter: number,
): number {
  let requiredMultiple = Math.max(
    1,
    boundsMeters / (gridSpacingMeters * (MAX_LABELS_PER_AXIS - 1)),
  );
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const intervalMeters = gridSpacingMeters * niceCeiling(requiredMultiple);
    const longestLabelLength = longestAxisLabelLength(
      boundsMeters,
      intervalMeters,
      displayUnit,
    );
    const minimumGapPixels = minimumLabelGapPixels(longestLabelLength);
    if (intervalMeters * pixelsPerMeter >= minimumGapPixels) {
      return intervalMeters;
    }
    requiredMultiple = Math.max(
      requiredMultiple * 1.01,
      minimumGapPixels / (gridSpacingMeters * pixelsPerMeter),
    );
  }
  throw new Error("Unable to find a readable grid coordinate interval.");
}

function axisTicks(
  boundsMeters: number,
  intervalMeters: number,
  displayUnit: UnitSystem,
  pixelsPerMeter: number,
): GridCoordinateTick[] {
  const longestLabelLength = longestAxisLabelLength(
    boundsMeters,
    intervalMeters,
    displayUnit,
  );
  const minimumGapMeters =
    minimumLabelGapPixels(longestLabelLength) / pixelsPerMeter;
  const ticks: GridCoordinateTick[] = [];
  const lastIndex = Math.floor(boundsMeters / intervalMeters);
  for (
    let index = 0;
    index <= lastIndex && ticks.length < MAX_LABELS_PER_AXIS - 1;
    index += 1
  ) {
    const positionMeters = index * intervalMeters;
    ticks.push({
      positionMeters,
      label: formatCoordinate(positionMeters, displayUnit),
    });
  }
  const boundTolerance = Math.max(1, boundsMeters) * 1e-12;
  let lastTick = ticks[ticks.length - 1];
  const boundIsTick =
    lastTick !== undefined &&
    Math.abs(boundsMeters - lastTick.positionMeters) <= boundTolerance;
  if (boundIsTick && lastTick) {
    lastTick.positionMeters = boundsMeters;
    lastTick.label = formatCoordinate(boundsMeters, displayUnit);
  }
  while (
    !boundIsTick &&
    ticks.length > 1 &&
    boundsMeters - ticks[ticks.length - 1].positionMeters < minimumGapMeters
  ) {
    ticks.pop();
  }
  lastTick = ticks[ticks.length - 1];
  if (!boundIsTick && ticks.length === MAX_LABELS_PER_AXIS) ticks.pop();
  if (!boundIsTick && lastTick) {
    ticks.push({
      positionMeters: boundsMeters,
      label: formatCoordinate(boundsMeters, displayUnit),
    });
  }
  return ticks;
}

function fitFontSizePixels(
  ticks: readonly GridCoordinateTick[],
  pixelsPerMeter: number,
): number {
  let fontSizePixels = COORDINATE_FONT_PIXELS;
  for (let index = 1; index < ticks.length; index += 1) {
    const previous = ticks[index - 1];
    const current = ticks[index];
    if (!previous || !current) continue;
    const gapPixels =
      (current.positionMeters - previous.positionMeters) * pixelsPerMeter;
    const longestLabelLength = Math.max(
      previous.label.length,
      current.label.length,
    );
    fontSizePixels = Math.min(
      fontSizePixels,
      Math.max(0.5, (gapPixels - 4) / (longestLabelLength * 0.62)),
    );
  }
  return fontSizePixels;
}

function labelWidthMeters(
  ticks: readonly GridCoordinateTick[],
  fontSizeMeters: number,
) {
  return (
    Math.max(...ticks.map(({ label }) => label.length), 0) *
    fontSizeMeters *
    0.62
  );
}

export function buildGridCoordinateLayout(
  widthMeters: number,
  depthMeters: number,
  gridSpacingMeters: number,
  displayUnit: UnitSystem,
  pixelsPerMeter: number,
): GridCoordinateLayout {
  if (
    !Number.isFinite(widthMeters) ||
    widthMeters <= 0 ||
    !Number.isFinite(depthMeters) ||
    depthMeters <= 0 ||
    !Number.isFinite(gridSpacingMeters) ||
    gridSpacingMeters <= 0 ||
    !Number.isFinite(pixelsPerMeter) ||
    pixelsPerMeter <= 0
  ) {
    throw new Error(
      "Grid coordinate layout requires positive finite dimensions, spacing, and scale.",
    );
  }

  const xIntervalMeters = axisInterval(
    widthMeters,
    gridSpacingMeters,
    displayUnit,
    pixelsPerMeter,
  );
  const yIntervalMeters = axisInterval(
    depthMeters,
    gridSpacingMeters,
    displayUnit,
    pixelsPerMeter,
  );
  const xTicks = axisTicks(
    widthMeters,
    xIntervalMeters,
    displayUnit,
    pixelsPerMeter,
  );
  const yTicks = axisTicks(
    depthMeters,
    yIntervalMeters,
    displayUnit,
    pixelsPerMeter,
  );
  const fontSizeMeters =
    Math.min(
      fitFontSizePixels(xTicks, pixelsPerMeter),
      fitFontSizePixels(yTicks, pixelsPerMeter),
    ) / pixelsPerMeter;
  const paddingXMeters = Math.max(
    fontSizeMeters * 2,
    labelWidthMeters(xTicks, fontSizeMeters) + fontSizeMeters * 1.5,
    labelWidthMeters(yTicks, fontSizeMeters) + fontSizeMeters * 1.5,
  );
  const paddingYMeters = fontSizeMeters * 3;

  return {
    xTicks,
    yTicks,
    xIntervalMeters,
    yIntervalMeters,
    fontSizeMeters,
    paddingXMeters,
    paddingYMeters,
  };
}
