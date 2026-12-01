import type { Point2D } from "../domain/types";
import type { PolarGridLayout } from "./models";

const MAX_POLAR_CELLS = 250_000;
const MAX_POLAR_SECTORS = 720;
const MAX_HUB_RADIUS_EVALUATIONS = 100_000;
const EPSILON = 1e-9;

export interface PolarAllocationRequest {
  widthMeters: number;
  depthMeters: number;
  wallThicknessMeters: number;
  minimumPassageWidthMeters: number;
  constructionIncrementMeters: number | null;
  targetTopologyNodes: number;
}

export type PolarAllocationResult =
  | {
      status: "allocated";
      layout: PolarGridLayout;
      activeNodeCount: number;
      radialClearanceMeters: number;
      narrowestAngularClearanceMeters: number;
      occupiedDiameterMeters: number;
    }
  | { status: "resource-limit"; message: string }
  | { status: "infeasible"; message: string };

function isQuantized(value: number, increment: number | null): boolean {
  if (increment === null) return true;
  const scaled = value / increment;
  return (
    Math.abs(scaled - Math.round(scaled)) <=
    Number.EPSILON * Math.max(1, Math.abs(scaled)) * 8
  );
}

function quantizeDown(value: number, increment: number | null): number {
  return increment === null
    ? value
    : Math.floor((value + EPSILON) / increment) * increment;
}

function angleBoundaries(sectors: number): number[] {
  return Array.from(
    { length: sectors + 1 },
    (_, index) => -Math.PI + (2 * Math.PI * index) / sectors,
  );
}

function pointAt(center: Point2D, radius: number, angle: number): Point2D {
  return {
    x: center.x + radius * Math.cos(angle),
    y: center.y + radius * Math.sin(angle),
  };
}

export function allocatePolarGrid(
  request: PolarAllocationRequest,
): PolarAllocationResult {
  const {
    widthMeters,
    depthMeters,
    wallThicknessMeters,
    minimumPassageWidthMeters,
    constructionIncrementMeters,
    targetTopologyNodes,
  } = request;
  const numericValues = [
    widthMeters,
    depthMeters,
    wallThicknessMeters,
    minimumPassageWidthMeters,
    targetTopologyNodes,
    ...(constructionIncrementMeters === null
      ? []
      : [constructionIncrementMeters]),
  ];
  if (
    !numericValues.every(Number.isFinite) ||
    widthMeters <= 0 ||
    depthMeters <= 0 ||
    wallThicknessMeters <= 0 ||
    minimumPassageWidthMeters <= 0 ||
    !Number.isSafeInteger(targetTopologyNodes) ||
    targetTopologyNodes < 1 ||
    (constructionIncrementMeters !== null && constructionIncrementMeters <= 0)
  ) {
    return {
      status: "infeasible",
      message: "Polar allocation parameters must be finite and positive.",
    };
  }
  if (
    !isQuantized(wallThicknessMeters, constructionIncrementMeters) ||
    !isQuantized(minimumPassageWidthMeters, constructionIncrementMeters)
  ) {
    return {
      status: "infeasible",
      message:
        "Polar wall thickness and minimum passage width must satisfy the construction increment.",
    };
  }

  const center: Point2D = {
    x:
      constructionIncrementMeters === null
        ? widthMeters / 2
        : Math.round(widthMeters / (2 * constructionIncrementMeters)) *
          constructionIncrementMeters,
    y:
      constructionIncrementMeters === null
        ? depthMeters / 2
        : Math.round(depthMeters / (2 * constructionIncrementMeters)) *
          constructionIncrementMeters,
  };
  const availableRadius =
    Math.min(
      center.x,
      widthMeters - center.x,
      center.y,
      depthMeters - center.y,
    ) -
    wallThicknessMeters / 2;
  const outerRadius = quantizeDown(
    availableRadius,
    constructionIncrementMeters,
  );
  const baseRadialPitch = minimumPassageWidthMeters + wallThicknessMeters;
  const minimumHubRadius = constructionIncrementMeters ?? baseRadialPitch;
  const minimumRingCenterRadius = minimumHubRadius + baseRadialPitch / 2;
  const curvatureAllowance =
    2 *
    (Math.hypot(minimumRingCenterRadius, wallThicknessMeters / 2) -
      minimumRingCenterRadius);
  const unquantizedRadialPitch = baseRadialPitch + curvatureAllowance;
  const radialPitch =
    constructionIncrementMeters === null
      ? unquantizedRadialPitch
      : Math.ceil(
          (unquantizedRadialPitch - EPSILON) / constructionIncrementMeters,
        ) * constructionIncrementMeters;
  const minimumChord = minimumPassageWidthMeters + wallThicknessMeters;
  if (!Number.isFinite(outerRadius) || outerRadius <= radialPitch) {
    return {
      status: "infeasible",
      message:
        "The configured bounds cannot fit a polar perimeter and a minimum-clearance annulus.",
    };
  }

  let selected:
    | {
        hubRadius: number;
        outerRadius: number;
        ringCount: number;
        nodeCount: number;
        angularClearance: number;
        ringSectorCounts: number[];
      }
    | undefined;
  const smallestHubRadius = constructionIncrementMeters ?? radialPitch;
  const hubSteps = Math.floor((outerRadius - radialPitch) / smallestHubRadius);
  const evaluations = Math.min(hubSteps, MAX_HUB_RADIUS_EVALUATIONS);
  for (let step = 1; step <= evaluations; step += 1) {
    const hubRadius = constructionIncrementMeters
      ? step * constructionIncrementMeters
      : (step / hubSteps) * (outerRadius - radialPitch);
    if (hubRadius <= 0 || hubRadius >= outerRadius - radialPitch) continue;
    const ringCount = Math.floor(
      (outerRadius - hubRadius + EPSILON) / radialPitch,
    );
    if (ringCount < 1) continue;
    const occupiedOuterRadius = hubRadius + ringCount * radialPitch;
    const ringSectorCounts: number[] = [];
    let minimumAngularClearance = Number.POSITIVE_INFINITY;
    let nodeCount = 1;
    let angularLayoutValid = true;
    for (let ringIndex = 0; ringIndex < ringCount; ringIndex += 1) {
      const innerRadius = hubRadius + ringIndex * radialPitch;
      const outerRingRadius =
        hubRadius + (ringIndex + 1) * radialPitch - wallThicknessMeters / 2;
      const midRadius = (innerRadius + outerRingRadius) / 2;
      if (minimumChord >= 2 * innerRadius) {
        angularLayoutValid = false;
        break;
      }
      const maximumSectors = Math.min(
        MAX_POLAR_SECTORS,
        Math.floor(Math.PI / Math.asin(minimumChord / (2 * innerRadius))),
      );
      const parentSectors = ringSectorCounts[ringIndex - 1] ?? 1;
      const idealSectors = Math.max(
        3,
        Math.ceil((2 * Math.PI * midRadius) / minimumChord),
      );
      let sectors = Math.ceil(idealSectors / parentSectors) * parentSectors;
      if (sectors > maximumSectors) {
        sectors = Math.floor(maximumSectors / parentSectors) * parentSectors;
      }
      const clearanceAtInnerSurface = (count: number) =>
        2 * innerRadius * Math.sin(Math.PI / count) - wallThicknessMeters;
      while (
        sectors <= maximumSectors &&
        clearanceAtInnerSurface(sectors) + EPSILON < minimumPassageWidthMeters
      ) {
        sectors += parentSectors;
      }
      if (
        sectors > maximumSectors ||
        clearanceAtInnerSurface(sectors) + EPSILON < minimumPassageWidthMeters
      ) {
        angularLayoutValid = false;
        break;
      }
      ringSectorCounts.push(sectors);
      minimumAngularClearance = Math.min(
        minimumAngularClearance,
        clearanceAtInnerSurface(sectors),
      );
      nodeCount += sectors;
    }
    if (!angularLayoutValid) continue;
    if (nodeCount < targetTopologyNodes) {
      const outerRingIndex = ringSectorCounts.length - 1;
      const outerSectors = ringSectorCounts[outerRingIndex];
      if (outerRingIndex < 0 || outerSectors === undefined) continue;
      const innerRadius = hubRadius + outerRingIndex * radialPitch;
      const parentSectors = ringSectorCounts[outerRingIndex - 1] ?? 1;
      const maxOuterSectors = Math.min(
        MAX_POLAR_SECTORS,
        Math.floor(Math.PI / Math.asin(minimumChord / (2 * innerRadius))),
      );
      let expanded = outerSectors;
      while (
        nodeCount < targetTopologyNodes &&
        expanded + parentSectors <= maxOuterSectors
      ) {
        expanded += parentSectors;
        nodeCount += parentSectors;
      }
      ringSectorCounts[outerRingIndex] = expanded;
      if (nodeCount < targetTopologyNodes) continue;
      minimumAngularClearance = Number.POSITIVE_INFINITY;
      for (
        let ringIndex = 0;
        ringIndex < ringSectorCounts.length;
        ringIndex += 1
      ) {
        const sectors = ringSectorCounts[ringIndex];
        if (sectors === undefined) continue;
        const innerRadius = hubRadius + ringIndex * radialPitch;
        minimumAngularClearance = Math.min(
          minimumAngularClearance,
          2 * innerRadius * Math.sin(Math.PI / sectors) - wallThicknessMeters,
        );
      }
    }
    if (nodeCount > MAX_POLAR_CELLS) continue;
    if (
      !selected ||
      nodeCount < selected.nodeCount ||
      (nodeCount === selected.nodeCount && hubRadius < selected.hubRadius) ||
      (nodeCount === selected.nodeCount &&
        hubRadius === selected.hubRadius &&
        occupiedOuterRadius > selected.outerRadius + EPSILON)
    ) {
      selected = {
        hubRadius,
        outerRadius: occupiedOuterRadius,
        ringCount,
        nodeCount,
        angularClearance: minimumAngularClearance,
        ringSectorCounts,
      };
    }
  }
  if (hubSteps > MAX_HUB_RADIUS_EVALUATIONS) {
    return {
      status: "resource-limit",
      message: "Polar allocation exceeded its hub-radius search limit.",
    };
  }
  if (!selected) {
    return {
      status: "infeasible",
      message:
        "No polar ring-sector allocation satisfies the target node count and minimum physical clearances.",
    };
  }

  const radialBoundariesMeters = [0, selected.hubRadius];
  for (let ring = 1; ring < selected.ringCount; ring += 1) {
    radialBoundariesMeters.push(selected.hubRadius + ring * radialPitch);
  }
  radialBoundariesMeters.push(selected.outerRadius);
  const hubNodeId = "polar-hub";
  const gridNodeIds: Array<Array<string | null>> = [[hubNodeId]];
  const nodeCentersById: Record<string, Point2D> = {
    [hubNodeId]: center,
  };
  const ringAngularBoundariesRadians: number[][] = [];
  const ringSectorCounts = [...selected.ringSectorCounts];
  let minimumAngularClearance = Number.POSITIVE_INFINITY;
  for (let ring = 0; ring < selected.ringCount; ring += 1) {
    const innerRadius = radialBoundariesMeters[ring + 1];
    const outerRingRadius = radialBoundariesMeters[ring + 2];
    if (innerRadius === undefined || outerRingRadius === undefined) {
      return {
        status: "infeasible",
        message: "Polar ring boundaries are incomplete.",
      };
    }
    const sectors = ringSectorCounts[ring];
    if (sectors === undefined) {
      return {
        status: "infeasible",
        message: "Polar sector allocation is incomplete.",
      };
    }
    const angularBoundaries = angleBoundaries(sectors);
    ringAngularBoundariesRadians.push(angularBoundaries);
    const clearance =
      2 * innerRadius * Math.sin(Math.PI / sectors) - wallThicknessMeters;
    minimumAngularClearance = Math.min(minimumAngularClearance, clearance);
    const row: string[] = [];
    for (let sector = 0; sector < sectors; sector += 1) {
      const nodeId = `polar-${ring}-${sector}`;
      const startAngle = angularBoundaries[sector];
      const endAngle = angularBoundaries[sector + 1];
      if (startAngle === undefined || endAngle === undefined) {
        return {
          status: "infeasible",
          message: "Polar angular boundaries are incomplete.",
        };
      }
      row.push(nodeId);
      nodeCentersById[nodeId] = pointAt(
        center,
        (innerRadius + outerRingRadius) / 2,
        (startAngle + endAngle) / 2,
      );
    }
    gridNodeIds.push(row);
  }
  const actualNodeCount =
    1 + ringSectorCounts.reduce((sum, sectors) => sum + sectors, 0);
  if (actualNodeCount < targetTopologyNodes) {
    return {
      status: "infeasible",
      message:
        "No polar ring-sector allocation satisfies the target node count and minimum physical clearances.",
    };
  }
  const angularBoundariesRadians =
    ringAngularBoundariesRadians[ringAngularBoundariesRadians.length - 1] ??
    angleBoundaries(ringSectorCounts[ringSectorCounts.length - 1] ?? 3);
  return {
    status: "allocated",
    layout: {
      center,
      radialBoundariesMeters,
      angularBoundariesRadians,
      ringAngularBoundariesRadians,
      ringSectorCounts,
      corridorWidthRangeMeters: [
        minimumPassageWidthMeters,
        Math.max(minimumPassageWidthMeters, minimumAngularClearance),
      ],
      minimumAngularClearanceMeters: minimumAngularClearance,
      gridNodeIds,
      nodeCentersById,
    },
    activeNodeCount: actualNodeCount,
    radialClearanceMeters: radialPitch - wallThicknessMeters,
    narrowestAngularClearanceMeters: selected.angularClearance,
    occupiedDiameterMeters: 2 * selected.outerRadius + wallThicknessMeters,
  };
}
