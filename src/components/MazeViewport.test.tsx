import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MazeGeometry } from "../core/geometry/models";
import { MazeViewport } from "./MazeViewport";

const geometry: MazeGeometry = {
  schemaVersion: "2",
  levelId: "viewport-reference",
  boundsWidthMeters: 20,
  boundsDepthMeters: 10,
  walls: [
    {
      id: "wall",
      kind: "straight",
      start: { x: 2, y: 3 },
      end: { x: 8, y: 3 },
      thicknessMeters: 0.5,
    },
  ],
  solidRegions: [],
  chambers: [],
  portals: [],
  entrance: {
    id: "in",
    kind: "entrance",
    position: { x: 1, y: 1 },
    connectedRegionId: "a",
  },
  exit: {
    id: "out",
    kind: "exit",
    position: { x: 19, y: 9 },
    connectedRegionId: "b",
  },
};

describe("read-only maze viewport", () => {
  it("renders authoritative dimensions and navigates without mutating geometry", () => {
    const before = structuredClone(geometry);
    render(<MazeViewport geometry={geometry} />);
    const svg = screen.getByRole("img", { name: "Read-only maze viewport" });
    expect(svg).toHaveAttribute("viewBox", "0 0 20 10");
    const wall = screen.getByTestId("wall-wall");
    expect(wall).toHaveAttribute("x1", "2");
    expect(wall).toHaveAttribute("stroke-width", "0.5");
    expect(wall).toHaveAttribute("stroke-linecap", "square");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(svg).not.toHaveAttribute("viewBox", "0 0 20 10");
    const zoomed = svg.getAttribute("viewBox");
    fireEvent.click(screen.getByRole("button", { name: "Pan right" }));
    expect(svg.getAttribute("viewBox")).not.toBe(zoomed);
    fireEvent.click(screen.getByRole("button", { name: "Fit" }));
    expect(svg).toHaveAttribute("viewBox", "0 0 20 10");
    expect(geometry).toEqual(before);
  });

  it("toggles grid, scale, and dimension annotations without changing geometry", () => {
    const before = structuredClone(geometry);
    render(<MazeViewport geometry={geometry} />);
    fireEvent.click(screen.getByLabelText("Grid"));
    fireEvent.click(screen.getByLabelText("Scale"));
    fireEvent.click(screen.getByLabelText("Dimensions"));
    expect(screen.getByLabelText("Grid overlay")).toBeInTheDocument();
    expect(screen.getByLabelText("Scale indicator")).toHaveTextContent("m");
    expect(screen.getByLabelText("Dimension annotations")).toHaveTextContent(
      "20 m",
    );
    fireEvent.click(screen.getByLabelText("Grid"));
    fireEvent.click(screen.getByLabelText("Scale"));
    fireEvent.click(screen.getByLabelText("Dimensions"));
    expect(screen.queryByLabelText("Grid overlay")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Scale indicator")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Dimension annotations"),
    ).not.toBeInTheDocument();
    expect(geometry).toEqual(before);
  });

  it("uses rendered grid spacing and keeps major lines at five intervals", () => {
    render(
      <MazeViewport
        geometry={geometry}
        displayUnit="ft"
        constructionIncrementMeters={0.5}
      />,
    );
    fireEvent.click(screen.getByLabelText("Grid"));
    expect(screen.getByTestId("grid-minor-pattern")).toHaveAttribute(
      "width",
      "0.5",
    );
    expect(screen.getByTestId("grid-major-pattern")).toHaveAttribute(
      "width",
      "2.5",
    );

    render(
      <MazeViewport
        geometry={geometry}
        displayUnit="ft"
        constructionIncrementMeters={null}
      />,
    );
    const grids = screen.getAllByLabelText("Grid");
    fireEvent.click(grids[grids.length - 1]);
    expect(screen.getAllByTestId("grid-minor-pattern").at(-1)).toHaveAttribute(
      "width",
      "0.3048",
    );
  });

  it("labels the actual bounds on all sides from a bottom-left origin", () => {
    const boundedGeometry = {
      ...geometry,
      boundsWidthMeters: 7.5,
      boundsDepthMeters: 3.5,
    };
    render(
      <MazeViewport
        geometry={boundedGeometry}
        displayUnit="ft"
        constructionIncrementMeters={0.5}
      />,
    );
    expect(
      screen.queryByTestId("grid-coordinate-annotations"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Grid"));
    const annotations = screen.getByTestId("grid-coordinate-annotations");
    const viewport = screen.getByRole("img", {
      name: "Read-only maze viewport",
    });
    const xBottom = annotations.querySelectorAll(
      '[data-coordinate-side="bottom"]',
    );
    const yLeft = annotations.querySelectorAll('[data-coordinate-side="left"]');
    expect(xBottom[0]).toHaveTextContent("0 ft");
    expect(xBottom[xBottom.length - 1]).toHaveTextContent("24.6062992126 ft");
    expect(yLeft[0]).toHaveTextContent("0 ft");
    expect(yLeft[yLeft.length - 1]).toHaveTextContent("11.4829396325 ft");
    const coordinateDescriptionId = viewport.getAttribute("aria-describedby");
    const coordinateDescription = document.getElementById(
      coordinateDescriptionId!,
    );
    expect(coordinateDescription).toHaveTextContent(
      "Grid coordinates span X from 0 ft to 24.6062992126 ft and Y from 0 ft to 11.4829396325 ft; origin at bottom-left.",
    );
    expect(
      annotations.querySelectorAll('[data-coordinate-side="top"]'),
    ).toHaveLength(xBottom.length);
    expect(
      annotations.querySelectorAll('[data-coordinate-side="right"]'),
    ).toHaveLength(yLeft.length);
    expect(
      annotations.querySelector('[data-coordinate-side="left"]'),
    ).toHaveAttribute("y", "3.5");
    expect(
      annotations.querySelector('[data-coordinate-side="right"]'),
    ).toHaveAttribute("y", "3.5");
    expect(screen.getByTestId("grid-minor-pattern")).toHaveAttribute(
      "width",
      "0.5",
    );
  });

  it("keeps coordinate annotations aligned while panning and zooming", () => {
    render(
      <MazeViewport geometry={geometry} constructionIncrementMeters={0.5} />,
    );
    fireEvent.click(screen.getByLabelText("Grid"));
    const svg = screen.getByRole("img", {
      name: "Read-only maze viewport",
    });
    const xCoordinate = document.querySelector(
      '[data-coordinate-side="bottom"][x="5"]',
    );
    expect(xCoordinate).toHaveTextContent("5 m");

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Pan right" }));

    expect(svg).toHaveAttribute("viewBox");
    expect(
      document.querySelector('[data-coordinate-side="bottom"][x="5"]'),
    ).toHaveTextContent("5 m");
    expect(screen.getByTestId("grid-minor-pattern")).toHaveAttribute(
      "width",
      "0.5",
    );
  });

  it("keeps grid lines visible over chamber fills", () => {
    render(
      <MazeViewport
        geometry={{
          ...geometry,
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
        }}
      />,
    );
    fireEvent.click(screen.getByLabelText("Grid"));

    const chamber = document.querySelector('[points="1,1 3,1 3,3 1,3"]')!;
    const gridOverlay = screen.getByLabelText("Grid overlay");
    expect(
      Boolean(
        chamber.compareDocumentPosition(gridOverlay) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(gridOverlay).toHaveAttribute("fill");
  });

  it("meets grid contrast and reports scale and dimensions in the selected unit", () => {
    const luminance = (hex: string) => {
      const channels = hex
        .slice(1)
        .match(/.{2}/g)
        ?.map((channel) => Number.parseInt(channel, 16) / 255);
      if (!channels) throw new Error("Expected a six-digit RGB color");
      const linear = channels.map((channel) =>
        channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const contrastRatio = (foreground: string, background: string) => {
      const values = [luminance(foreground), luminance(background)].sort(
        (left, right) => right - left,
      );
      return (values[0] + 0.05) / (values[1] + 0.05);
    };
    const before = structuredClone(geometry);
    render(<MazeViewport geometry={geometry} displayUnit="ft" />);
    fireEvent.click(screen.getByLabelText("Grid"));
    fireEvent.click(screen.getByLabelText("Scale"));
    fireEvent.click(screen.getByLabelText("Dimensions"));
    const minor = screen.getByTestId("grid-minor");
    const major = screen.getByTestId("grid-major");
    expect(
      contrastRatio(minor.getAttribute("stroke")!, "#ffffff"),
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatio(major.getAttribute("stroke")!, "#ffffff"),
    ).toBeGreaterThanOrEqual(3);
    expect(minor).toHaveAttribute("stroke-width", "1.5");
    expect(major).toHaveAttribute("stroke-width", "2");
    expect(minor).toHaveAttribute("vector-effect", "non-scaling-stroke");
    expect(major).toHaveAttribute("vector-effect", "non-scaling-stroke");
    expect(screen.getByLabelText("Scale indicator")).toHaveTextContent(
      "3.28084 ft",
    );
    expect(screen.getByLabelText("Dimension annotations")).toHaveTextContent(
      "65.6168 ft × 32.8084 ft",
    );
    expect(geometry).toEqual(before);
  });

  it("pans in both axes and zooms back out without changing the geometry", () => {
    const before = structuredClone(geometry);
    render(<MazeViewport geometry={geometry} />);
    const svg = screen.getByRole("img", { name: "Read-only maze viewport" });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const initial = svg.getAttribute("viewBox");
    fireEvent.click(screen.getByRole("button", { name: "Pan left" }));
    expect(svg.getAttribute("viewBox")).not.toBe(initial);
    fireEvent.click(screen.getByRole("button", { name: "Pan right" }));
    expect(svg.getAttribute("viewBox")).toBe(initial);
    fireEvent.click(screen.getByRole("button", { name: "Pan up" }));
    expect(svg.getAttribute("viewBox")).not.toBe(initial);
    fireEvent.click(screen.getByRole("button", { name: "Pan down" }));
    expect(svg.getAttribute("viewBox")).toBe(initial);
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(svg).toHaveAttribute("viewBox", "0 0 20 10");
    expect(geometry).toEqual(before);
  });

  it("renders a chamber and physical portal at their actual coordinates", () => {
    render(
      <MazeViewport
        geometry={{
          ...geometry,
          chambers: [
            {
              id: "room",
              kind: "rectangle",
              areaMetersSquared: 4,
              points: [
                { x: 1, y: 1 },
                { x: 3, y: 1 },
                { x: 3, y: 3 },
              ],
            },
          ],
          portals: [
            {
              id: "door",
              kind: "portal",
              type: "secret",
              position: { x: 4, y: 5 },
              widthMeters: 1,
              connectedRegionIds: ["a", "b"],
              dependencies: [],
            },
          ],
        }}
      />,
    );
    const secretPortal = screen.getByRole("img", {
      name: /secret portal door.*opening/,
    });
    expect(secretPortal.querySelector("polygon")).toBeInTheDocument();
    expect(document.querySelector("polygon")).toHaveAttribute(
      "points",
      "1,1 3,1 3,3",
    );
    const door = screen.getByRole("img", {
      name: /secret portal door.*opening/,
    });
    const originalPoints = door
      .querySelector("polygon")
      ?.getAttribute("points");
    fireEvent.click(screen.getByLabelText("Secret doors"));
    expect(door.querySelector("polygon")?.getAttribute("points")).not.toBe(
      originalPoints,
    );
    fireEvent.click(screen.getByLabelText("Chambers"));
    expect(
      document.querySelector('[points="1,1 3,1 3,3"]'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Entrance and exit"));
    expect(screen.queryByText("Entrance")).not.toBeInTheDocument();
    expect(screen.queryByText("Exit")).not.toBeInTheDocument();
  });

  it("renders authoritative solid regions and highlights modified candidate bounds", () => {
    const reference: MazeGeometry = {
      ...geometry,
      solidRegions: [
        {
          id: "solid",
          kind: "rectangle",
          bounds: { minX: 4, maxX: 6, minY: 4, maxY: 6 },
        },
      ],
    };
    const candidate: MazeGeometry = {
      ...reference,
      solidRegions: [
        {
          id: "solid",
          kind: "rectangle",
          bounds: { minX: 5, maxX: 7, minY: 4, maxY: 6 },
        },
      ],
    };
    render(
      <MazeViewport
        geometry={reference}
        candidateOverlays={[{ id: "solid-change", geometry: candidate }]}
      />,
    );

    const solid = screen.getByTestId("solid-region-solid");
    expect(solid).toHaveAttribute("x", "4");
    expect(solid).toHaveAttribute("width", "2");
    fireEvent.click(screen.getByLabelText("Difficulty candidates"));
    expect(
      screen.getByText("Added solid region: solid").parentElement,
    ).toHaveAttribute("x", "5");
    expect(
      screen.getByText("Removed solid region: solid").parentElement,
    ).toHaveAttribute("x", "4");
  });

  it("highlights restricted doors and selects an informational candidate without editing geometry", () => {
    const reference: MazeGeometry = {
      ...geometry,
      portals: [
        {
          id: "locked",
          kind: "portal",
          type: "subgoal-dependent",
          position: { x: 4, y: 5 },
          widthMeters: 1,
          connectedRegionIds: ["a", "b"],
          dependencies: ["key"],
        },
      ],
    };
    const before = structuredClone(reference);
    render(
      <MazeViewport
        geometry={reference}
        candidateOverlays={[
          { id: "first", geometry: reference },
          { id: "second", geometry: { ...reference, walls: [] } },
        ]}
      />,
    );
    const door = screen.getByRole("img", {
      name: /subgoal-dependent portal locked.*prerequisites: key/,
    });
    const originalPoints = door
      .querySelector("polygon")
      ?.getAttribute("points");
    fireEvent.click(screen.getByLabelText("Restricted doors"));
    expect(door.querySelector("polygon")?.getAttribute("points")).not.toBe(
      originalPoints,
    );
    fireEvent.click(screen.getByLabelText("Difficulty candidates"));
    expect(
      screen
        .getByLabelText("Difficulty candidate overlay")
        .querySelectorAll("line"),
    ).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Candidate overlay"), {
      target: { value: "1" },
    });
    expect(
      screen.getByText("Removed wall: wall").parentElement,
    ).toHaveAttribute("stroke-dasharray");
    expect(
      screen.getByText("Removed wall: wall").parentElement,
    ).toHaveAttribute("stroke-linecap", "square");
    expect(reference).toEqual(before);
  });

  it("publishes only the selected viewport overlays for export", () => {
    const onPresentationChange = vi.fn();
    const designatedWall = {
      id: "designated",
      kind: "straight" as const,
      start: { x: 10, y: 1 },
      end: { x: 10, y: 4 },
      thicknessMeters: 0.5,
    };
    const candidateGeometry: MazeGeometry = {
      ...geometry,
      walls: [...geometry.walls, { ...designatedWall, id: "candidate-wall" }],
    };
    const completionRoute = {
      status: "complete" as const,
      algorithmVersion: "completion-route-v3" as const,
      provenance: {
        candidateId: "viewport-reference",
        algorithmVersion: "test",
        configurationFingerprint: "geometry",
        progressionFingerprint: "progression",
        progressionSchemaVersion: 1 as const,
        anchorMappingFingerprint: "anchors",
      },
      steps: [
        {
          kind: "travel" as const,
          waypoints: [{ x: 1, y: 1 }],
          distanceMeters: 0,
        },
        {
          kind: "objective-action" as const,
          objectiveId: "goal",
          position: { x: 5, y: 5 },
        },
      ],
      distanceMeters: 0,
    };
    const { rerender } = render(
      <MazeViewport
        geometry={{
          ...geometry,
          chambers: [
            {
              id: "room",
              kind: "rectangle",
              areaMetersSquared: 4,
              points: [
                { x: 1, y: 1 },
                { x: 3, y: 1 },
                { x: 3, y: 3 },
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
              dependencies: [],
            },
            {
              id: "restricted",
              kind: "portal",
              type: "subgoal-dependent",
              position: { x: 6, y: 5 },
              widthMeters: 1,
              connectedRegionIds: ["a", "b"],
              dependencies: ["goal"],
            },
          ],
        }}
        objectives={[{ id: "goal", required: true, position: { x: 5, y: 5 } }]}
        designatedWall={designatedWall}
        completionRoute={completionRoute}
        candidateOverlays={[{ id: "candidate", geometry: candidateGeometry }]}
        onPresentationChange={onPresentationChange}
      />,
    );

    expect(onPresentationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chambers: true,
        entranceExit: true,
        objectives: [{ id: "goal", required: true, position: { x: 5, y: 5 } }],
        highlightedDoorTypes: [],
        designatedWall: null,
        completionRoute: [],
        candidateGeometry: null,
      }),
    );
    fireEvent.click(screen.getByLabelText("Chambers"));
    fireEvent.click(screen.getByLabelText("Entrance and exit"));
    fireEvent.click(screen.getByLabelText("Scale"));
    fireEvent.click(screen.getByLabelText("Secret doors"));
    fireEvent.click(screen.getByLabelText("Restricted doors"));
    fireEvent.click(screen.getByLabelText("Objectives"));
    fireEvent.click(screen.getByLabelText("Designated wall"));
    fireEvent.click(screen.getByLabelText("Completion route"));
    fireEvent.click(screen.getByLabelText("Difficulty candidates"));
    expect(onPresentationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chambers: false,
        entranceExit: false,
        scale: true,
        objectives: [],
        highlightedDoorTypes: [
          "secret",
          "permanently-inaccessible",
          "subgoal-dependent",
        ],
        designatedWall,
        completionRoute: [
          { x: 1, y: 1 },
          { x: 5, y: 5 },
        ],
        candidateGeometry,
      }),
    );

    rerender(
      <MazeViewport
        geometry={geometry}
        onPresentationChange={onPresentationChange}
      />,
    );
    expect(onPresentationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ candidateGeometry: null }),
    );
  });

  it("shows only added or modified candidate doors, not unchanged doors", () => {
    const door = {
      id: "existing",
      kind: "portal" as const,
      type: "ordinary" as const,
      position: { x: 4, y: 5 },
      widthMeters: 1,
      connectedRegionIds: ["a", "b"] as [string, string],
      dependencies: [],
    };
    const reference = { ...geometry, portals: [door] };
    const variant: MazeGeometry = {
      ...reference,
      portals: [
        { ...door, type: "subgoal-dependent", dependencies: ["key"] },
        {
          ...door,
          id: "new",
          position: { x: 8, y: 5 },
          type: "permanently-inaccessible",
        },
      ],
    };
    const before = structuredClone(reference);
    render(
      <MazeViewport
        geometry={reference}
        candidateOverlays={[{ id: "doors", geometry: variant }]}
      />,
    );
    fireEvent.click(screen.getByLabelText("Difficulty candidates"));
    expect(
      screen.getByText("Candidate subgoal-dependent door: existing"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Candidate permanently-inaccessible door: new"),
    ).toBeInTheDocument();
    expect(reference).toEqual(before);
  });

  it("moves the physical scale annotation outside the maze drawing area", () => {
    render(
      <MazeViewport
        geometry={{ ...geometry, boundsWidthMeters: 1, boundsDepthMeters: 1 }}
      />,
    );
    fireEvent.click(screen.getByLabelText("Scale"));
    for (let index = 0; index < 20; index += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    }
    const svg = screen.getByRole("img", { name: "Read-only maze viewport" });
    const scale = screen.getByLabelText("Scale indicator");
    const line = screen
      .getByLabelText("Scale indicator")
      .querySelector("line")!;
    expect(svg.contains(scale)).toBe(false);
    expect(line).toBeInTheDocument();
    expect(screen.getByLabelText("Scale indicator")).toHaveTextContent(
      "0.01 m",
    );
    fireEvent.click(screen.getByRole("button", { name: "Fit" }));
    expect(svg).toHaveAttribute("viewBox", "0 0 1 1");
  });

  it("toggles physical, progression, route, wall, and informational candidate overlays", () => {
    const before = structuredClone(geometry);
    const candidateGeometry = {
      ...geometry,
      walls: [
        ...geometry.walls,
        {
          id: "candidate-wall",
          kind: "straight" as const,
          start: { x: 10, y: 1 },
          end: { x: 10, y: 4 },
          thicknessMeters: 0.5,
        },
      ],
    };
    render(
      <MazeViewport
        geometry={geometry}
        objectives={[{ id: "key", required: true, position: { x: 4, y: 4 } }]}
        designatedWall={{
          id: "toggle",
          kind: "straight",
          start: { x: 10, y: 1 },
          end: { x: 10, y: 4 },
          thicknessMeters: 0.5,
        }}
        completionRoute={{
          status: "complete",
          algorithmVersion: "completion-route-v3" as const,
          provenance: {
            candidateId: "viewport-reference",
            algorithmVersion: "test",
            configurationFingerprint: "geometry",
            progressionFingerprint: "progression",
            progressionSchemaVersion: 1,
            anchorMappingFingerprint: "anchors",
          },
          steps: [
            {
              kind: "travel",
              waypoints: [
                { x: 1, y: 1 },
                { x: 4, y: 4 },
              ],
              distanceMeters: 3,
            },
            {
              kind: "objective-action",
              objectiveId: "key",
              position: { x: 4, y: 4 },
            },
            {
              kind: "travel",
              waypoints: [
                { x: 4, y: 4 },
                { x: 1, y: 1 },
              ],
              distanceMeters: 3,
            },
          ],
          distanceMeters: 6,
        }}
        candidateOverlays={[{ id: "candidate", geometry: candidateGeometry }]}
      />,
    );
    expect(
      screen.getByRole("img", { name: "Required objective key" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Completion route"));
    expect(
      screen
        .getByLabelText("Verified completion route")
        .querySelectorAll("polyline"),
    ).toHaveLength(2);
    expect(screen.getByText("Complete objective: key")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Designated wall"));
    expect(
      screen.getByLabelText("Designated wall overlay"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Designated wall overlay").querySelector("line"),
    ).toHaveAttribute("stroke-linecap", "square");
    fireEvent.click(screen.getByLabelText("Difficulty candidates"));
    expect(
      screen.getByLabelText("Difficulty candidate overlay"),
    ).toBeInTheDocument();
    expect(screen.getByText("Added wall: candidate-wall")).toBeInTheDocument();
    expect(
      screen.getByText("Added wall: candidate-wall").parentElement,
    ).toHaveAttribute("stroke-linecap", "square");
    expect(
      screen
        .getByLabelText("Difficulty candidate overlay")
        .querySelectorAll("line"),
    ).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("Objectives"));
    expect(
      screen.queryByRole("img", { name: "Required objective key" }),
    ).not.toBeInTheDocument();
    expect(geometry).toEqual(before);
  });

  it("suppresses imperceptible grid lines and keeps optional objectives distinct", () => {
    render(
      <MazeViewport
        geometry={{
          ...geometry,
          boundsWidthMeters: 100_000,
          boundsDepthMeters: 100_000,
        }}
        objectives={[
          { id: "optional", required: false, position: { x: 4, y: 4 } },
        ]}
      />,
    );

    fireEvent.click(screen.getByLabelText("Grid"));
    expect(screen.getByLabelText("Grid overlay")).toHaveAttribute(
      "fill",
      "none",
    );
    expect(screen.getByLabelText("Grid overlay")).toHaveAttribute(
      "opacity",
      "0",
    );
    expect(screen.getByLabelText("Major grid overlay")).toHaveAttribute(
      "fill",
      "none",
    );
    const optional = screen.getByRole("img", {
      name: "Optional objective optional",
    });
    expect(optional.querySelector("polygon")).toHaveAttribute(
      "fill",
      "#654300",
    );
  });

  it("exports an empty route when a formerly verified route becomes unavailable", () => {
    const onPresentationChange = vi.fn();
    const completeRoute = {
      status: "complete" as const,
      algorithmVersion: "completion-route-v3" as const,
      provenance: {
        candidateId: "viewport-reference",
        algorithmVersion: "test",
        configurationFingerprint: "geometry",
        progressionFingerprint: "progression",
        progressionSchemaVersion: 1 as const,
        anchorMappingFingerprint: "anchors",
      },
      steps: [],
      distanceMeters: 0,
    };
    const { rerender } = render(
      <MazeViewport
        geometry={geometry}
        completionRoute={completeRoute}
        onPresentationChange={onPresentationChange}
      />,
    );

    fireEvent.click(screen.getByLabelText("Completion route"));
    expect(onPresentationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ completionRoute: [] }),
    );

    rerender(
      <MazeViewport
        geometry={geometry}
        completionRoute={{
          status: "unavailable",
          reason: "route-evidence-incomplete",
        }}
        onPresentationChange={onPresentationChange}
      />,
    );
    expect(screen.getByLabelText("Completion route")).toBeDisabled();
    expect(
      screen.getByLabelText("Completion route"),
    ).toHaveAccessibleDescription(
      /Continuous physical route evidence is incomplete.*route-evidence-incomplete/,
    );
    expect(onPresentationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ completionRoute: [] }),
    );
  });
});
