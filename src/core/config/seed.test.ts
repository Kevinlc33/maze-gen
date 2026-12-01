import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "./defaults";
import { useConfigurationStore } from "./configurationStore";
import { resolveGenerationSeed } from "./seed";

beforeEach(() => {
  useConfigurationStore.setState({
    ...useConfigurationStore.getState(),
    pending: { ...DEFAULT_MAZE_CONFIG },
  });
});

describe("generation seed resolution", () => {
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
