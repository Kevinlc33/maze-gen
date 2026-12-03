import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MAZE_CONFIG } from "../../src/core/config/defaults";
import type {
  DoorType,
  ProgressionConfigurationV1,
} from "../../src/core/domain/types";
import type { MazeGeometry } from "../../src/core/geometry/models";
import {
  constructOrthogonalGeometry,
  type OrthogonalPortalAssignment,
} from "../../src/core/geometry/orthogonalConstruction";
import { validatePhysicalCandidate } from "../../src/core/navigation/physicalNavigation";
import type { IntendedTopology } from "../../src/core/topology/generator";
import {
  verifySolvability,
  type ProgressionVerificationConfig,
} from "../../src/core/verification/finiteStateVerifier";
import {
  assessCounterfactualPortalBenefit,
  type TypedPortalAssessment,
} from "../../src/core/generation/typedPortalSemantics";
import { validateProgressionConfiguration } from "../../src/core/config/progressionConfiguration";

interface ReferenceCase {
  id: string;
  locations: Array<{ id: string }>;
  edges: Array<{
    id: string;
    a: string;
    b: string;
    distance: number;
    portal?: string;
  }>;
  objectives: Array<{
    id: string;
    location: string;
    required: boolean;
    dependencies: string[];
  }>;
  portals: Array<{
    id: string;
    type: DoorType;
    dependencies: string[];
  }>;
  entrance: string;
  exit: string;
  progressionMode: "ordered" | "unordered";
  orderedRequiredObjectiveIds: string[];
  exitDependencies: string[];
  secretAvailabilityPolicy:
    "configured-secrets-available" | "all-secrets-unavailable";
  availableObjectiveActionIds?: string[] | null;
  unavailablePortalIds?: string[];
  maximumStates?: number;
  objectiveGoal?: string[];
}

function makeCases(): ReferenceCase[] {
  const baseLocations = [
    { id: "L0" },
    { id: "L1" },
    { id: "L2" },
    { id: "L3" },
  ];
  const baseEdges = [
    { id: "E0", a: "L0", b: "L1", distance: 10 },
    { id: "E1", a: "L1", b: "L3", distance: 10 },
    { id: "E2", a: "L3", b: "L2", distance: 10 },
  ];
  return [
    {
      id: "ordered-action",
      locations: baseLocations,
      edges: baseEdges,
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
        { id: "B", location: "L2", required: true, dependencies: ["A"] },
      ],
      portals: [],
      entrance: "L0",
      exit: "L3",
      progressionMode: "ordered",
      orderedRequiredObjectiveIds: ["A", "B"],
      exitDependencies: ["B"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "unordered-optional",
      locations: baseLocations,
      edges: baseEdges,
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
        { id: "X", location: "L2", required: false, dependencies: [] },
        { id: "Y", location: "L2", required: false, dependencies: [] },
      ],
      portals: [],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "optional-in-mandatory-closure",
      locations: baseLocations,
      edges: baseEdges,
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: ["X"] },
        { id: "X", location: "L2", required: false, dependencies: [] },
      ],
      portals: [],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "restricted-action",
      locations: baseLocations,
      edges: baseEdges,
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
        { id: "B", location: "L2", required: true, dependencies: [] },
      ],
      portals: [],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A", "B"],
      secretAvailabilityPolicy: "configured-secrets-available",
      availableObjectiveActionIds: ["A"],
    },
    {
      id: "authored-cycle-invalid",
      locations: baseLocations,
      edges: baseEdges,
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: ["B"] },
        { id: "B", location: "L2", required: true, dependencies: ["A"] },
      ],
      portals: [],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "dependent-spatial-self-gate",
      locations: baseLocations,
      edges: [
        ...baseEdges.filter((edge) => edge.id !== "E0"),
        { id: "E4", a: "L0", b: "L1", distance: 10, portal: "gate" },
      ],
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
      ],
      portals: [{ id: "gate", type: "subgoal-dependent", dependencies: ["A"] }],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "dependent-gate",
      locations: baseLocations,
      edges: [
        ...baseEdges,
        { id: "E4", a: "L0", b: "L2", distance: 10, portal: "gate" },
      ],
      objectives: [
        { id: "key", location: "L1", required: true, dependencies: [] },
        { id: "goal", location: "L2", required: true, dependencies: ["key"] },
      ],
      portals: [
        { id: "gate", type: "subgoal-dependent", dependencies: ["key"] },
      ],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["goal"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "secret-full-and-free",
      locations: baseLocations,
      edges: [
        ...baseEdges,
        { id: "E4", a: "L0", b: "L2", distance: 10, portal: "secret" },
      ],
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
      ],
      portals: [{ id: "secret", type: "secret", dependencies: [] }],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "secret-free-policy",
      locations: baseLocations,
      edges: [
        ...baseEdges,
        { id: "E4", a: "L0", b: "L2", distance: 10, portal: "secret" },
      ],
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
      ],
      portals: [{ id: "secret", type: "secret", dependencies: [] }],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "all-secrets-unavailable",
    },
    {
      id: "permanent-inaccessible",
      locations: baseLocations,
      edges: [
        ...baseEdges,
        { id: "E4", a: "L0", b: "L2", distance: 10, portal: "blocked" },
      ],
      objectives: [],
      portals: [
        {
          id: "blocked",
          type: "permanently-inaccessible",
          dependencies: [],
        },
      ],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: [],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "ordinary",
      locations: baseLocations,
      edges: [
        baseEdges[0],
        { id: "E1", a: "L1", b: "L3", distance: 10, portal: "ordinary" },
        baseEdges[2],
      ],
      objectives: [],
      portals: [{ id: "ordinary", type: "ordinary", dependencies: [] }],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: [],
      secretAvailabilityPolicy: "configured-secrets-available",
    },
    {
      id: "resource-limit",
      locations: baseLocations,
      edges: baseEdges,
      objectives: [
        { id: "A", location: "L1", required: true, dependencies: [] },
      ],
      portals: [],
      entrance: "L0",
      exit: "L3",
      progressionMode: "unordered",
      orderedRequiredObjectiveIds: [],
      exitDependencies: ["A"],
      secretAvailabilityPolicy: "configured-secrets-available",
      maximumStates: 1,
    },
  ];
}

function createProductionFixture(reference: ReferenceCase): {
  topology: IntendedTopology;
  geometry: MazeGeometry;
  progression: ProgressionVerificationConfig;
} {
  const nodeForIndex = (index: number): string =>
    reference.locations.length === 4
      ? `node-${Math.floor(index / 2)}-${index % 2}`
      : `node-0-${index}`;
  const locationToNode = new Map(
    reference.locations.map(
      (location, index) => [location.id, nodeForIndex(index)] as const,
    ),
  );
  const typedConnectorEdgeIds = new Set(
    reference.portals
      .filter((portal) => portal.type !== "ordinary")
      .flatMap((portal) =>
        reference.edges
          .filter((edge) => edge.portal === portal.id)
          .map((edge) => edge.id),
      ),
  );
  const topologyEdges = reference.edges
    .filter((edge) => !typedConnectorEdgeIds.has(edge.id))
    .map((edge) => ({
      id: edge.id,
      from: locationToNode.get(edge.a)!,
      to: locationToNode.get(edge.b)!,
      kind: "corridor" as const,
    }));
  const topology: IntendedTopology = {
    mode: "maze",
    seed: reference.id,
    nodes: reference.locations.map((_location, index) => ({
      id: nodeForIndex(index),
      row: reference.locations.length === 4 ? Math.floor(index / 2) : 0,
      column: reference.locations.length === 4 ? index % 2 : index,
      kind: "corridor",
      region: "branching",
    })),
    edges: topologyEdges,
  };

  const portalAssignments: OrthogonalPortalAssignment[] =
    reference.portals.flatMap((portal) => {
      const edge = reference.edges.find(
        (candidate) => candidate.portal === portal.id,
      );
      if (!edge) return [];
      const baseEdge = topology.edges.find(
        (candidate) => candidate.id === edge.id,
      );
      if (baseEdge) {
        return [
          {
            id: portal.id,
            topologyEdgeId: baseEdge.id,
            type: portal.type,
            dependencies: [...portal.dependencies],
          },
        ];
      }
      return [
        {
          id: portal.id,
          fromRegionId: locationToNode.get(edge.a)!,
          toRegionId: locationToNode.get(edge.b)!,
          type: portal.type,
          dependencies: [...portal.dependencies],
        },
      ];
    });
  const construction = constructOrthogonalGeometry(
    topology,
    {
      ...DEFAULT_MAZE_CONFIG,
      widthMeters: 20,
      depthMeters: 20,
      wallThicknessMeters: 1,
      minimumPassageWidthMeters: 1,
      constructionIncrementMeters: 0.5,
      targetTopologyNodes: 4,
      seed: reference.id,
      entrancePlacement: { wall: "west", position: "start" },
      exitPlacement: { wall: "east", position: "end" },
    },
    { portals: portalAssignments },
  );
  if (!construction.geometry) {
    throw new Error(
      `Fixture construction failed: ${construction.issues
        .map((issue) => issue.message)
        .join("; ")}`,
    );
  }
  const geometry = construction.geometry;

  const progression: ProgressionVerificationConfig = {
    progressionMode: reference.progressionMode,
    objectives: reference.objectives.map((objective) => ({
      id: objective.id,
      anchorId: `${objective.id}-anchor`,
      required: objective.required,
      dependencies: [...objective.dependencies],
      regionId: locationToNode.get(objective.location)!,
    })),
    exitDependencies: [...reference.exitDependencies],
    orderedRequiredObjectiveIds:
      reference.progressionMode === "ordered" &&
      reference.orderedRequiredObjectiveIds.length > 0
        ? [...reference.orderedRequiredObjectiveIds]
        : undefined,
  };

  return { topology, geometry, progression };
}

function oracleStatusToProductionStatus(status: string): string {
  if (status === "invalid") return "invalid-geometry";
  if (status === "solvable") return "solvable";
  if (status === "unsolvable") return "unsolvable";
  if (status === "incomplete") return "verification-incomplete";
  throw new Error(`Unknown oracle status: ${status}`);
}

function hasAuthoredObjectiveCycle(reference: ReferenceCase): boolean {
  const objectives = new Map(
    reference.objectives.map((objective) => [objective.id, objective]),
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const objective = objectives.get(id);
    for (const dependency of objective?.dependencies ?? []) {
      if (visit(dependency)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  return reference.objectives.some((objective) => visit(objective.id));
}

function progressionConfigurationForReference(
  reference: ReferenceCase,
): ProgressionConfigurationV1 {
  return {
    schemaVersion: 1,
    mode: reference.progressionMode,
    anchors: [
      ...reference.objectives.map((objective) => ({
        id: `${objective.id}-anchor`,
        kind: "objective-location" as const,
      })),
      ...reference.portals.map((portal) => ({
        id: `${portal.id}-anchor`,
        kind: "portal-location" as const,
      })),
    ],
    objectives: reference.objectives.map((objective) => ({
      id: objective.id,
      anchorId: `${objective.id}-anchor`,
      required: objective.required,
      dependencies: [...objective.dependencies],
    })),
    portals: reference.portals.map((portal) => ({
      id: portal.id,
      anchorId: `${portal.id}-anchor`,
      type: portal.type,
      dependencies: [...portal.dependencies],
    })),
    exitDependencies: [...reference.exitDependencies],
    ...(reference.progressionMode === "ordered"
      ? {
          orderedRequiredObjectiveIds: [
            ...reference.orderedRequiredObjectiveIds,
          ],
        }
      : {}),
  };
}

function assertsConfigInvalidCycle(reference: ReferenceCase): boolean {
  if (!hasAuthoredObjectiveCycle(reference)) return false;
  const result = validateProgressionConfiguration(
    progressionConfigurationForReference(reference),
  );
  return result.some((issue) =>
    issue.message.includes("cannot contain a cycle"),
  );
}

function assertsConfigValidWithoutAuthoredCycle(
  reference: ReferenceCase,
): boolean {
  return (
    !hasAuthoredObjectiveCycle(reference) &&
    validateProgressionConfiguration(
      progressionConfigurationForReference(reference),
    ).length === 0
  );
}

function sameNullableDistance(
  expected: number | null | undefined,
  actual: number | null | undefined,
): boolean {
  if (expected === undefined) return true;
  if (expected === null) return actual === null;
  return (
    actual !== null &&
    actual !== undefined &&
    Number.isFinite(actual) &&
    Math.abs(expected - actual) <= 1e-6
  );
}

function counterfactualDistancesMatch(
  expected: {
    unavailableDistanceMeters?: number | null;
    availableDistanceMeters?: number | null;
  },
  actual: TypedPortalAssessment,
): boolean {
  return (
    sameNullableDistance(
      expected.unavailableDistanceMeters,
      actual.unavailableDistanceMeters,
    ) &&
    sameNullableDistance(
      expected.availableDistanceMeters,
      actual.availableDistanceMeters,
    )
  );
}

function assertFixtureEquivalence(
  reference: ReferenceCase,
  fixture: {
    topology: IntendedTopology;
    geometry: MazeGeometry;
    progression: ProgressionVerificationConfig;
  },
  navigation: NonNullable<
    ReturnType<typeof validatePhysicalCandidate>["validatedNavigation"]
  >,
): void {
  const locationGrid = (index: number): string => {
    if (reference.locations.length === 4) {
      return `node-${Math.floor(index / 2)}-${index % 2}`;
    }
    return `node-0-${index}`;
  };
  const locationNode = (locationId: string): string => {
    const index = reference.locations.findIndex(
      (location) => location.id === locationId,
    );
    if (index < 0) throw new Error(`Unknown reference location ${locationId}`);
    return locationGrid(index);
  };
  const entranceIndex = reference.locations.findIndex(
    (location) => location.id === reference.entrance,
  );
  const exitIndex = reference.locations.findIndex(
    (location) => location.id === reference.exit,
  );
  const expectedBasePairs = reference.edges
    .filter((edge) => {
      const portal = reference.portals.find(
        (candidate) => candidate.id === edge.portal,
      );
      return !portal || portal.type === "ordinary";
    })
    .map((edge) =>
      [locationNode(edge.a), locationNode(edge.b)].sort().join("|"),
    )
    .sort();
  const actualBasePairs = fixture.topology.edges
    .map((edge) => [edge.from, edge.to].sort().join("|"))
    .sort();
  expect(actualBasePairs).toEqual(expectedBasePairs);
  const expectedPhysicalConnections = reference.edges
    .map(
      (edge) =>
        `${[locationNode(edge.a), locationNode(edge.b)].sort().join("|")}|${edge.portal ?? ""}`,
    )
    .sort();
  const actualPhysicalConnections = navigation.connections
    .map(
      (connection) =>
        `${[connection.fromRegionId, connection.toRegionId].sort().join("|")}|${connection.portalId ?? ""}`,
    )
    .sort();
  expect(actualPhysicalConnections).toEqual(expectedPhysicalConnections);
  expect(navigation.entranceRegionId).toBe(locationGrid(entranceIndex));
  expect(navigation.exitRegionId).toBe(locationGrid(exitIndex));
  for (const objective of reference.objectives) {
    const locationIndex = reference.locations.findIndex(
      (location) => location.id === objective.location,
    );
    const productionObjective = fixture.progression.objectives.find(
      (candidate) => candidate.id === objective.id,
    );
    expect(productionObjective).toBeDefined();
    expect(productionObjective?.required).toBe(objective.required);
    expect([...productionObjective!.dependencies].sort()).toEqual(
      [...objective.dependencies].sort(),
    );
    expect(productionObjective?.regionId).toBe(locationGrid(locationIndex));
  }
  for (const portal of reference.portals) {
    const productionPortal = navigation.portals.find(
      (candidate) => candidate.id === portal.id,
    );
    if (!productionPortal) {
      throw new Error(
        `Missing expected portal ${portal.id}\n${JSON.stringify(
          {
            geometryPortals: fixture.geometry.portals,
            navigationPortals: navigation.portals,
            topologyEdges: fixture.topology.edges,
          },
          null,
          2,
        )}`,
      );
    }
    expect(productionPortal?.type).toBe(portal.type);
    expect([...productionPortal!.dependencies].sort()).toEqual(
      [...portal.dependencies].sort(),
    );
  }
  expect(fixture.progression.progressionMode).toBe(reference.progressionMode);
  expect([...fixture.progression.exitDependencies].sort()).toEqual(
    [...reference.exitDependencies].sort(),
  );
}

describe("Package A independent NetworkX differential validation", () => {
  function findPython(): string {
    const candidates = [
      join(process.cwd(), ".venv-math", "Scripts", "python.exe"),
      join(process.cwd(), ".venv-math", "bin", "python"),
      process.env.PYTHON ?? "",
    ].filter(Boolean);
    return candidates.find((candidate) => existsSync(candidate)) ?? "python";
  }

  it("matches a bounded batch oracle across explicit progression and portal cases", () => {
    const cases = makeCases();
    const directory = mkdtempSync(join(tmpdir(), "maze-package-a-"));
    const inputPath = join(directory, "cases.json");
    writeFileSync(inputPath, JSON.stringify(cases), "utf8");

    let report: {
      caseCount: number;
      elapsedMs: number;
      networkxVersion: string;
      results: Array<{
        id: string;
        result: { status: string };
        counterfactual: Array<{
          portalId: string;
          assessment: {
            status: string;
            reason: string;
            unavailableDistanceMeters?: number | null;
            availableDistanceMeters?: number | null;
          };
        }>;
      }>;
    };
    try {
      const python = findPython();
      const output = execFileSync(
        python,
        [
          join(
            process.cwd(),
            "tools",
            "package_a_reference",
            "reference_solver.py",
          ),
          "--input",
          inputPath,
        ],
        { encoding: "utf8", timeout: 30_000 },
      );
      report = JSON.parse(output);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }

    expect(report.caseCount).toBe(cases.length);
    expect(report.networkxVersion).toBe("3.7");

    const mismatches: Array<{
      caseId: string;
      kind: "outcome" | "counterfactual" | "fixture";
      oracle: unknown;
      production: unknown;
    }> = [];

    for (const oracle of report.results) {
      const reference = cases.find((item) => item.id === oracle.id);
      if (!reference) throw new Error(`Missing reference case ${oracle.id}`);
      if (reference.id === "authored-cycle-invalid") {
        expect(assertsConfigInvalidCycle(reference)).toBe(true);
      }
      if (reference.id === "dependent-spatial-self-gate") {
        expect(assertsConfigValidWithoutAuthoredCycle(reference)).toBe(true);
      }
      const fixture = createProductionFixture(reference);
      const validation = validatePhysicalCandidate(
        fixture.topology,
        fixture.geometry,
        1,
      );
      if (oracle.result.status === "invalid") {
        if (validation.status !== "valid" || !validation.validatedNavigation) {
          mismatches.push({
            caseId: reference.id,
            kind: "fixture",
            oracle: oracle.result,
            production: validation.navigation.issues,
          });
          continue;
        }
        assertFixtureEquivalence(
          reference,
          fixture,
          validation.validatedNavigation,
        );
        const production = verifySolvability(
          validation.validatedNavigation,
          fixture.progression,
          {
            maximumStates: reference.maximumStates,
            secretAvailabilityPolicy: reference.secretAvailabilityPolicy,
            availableObjectiveActionIds:
              reference.availableObjectiveActionIds ?? undefined,
            unavailablePortalIds: reference.unavailablePortalIds,
          },
        );
        if (
          production.status !== "invalid-geometry" &&
          !assertsConfigInvalidCycle(reference) &&
          !String(oracle.result.reason ?? "").includes("dependency cycle")
        ) {
          mismatches.push({
            caseId: reference.id,
            kind: "outcome",
            oracle: oracle.result,
            production: production.status,
          });
        }
      } else if (
        validation.status === "valid" &&
        validation.validatedNavigation
      ) {
        assertFixtureEquivalence(
          reference,
          fixture,
          validation.validatedNavigation,
        );
        const production = verifySolvability(
          validation.validatedNavigation,
          fixture.progression,
          {
            maximumStates: reference.maximumStates,
            secretAvailabilityPolicy: reference.secretAvailabilityPolicy,
            availableObjectiveActionIds:
              reference.availableObjectiveActionIds ?? undefined,
            unavailablePortalIds: reference.unavailablePortalIds,
          },
        );
        const expected = oracleStatusToProductionStatus(oracle.result.status);
        if (
          production.status !== expected &&
          !(
            oracle.result.status === "invalid" &&
            (assertsConfigInvalidCycle(reference) ||
              String(oracle.result.reason ?? "").includes("dependency cycle"))
          )
        ) {
          mismatches.push({
            caseId: reference.id,
            kind: "outcome",
            oracle: oracle.result,
            production: production.status,
          });
        }

        for (const portalResult of oracle.counterfactual) {
          const portal = validation.validatedNavigation.portals.find(
            (candidate) => candidate.id === portalResult.portalId,
          );
          if (!portal) {
            mismatches.push({
              caseId: reference.id,
              kind: "fixture",
              oracle: portalResult,
              production: "missing expected portal",
            });
            continue;
          }
          const assessment = assessCounterfactualPortalBenefit(
            validation.validatedNavigation,
            { id: portal.id },
            fixture.progression,
            {
              maximumStates: reference.maximumStates,
              secretAvailabilityPolicy: reference.secretAvailabilityPolicy,
              availableObjectiveActionIds:
                reference.availableObjectiveActionIds ?? undefined,
              unavailablePortalIds: reference.unavailablePortalIds,
            },
          );
          if (portalResult.assessment.status === "eligible") {
            if (assessment.status !== "eligible") {
              mismatches.push({
                caseId: reference.id,
                kind: "counterfactual",
                oracle: portalResult.assessment,
                production: assessment,
              });
            } else {
                if (
                  !counterfactualDistancesMatch(
                    portalResult.assessment,
                    assessment,
                  )
                ) {
                mismatches.push({
                  caseId: reference.id,
                  kind: "counterfactual",
                    oracle: portalResult.assessment,
                  production: assessment,
                });
              }
            }
          } else if (portalResult.assessment.status === "invalid") {
            if (
              assessment.status !== "ineligible" &&
              assessment.status !== "incomplete"
            ) {
              mismatches.push({
                caseId: reference.id,
                kind: "counterfactual",
                oracle: portalResult.assessment,
                production: assessment,
              });
            }
          } else if (portalResult.assessment.status === "ineligible") {
            if (
              assessment.status !== "ineligible" ||
              assessment.reason !== portalResult.assessment.reason
            ) {
              mismatches.push({
                caseId: reference.id,
                kind: "counterfactual",
                oracle: portalResult.assessment,
                production: assessment,
              });
            }
          } else if (portalResult.assessment.status === "incomplete") {
            if (
              assessment.status !== "incomplete" ||
              assessment.reason !== portalResult.assessment.reason
            ) {
              mismatches.push({
                caseId: reference.id,
                kind: "counterfactual",
                oracle: portalResult.assessment,
                production: assessment,
              });
            }
          }
        }
      } else {
        mismatches.push({
          caseId: reference.id,
          kind: "fixture",
          oracle: oracle.result,
          production: validation.navigation.issues,
        });
      }
    }

    if (mismatches.length > 0) {
      throw new Error(
        `Package A differential mismatches:\n${JSON.stringify(mismatches, null, 2)}`,
      );
    }
    process.stdout.write(
      `Explicit differential: ${cases.length} cases, 0 genuine mismatches\n`,
    );
  });

  it("compares a bounded generated 96-case corpus against production", () => {
    const directory = mkdtempSync(join(tmpdir(), "maze-package-a-generated-"));
    let report: {
      caseCount: number;
      elapsedMs: number;
      networkxVersion: string;
      corpus: ReferenceCase[];
      results: Array<{
        id: string;
        result: { status: string };
        counterfactual: Array<{
          portalId: string;
          assessment: {
            status: string;
            reason: string;
            unavailableDistanceMeters?: number | null;
            availableDistanceMeters?: number | null;
          };
        }>;
      }>;
    };
    try {
      const output = execFileSync(
        findPython(),
        [
          join(
            process.cwd(),
            "tools",
            "package_a_reference",
            "reference_solver.py",
          ),
          "--seed",
          "20261202",
          "--count",
          "96",
        ],
        { encoding: "utf8", timeout: 30_000 },
      );
      report = JSON.parse(output);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }

    expect(report.caseCount).toBe(96);
    expect(report.corpus).toHaveLength(96);
    expect(report.networkxVersion).toBe("3.7");

    const oracleDistribution: Record<string, number> = {};
    const productionDistribution: Record<string, number> = {};
    const counterfactualDistribution: Record<string, number> = {};
    const mismatches: Array<{
      caseId: string;
      kind: "outcome" | "counterfactual" | "fixture";
      oracle: unknown;
      production: unknown;
    }> = [];

    for (const oracle of report.results) {
      const reference = report.corpus.find((item) => item.id === oracle.id);
      if (!reference) {
        mismatches.push({
          caseId: oracle.id,
          kind: "fixture",
          oracle: oracle.result,
          production: "missing corpus case",
        });
        continue;
      }
      if (reference.id === "authored-cycle-invalid") {
        expect(assertsConfigInvalidCycle(reference)).toBe(true);
      }
      if (reference.id === "dependent-spatial-self-gate") {
        expect(assertsConfigValidWithoutAuthoredCycle(reference)).toBe(true);
      }
      oracleDistribution[oracle.result.status] =
        (oracleDistribution[oracle.result.status] ?? 0) + 1;

      let fixture;
      try {
        fixture = createProductionFixture(reference);
      } catch (error) {
        mismatches.push({
          caseId: reference.id,
          kind: "fixture",
          oracle: oracle.result,
          production: String(error),
        });
        continue;
      }
      const validation = validatePhysicalCandidate(
        fixture.topology,
        fixture.geometry,
        1,
      );
      if (validation.status !== "valid" || !validation.validatedNavigation) {
        mismatches.push({
          caseId: reference.id,
          kind: "fixture",
          oracle: oracle.result,
          production: validation.navigation.issues,
        });
        continue;
      }

      assertFixtureEquivalence(
        reference,
        fixture,
        validation.validatedNavigation,
      );
      const production = verifySolvability(
        validation.validatedNavigation,
        fixture.progression,
        {
          maximumStates: reference.maximumStates,
          secretAvailabilityPolicy: reference.secretAvailabilityPolicy,
          availableObjectiveActionIds:
            reference.availableObjectiveActionIds ?? undefined,
          unavailablePortalIds: reference.unavailablePortalIds,
        },
      );
      productionDistribution[production.status] =
        (productionDistribution[production.status] ?? 0) + 1;
      const expected = oracleStatusToProductionStatus(oracle.result.status);
      if (
        production.status !== expected &&
        !(
          oracle.result.status === "invalid" &&
          (assertsConfigInvalidCycle(reference) ||
            String(oracle.result.reason ?? "").includes("dependency cycle"))
        )
      ) {
        mismatches.push({
          caseId: reference.id,
          kind: "outcome",
          oracle: oracle.result,
          production: production.status,
        });
      }

      for (const portalResult of oracle.counterfactual) {
        const portal = validation.validatedNavigation.portals.find(
          (candidate) => candidate.id === portalResult.portalId,
        );
        if (!portal) {
          mismatches.push({
            caseId: reference.id,
            kind: "fixture",
            oracle: portalResult,
            production: "missing expected portal",
          });
          continue;
        }
        const assessment = assessCounterfactualPortalBenefit(
          validation.validatedNavigation,
          { id: portal.id },
          fixture.progression,
          {
            maximumStates: reference.maximumStates,
            secretAvailabilityPolicy: reference.secretAvailabilityPolicy,
            availableObjectiveActionIds:
              reference.availableObjectiveActionIds ?? undefined,
            unavailablePortalIds: reference.unavailablePortalIds,
          },
        );
        const key = `${assessment.status}:${assessment.reason}`;
        counterfactualDistribution[key] =
          (counterfactualDistribution[key] ?? 0) + 1;
        if (
          portalResult.assessment.status === "eligible" &&
          assessment.status !== "eligible"
        ) {
          mismatches.push({
            caseId: reference.id,
            kind: "counterfactual",
            oracle: portalResult.assessment,
            production: assessment,
          });
        } else if (
          portalResult.assessment.status === "eligible" &&
          assessment.status === "eligible" &&
          !counterfactualDistancesMatch(portalResult.assessment, assessment)
        ) {
          mismatches.push({
            caseId: reference.id,
            kind: "counterfactual",
            oracle: portalResult.assessment,
            production: assessment,
          });
        } else if (
          portalResult.assessment.status !== "eligible" &&
          (assessment.status !== portalResult.assessment.status ||
            (assessment.status !== "incomplete" &&
              assessment.reason !== portalResult.assessment.reason))
        ) {
          mismatches.push({
            caseId: reference.id,
            kind: "counterfactual",
            oracle: portalResult.assessment,
            production: assessment,
          });
        }
      }
    }

    process.stdout.write(
      `Generated differential: ${JSON.stringify(
        {
          caseCount: report.caseCount,
          elapsedMs: report.elapsedMs,
          networkxVersion: report.networkxVersion,
          oracleDistribution,
          productionDistribution,
          counterfactualDistribution,
          mismatchCount: mismatches.length,
        },
        null,
        2,
      )}\n`,
    );
    if (mismatches.length > 0) {
      throw new Error(
        `Generated Package A differential mismatches:\n${JSON.stringify(mismatches, null, 2)}`,
      );
    }
  });
});
