import { describe, expect, it } from "vitest";
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import type { RenderedCandidate } from "../generation/browserPipelineProtocol";
import {
  createShareText,
  decodeSharePayload,
  encodeSharePayload,
  parseProjectJson,
  serializeProjectJson,
} from "./projectSharing";

const snapshot: ConfigurationSnapshot = {
  config: Object.freeze({ ...DEFAULT_MAZE_CONFIG }),
  chambers: Object.freeze(
    DEFAULT_CHAMBERS.map((chamber) => Object.freeze({ ...chamber })),
  ),
  difficultyWeights: Object.freeze({ ...DEFAULT_DIFFICULTY_WEIGHTS }),
  wallPlacementPreference: "automatic",
  progressionInput: { status: "absent" },
  editRevision: 0,
};

const candidate = {
  metadata: {
    id: "candidate-1",
    algorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    seed: "fixed-seed",
    verificationStatus: "navigation-reachable",
    verificationScope: "navigation-reachability",
  },
  geometry: {
    schemaVersion: "3",
    levelId: "candidate-1",
    boundsWidthMeters: 40,
    boundsDepthMeters: 40,
    walls: [],
    solidRegions: [],
    chambers: [],
    portals: [],
    entrance: {
      id: "entrance",
      kind: "entrance",
      position: { x: 0, y: 20 },
      connectedRegionId: "region-1",
    },
    exit: {
      id: "exit",
      kind: "exit",
      position: { x: 40, y: 20 },
      connectedRegionId: "region-2",
    },
  },
  topology: {
    nodes: [{ id: "node-1" }],
  },
} as unknown as RenderedCandidate;

describe("project JSON and share payload persistence", () => {
  it("round-trips project JSON and a compact share payload", () => {
    const project = serializeProjectJson(candidate, snapshot);
    expect(parseProjectJson(project).candidate.metadata.id).toBe("candidate-1");

    const encoded = encodeSharePayload(candidate, snapshot);
    expect(decodeSharePayload(encoded).candidate.metadata.id).toBe(
      "candidate-1",
    );
  });

  it("rejects malformed, unsupported, and incompatible payloads", () => {
    expect(() => parseProjectJson("{")).toThrow("not valid JSON");
    expect(() =>
      parseProjectJson(
        JSON.stringify({
          schemaVersion: 999,
          generatorAlgorithmVersion:
            CANDIDATE_GENERATOR_ALGORITHM_VERSION,
          snapshot,
          candidate,
        }),
      ),
    ).toThrow("Unsupported project schema");
    expect(() => decodeSharePayload("%%%")).toThrow("malformed");
  });

  it("creates share text from completed geometry and resolved configuration", () => {
    const text = createShareText(
      candidate,
      snapshot,
      "https://example.test/#maze=test",
    );
    expect(text).toContain("40");
    expect(text).toContain("1 topology nodes");
    expect(text).toContain("navigation-reachable");
  });
});
