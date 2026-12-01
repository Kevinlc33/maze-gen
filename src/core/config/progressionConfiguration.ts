import type {
  DoorType,
  ProgressionAnchorKind,
  ProgressionConfigurationInput,
  ProgressionConfigurationV1,
  ProgressionMode,
} from "../domain/types";
import type { ValidationIssue } from "./validation";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isProgressionMode(value: unknown): value is ProgressionMode {
  return value === "ordered" || value === "unordered";
}

function isAnchorKind(value: unknown): value is ProgressionAnchorKind {
  return value === "objective-location" || value === "portal-location";
}

function isPortalType(value: unknown): value is DoorType {
  return (
    value === "ordinary" ||
    value === "secret" ||
    value === "permanently-inaccessible" ||
    value === "subgoal-dependent"
  );
}

function isConfigurationShape(
  value: unknown,
): value is ProgressionConfigurationV1 {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    !isProgressionMode(value.mode) ||
    !Array.isArray(value.anchors) ||
    !Array.isArray(value.objectives) ||
    !Array.isArray(value.portals) ||
    !hasStringArray(value.exitDependencies)
  ) {
    return false;
  }
  if (
    value.anchors.some(
      (anchor) =>
        !isRecord(anchor) ||
        typeof anchor.id !== "string" ||
        !isAnchorKind(anchor.kind),
    )
  ) {
    return false;
  }
  if (
    value.objectives.some(
      (objective) =>
        !isRecord(objective) ||
        typeof objective.id !== "string" ||
        typeof objective.anchorId !== "string" ||
        typeof objective.required !== "boolean" ||
        !hasStringArray(objective.dependencies),
    )
  ) {
    return false;
  }
  if (
    value.portals.some(
      (portal) =>
        !isRecord(portal) ||
        typeof portal.id !== "string" ||
        typeof portal.anchorId !== "string" ||
        !isPortalType(portal.type) ||
        !hasStringArray(portal.dependencies),
    )
  ) {
    return false;
  }
  return (
    !Object.prototype.hasOwnProperty.call(
      value,
      "orderedRequiredObjectiveIds",
    ) || hasStringArray(value.orderedRequiredObjectiveIds)
  );
}

function addIssue(
  issues: ValidationIssue[],
  field: string,
  message: string,
): void {
  issues.push({ field, message });
}

function readUniqueIds(
  values: unknown,
  field: string,
  noun: string,
  issues: ValidationIssue[],
): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(values)) {
    addIssue(issues, field, `${noun} must be an array.`);
    return ids;
  }
  for (const [index, item] of values.entries()) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      item.id.trim().length === 0
    ) {
      addIssue(
        issues,
        `${field}[${index}].id`,
        `${noun} identifiers must be non-empty strings.`,
      );
      continue;
    }
    if (ids.has(item.id)) {
      addIssue(
        issues,
        `${field}[${index}].id`,
        `${noun} identifiers must be unique within their namespace.`,
      );
      continue;
    }
    ids.add(item.id);
  }
  return ids;
}

function validateDependencyList(
  value: unknown,
  field: string,
  objectiveIds: ReadonlySet<string>,
  issues: ValidationIssue[],
  ownObjectiveId?: string,
): string[] {
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string")
  ) {
    addIssue(issues, field, "Dependencies must be an array of objective IDs.");
    return [];
  }
  const seen = new Set<string>();
  for (const dependency of value) {
    if (seen.has(dependency)) {
      addIssue(issues, field, "Duplicate dependencies are not allowed.");
      continue;
    }
    seen.add(dependency);
    if (!objectiveIds.has(dependency)) {
      addIssue(
        issues,
        field,
        `Dependency ${dependency} does not reference a configured objective.`,
      );
    }
    if (dependency === ownObjectiveId) {
      addIssue(issues, field, "An objective cannot depend on itself.");
    }
  }
  return value;
}

export function validateProgressionConfiguration(
  configuration: unknown,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isRecord(configuration)) {
    return [
      {
        field: "progression",
        message: "Progression configuration must be an object.",
      },
    ];
  }
  if (configuration.schemaVersion !== 1) {
    addIssue(
      issues,
      "progression.schemaVersion",
      "Only progression schema version 1 is supported.",
    );
  }
  if (!isProgressionMode(configuration.mode)) {
    addIssue(
      issues,
      "progression.mode",
      "Progression mode must be ordered or unordered.",
    );
  }

  readUniqueIds(configuration.anchors, "progression.anchors", "Anchor", issues);
  const anchorsById = new Map<string, unknown>();
  if (Array.isArray(configuration.anchors)) {
    for (const anchor of configuration.anchors) {
      if (
        isRecord(anchor) &&
        typeof anchor.id === "string" &&
        !anchorsById.has(anchor.id)
      ) {
        anchorsById.set(anchor.id, anchor.kind);
      }
      if (!isRecord(anchor) || !isAnchorKind(anchor.kind)) {
        addIssue(
          issues,
          "progression.anchors",
          "Anchor kind must be objective-location or portal-location.",
        );
      }
    }
  }

  const objectiveIds = readUniqueIds(
    configuration.objectives,
    "progression.objectives",
    "Objective",
    issues,
  );
  const objectives: Array<{
    id: string;
    anchorId: string;
    required: boolean;
    dependencies: string[];
  }> = [];
  if (Array.isArray(configuration.objectives)) {
    for (const [index, objective] of configuration.objectives.entries()) {
      if (!isRecord(objective)) {
        addIssue(
          issues,
          `progression.objectives[${index}]`,
          "Objective must be an object.",
        );
        continue;
      }
      if (
        typeof objective.id !== "string" ||
        typeof objective.anchorId !== "string" ||
        typeof objective.required !== "boolean"
      ) {
        addIssue(
          issues,
          `progression.objectives[${index}]`,
          "Objective ID, anchor, and required flag are invalid.",
        );
        continue;
      }
      if (anchorsById.get(objective.anchorId) !== "objective-location") {
        addIssue(
          issues,
          `progression.objectives[${index}].anchorId`,
          `Objective ${objective.id} must reference an objective-location anchor.`,
        );
      }
      const dependencies = validateDependencyList(
        objective.dependencies,
        `progression.objectives[${index}].dependencies`,
        objectiveIds,
        issues,
        objective.id,
      );
      objectives.push({
        id: objective.id,
        anchorId: objective.anchorId,
        required: objective.required,
        dependencies,
      });
    }
  }

  readUniqueIds(configuration.portals, "progression.portals", "Portal", issues);
  const portalAnchorUses = new Map<string, number>();
  if (Array.isArray(configuration.portals)) {
    for (const [index, portal] of configuration.portals.entries()) {
      if (!isRecord(portal)) {
        addIssue(
          issues,
          `progression.portals[${index}]`,
          "Portal must be an object.",
        );
        continue;
      }
      if (
        typeof portal.id !== "string" ||
        typeof portal.anchorId !== "string"
      ) {
        addIssue(
          issues,
          `progression.portals[${index}]`,
          "Portal ID and anchor are invalid.",
        );
        continue;
      }
      if (!isPortalType(portal.type)) {
        addIssue(
          issues,
          `progression.portals[${index}].type`,
          "Portal type is not supported.",
        );
      }
      if (anchorsById.get(portal.anchorId) !== "portal-location") {
        addIssue(
          issues,
          `progression.portals[${index}].anchorId`,
          `Portal ${portal.id} must reference a portal-location anchor.`,
        );
      }
      portalAnchorUses.set(
        portal.anchorId,
        (portalAnchorUses.get(portal.anchorId) ?? 0) + 1,
      );
      validateDependencyList(
        portal.dependencies,
        `progression.portals[${index}].dependencies`,
        objectiveIds,
        issues,
      );
    }
  }
  for (const [anchorId, kind] of anchorsById) {
    if (kind === "portal-location" && portalAnchorUses.get(anchorId) !== 1) {
      addIssue(
        issues,
        "progression.portals",
        `Portal-location anchor ${anchorId} must be referenced by exactly one portal.`,
      );
    }
  }

  if (!hasStringArray(configuration.exitDependencies)) {
    addIssue(
      issues,
      "progression.exitDependencies",
      "Exit dependencies must be an array of objective IDs.",
    );
  } else {
    validateDependencyList(
      configuration.exitDependencies,
      "progression.exitDependencies",
      objectiveIds,
      issues,
    );
  }

  const objectiveById = new Map(
    objectives.map((objective) => [objective.id, objective]),
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  let hasCycle = false;
  const visit = (objective: (typeof objectives)[number]): void => {
    if (visiting.has(objective.id)) {
      hasCycle = true;
      return;
    }
    if (visited.has(objective.id)) return;
    visiting.add(objective.id);
    for (const dependency of objective.dependencies) {
      const dependencyObjective = objectiveById.get(dependency);
      if (dependencyObjective) visit(dependencyObjective);
    }
    visiting.delete(objective.id);
    visited.add(objective.id);
  };
  for (const objective of objectives) visit(objective);
  if (hasCycle) {
    addIssue(
      issues,
      "progression.objectives",
      "Objective dependencies cannot contain a cycle.",
    );
  }

  const hasOrderedSequence = Object.prototype.hasOwnProperty.call(
    configuration,
    "orderedRequiredObjectiveIds",
  );
  if (configuration.mode === "ordered") {
    const sequence = configuration.orderedRequiredObjectiveIds;
    if (!hasStringArray(sequence)) {
      addIssue(
        issues,
        "progression.orderedRequiredObjectiveIds",
        "Ordered mode requires an exact permutation of required objective IDs.",
      );
    } else {
      const requiredIds = objectives
        .filter(({ required }) => required)
        .map(({ id }) => id);
      const sequenceSet = new Set(sequence);
      if (
        sequence.length !== requiredIds.length ||
        sequenceSet.size !== sequence.length ||
        requiredIds.some((id) => !sequenceSet.has(id))
      ) {
        addIssue(
          issues,
          "progression.orderedRequiredObjectiveIds",
          "Ordered sequence must be an exact permutation of required objective IDs.",
        );
      } else {
        for (const objective of objectives) {
          if (!objective.required) continue;
          for (const dependency of objective.dependencies) {
            const dependencyObjective = objectiveById.get(dependency);
            if (
              dependencyObjective &&
              dependencyObjective.required &&
              sequence.indexOf(dependency) >= sequence.indexOf(objective.id)
            ) {
              addIssue(
                issues,
                "progression.orderedRequiredObjectiveIds",
                "A required prerequisite must appear before its dependent objective.",
              );
            }
          }
        }
      }
    }
  } else if (hasOrderedSequence) {
    addIssue(
      issues,
      "progression.orderedRequiredObjectiveIds",
      "Unordered mode must omit orderedRequiredObjectiveIds.",
    );
  }

  return issues;
}

export function parseProgressionConfigurationJson(
  raw: string,
): ProgressionConfigurationInput {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {
      status: "invalid",
      raw,
      message: "Progression configuration must be valid JSON.",
    };
  }
  if (!isConfigurationShape(value)) {
    return {
      status: "invalid",
      raw,
      message:
        "Progression JSON must match the supported version 1 configuration shape.",
    };
  }
  return { status: "configured", configuration: value };
}

export function cloneProgressionConfigurationInput(
  input: ProgressionConfigurationInput,
): ProgressionConfigurationInput {
  if (input.status === "absent") return Object.freeze({ status: "absent" });
  if (input.status === "invalid") {
    return Object.freeze({
      status: "invalid",
      raw: input.raw,
      message: input.message,
    });
  }
  const configuration = input.configuration;
  return Object.freeze({
    status: "configured",
    configuration: Object.freeze({
      schemaVersion: configuration.schemaVersion,
      mode: configuration.mode,
      anchors: Object.freeze(
        configuration.anchors.map((anchor) => Object.freeze({ ...anchor })),
      ),
      objectives: Object.freeze(
        configuration.objectives.map((objective) =>
          Object.freeze({
            ...objective,
            dependencies: Object.freeze([...objective.dependencies]),
          }),
        ),
      ),
      portals: Object.freeze(
        configuration.portals.map((portal) =>
          Object.freeze({
            ...portal,
            dependencies: Object.freeze([...portal.dependencies]),
          }),
        ),
      ),
      exitDependencies: Object.freeze([...configuration.exitDependencies]),
      ...(configuration.orderedRequiredObjectiveIds !== undefined
        ? {
            orderedRequiredObjectiveIds: Object.freeze([
              ...configuration.orderedRequiredObjectiveIds,
            ]),
          }
        : {}),
    }),
  });
}
