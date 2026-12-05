import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "./defaults";
import { useConfigurationStore } from "./configurationStore";
import { deriveCandidateId, resolveGenerationSeed } from "./seed";
import {
  areaToSquareMeters,
  lengthToMeters,
  metersToLength,
  squareMetersToArea,
} from "../geometry/units";

beforeEach(() => {
  useConfigurationStore.setState({
    ...useConfigurationStore.getState(),
    pending: { ...DEFAULT_MAZE_CONFIG },
  });
});

describe("generation seed resolution", () => {
  it("excludes display units from deterministic physical candidate identity", () => {
    const pending = useConfigurationStore.getState().snapshotPending();
    const configuration = {
      ...pending,
      config: {
        ...pending.config,
        maximumOrdinaryCorridorWidthMeters: 2,
      },
    };
    const baseId = deriveCandidateId(configuration, 0, "test-generator-v1");
    const asImperialLength = (value: number) =>
      lengthToMeters(metersToLength(value, "ft"), "ft");
    const asOptionalImperialLength = (value: number | null) =>
      value === null ? null : asImperialLength(value);
    const imperial = {
      ...configuration,
      config: {
        ...configuration.config,
        units: "ft" as const,
        widthMeters: asImperialLength(configuration.config.widthMeters),
        depthMeters: asImperialLength(configuration.config.depthMeters),
        wallThicknessMeters: asImperialLength(
          configuration.config.wallThicknessMeters,
        ),
        minimumPassageWidthMeters: asImperialLength(
          configuration.config.minimumPassageWidthMeters,
        ),
        uniformCorridorWidthMeters: asOptionalImperialLength(
          configuration.config.uniformCorridorWidthMeters,
        ),
        maximumOrdinaryCorridorWidthMeters: asOptionalImperialLength(
          configuration.config.maximumOrdinaryCorridorWidthMeters,
        ),
        constructionIncrementMeters: asOptionalImperialLength(
          configuration.config.constructionIncrementMeters,
        ),
      },
      chambers: configuration.chambers.map((chamber) => ({
        ...chamber,
        areaMetersSquared: areaToSquareMeters(
          squareMetersToArea(chamber.areaMetersSquared, "ft"),
          "ft",
        ),
        ...(chamber.minimumAreaMetersSquared === undefined
          ? {}
          : {
              minimumAreaMetersSquared: areaToSquareMeters(
                squareMetersToArea(chamber.minimumAreaMetersSquared, "ft"),
                "ft",
              ),
            }),
        ...(chamber.maximumAreaMetersSquared === undefined
          ? {}
          : {
              maximumAreaMetersSquared: areaToSquareMeters(
                squareMetersToArea(chamber.maximumAreaMetersSquared, "ft"),
                "ft",
              ),
            }),
      })),
    };
    expect(deriveCandidateId(imperial, 0, "test-generator-v1")).toBe(baseId);
    expect(
      deriveCandidateId(
        {
          ...configuration,
          config: {
            ...configuration.config,
            maximumOrdinaryCorridorWidthMeters: null,
          },
        },
        0,
        "test-generator-v1",
      ),
    ).not.toBe(baseId);
  });

  it("creates a fresh random base seed for each job without mutating pending settings", () => {
    const store = useConfigurationStore.getState();
    let nextSeed = 0;
    const seedFactory = vi.fn(() => `random-${++nextSeed}`);

    const first = store.snapshotPending(
      resolveGenerationSeed(store.pending, seedFactory),
    );
    const second = store.snapshotPending(
      resolveGenerationSeed(store.pending, seedFactory),
    );

    expect(first.config.seed).toBe("random-1");
    expect(second.config.seed).toBe("random-2");
    expect(first.config.seedMode).toBe("random");
    expect(store.pending.seed).toBe(DEFAULT_MAZE_CONFIG.seed);
    expect(useConfigurationStore.getState().pending.seed).toBe(
      DEFAULT_MAZE_CONFIG.seed,
    );
    expect(Object.isFrozen(first.config)).toBe(true);
    expect(Object.isFrozen(first.config.entrancePlacement)).toBe(true);
    expect(seedFactory).toHaveBeenCalledTimes(2);
  });

  it("preserves a supplied fixed seed and does not request randomness", () => {
    useConfigurationStore.getState().setPending({
      seedMode: "fixed",
      seed: "repeat-this-seed",
    });
    const store = useConfigurationStore.getState();
    const seedFactory = vi.fn(() => "unexpected-random-seed");

    const resolved = store.snapshotPending(
      resolveGenerationSeed(store.pending, seedFactory),
    );

    expect(resolved.config).toMatchObject({
      seed: "repeat-this-seed",
      seedMode: "fixed",
    });
    expect(seedFactory).not.toHaveBeenCalled();
  });
});
