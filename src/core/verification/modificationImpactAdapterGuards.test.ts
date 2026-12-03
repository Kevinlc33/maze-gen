import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MazeGeometry } from "../geometry/models";
import type {
  PhysicalCandidateValidation,
  ValidatedNavigationArtifact,
} from "../navigation/physicalNavigation";
import type { IntendedTopology } from "../topology/generator";
import { analyzePhysicalModificationImpact } from "./modificationImpact";
import { verifySolvability } from "./finiteStateVerifier";
import { analyzeProgressionRoutes } from "./progressionRouteAnalysis";
import {
  isValidatedNavigationArtifact,
  validateModificationImpactCandidate,
} from "../navigation/physicalNavigation";

vi.mock("../navigation/physicalNavigation", () => ({
  isValidatedNavigationArtifact: vi.fn(() => true),
  validateModificationImpactCandidate: vi.fn(),
}));

vi.mock("./finiteStateVerifier", () => ({
  hasMatchingFullProgressionProvenance: vi.fn(() => false),
  unverifiedSolvabilityResult: vi.fn(() => ({
    status: "invalid-geometry",
    reason: "mocked",
    exploredStates: 0,
    scope: "none",
    provenance: null,
  })),
  verifySolvability: vi.fn(() => ({
    status: "unsolvable",
    exploredStates: 1,
    scope: "full-progression",
    provenance: null,
  })),
}));

vi.mock("./progressionRouteAnalysis", () => ({
  analyzeProgressionRoutes: vi.fn(() => ({
    status: "invalid",
    reason: "no-verified-completion-route",
  })),
}));

const connectionId = "edge-node-0-0-node-0-1-passage-1";
const topology: IntendedTopology = {
  mode: "maze",
  seed: "impact-guard-reference",
  nodes: [0, 1].map((column) => ({
    id: `node-0-${column}`,
    row: 0,
    column,
    kind: "corridor",
    region: "branching",
  })),
  edges: [
    {
      id: "edge-node-0-0-node-0-1",
      from: "node-0-0",
      to: "node-0-1",
      kind: "corridor",
    },
  ],
};

const geometry: MazeGeometry = {
  schemaVersion: "2",
  levelId: "impact-guard-reference",
  boundsWidthMeters: 20,
  boundsDepthMeters: 10,
  walls: [],
  solidRegions: [],
  chambers: [],
  portals: [
    {
      id: "existing-door",
      kind: "portal",
      type: "ordinary",
      position: { x: 10, y: 5 },
      widthMeters: 1,
      connectedRegionIds: ["node-0-0", "node-0-1"],
      dependencies: [],
    },
  ],
  entrance: {
    id: "entrance",
    kind: "entrance",
    position: { x: 5, y: 5 },
    connectedRegionId: "node-0-0",
  },
  exit: {
    id: "exit",
    kind: "exit",
    position: { x: 15, y: 5 },
    connectedRegionId: "node-0-1",
  },
};

const progression = {
  progressionMode: "unordered" as const,
  objectives: [
    {
      id: "goal",
      required: true,
      dependencies: [],
      regionId: "node-0-0",
    },
  ],
  exitDependencies: ["goal"],
};

function fakeValidation(
  connections: ValidatedNavigationArtifact["connections"],
): PhysicalCandidateValidation {
  const navigation = {
    candidateId: "guard-candidate",
    minimumPassageWidthMeters: 1,
    regions: ["node-0-0", "node-0-1"],
    connections,
    portals: [],
    entranceRegionId: "node-0-0",
    exitRegionId: "node-0-1",
    nodeMappings: [],
    boundaryEvidence: [],
    routeMetricStatus: "complete",
    routeLocations: [],
    routeTravel: [],
    routePassages: [],
  } as unknown as ValidatedNavigationArtifact;
  return {
    status: "valid",
    eligibleForVerification: true,
    navigation: {} as PhysicalCandidateValidation["navigation"],
    validatedNavigation: navigation,
    nodeMappings: [],
    boundaryEvidence: [],
    connectivityMismatches: [],
  };
}

function request() {
  return {
    geometry: structuredClone(geometry),
    topology,
    progression,
    minimumPassageWidthMeters: 1,
    modification: {
      kind: "door" as const,
      action: "modify" as const,
      portalId: "existing-door",
      type: "subgoal-dependent" as const,
      dependencies: ["goal"],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("physical modification adapter guards", () => {
  it("rejects a baseline portal with no validated passage association", () => {
    vi.mocked(validateModificationImpactCandidate).mockReturnValue(
      fakeValidation([]),
    );

    const result = analyzePhysicalModificationImpact(request());

    expect(result).toMatchObject({
      status: "invalid",
      reason:
        "Existing portal is not attached to an authoritative physical passage.",
    });
    expect(isValidatedNavigationArtifact).not.toHaveBeenCalled();
    expect(verifySolvability).not.toHaveBeenCalled();
  });

  it("rejects a modified portal not associated with its validated target passage", () => {
    const connection = {
      id: connectionId,
      fromRegionId: "node-0-0",
      toRegionId: "node-0-1",
      witness: {
        axis: "vertical" as const,
        coordinate: 10,
        start: 0.5,
        end: 9.5,
        position: { x: 10, y: 5 },
      },
      portalId: "existing-door",
    };
    vi.mocked(validateModificationImpactCandidate)
      .mockReturnValueOnce(fakeValidation([connection]))
      .mockReturnValueOnce(
        fakeValidation([{ ...connection, portalId: undefined }]),
      );

    const result = analyzePhysicalModificationImpact(request());

    expect(result).toMatchObject({
      status: "invalid",
      reason:
        "Door modification must preserve all non-target physical passages.",
    });
    expect(verifySolvability).toHaveBeenCalledTimes(2);
    expect(analyzeProgressionRoutes).toHaveBeenCalledTimes(2);
  });
});
