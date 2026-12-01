import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ValidatedNavigationArtifact } from "../navigation/physicalNavigation";
import {
  analyzeStructuralComplexity,
  createStructuralComplexityCacheKey,
} from "./structuralComplexity";
import {
  createValidatedPassageMetrics,
  deriveValidatedCorridorGroups,
} from "./validatedDifficultyEvidence";
import { isValidatedNavigationArtifact } from "../navigation/physicalNavigation";

vi.mock("../navigation/physicalNavigation", () => ({
  isValidatedNavigationArtifact: vi.fn(() => true),
}));

vi.mock("./validatedDifficultyEvidence", () => ({
  createValidatedPassageMetrics: vi.fn(),
  deriveValidatedCorridorGroups: vi.fn(),
}));

function fakeNavigation(
  overrides: Partial<ValidatedNavigationArtifact> = {},
): ValidatedNavigationArtifact {
  return {
    candidateId: "structural-failure-fixture",
    minimumPassageWidthMeters: 1,
    regions: ["entrance", "exit"],
    connections: [],
    portals: [],
    entranceRegionId: "entrance",
    exitRegionId: "exit",
    nodeMappings: [],
    boundaryEvidence: [],
    routeMetricStatus: "complete",
    routeLocations: [],
    routeTravel: [],
    routePassages: [],
    ...overrides,
  } as unknown as ValidatedNavigationArtifact;
}

describe("structural complexity failure paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isValidatedNavigationArtifact).mockReturnValue(true);
    vi.mocked(deriveValidatedCorridorGroups).mockReturnValue(null);
    vi.mocked(createValidatedPassageMetrics).mockReturnValue(null);
  });

  it("distinguishes unvalidated, incomplete, and malformed physical navigation", () => {
    vi.mocked(isValidatedNavigationArtifact).mockReturnValueOnce(false);
    expect(analyzeStructuralComplexity({})).toMatchObject({
      status: "invalid",
      reason: "unvalidated-navigation",
    });

    expect(
      analyzeStructuralComplexity(
        fakeNavigation({
          routeMetricStatus: "incomplete",
        }),
      ),
    ).toMatchObject({
      status: "incomplete",
      reason: "route-metrics-incomplete",
    });

    expect(
      analyzeStructuralComplexity(
        fakeNavigation({
          connections: [
            {
              id: "missing-door",
              fromRegionId: "entrance",
              toRegionId: "exit",
              witness: {
                axis: "horizontal",
                coordinate: 1,
                start: 0,
                end: 1,
                position: { x: 1, y: 1 },
              },
              portalId: "missing-portal",
            },
          ],
        }),
      ),
    ).toMatchObject({
      status: "invalid",
      reason: "invalid-corridor-groups",
    });
  });

  it("reports invalid corridor-group and physical-length evidence explicitly", () => {
    expect(analyzeStructuralComplexity(fakeNavigation())).toMatchObject({
      status: "invalid",
      reason: "invalid-corridor-groups",
    });
    vi.mocked(deriveValidatedCorridorGroups).mockReturnValueOnce({
      groups: [],
      semanticRegionIds: ["entrance", "exit"],
    });
    expect(analyzeStructuralComplexity(fakeNavigation())).toMatchObject({
      status: "incomplete",
      reason: "invalid-corridor-lengths",
    });

    vi.mocked(deriveValidatedCorridorGroups).mockReturnValueOnce({
      groups: [
        {
          id: "corridor-missing-metric",
          connectionIds: ["missing-metric"],
          fromRegionId: "entrance",
          toRegionId: "exit",
        },
      ],
      semanticRegionIds: ["entrance", "exit"],
    });
    vi.mocked(createValidatedPassageMetrics).mockReturnValueOnce(new Map());
    expect(analyzeStructuralComplexity(fakeNavigation())).toMatchObject({
      status: "invalid",
      reason: "invalid-structural-graph",
    });
  });

  it("rejects invalid key inputs and fingerprints all route evidence independent of array order", () => {
    vi.mocked(isValidatedNavigationArtifact).mockReturnValueOnce(false);
    expect(createStructuralComplexityCacheKey({})).toBeNull();
    expect(
      createStructuralComplexityCacheKey(
        fakeNavigation({
          routeMetricStatus: "incomplete",
        }),
      ),
    ).toBeNull();

    const navigation = fakeNavigation({
      portals: [
        {
          id: "portal-b",
          kind: "portal",
          type: "ordinary",
          position: { x: 2, y: 1 },
          widthMeters: 1,
          connectedRegionIds: ["entrance", "exit"],
          dependencies: [],
        },
        {
          id: "portal-a",
          kind: "portal",
          type: "ordinary",
          position: { x: 1, y: 1 },
          widthMeters: 1,
          connectedRegionIds: ["entrance", "exit"],
          dependencies: [],
        },
      ],
      routeLocations: [
        {
          id: "location-b",
          regionId: "entrance",
          position: { x: 2, y: 1 },
          kind: "entrance",
        },
        {
          id: "location-a",
          regionId: "exit",
          position: { x: 1, y: 1 },
          kind: "exit",
        },
      ],
      routeTravel: [
        {
          fromLocationId: "b",
          toLocationId: "a",
          distanceMeters: 1,
          waypoints: [
            { x: 2, y: 1 },
            { x: 1, y: 1 },
          ],
        },
        {
          fromLocationId: "a",
          toLocationId: "b",
          distanceMeters: 1,
          waypoints: [
            { x: 1, y: 1 },
            { x: 2, y: 1 },
          ],
        },
      ],
      routePassages: [
        {
          connectionId: "b",
          fromLocationId: "b1",
          toLocationId: "b2",
          distanceMeters: 1,
          encounterOffsetMeters: 0,
        },
        {
          connectionId: "a",
          fromLocationId: "a1",
          toLocationId: "a2",
          distanceMeters: 1,
          encounterOffsetMeters: 0,
        },
      ],
    });
    const originalKey = createStructuralComplexityCacheKey(navigation);
    const reorderedKey = createStructuralComplexityCacheKey({
      ...navigation,
      routeLocations: [...navigation.routeLocations].reverse(),
      routeTravel: [...navigation.routeTravel].reverse(),
      routePassages: [...navigation.routePassages].reverse(),
    });
    expect(originalKey?.fingerprint).toBe(reorderedKey?.fingerprint);
  });
});
