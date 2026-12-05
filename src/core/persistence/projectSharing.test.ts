import { describe, expect, it } from "vitest";
import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import {
  DEFAULT_CHAMBERS,
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_MAZE_CONFIG,
} from "../config/defaults";
import { PROGRESSION_RESOURCE_BUDGETS } from "../config/progressionConfiguration";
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
    candidateIndex: 0,
    seed: "fixed-seed",
    verificationStatus: "navigation-reachable",
    verificationScope: "navigation-reachability",
    allocationOptimality: "proven-optimal",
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
    edges: [],
  },
} as unknown as RenderedCandidate;

describe("project JSON and share payload persistence", () => {
  it("round-trips project JSON and a compact share payload", () => {
    const bestKnownCandidate = {
      ...candidate,
      metadata: {
        ...candidate.metadata,
        allocationOptimality: "best-known",
      },
    } as RenderedCandidate;
    const project = serializeProjectJson(bestKnownCandidate, snapshot);
    const restored = parseProjectJson(project).candidate;
    expect(restored?.metadata.id).toBe("candidate-1");
    expect(restored?.metadata.allocationOptimality).toBe("best-known");

    const encoded = encodeSharePayload(candidate, snapshot);
    const reconstructed = decodeSharePayload(encoded);
    expect(reconstructed.candidate).toBeNull();
    expect(reconstructed.candidateIndex).toBe(0);
    expect(reconstructed.candidateId).toBe("candidate-1");
  });

  it("rejects share links generated with incompatible composed algorithm versions", () => {
    const previousGeneratorVersions = [
      CANDIDATE_GENERATOR_ALGORITHM_VERSION.replace(
        "topology-generator-v7",
        "topology-generator-v5",
      ),
      CANDIDATE_GENERATOR_ALGORITHM_VERSION.replace(
        "topology-sizing-v13",
        "topology-sizing-v12",
      ),
      CANDIDATE_GENERATOR_ALGORITHM_VERSION.replace(
        "canonical-completion-route-v2",
        "canonical-completion-route-v1",
      ),
    ];
    for (const generatorAlgorithmVersion of previousGeneratorVersions) {
      const payload = btoa(
        JSON.stringify({
          schemaVersion: 3,
          generatorAlgorithmVersion,
          snapshot,
          candidateIndex: 0,
          candidateId: "candidate-1",
        }),
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");

      expect(() => decodeSharePayload(payload)).toThrow(
        "incompatible generator version",
      );
    }
    expect(
      decodeSharePayload(encodeSharePayload(candidate, snapshot)),
    ).toMatchObject({
      candidateIndex: 0,
      candidateId: "candidate-1",
    });
  });

  it("rejects malformed, unsupported, and incompatible payloads", () => {
    expect(() => parseProjectJson("{")).toThrow("not valid JSON");
    expect(() =>
      parseProjectJson(
        JSON.stringify({
          schemaVersion: 999,
          generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
          snapshot,
          candidate,
        }),
      ),
    ).toThrow("Unsupported project schema");
    expect(() => decodeSharePayload("%%%")).toThrow("malformed");
  });

  it("enforces progression resource budgets for project and share payloads", () => {
    const objectives = Array.from(
      { length: PROGRESSION_RESOURCE_BUDGETS.objectives + 1 },
      (_, index) => ({
        id: `objective-${index}`,
        anchorId: `anchor-${index}`,
        required: false,
        dependencies: [],
      }),
    );
    const resourceLimitedSnapshot: ConfigurationSnapshot = {
      ...snapshot,
      progressionInput: {
        status: "configured",
        configuration: {
          schemaVersion: 1,
          mode: "unordered",
          anchors: objectives.map(({ anchorId }) => ({
            id: anchorId,
            kind: "objective-location",
          })),
          objectives,
          portals: [],
          exitDependencies: [],
        },
      },
    };

    expect(() =>
      serializeProjectJson(candidate, resourceLimitedSnapshot),
    ).toThrow("Progression resource limit exceeded");
    expect(() =>
      encodeSharePayload(candidate, resourceLimitedSnapshot),
    ).toThrow("Progression resource limit exceeded");
    expect(() =>
      parseProjectJson(
        JSON.stringify({
          schemaVersion: 3,
          generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
          snapshot: resourceLimitedSnapshot,
          candidate,
        }),
      ),
    ).toThrow("Progression resource limit exceeded");

    const payload = btoa(
      JSON.stringify({
        schemaVersion: 3,
        generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
        snapshot: resourceLimitedSnapshot,
        candidateIndex: 0,
        candidateId: "candidate-1",
      }),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(() => decodeSharePayload(payload)).toThrow(
      "Progression resource limit exceeded",
    );
  });

  it("creates share text from completed geometry and resolved configuration", () => {
    const text = createShareText(
      candidate,
      snapshot,
      "https://example.test/#maze=test",
    );
    expect(text).toContain("40");
    expect(text).toContain("1 topology nodes");
    expect(text).toContain("physical allocation: proven-optimal");
    expect(text).toContain("navigation-reachable");
    expect(text).toContain("strategy: generate-once");
    expect(text).toContain(
      "verification: navigation-reachable (navigation-reachability)",
    );
    expect(text).toContain("verified difficulty: unavailable");
    expect(text).toContain("wall-toggle: none");
  });

  it("describes optimized share text with applicable effort and verified difficulty", () => {
    const optimizedSnapshot = {
      ...snapshot,
      config: Object.freeze({
        ...snapshot.config,
        strategy: "optimize-preferences" as const,
        effort: "thorough" as const,
      }),
    };
    const optimizedCandidate = {
      ...candidate,
      metadata: {
        ...candidate.metadata,
        verificationStatus: "solvable",
        verificationScope: "full-progression",
      },
      difficulty: {
        scope: "selected" as const,
        score: {
          status: "scored" as const,
          score: 0.625,
        },
      },
    } as unknown as RenderedCandidate;

    const text = createShareText(
      optimizedCandidate,
      optimizedSnapshot,
      "https://example.test/#maze=optimized",
    );

    expect(text).toContain("strategy: optimize-preferences");
    expect(text).toContain("effort: thorough");
    expect(text).toContain("verified difficulty: 0.6250000 (selected state)");
    expect(text).toContain("verification: solvable (full-progression)");
  });

  it("uses unavailable difficulty without inventing a pending or placeholder score", () => {
    const optimizedSnapshot = {
      ...snapshot,
      config: Object.freeze({
        ...snapshot.config,
        strategy: "optimize-preferences" as const,
      }),
    };
    const text = createShareText(
      {
        ...candidate,
        difficulty: null,
      } as RenderedCandidate,
      optimizedSnapshot,
      "https://example.test/#maze=unavailable",
    );

    expect(text).toContain("strategy: optimize-preferences");
    expect(text).toContain("verified difficulty: unavailable");
  });

  it("identifies the wall-toggle state that was actually evaluated", () => {
    const toggleSnapshot = {
      ...snapshot,
      config: Object.freeze({
        ...snapshot.config,
        solvabilityMode: "single-wall-addition" as const,
      }),
    };
    const toggleCandidate = {
      ...candidate,
      togglePair: {
        withWall: {
          verification: { status: "unsolvable" },
        },
        withoutWall: {
          verification: { status: "solvable" },
        },
      },
      difficulty: {
        scope: "wall-removed" as const,
        score: { status: "scored" as const, score: 0.5 },
      },
    } as unknown as RenderedCandidate;

    const text = createShareText(
      toggleCandidate,
      toggleSnapshot,
      "https://example.test/#maze=toggle",
    );

    expect(text).toContain(
      "wall-toggle: evaluated wall-absent state (solvable); wall-present counterpart (unsolvable)",
    );
    expect(text).toContain("0.5000000 (wall-removed evaluated state)");
  });

  it("rejects incompatible versions and curved project geometry", () => {
    const unsupported = JSON.stringify({
      schemaVersion: 999,
      generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
      snapshot,
    });
    const encoded = btoa(unsupported)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(() => decodeSharePayload(encoded)).toThrow(
      "Unsupported share schema",
    );

    const stale = structuredClone(candidate);
    stale.metadata.algorithmVersion =
      CANDIDATE_GENERATOR_ALGORITHM_VERSION.replace(
        "canonical-completion-route-v2",
        "canonical-completion-route-v1",
      );
    expect(() =>
      parseProjectJson(
        JSON.stringify({
          schemaVersion: 3,
          generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
          snapshot,
          candidate: stale,
        }),
      ),
    ).toThrow("incompatible algorithm versions");

    const curved = structuredClone(candidate) as unknown as {
      geometry: { walls: { kind: string }[] };
    };
    curved.geometry.walls = [{ kind: "circular-arc" }];
    expect(() =>
      parseProjectJson(
        JSON.stringify({
          schemaVersion: 3,
          generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
          snapshot,
          candidate: curved,
        }),
      ),
    ).toThrow("unsupported curved");
  });
});
