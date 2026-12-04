import { buildSvgScene, derivePortalOrientation } from "../geometry/svgScene";
import { buildGridCoordinateLayout } from "../presentation/gridCoordinates";
import type { MazeGeometry } from "../geometry/models";
import type { UnitSystem } from "../domain/types";
import { METERS_PER_UNIT, metersToLength, unitLabel } from "../geometry/units";

export interface ExportSceneOptions {
  grid?: boolean;
  dimensions?: boolean;
  scale?: boolean;
  chambers?: boolean;
  entranceExit?: boolean;
  objectives?: readonly {
    id: string;
    required?: boolean;
    orderedLabel?: string;
    dependencies?: readonly string[];
    position: { x: number; y: number };
  }[];
  highlightedDoorTypes?: readonly MazeGeometry["portals"][number]["type"][];
  designatedWall?: MazeGeometry["walls"][number] | null;
  completionRoute?: readonly { x: number; y: number }[];
  candidateGeometry?: MazeGeometry | null;
  constructionIncrementMeters?: number | null;
  displayUnit?: UnitSystem;
  legend?: boolean;
}

export const DEFAULT_PNG_PIXELS_PER_METER = 50;
export const MAX_PNG_CANVAS_PIXELS = 100_000_000;
export const MAX_PNG_CANVAS_EDGE = 32768;

interface ExportPadding {
  x: number;
  y: number;
}

function getExportPadding(
  scene: ReturnType<typeof buildSvgScene>,
  options: ExportSceneOptions,
  pixelsPerMeter: number,
): ExportPadding {
  const defaultPadding = Math.max(scene.widthMeters, scene.depthMeters) * 0.05;
  if (!options.grid) return { x: defaultPadding, y: defaultPadding };

  const gridSpacing =
    options.constructionIncrementMeters &&
    options.constructionIncrementMeters > 0
      ? options.constructionIncrementMeters
      : METERS_PER_UNIT[options.displayUnit ?? "m"];
  const coordinates = buildGridCoordinateLayout(
    scene.widthMeters,
    scene.depthMeters,
    gridSpacing,
    options.displayUnit ?? "m",
    pixelsPerMeter,
  );
  return {
    x: Math.max(defaultPadding, coordinates.paddingXMeters),
    y: Math.max(
      defaultPadding,
      coordinates.paddingYMeters,
      options.dimensions ? coordinates.fontSizeMeters * 5 : 0,
    ),
  };
}

function buildExportSvgAtResolution(
  geometry: MazeGeometry,
  options: ExportSceneOptions,
  annotationPixelsPerMeter: number,
): string {
  const scene = buildSvgScene(geometry);
  const { x: paddingX, y: paddingY } = getExportPadding(
    scene,
    options,
    annotationPixelsPerMeter,
  );
  const left = -paddingX;
  const top = -paddingY;
  const width = scene.widthMeters + paddingX * 2;
  const height = scene.depthMeters + paddingY * 2;
  const gridSpacing =
    options.constructionIncrementMeters &&
    options.constructionIncrementMeters > 0
      ? options.constructionIncrementMeters
      : METERS_PER_UNIT[options.displayUnit ?? "m"];
  const lines: string[] = [];
  const gridCoordinates = options.grid
    ? buildGridCoordinateLayout(
        scene.widthMeters,
        scene.depthMeters,
        gridSpacing,
        options.displayUnit ?? "m",
        annotationPixelsPerMeter,
      )
    : null;
  if (options.grid) {
    const xLineCount = Math.floor(scene.widthMeters / gridSpacing + 1e-9);
    for (let index = 0; index <= xLineCount; index += 1) {
      const x = index * gridSpacing;
      const major = index % 5 === 0;
      lines.push(
        `<line x1="${x}" y1="0" x2="${x}" y2="${scene.depthMeters}" stroke="${major ? "#0f172a" : "#475569"}" stroke-width="${major ? 2 : 1.5}" vector-effect="non-scaling-stroke"/>`,
      );
    }
    const yLineCount = Math.floor(scene.depthMeters / gridSpacing + 1e-9);
    for (let index = 0; index <= yLineCount; index += 1) {
      const y = scene.depthMeters - index * gridSpacing;
      const major = index % 5 === 0;
      lines.push(
        `<line x1="0" y1="${y}" x2="${scene.widthMeters}" y2="${y}" stroke="${major ? "#0f172a" : "#475569"}" stroke-width="${major ? 2 : 1.5}" vector-effect="non-scaling-stroke"/>`,
      );
    }
  }
  const solids = scene.solidRegions
    .map(
      (region) =>
        `<rect x="${region.bounds.minX}" y="${region.bounds.minY}" width="${region.bounds.maxX - region.bounds.minX}" height="${region.bounds.maxY - region.bounds.minY}" fill="#7b818c"/>`,
    )
    .join("");
  const walls = scene.walls
    .map(
      (wall) =>
        `<line x1="${wall.x1}" y1="${wall.y1}" x2="${wall.x2}" y2="${wall.y2}" stroke="#171a21" stroke-width="${wall.width}" stroke-linecap="square"/>`,
    )
    .join("");
  const chambers = scene.chambers
    .map((chamber) =>
      options.chambers === false
        ? ""
        : `<polygon points="${chamber.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#e2ecff"/>`,
    )
    .join("");
  const highlightedDoorTypes = new Set(options.highlightedDoorTypes ?? []);
  const markerSize = Math.min(scene.widthMeters, scene.depthMeters) / 80;
  const portals = scene.portals
    .map((portal) => {
      const r = markerSize * (highlightedDoorTypes.has(portal.type) ? 2 : 1);
      const orientation = derivePortalOrientation(geometry, portal);
      const details = `${portal.type} portal ${portal.id}${portal.dependencies.length ? `; prerequisites: ${portal.dependencies.join(", ")}` : ""}; opening ${orientation}`;
      const opening =
        orientation === "horizontal"
          ? `<line x1="${portal.position.x - r * 1.5}" y1="${portal.position.y}" x2="${portal.position.x + r * 1.5}" y2="${portal.position.y}" stroke="#171a21" stroke-width="${r * 0.35}" vector-effect="non-scaling-stroke"/>`
          : `<line x1="${portal.position.x}" y1="${portal.position.y - r * 1.5}" x2="${portal.position.x}" y2="${portal.position.y + r * 1.5}" stroke="#171a21" stroke-width="${r * 0.35}" vector-effect="non-scaling-stroke"/>`;
      let shape: string;
      if (portal.type === "secret") {
        shape = `<polygon points="${portal.position.x},${portal.position.y - r} ${portal.position.x + r},${portal.position.y} ${portal.position.x},${portal.position.y + r} ${portal.position.x - r},${portal.position.y}" fill="#7b3fa0" stroke="#171a21" stroke-width="${r * 0.2}"/>`;
      } else if (portal.type === "permanently-inaccessible") {
        shape = `<rect x="${portal.position.x - r}" y="${portal.position.y - r}" width="${r * 2}" height="${r * 2}" fill="#8b1e1e" stroke="#171a21" stroke-width="${r * 0.2}"/>`;
      } else if (portal.type === "subgoal-dependent") {
        shape = `<polygon points="${portal.position.x},${portal.position.y - r} ${portal.position.x + r},${portal.position.y + r} ${portal.position.x - r},${portal.position.y + r}" fill="#005ea8" stroke="#171a21" stroke-width="${r * 0.2}"/>`;
      } else {
        shape = `<circle cx="${portal.position.x}" cy="${portal.position.y}" r="${r}" fill="#137333" stroke="#171a21" stroke-width="${r * 0.2}"/>`;
      }
      return `<g role="img" aria-label="${details}">${opening}${shape}<title>${details}</title></g>`;
    })
    .join("");
  const objectives = (options.objectives ?? [])
    .map((objective) => {
      const r = markerSize * 1.5;
      const label = `${objective.required === false ? "Optional" : "Required"} objective ${objective.id}${objective.orderedLabel ? `; ${objective.orderedLabel}` : ""}${objective.dependencies?.length ? `; prerequisites: ${objective.dependencies.join(", ")}` : ""}`;
      const shape =
        objective.required === false
          ? `<polygon points="${objective.position.x},${objective.position.y - r} ${objective.position.x + r},${objective.position.y} ${objective.position.x},${objective.position.y + r} ${objective.position.x - r},${objective.position.y}" fill="#654300" stroke="#171a21" stroke-width="${r * 0.12}"/>`
          : `<rect x="${objective.position.x - r}" y="${objective.position.y - r}" width="${r * 2}" height="${r * 2}" fill="#005ea8" stroke="#171a21" stroke-width="${r * 0.12}"/>`;
      return `<g role="img" aria-label="${label}">${shape}<title>${label}</title></g>`;
    })
    .join("");
  const designatedWall = options.designatedWall
    ? `<line x1="${options.designatedWall.start.x}" y1="${options.designatedWall.start.y}" x2="${options.designatedWall.end.x}" y2="${options.designatedWall.end.y}" stroke="#b10e1e" stroke-width="${options.designatedWall.thicknessMeters}" stroke-linecap="square"/>`
    : "";
  const route =
    (options.completionRoute ?? []).length > 1
      ? `<polyline points="${(options.completionRoute ?? []).map((point) => `${point.x},${point.y}`).join(" ")}" fill="none" stroke="#005ea8" stroke-width="${Math.min(scene.widthMeters, scene.depthMeters) / 40}" vector-effect="non-scaling-stroke"/>`
      : "";
  const candidateScene = options.candidateGeometry
    ? buildSvgScene(options.candidateGeometry)
    : null;
  const addedWalls = candidateScene
    ? candidateScene.walls
        .filter((wall) => !scene.walls.some((base) => base.id === wall.id))
        .map(
          (wall) =>
            `<line x1="${wall.x1}" y1="${wall.y1}" x2="${wall.x2}" y2="${wall.y2}" stroke="#b10e1e" stroke-width="${wall.width}" stroke-dasharray="${wall.width * 2} ${wall.width}" vector-effect="non-scaling-stroke"><title>Added wall</title></line>`,
        )
        .join("")
    : "";
  const removedWalls = candidateScene
    ? scene.walls
        .filter(
          (wall) =>
            !candidateScene.walls.some((modified) => modified.id === wall.id),
        )
        .map(
          (wall) =>
            `<line x1="${wall.x1}" y1="${wall.y1}" x2="${wall.x2}" y2="${wall.y2}" stroke="#7f1d1d" stroke-width="${wall.width}" stroke-dasharray="${wall.width} ${wall.width * 2}" opacity="0.75" vector-effect="non-scaling-stroke"><title>Removed wall</title></line>`,
        )
        .join("")
    : "";
  const addedSolids = candidateScene
    ? candidateScene.solidRegions
        .filter(
          (region) =>
            !scene.solidRegions.some(
              (base) =>
                base.id === region.id &&
                JSON.stringify(base) === JSON.stringify(region),
            ),
        )
        .map(
          (region) =>
            `<rect x="${region.bounds.minX}" y="${region.bounds.minY}" width="${region.bounds.maxX - region.bounds.minX}" height="${region.bounds.maxY - region.bounds.minY}" fill="#b10e1e" fill-opacity="0.35"><title>Added solid region: ${region.id}</title></rect>`,
        )
        .join("")
    : "";
  const removedSolids = candidateScene
    ? scene.solidRegions
        .filter(
          (region) =>
            !candidateScene.solidRegions.some(
              (modified) =>
                modified.id === region.id &&
                JSON.stringify(modified) === JSON.stringify(region),
            ),
        )
        .map(
          (region) =>
            `<rect x="${region.bounds.minX}" y="${region.bounds.minY}" width="${region.bounds.maxX - region.bounds.minX}" height="${region.bounds.maxY - region.bounds.minY}" fill="#7f1d1d" fill-opacity="0.35"><title>Removed solid region: ${region.id}</title></rect>`,
        )
        .join("")
    : "";
  const changedPortals = candidateScene
    ? candidateScene.portals
        .filter((portal) => {
          const original = scene.portals.find(({ id }) => id === portal.id);
          const modified = candidateScene.portals.find(
            ({ id }) => id === portal.id,
          );
          return JSON.stringify(original) !== JSON.stringify(modified);
        })
        .map(
          (portal) =>
            `<circle cx="${portal.position.x}" cy="${portal.position.y}" r="${Math.min(scene.widthMeters, scene.depthMeters) / 40}" fill="#b10e1e"><title>Candidate ${portal.type} door: ${portal.id}</title></circle>`,
        )
        .join("")
    : "";
  const dimensionLabels = options.dimensions
    ? (() => {
        const displayUnit = options.displayUnit ?? "m";
        const widthLabel = `${metersToLength(scene.widthMeters, displayUnit).toPrecision(7)} ${unitLabel(displayUnit)}`;
        const depthLabel = `${metersToLength(scene.depthMeters, displayUnit).toPrecision(7)} ${unitLabel(displayUnit)}`;
        const fontSize = Math.max(scene.widthMeters, scene.depthMeters) / 60;
        return `<line x1="0" y1="${scene.depthMeters + paddingY * 0.55}" x2="${scene.widthMeters}" y2="${scene.depthMeters + paddingY * 0.55}" stroke="#171a21" stroke-width="1" vector-effect="non-scaling-stroke"/><text x="${scene.widthMeters / 2}" y="${scene.depthMeters + paddingY * 0.75}" text-anchor="middle" fill="#171a21" font-size="${fontSize}">${widthLabel}</text><line x1="${scene.widthMeters + paddingX * 0.55}" y1="0" x2="${scene.widthMeters + paddingX * 0.55}" y2="${scene.depthMeters}" stroke="#171a21" stroke-width="1" vector-effect="non-scaling-stroke"/><text x="${scene.widthMeters + paddingX * 0.75}" y="${scene.depthMeters / 2}" text-anchor="middle" fill="#171a21" font-size="${fontSize}" transform="rotate(-90 ${scene.widthMeters + paddingX * 0.75} ${scene.depthMeters / 2})">${depthLabel}</text>`;
      })()
    : "";
  const scaleIndicator = options.scale
    ? (() => {
        const displayUnit = options.displayUnit ?? "m";
        const scaleMeters = METERS_PER_UNIT[displayUnit];
        const label = `1 ${unitLabel(displayUnit)}`;
        return `<line x1="${left + paddingX * 0.2}" y1="${top + paddingY * 0.2}" x2="${left + paddingX * 0.2 + scaleMeters}" y2="${top + paddingY * 0.2}" stroke="#171a21" stroke-width="2" vector-effect="non-scaling-stroke"/><text x="${left + paddingX * 0.2}" y="${top + paddingY * 0.35}" fill="#171a21" font-size="${Math.max(scene.widthMeters, scene.depthMeters) / 80}">${label}</text>`;
      })()
    : "";
  const entranceExit =
    options.entranceExit === false
      ? ""
      : `<circle cx="${scene.entrance.position.x}" cy="${scene.entrance.position.y}" r="${Math.min(scene.widthMeters, scene.depthMeters) / 80}" fill="#137333"/><circle cx="${scene.exit.position.x}" cy="${scene.exit.position.y}" r="${Math.min(scene.widthMeters, scene.depthMeters) / 80}" fill="#b26a00"/>`;
  const semanticMarkersExported =
    scene.portals.length > 0 || (options.objectives ?? []).length > 0;
  const legend =
    options.legend !== false && semanticMarkersExported
      ? (() => {
          const fontSize = Math.max(scene.widthMeters, scene.depthMeters) / 80;
          const legendX = left + paddingX * 0.15;
          const legendY = top + paddingY * 0.15;
          const entries = [
            "Ordinary portal: circle",
            "Secret portal: diamond",
            "Inaccessible portal: square",
            "Dependent portal: triangle",
            "Required objective: square",
            "Optional objective: diamond",
          ];
          return `<g role="group" aria-label="Semantic marker legend">${entries
            .map(
              (entry, index) =>
                `<text x="${legendX}" y="${legendY + index * fontSize * 1.35}" fill="#171a21" font-size="${fontSize}">${entry}</text>`,
            )
            .join("")}</g>`;
        })()
      : "";
  const coordinateAnnotations =
    gridCoordinates && options.grid
      ? `<g role="group" aria-label="Grid coordinates in ${unitLabel(options.displayUnit ?? "m")}; origin at bottom-left" fill="#171a21" font-size="${gridCoordinates.fontSizeMeters}">${gridCoordinates.xTicks
          .map((tick) => {
            const isOrigin = tick.positionMeters === 0;
            const isBound =
              Math.abs(tick.positionMeters - scene.widthMeters) <= 1e-12;
            const textAnchor = isOrigin ? "end" : isBound ? "start" : "middle";
            return `<g data-coordinate-axis="x"><text x="${tick.positionMeters}" y="${-gridCoordinates.paddingYMeters * 0.5}" text-anchor="${textAnchor}" dominant-baseline="middle" data-coordinate-side="top">${tick.label}</text><text x="${tick.positionMeters}" y="${scene.depthMeters + gridCoordinates.paddingYMeters * 0.5}" text-anchor="${textAnchor}" dominant-baseline="middle" data-coordinate-side="bottom">${tick.label}</text></g>`;
          })
          .join("")}${gridCoordinates.yTicks
          .map((tick) => {
            const svgY = scene.depthMeters - tick.positionMeters;
            const dominantBaseline =
              tick.positionMeters === scene.depthMeters
                ? "text-after-edge"
                : tick.positionMeters === 0
                  ? "hanging"
                  : "middle";
            return `<g data-coordinate-axis="y"><text x="${-gridCoordinates.fontSizeMeters * 0.75}" y="${svgY}" text-anchor="end" dominant-baseline="${dominantBaseline}" data-coordinate-side="left">${tick.label}</text><text x="${scene.widthMeters + gridCoordinates.fontSizeMeters * 0.75}" y="${svgY}" text-anchor="start" dominant-baseline="${dominantBaseline}" data-coordinate-side="right">${tick.label}</text></g>`;
          })
          .join("")}</g>`
      : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${width} ${height}" width="${width}" height="${height}" style="background:#ffffff"><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="#ffffff"/>${chambers}${solids}${options.grid ? lines.join("") : ""}${walls}${scaleIndicator}${portals}${entranceExit}${objectives}${route}${designatedWall}${removedWalls}${addedWalls}${removedSolids}${addedSolids}${changedPortals}${dimensionLabels}${legend}${coordinateAnnotations}</svg>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`;
}

export function buildExportSvg(
  geometry: MazeGeometry,
  options: ExportSceneOptions = {},
): string {
  return buildExportSvgAtResolution(
    geometry,
    options,
    DEFAULT_PNG_PIXELS_PER_METER,
  );
}

export function serializeSvgElement(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

export async function exportSvgFile(
  geometry: MazeGeometry,
  fileName: string,
  options: ExportSceneOptions = {},
): Promise<void> {
  const text = buildExportSvg(geometry, options);
  const blob = new Blob([text], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function exportPngFile(
  geometry: MazeGeometry,
  fileName: string,
  pixelsPerMeter: number = DEFAULT_PNG_PIXELS_PER_METER,
  options: ExportSceneOptions = {},
): Promise<void> {
  if (
    !Number.isFinite(pixelsPerMeter) ||
    pixelsPerMeter <= 0 ||
    pixelsPerMeter > 1000
  ) {
    throw new Error(
      "PNG resolution must be a finite value from 1 to 1000 pixels per meter.",
    );
  }
  const text = buildExportSvgAtResolution(geometry, options, pixelsPerMeter);
  const svgBlob = new Blob([text], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error("Unable to render the SVG export."));
      element.src = url;
    });
    const scene = buildSvgScene(geometry);
    const { x: paddingX, y: paddingY } = getExportPadding(
      scene,
      options,
      pixelsPerMeter,
    );
    const width = Math.max(
      1,
      Math.round((scene.widthMeters + paddingX * 2) * pixelsPerMeter),
    );
    const height = Math.max(
      1,
      Math.round((scene.depthMeters + paddingY * 2) * pixelsPerMeter),
    );
    if (
      width > MAX_PNG_CANVAS_EDGE ||
      height > MAX_PNG_CANVAS_EDGE ||
      width * height > MAX_PNG_CANVAS_PIXELS
    ) {
      throw new Error(
        `PNG canvas resource limit exceeded (${width} x ${height}). Reduce PNG resolution.`,
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PNG export is unavailable in this browser.");
    context.drawImage(image, 0, 0, width, height);
    const pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error("Unable to encode the PNG export.")),
        "image/png",
      ),
    );
    const pngUrl = URL.createObjectURL(pngBlob);
    const anchor = document.createElement("a");
    anchor.href = pngUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(pngUrl);
  } finally {
    URL.revokeObjectURL(url);
  }
}
