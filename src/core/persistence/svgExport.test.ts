import { afterEach, describe, expect, it, vi } from "vitest";
import type { MazeGeometry } from "../geometry/models";
import {
  buildExportSvg,
  DEFAULT_PNG_PIXELS_PER_METER,
  exportPngFile,
  exportSvgFile,
  MAX_PNG_CANVAS_EDGE,
  MAX_PNG_CANVAS_PIXELS,
  serializeSvgElement,
} from "./svgExport";

const geometry: MazeGeometry = {
  schemaVersion: "3",
  levelId: "export-reference",
  boundsWidthMeters: 10,
  boundsDepthMeters: 10,
  walls: [
    {
      id: "base-wall",
      kind: "straight",
      start: { x: 2, y: 1 },
      end: { x: 2, y: 9 },
      thicknessMeters: 0.5,
    },
  ],
  solidRegions: [
    {
      id: "solid",
      kind: "rectangle",
      bounds: { minX: 7, maxX: 8, minY: 7, maxY: 8 },
    },
  ],
  chambers: [
    {
      id: "room",
      kind: "rectangle",
      areaMetersSquared: 4,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: 3 },
        { x: 1, y: 3 },
      ],
    },
  ],
  portals: [
    {
      id: "secret",
      kind: "portal",
      type: "secret",
      position: { x: 4, y: 5 },
      widthMeters: 1,
      connectedRegionIds: ["a", "b"],
      dependencies: ["key"],
    },
  ],
  entrance: {
    id: "in",
    kind: "entrance",
    position: { x: 0, y: 5 },
    connectedRegionId: "a",
  },
  exit: {
    id: "out",
    kind: "exit",
    position: { x: 10, y: 5 },
    connectedRegionId: "b",
  },
};

const originalUrl = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
const originalCanvasContext = HTMLCanvasElement.prototype.getContext;
const originalCanvasToBlob = HTMLCanvasElement.prototype.toBlob;
const originalImage = window.Image;
const originalAnchorClick = HTMLAnchorElement.prototype.click;

function mockImageLoad(event: "load" | "error") {
  return vi.spyOn(window, "Image").mockImplementation(function MockImage() {
    const image = document.createElement("img");
    Object.defineProperty(image, "src", {
      set: () => image.dispatchEvent(new Event(event)),
    });
    return image;
  });
}

function mockCanvasContext(context: CanvasRenderingContext2D | null) {
  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => context,
  ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

afterEach(() => {
  URL.createObjectURL = originalUrl;
  URL.revokeObjectURL = originalRevoke;
  HTMLCanvasElement.prototype.getContext = originalCanvasContext;
  HTMLCanvasElement.prototype.toBlob = originalCanvasToBlob;
  window.Image = originalImage;
  HTMLAnchorElement.prototype.click = originalAnchorClick;
  vi.restoreAllMocks();
});

describe("self-contained SVG and PNG export", () => {
  it("preserves physical geometry while honoring selected visual overlays", () => {
    const candidate: MazeGeometry = {
      ...geometry,
      walls: [
        {
          id: "candidate-wall",
          kind: "straight",
          start: { x: 5, y: 1 },
          end: { x: 5, y: 9 },
          thicknessMeters: 0.5,
        },
      ],
      solidRegions: [
        {
          id: "solid",
          kind: "rectangle",
          bounds: { minX: 6, maxX: 7, minY: 7, maxY: 8 },
        },
      ],
      portals: [
        {
          ...geometry.portals[0]!,
          position: { x: 5, y: 5 },
          widthMeters: 1.5,
        },
      ],
    };
    const svg = buildExportSvg(geometry, {
      grid: true,
      chambers: false,
      entranceExit: false,
      highlightedDoorTypes: ["secret"],
      objectives: [
        {
          id: "goal",
          required: true,
          orderedLabel: "Ordered step 1 of 1",
          dependencies: ["key"],
          position: { x: 3, y: 5 },
        },
      ],
      designatedWall: geometry.walls[0],
      completionRoute: [
        { x: 0, y: 5 },
        { x: 4, y: 5 },
        { x: 10, y: 5 },
      ],
      candidateGeometry: candidate,
      constructionIncrementMeters: 0.5,
    });

    const viewBox = svg
      .match(/viewBox="([^"]+)"/)?.[1]
      ?.split(" ")
      .map(Number);
    expect(viewBox?.[0]).toBeLessThan(-0.5);
    expect(viewBox?.[1]).toBeLessThan(-0.5);
    expect(viewBox?.[2]).toBeGreaterThan(11);
    expect(viewBox?.[3]).toBeGreaterThan(11);
    expect(svg).toContain('stroke="#475569"');
    expect(svg).toContain('stroke="#0f172a"');
    expect(svg).toContain(
      'aria-label="Grid coordinates in m; origin at bottom-left"',
    );
    expect(svg).toContain('<g role="group" aria-label="Grid coordinates');
    expect(svg).toContain("secret portal secret");
    expect(svg).toContain("opening vertical");
    expect(svg).toContain('points="4,4.75 4.25,5 4,5.25 3.75,5"');
    expect(svg).toContain("Required objective goal");
    expect(svg).toContain("Ordered step 1 of 1");
    expect(svg).toContain("prerequisites: key");
    expect(svg).toContain('aria-label="Semantic marker legend"');
    expect(svg).toContain("<polyline");
    expect(svg).toContain('stroke="#b10e1e"');
    expect(svg).toContain("<title>Added wall</title>");
    expect(svg).toContain("<title>Removed wall</title>");
    expect(svg).toContain("<title>Added solid region: solid</title>");
    expect(svg).toContain("<title>Removed solid region: solid</title>");
    expect(svg).toContain("<title>Candidate secret door: secret</title>");
    expect(svg).not.toContain('<polygon points="1,1 3,1 3,3"');
    expect(svg).not.toContain('fill="#137333"');
    expect(svg).not.toContain('fill="#b26a00"');
  });

  it("exports bottom-left coordinates on all four sides using actual geometry bounds", () => {
    const boundedGeometry = {
      ...geometry,
      boundsWidthMeters: 7.5,
      boundsDepthMeters: 3.5,
      walls: [],
      solidRegions: [],
      chambers: [],
      portals: [],
      entrance: {
        ...geometry.entrance,
        position: { x: 0, y: 1.75 },
      },
      exit: {
        ...geometry.exit,
        position: { x: 7.5, y: 1.75 },
      },
    };
    const svg = buildExportSvg(boundedGeometry, {
      grid: true,
      constructionIncrementMeters: 0.5,
      displayUnit: "ft",
    });
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    const xBottom = document.querySelectorAll(
      '[data-coordinate-side="bottom"]',
    );
    const yLeft = document.querySelectorAll('[data-coordinate-side="left"]');
    const yAtZero = document.querySelector(
      '[data-coordinate-side="left"][y="3.5"]',
    );
    const yAtDepth = document.querySelector(
      '[data-coordinate-side="left"][y="0"]',
    );

    expect(xBottom[0]?.textContent).toBe("0 ft");
    expect(xBottom[xBottom.length - 1]?.textContent).toBe("24.6062992126 ft");
    expect(yLeft).toHaveLength(
      document.querySelectorAll('[data-coordinate-side="right"]').length,
    );
    expect(yAtZero?.textContent).toBe("0 ft");
    expect(yAtDepth?.textContent).toBe("11.4829396325 ft");
    expect(svg).toContain('x1="0" y1="3.5"');
    expect(svg).toContain('x1="0" y1="3"');
  });

  it("omits coordinate annotations when the grid overlay is disabled", () => {
    const svg = buildExportSvg(geometry, { displayUnit: "ft" });

    expect(svg).not.toContain("Grid coordinates");
    expect(svg).not.toContain("data-coordinate-axis");
  });

  it("uses one display-unit grid interval when construction increments are absent", () => {
    const svg = buildExportSvg(geometry, {
      grid: true,
      constructionIncrementMeters: null,
      displayUnit: "ft",
    });
    expect(svg).toContain('x1="0.3048"');
    expect(svg).toContain('x1="1.524"');
  });

  it("serializes an SVG clone with the namespace without mutating its source", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 10 10");
    const text = serializeSvgElement(svg);

    expect(text).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toHaveAttribute("xmlns");
  });

  it("downloads SVG output and revokes its object URL", async () => {
    URL.createObjectURL = vi.fn(() => "blob:svg");
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();

    await exportSvgFile(geometry, "maze.svg");

    expect(URL.createObjectURL).toHaveBeenCalledWith(
      expect.objectContaining({ type: "image/svg+xml;charset=utf-8" }),
    );
    expect(document.querySelector('a[download="maze.svg"]')).toBeNull();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:svg");
  });

  it("exports a PNG at the configured pixels-per-meter and cleans up URLs", async () => {
    URL.createObjectURL = vi
      .fn()
      .mockReturnValueOnce("blob:source")
      .mockReturnValueOnce("blob:png");
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();
    const imageFactory = mockImageLoad("load");
    const drawImage = vi.fn();
    mockCanvasContext({ drawImage } as unknown as CanvasRenderingContext2D);
    HTMLCanvasElement.prototype.toBlob = vi.fn((callback) =>
      callback(new Blob(["png"], { type: "image/png" })),
    );

    await exportPngFile(geometry, "maze.png");

    expect(DEFAULT_PNG_PIXELS_PER_METER).toBe(50);
    expect(imageFactory).toHaveBeenCalledOnce();
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith("2d");
    expect(drawImage).toHaveBeenCalledWith(
      expect.any(HTMLImageElement),
      0,
      0,
      550,
      550,
    );
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      "image/png",
    );
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:png");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:source");
  });

  it("uses the same full-geometry coordinate scene for PNG and SVG at matching resolution", async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return `blob:${blobs.length}`;
    });
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();
    const imageFactory = mockImageLoad("load");
    const drawImage = vi.fn();
    mockCanvasContext({ drawImage } as unknown as CanvasRenderingContext2D);
    HTMLCanvasElement.prototype.toBlob = vi.fn((callback) =>
      callback(new Blob(["png"], { type: "image/png" })),
    );
    const options = {
      grid: true,
      constructionIncrementMeters: 0.5,
      displayUnit: "ft" as const,
    };

    await exportPngFile(geometry, "maze.png", 50, options);

    const pngSource = await blobs[0].text();
    const svg = buildExportSvg(geometry, options);
    expect(pngSource).toBe(svg);
    expect(imageFactory).toHaveBeenCalledOnce();
    const [, , , width, height] = drawImage.mock.calls[0] as [
      HTMLImageElement,
      number,
      number,
      number,
      number,
    ];
    const viewBox = svg
      .match(/viewBox="([^"]+)"/)?.[1]
      ?.split(" ")
      .map(Number);
    expect(width).toBe(Math.round(viewBox![2] * 50));
    expect(height).toBe(Math.round(viewBox![3] * 50));
  });

  it.each([Number.NaN, 0, 1001])(
    "rejects an invalid PNG resolution: %s",
    async (resolution) => {
      await expect(
        exportPngFile(geometry, "maze.png", resolution),
      ).rejects.toThrow("PNG resolution");
    },
  );

  it.each([
    ["width", { boundsWidthMeters: MAX_PNG_CANVAS_EDGE }],
    ["height", { boundsDepthMeters: MAX_PNG_CANVAS_EDGE }],
    [
      "area",
      {
        boundsWidthMeters: Math.sqrt(MAX_PNG_CANVAS_PIXELS) + 10,
        boundsDepthMeters: Math.sqrt(MAX_PNG_CANVAS_PIXELS) + 10,
      },
    ],
  ])("rejects a PNG canvas exceeding the %s limit", async (_limit, bounds) => {
    URL.createObjectURL = vi.fn(() => "blob:source");
    URL.revokeObjectURL = vi.fn();
    mockImageLoad("load");

    await expect(
      exportPngFile({ ...geometry, ...bounds }, "maze.png", 1),
    ).rejects.toThrow("PNG canvas resource limit exceeded");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:source");
  });

  it("reports SVG rendering, canvas, and PNG encoding failures", async () => {
    URL.createObjectURL = vi.fn(() => "blob:source");
    URL.revokeObjectURL = vi.fn();
    mockImageLoad("error");
    await expect(exportPngFile(geometry, "maze.png")).rejects.toThrow(
      "Unable to render the SVG export.",
    );

    vi.restoreAllMocks();
    URL.createObjectURL = vi.fn(() => "blob:source");
    URL.revokeObjectURL = vi.fn();
    mockImageLoad("load");
    mockCanvasContext(null);
    await expect(exportPngFile(geometry, "maze.png")).rejects.toThrow(
      "PNG export is unavailable in this browser.",
    );

    vi.restoreAllMocks();
    URL.createObjectURL = vi.fn(() => "blob:source");
    URL.revokeObjectURL = vi.fn();
    mockImageLoad("load");
    mockCanvasContext({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    HTMLCanvasElement.prototype.toBlob = vi.fn((callback) => callback(null));
    await expect(exportPngFile(geometry, "maze.png")).rejects.toThrow(
      "Unable to encode the PNG export.",
    );
  });
});
