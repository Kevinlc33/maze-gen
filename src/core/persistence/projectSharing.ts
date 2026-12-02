import { CANDIDATE_GENERATOR_ALGORITHM_VERSION } from "../algorithmVersions";
import type { ConfigurationSnapshot } from "../config/configurationStore";
import type { RenderedCandidate } from "../generation/browserPipelineProtocol";
import { validateMazeConfig, validateChambers } from "../config/validation";
import { validateProgressionConfiguration } from "../config/progressionConfiguration";
import { metersToLength, unitLabel } from "../geometry/units";

export const PROJECT_SCHEMA_VERSION = 1;
export const SHARE_SCHEMA_VERSION = 2;
export const MAX_SHARE_ENCODED_LENGTH = 12000;
export const MAX_SHARE_DECODED_LENGTH = 16000;

export interface PersistencePayload {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  generatorAlgorithmVersion: string;
  snapshot: ConfigurationSnapshot;
  candidate: RenderedCandidate;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textEncoder(): TextEncoder {
  return new TextEncoder();
}

function encodeBase64Url(value: string): string {
  const bytes = textEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("The share payload is malformed.");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function createProjectPayload(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): PersistencePayload {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    snapshot,
    candidate,
  };
}

export function serializeProjectJson(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): string {
  return JSON.stringify(createProjectPayload(candidate, snapshot), null, 2);
}

export interface DecodedPersistenceResult {
  snapshot: ConfigurationSnapshot;
  candidate: RenderedCandidate | null;
  candidateIndex?: number;
  candidateId?: string;
}

export function parseProjectJson(text: string): DecodedPersistenceResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The project file is not valid JSON.");
  }
  if (!isRecord(value))
    throw new Error("The project file has an invalid shape.");
  if (value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported project schema version: ${String(value.schemaVersion)}.`,
    );
  }
  if (
    typeof value.generatorAlgorithmVersion !== "string" ||
    value.generatorAlgorithmVersion !== CANDIDATE_GENERATOR_ALGORITHM_VERSION
  ) {
    throw new Error("The project uses an incompatible generator version.");
  }
  if (!isRecord(value.snapshot) || !isRecord(value.candidate)) {
    throw new Error("The project file is missing configuration or geometry.");
  }

  const snapshot = value.snapshot as unknown as ConfigurationSnapshot;
  const candidate = value.candidate as unknown as RenderedCandidate;
  validatePersistenceSnapshot(snapshot);
  validatePersistenceCandidate(candidate);
  return { snapshot, candidate };
}

function validatePersistenceSnapshot(snapshot: ConfigurationSnapshot): void {
  if (!isRecord(snapshot.config)) {
    throw new Error("The project configuration is invalid.");
  }
  const issues = [
    ...validateMazeConfig(snapshot.config),
    ...validateChambers(snapshot.chambers.map((chamber) => ({ ...chamber }))),
  ];
  if (
    snapshot.progressionInput.status === "configured" &&
    validateProgressionConfiguration(snapshot.progressionInput.configuration)
      .length > 0
  ) {
    issues.push({
      field: "progression",
      message: "The persisted progression configuration is invalid.",
    });
  }
  if (issues.length > 0) {
    throw new Error(
      `The project configuration is invalid: ${issues
        .map((issue) => issue.message)
        .join(" ")}`,
    );
  }
}

function validatePersistenceCandidate(candidate: RenderedCandidate): void {
  if (
    !isRecord(candidate as unknown) ||
    !isRecord(candidate.metadata) ||
    !isRecord(candidate.geometry) ||
    !isRecord(candidate.topology)
  ) {
    throw new Error("The project candidate has an invalid shape.");
  }
  const geometry = candidate.geometry as unknown as {
    schemaVersion?: unknown;
    boundsWidthMeters?: unknown;
    boundsDepthMeters?: unknown;
  };
  if (geometry.schemaVersion !== "2" && geometry.schemaVersion !== "3") {
    throw new Error("The project geometry schema is unsupported.");
  }
  if (
    typeof geometry.boundsWidthMeters !== "number" ||
    !Number.isFinite(geometry.boundsWidthMeters) ||
    geometry.boundsWidthMeters <= 0 ||
    typeof geometry.boundsDepthMeters !== "number" ||
    !Number.isFinite(geometry.boundsDepthMeters) ||
    geometry.boundsDepthMeters <= 0
  ) {
    throw new Error("The project geometry contains invalid dimensions.");
  }
  if (
    candidate.metadata.algorithmVersion !==
    CANDIDATE_GENERATOR_ALGORITHM_VERSION
  ) {
    throw new Error(
      "The project candidate uses incompatible algorithm versions.",
    );
  }
  const geometryRecord = candidate.geometry as unknown as {
    walls?: unknown[];
  };
  if (
    Array.isArray(geometryRecord.walls) &&
    geometryRecord.walls.some(
      (wall) => isRecord(wall) && wall.kind !== "straight",
    )
  ) {
    throw new Error(
      "The project contains unsupported curved or mixed geometry.",
    );
  }
}

export function encodeSharePayload(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
): string {
  const candidateIndex =
    typeof candidate.metadata.candidateIndex === "number"
      ? candidate.metadata.candidateIndex
      : null;
  if (
    candidateIndex === null ||
    !Number.isSafeInteger(candidateIndex) ||
    candidateIndex < 0
  ) {
    throw new Error(
      "The completed design has no reproducible candidate index.",
    );
  }
  const payload = JSON.stringify({
    schemaVersion: SHARE_SCHEMA_VERSION,
    generatorAlgorithmVersion: CANDIDATE_GENERATOR_ALGORITHM_VERSION,
    snapshot,
    candidateIndex,
    candidateId: candidate.metadata.id,
  });
  if (
    payload.length > MAX_SHARE_DECODED_LENGTH ||
    encodeBase64Url(payload).length > MAX_SHARE_ENCODED_LENGTH
  ) {
    throw new Error("The completed design exceeds the share payload limits.");
  }
  return encodeBase64Url(payload);
}

export function decodeSharePayload(encoded: string): DecodedPersistenceResult {
  if (encoded.length > MAX_SHARE_ENCODED_LENGTH) {
    throw new Error("The share payload exceeds the encoded size limit.");
  }
  const decoded = decodeBase64Url(encoded);
  if (decoded.length > MAX_SHARE_DECODED_LENGTH) {
    throw new Error("The share payload exceeds the decoded size limit.");
  }
  let value: unknown;
  try {
    value = JSON.parse(decoded);
  } catch {
    throw new Error("The share payload is not valid JSON.");
  }
  if (!isRecord(value))
    throw new Error("The share payload has an invalid shape.");
  if (value.schemaVersion !== SHARE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported share schema version: ${String(value.schemaVersion)}.`,
    );
  }
  if (
    typeof value.generatorAlgorithmVersion !== "string" ||
    value.generatorAlgorithmVersion !== CANDIDATE_GENERATOR_ALGORITHM_VERSION
  ) {
    throw new Error("The share link uses an incompatible generator version.");
  }
  if (!isRecord(value.snapshot)) {
    throw new Error("The share payload is missing configuration.");
  }
  if (
    !Number.isSafeInteger(value.candidateIndex) ||
    (value.candidateIndex as number) < 0 ||
    typeof value.candidateId !== "string"
  ) {
    throw new Error(
      "The share payload has invalid candidate reconstruction values.",
    );
  }
  const snapshot = value.snapshot as unknown as ConfigurationSnapshot;
  validatePersistenceSnapshot(snapshot);
  return {
    snapshot,
    candidate: null as unknown as RenderedCandidate,
    candidateIndex: value.candidateIndex as number,
    candidateId: value.candidateId,
  };
}

export function createShareUrl(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
  baseUrl: string = window.location.href,
): string {
  const url = new URL(baseUrl);
  url.hash = `maze=${encodeSharePayload(candidate, snapshot)}`;
  return url.toString();
}

export function readSharePayloadFromUrl(
  url: string = window.location.href,
): DecodedPersistenceResult | null {
  const parsed = new URL(url);
  const payload = parsed.hash.startsWith("#maze=")
    ? parsed.hash.slice("#maze=".length)
    : "";
  return payload ? decodeSharePayload(payload) : null;
}

export function createShareText(
  candidate: RenderedCandidate,
  snapshot: ConfigurationSnapshot,
  shareUrl: string,
): string {
  const unit = snapshot.config.units;
  const width = metersToLength(candidate.geometry.boundsWidthMeters, unit);
  const depth = metersToLength(candidate.geometry.boundsDepthMeters, unit);
  const objectives =
    snapshot.progressionInput.status === "configured"
      ? snapshot.progressionInput.configuration.objectives.filter(
          (objective) => objective.required,
        ).length
      : 0;
  const topology = snapshot.config.topology;
  const verified = candidate.metadata.verificationStatus;
  return `Maze and Labyrinth Studio - ${width.toPrecision(7)} ${unitLabel(unit)} x ${depth.toPrecision(7)} ${unitLabel(unit)}; ${topology} / orthogonal; ${objectives} required subgoals; ${candidate.topology.nodes.length} topology nodes; verification: ${verified}. ${shareUrl}`;
}

export function downloadTextFile(
  text: string,
  fileName: string,
  mimeType: string,
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
