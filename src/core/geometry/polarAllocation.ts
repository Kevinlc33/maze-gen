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
  const radialPitch = minimumPassageWidthMeters + wallThicknessMeters;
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
        sectors: number;
        ringCount: number;
        nodeCount: number;
        angularClearance: number;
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
    const firstRingInnerSurfaceRadius = hubRadius + wallThicknessMeters / 2;
    const minimumChord = minimumPassageWidthMeters + wallThicknessMeters;
    if (minimumChord >= 2 * firstRingInnerSurfaceRadius) continue;
    const maximumSectors = Math.min(
      MAX_POLAR_SECTORS,
      Math.floor(
        Math.PI / Math.asin(minimumChord / (2 * firstRingInnerSurfaceRadius)),
      ),
    );
    const sectors = Math.max(
      3,
      Math.ceil((targetTopologyNodes - 1) / ringCount),
    );
    if (sectors > maximumSectors) continue;
    const angularClearance =
      2 * firstRingInnerSurfaceRadius * Math.sin(Math.PI / sectors) -
      wallThicknessMeters;
    if (angularClearance + EPSILON < minimumPassageWidthMeters) continue;
    const nodeCount = 1 + ringCount * sectors;
    if (nodeCount > MAX_POLAR_CELLS) continue;
    if (
      !selected ||
      occupiedOuterRadius > selected.outerRadius + EPSILON ||
      (Math.abs(occupiedOuterRadius - selected.outerRadius) <= EPSILON &&
        nodeCount < selected.nodeCount) ||
      (Math.abs(occupiedOuterRadius - selected.outerRadius) <= EPSILON &&
        nodeCount === selected.nodeCount &&
        hubRadius < selected.hubRadius) ||
      (Math.abs(occupiedOuterRadius - selected.outerRadius) <= EPSILON &&
        nodeCount === selected.nodeCount &&
        hubRadius === selected.hubRadius &&
        sectors < selected.sectors)
    ) {
      selected = {
        hubRadius,
        outerRadius: occupiedOuterRadius,
        sectors,
        ringCount,
        nodeCount,
        angularClearance,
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
  const angularBoundariesRadians = angleBoundaries(selected.sectors);
  const hubNodeId = "polar-hub";
  const gridNodeIds: Array<Array<string | null>> = [
    Array.from({ length: selected.sectors }, () => hubNodeId),
  ];
  const nodeCentersById: Record<string, Point2D> = {
    [hubNodeId]: center,
  };
  for (let ring = 0; ring < selected.ringCount; ring += 1) {
    const innerRadius = radialBoundariesMeters[ring + 1];
    const outerRingRadius = radialBoundariesMeters[ring + 2];
    if (innerRadius === undefined || outerRingRadius === undefined) {
      return {
        status: "infeasible",
        message: "Polar ring boundaries are incomplete.",
      };
    }
    const row: string[] = [];
    for (let sector = 0; sector < selected.sectors; sector += 1) {
      const nodeId = `polar-${ring}-${sector}`;
      const startAngle = angularBoundariesRadians[sector];
      const endAngle = angularBoundariesRadians[sector + 1];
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
  return {
    status: "allocated",
    layout: {
      center,
      radialBoundariesMeters,
      angularBoundariesRadians,
      gridNodeIds,
      nodeCentersById,
    },
    activeNodeCount: selected.nodeCount,
    radialClearanceMeters: radialPitch - wallThicknessMeters,
    narrowestAngularClearanceMeters: selected.angularClearance,
    occupiedDiameterMeters: 2 * selected.outerRadius + wallThicknessMeters,
  };
}
