import type {
  DoorType,
  ProgressionAnchorKind,
  ProgressionConfigurationInput,
  ProgressionConfigurationV1,
  ProgressionMode,
} from "../domain/types";
import type { ValidationIssue } from "./validation";

type JsonRecord = Record<string, unknown>;

export const PROGRESSION_RESOURCE_BUDGETS = Object.freeze({
  objectives: 32,
  portals: 128,
  dependencies: 512,
  anchors: 160,
});

export const MAX_RENDERED_OBJECTIVE_DEPENDENCY_OPTIONS =
  PROGRESSION_RESOURCE_BUDGETS.objectives;
export const MAX_RENDERED_DEPENDENCY_TARGET_OPTIONS = 32;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function progressionResourceLimitIssues(
  configuration: unknown,
): ValidationIssue[] {
  if (!isRecord(configuration)) return [];

  const objectives = Array.isArray(configuration.objectives)
    ? configuration.objectives
    : [];
  const portals = Array.isArray(configuration.portals)
    ? configuration.portals
    : [];
  const anchors = Array.isArray(configuration.anchors)
    ? configuration.anchors
    : [];
  const orderedRequiredObjectiveIds = Array.isArray(
    configuration.orderedRequiredObjectiveIds,
  )
    ? configuration.orderedRequiredObjectiveIds
    : [];
  const issues: ValidationIssue[] = [];

  if (objectives.length > PROGRESSION_RESOURCE_BUDGETS.objectives) {
    issues.push({
      field: "progression.resource-limit",
      message: `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.objectives} total objectives are supported.`,
    });
  }
  if (portals.length > PROGRESSION_RESOURCE_BUDGETS.portals) {
    issues.push({
      field: "progression.resource-limit",
      message: `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.portals} total portals are supported.`,
    });
  }
  if (anchors.length > PROGRESSION_RESOURCE_BUDGETS.anchors) {
    issues.push({
      field: "progression.resource-limit",
      message: `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.anchors} derived anchors are supported.`,
    });
  }
  if (
    orderedRequiredObjectiveIds.length > PROGRESSION_RESOURCE_BUDGETS.objectives
  ) {
    issues.push({
      field: "progression.resource-limit",
      message: `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.objectives} ordered objective IDs are supported.`,
    });
  }
  if (issues.length > 0) return issues;

  let dependencyCount = 0;
  for (const item of [...objectives, ...portals]) {
    if (!isRecord(item) || !Array.isArray(item.dependencies)) continue;
    dependencyCount += item.dependencies.length;
    if (dependencyCount > PROGRESSION_RESOURCE_BUDGETS.dependencies) {
      issues.push({
        field: "progression.resource-limit",
        message: `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.dependencies} explicit dependency relationships are supported.`,
      });
      return issues;
    }
  }
  if (Array.isArray(configuration.exitDependencies)) {
    dependencyCount += configuration.exitDependencies.length;
    if (dependencyCount > PROGRESSION_RESOURCE_BUDGETS.dependencies) {
      issues.push({
        field: "progression.resource-limit",
        message: `Progression resource limit exceeded: at most ${PROGRESSION_RESOURCE_BUDGETS.dependencies} explicit dependency relationships are supported.`,
      });
    }
  }
  return issues;
}

type ProgressionJsonState =
  | "root"
  | "snapshot"
  | "progression-input"
  | "progression-configuration"
  | "objectives"
  | "objective"
  | "portals"
  | "portal"
  | "anchors"
  | "ordered-objectives"
  | "exit-dependencies"
  | "dependencies"
  | "other";

class ProgressionJsonResourceLimit extends Error {
  readonly issue: ValidationIssue;

  constructor(issue: ValidationIssue) {
    super(issue.message);
    this.issue = issue;
  }
}

export function preflightProgressionResourceLimitJson(
  raw: string,
  scope: "configuration" | "project",
): ValidationIssue | null {
  let cursor = 0;
  let dependencyCount = 0;
  const numberToken = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

  const skipWhitespace = (): void => {
    while (/\s/.test(raw[cursor] ?? "")) cursor += 1;
  };
  const readString = (decode: boolean): string | null => {
    if (raw[cursor] !== '"') throw new SyntaxError("Expected JSON string.");
    const start = cursor;
    cursor += 1;
    let escaped = false;
    while (cursor < raw.length) {
      const character = raw[cursor];
      cursor += 1;
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        if (!decode || cursor - start > 128) return null;
        return JSON.parse(raw.slice(start, cursor)) as string;
      }
    }
    throw new SyntaxError("Unterminated JSON string.");
  };
  const skipUnknownValue = (): void => {
    skipWhitespace();
    const token = raw[cursor];
    if (token === '"') {
      readString(false);
      return;
    }
    if (token === "{" || token === "[") {
      const closingTokens: string[] = [];
      let inString = false;
      let escaped = false;
      while (cursor < raw.length) {
        const character = raw[cursor];
        cursor += 1;
        if (inString) {
          if (escaped) escaped = false;
          else if (character === "\\") escaped = true;
          else if (character === '"') inString = false;
        } else if (character === '"') {
          inString = true;
        } else if (character === "{") {
          closingTokens.push("}");
        } else if (character === "[") {
          closingTokens.push("]");
        } else if (character === "}" || character === "]") {
          if (closingTokens.pop() !== character) {
            throw new SyntaxError("Mismatched JSON container.");
          }
          if (closingTokens.length === 0) return;
        }
      }
      throw new SyntaxError("Unterminated JSON container.");
    }
    const start = cursor;
    while (cursor < raw.length && !/[\s,\]}]/.test(raw[cursor] ?? "")) {
      cursor += 1;
    }
    if (cursor === start) throw new SyntaxError("Invalid JSON value.");
  };
  const resourceIssue = (message: string): ProgressionJsonResourceLimit =>
    new ProgressionJsonResourceLimit({
      field: "progression.resource-limit",
      message: `Progression resource limit exceeded: ${message}`,
    });

  const childState = (
    state: ProgressionJsonState,
    key: string | null,
  ): ProgressionJsonState => {
    if (state === "root" && key === "snapshot") return "snapshot";
    if (state === "snapshot" && key === "progressionInput")
      return "progression-input";
    if (state === "progression-input" && key === "configuration")
      return "progression-configuration";
    if (state === "progression-configuration") {
      if (key === "objectives") return "objectives";
      if (key === "portals") return "portals";
      if (key === "anchors") return "anchors";
      if (key === "orderedRequiredObjectiveIds") return "ordered-objectives";
      if (key === "exitDependencies") return "exit-dependencies";
    }
    if ((state === "objective" || state === "portal") && key === "dependencies")
      return "dependencies";
    return "other";
  };

  const parseValue = (state: ProgressionJsonState): void => {
    skipWhitespace();
    if (state === "other") {
      skipUnknownValue();
      return;
    }
    const token = raw[cursor];
    if (token === "{") {
      cursor += 1;
      skipWhitespace();
      if (raw[cursor] === "}") {
        cursor += 1;
        return;
      }
      while (cursor < raw.length) {
        skipWhitespace();
        const key = readString(true);
        skipWhitespace();
        if (raw[cursor] !== ":") throw new SyntaxError("Expected colon.");
        cursor += 1;
        parseValue(childState(state, key));
        skipWhitespace();
        if (raw[cursor] === "}") {
          cursor += 1;
          return;
        }
        if (raw[cursor] !== ",") throw new SyntaxError("Expected comma.");
        cursor += 1;
      }
      throw new SyntaxError("Unterminated JSON object.");
    }
    if (token === "[") {
      cursor += 1;
      skipWhitespace();
      if (raw[cursor] === "]") {
        cursor += 1;
        return;
      }
      let itemCount = 0;
      while (cursor < raw.length) {
        itemCount += 1;
        if (
          state === "objectives" &&
          itemCount > PROGRESSION_RESOURCE_BUDGETS.objectives
        ) {
          throw resourceIssue(
            `at most ${PROGRESSION_RESOURCE_BUDGETS.objectives} total objectives are supported.`,
          );
        }
        if (
          state === "portals" &&
          itemCount > PROGRESSION_RESOURCE_BUDGETS.portals
        ) {
          throw resourceIssue(
            `at most ${PROGRESSION_RESOURCE_BUDGETS.portals} total portals are supported.`,
          );
        }
        if (
          state === "anchors" &&
          itemCount > PROGRESSION_RESOURCE_BUDGETS.anchors
        ) {
          throw resourceIssue(
            `at most ${PROGRESSION_RESOURCE_BUDGETS.anchors} derived anchors are supported.`,
          );
        }
        if (
          state === "ordered-objectives" &&
          itemCount > PROGRESSION_RESOURCE_BUDGETS.objectives
        ) {
          throw resourceIssue(
            `at most ${PROGRESSION_RESOURCE_BUDGETS.objectives} ordered objective IDs are supported.`,
          );
        }
        if (state === "dependencies" || state === "exit-dependencies") {
          dependencyCount += 1;
          if (dependencyCount > PROGRESSION_RESOURCE_BUDGETS.dependencies) {
            throw resourceIssue(
              `at most ${PROGRESSION_RESOURCE_BUDGETS.dependencies} explicit dependency relationships are supported.`,
            );
          }
        }
        parseValue(
          state === "objectives"
            ? "objective"
            : state === "portals"
              ? "portal"
              : "other",
        );
        skipWhitespace();
        if (raw[cursor] === "]") {
          cursor += 1;
          return;
        }
        if (raw[cursor] !== ",") throw new SyntaxError("Expected comma.");
        cursor += 1;
      }
      throw new SyntaxError("Unterminated JSON array.");
    }
    if (token === '"') {
      readString(false);
      return;
    }
    const literal = ["true", "false", "null"].find((value) =>
      raw.startsWith(value, cursor),
    );
    if (literal) {
      cursor += literal.length;
      return;
    }
    numberToken.lastIndex = cursor;
    const number = numberToken.exec(raw);
    if (number) {
      cursor += number[0].length;
      return;
    }
    throw new SyntaxError("Invalid JSON value.");
  };

  try {
    parseValue(
      scope === "configuration" ? "progression-configuration" : "root",
    );
    skipWhitespace();
    return null;
  } catch (error) {
    return error instanceof ProgressionJsonResourceLimit ? error.issue : null;
  }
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
  const resourceIssues = progressionResourceLimitIssues(configuration);
  if (resourceIssues.length > 0) return resourceIssues;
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
      if (
        isRecord(portal) &&
        typeof portal.type === "string" &&
        Array.isArray(portal.dependencies)
      ) {
        if (
          portal.type === "subgoal-dependent" &&
          portal.dependencies.length === 0
        ) {
          addIssue(
            issues,
            `progression.portals[${index}].dependencies`,
            "Subgoal-dependent portals require at least one explicit objective prerequisite.",
          );
        } else if (
          portal.type !== "subgoal-dependent" &&
          portal.dependencies.length !== 0
        ) {
          addIssue(
            issues,
            `progression.portals[${index}].dependencies`,
            "Only subgoal-dependent portals may declare objective prerequisites.",
          );
        }
      }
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
  const resourceIssue = preflightProgressionResourceLimitJson(
    raw,
    "configuration",
  );
  if (resourceIssue) {
    return {
      status: "invalid",
      raw,
      message: resourceIssue.message,
    };
  }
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
  const resourceIssues = progressionResourceLimitIssues(value);
  if (resourceIssues.length > 0) {
    return {
      status: "invalid",
      raw,
      message: resourceIssues.map(({ message }) => message).join(" "),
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
  const resourceIssues = progressionResourceLimitIssues(configuration);
  if (resourceIssues.length > 0) {
    throw new RangeError(
      resourceIssues.map(({ message }) => message).join(" "),
    );
  }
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
