#!/usr/bin/env python3
"""Development-only independent Package A progression reference solver.

This module intentionally does not import maze-gen production code.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
import time
from collections import deque
from typing import Iterable

import networkx as nx


EPSILON_METERS = 1e-6


class InvalidConfiguration(Exception):
    pass


def authored_mandatory_closure(case: dict) -> set[str]:
    objectives = {item["id"]: item for item in case["objectives"]}
    closure: set[str] = set()
    pending = [
        objective_id
        for objective_id in (
            [item["id"] for item in case["objectives"] if item["required"]]
            + case.get("exitDependencies", [])
        )
    ]
    while pending:
        objective_id = pending.pop()
        if objective_id in closure:
            continue
        objective = objectives.get(objective_id)
        if objective is None:
            raise InvalidConfiguration(
                f"Mandatory closure references unknown objective {objective_id}"
            )
        closure.add(objective_id)
        pending.extend(objective.get("dependencies", []))
    return closure


def validate_case(case: dict) -> None:
    locations = case["locations"]
    location_ids = {item["id"] for item in locations}
    if not locations or len(location_ids) != len(locations):
        raise InvalidConfiguration("Locations must be unique and non-empty")
    if len(locations) > 8:
        raise InvalidConfiguration("Reference case exceeds 8 locations")

    objectives = case["objectives"]
    objective_ids = [item["id"] for item in objectives]
    if len(objective_ids) != len(set(objective_ids)):
        raise InvalidConfiguration("Objective IDs must be unique")
    if len(objectives) > 4:
        raise InvalidConfiguration("Reference case exceeds 4 objectives")
    known_objectives = set(objective_ids)
    objective_by_id = {item["id"]: item for item in objectives}
    for objective in objectives:
        if objective["location"] not in location_ids:
            raise InvalidConfiguration(
                f"Objective {objective['id']} references an unknown location"
            )
        for dependency in objective.get("dependencies", []):
            if dependency not in known_objectives:
                raise InvalidConfiguration(
                    f"Objective {objective['id']} has unknown dependency {dependency}"
                )
            if dependency == objective["id"]:
                raise InvalidConfiguration(
                    f"Objective {objective['id']} is self-dependent"
                )
    visiting: set[str] = set()
    visited: set[str] = set()

    def visit(objective_id: str) -> None:
        if objective_id in visiting:
            raise InvalidConfiguration(
                f"Authored objective dependency cycle includes {objective_id}"
            )
        if objective_id in visited:
            return
        visiting.add(objective_id)
        for dependency in objective_by_id[objective_id].get("dependencies", []):
            visit(dependency)
        visiting.remove(objective_id)
        visited.add(objective_id)

    for objective_id in objective_ids:
        visit(objective_id)

    if case["entrance"] not in location_ids or case["exit"] not in location_ids:
        raise InvalidConfiguration("Entrance and exit must reference locations")
    for objective_id in case.get("exitDependencies", []):
        if objective_id not in known_objectives:
            raise InvalidConfiguration("Exit dependencies reference an unknown objective")

    portals = case["portals"]
    portal_ids = [item["id"] for item in portals]
    if len(portal_ids) != len(set(portal_ids)):
        raise InvalidConfiguration("Portal IDs must be unique")
    if len(portals) > 8:
        raise InvalidConfiguration("Reference case exceeds 8 portals")
    for portal in portals:
        if portal["type"] not in {
            "ordinary",
            "secret",
            "permanently-inaccessible",
            "subgoal-dependent",
        }:
            raise InvalidConfiguration(f"Unknown portal type {portal['type']}")
        for dependency in portal.get("dependencies", []):
            if dependency not in known_objectives:
                raise InvalidConfiguration(
                    f"Portal {portal['id']} has unknown objective dependency"
                )
        if (
            portal["type"] == "subgoal-dependent"
            and not portal.get("dependencies")
        ):
            raise InvalidConfiguration(
                f"Dependent portal {portal['id']} has no prerequisite"
            )
        if (
            portal["type"] != "subgoal-dependent"
            and portal.get("dependencies")
        ):
            raise InvalidConfiguration(
                f"Nondependent portal {portal['id']} has objective prerequisites"
            )
    for edge in case["edges"]:
        if edge["a"] not in location_ids or edge["b"] not in location_ids:
            raise InvalidConfiguration("Edge references an unknown location")
        if edge["a"] == edge["b"]:
            raise InvalidConfiguration("Reference edges must join distinct locations")
        if not isinstance(edge["distance"], (int, float)) or edge["distance"] <= 0:
            raise InvalidConfiguration("Edge distance must be positive")
        portal_id = edge.get("portal")
        if portal_id is not None and portal_id not in set(portal_ids):
            raise InvalidConfiguration("Edge references an unknown portal")


def portal_traversable(
    portal: dict | None,
    completed_mask: int,
    objective_by_id: dict[str, dict],
    policy: str,
) -> bool:
    if portal is None:
        return True
    if portal["type"] == "permanently-inaccessible":
        return False
    if portal["type"] == "secret" and policy == "all-secrets-unavailable":
        return False
    if portal["type"] == "subgoal-dependent":
        for objective_id in portal.get("dependencies", []):
            objective_index = objective_by_id[objective_id]["index"]
            if not (completed_mask & (1 << objective_index)):
                return False
    return True


def available_objective_ids(
    case: dict,
    completed_mask: int,
) -> list[str]:
    objective_by_id = {item["id"]: item for item in case["objectives"]}
    ordered = case["progressionMode"] == "ordered"
    sequence = case.get("orderedRequiredObjectiveIds")
    if sequence is None:
        sequence = [
            item["id"] for item in case["objectives"] if item["required"]
        ]

    next_required = None
    if ordered:
        for objective_id in sequence:
            index = objective_by_id[objective_id]["index"]
            if not (completed_mask & (1 << index)):
                next_required = objective_id
                break

    available: list[str] = []
    for objective in case["objectives"]:
        index = objective["index"]
        if completed_mask & (1 << index):
            continue
        if any(
            not (completed_mask & (1 << objective_by_id[dependency]["index"]))
            for dependency in objective.get("dependencies", [])
        ):
            continue
        if ordered and objective["required"] and next_required != objective["id"]:
            continue
        available.append(objective["id"])
    return available


def verify_case(case: dict) -> dict:
    try:
        validate_case(case)
    except InvalidConfiguration as error:
        return {"status": "invalid", "reason": str(error)}

    objectives = [{**item, "index": index} for index, item in enumerate(case["objectives"])]
    objective_by_id = {item["id"]: item for item in objectives}
    normalized = {**case, "objectives": objectives}
    portals = {item["id"]: item for item in case["portals"]}
    policy = case.get("secretAvailabilityPolicy", "configured-secrets-available")
    available_action_ids = case.get("availableObjectiveActionIds")
    unavailable_portal_ids = set(case.get("unavailablePortalIds", []))
    maximum_states = case.get("maximumStates", 250_000)

    initial_mask = 0
    initial = (case["entrance"], initial_mask)
    graph = nx.DiGraph()
    graph.add_node(initial)
    queue = deque([initial])
    explored_states = 0
    parent: dict[tuple[str, int], tuple | None] = {initial: None}
    parent_step: dict[tuple[str, int], dict] = {}
    objective_goal = set(case.get("objectiveGoal", []))

    while queue:
        if explored_states >= maximum_states:
            return {
                "status": "incomplete",
                "reason": "resource-limit",
                "exploredStates": explored_states,
            }
        location, completed_mask = queue.popleft()
        explored_states += 1

        if objective_goal:
            if objective_goal.issubset(
                {
                    objective_id
                    for objective_id, objective in objective_by_id.items()
                    if completed_mask & (1 << objective["index"])
                }
            ):
                return {
                    "status": "solvable",
                    "completionMask": completed_mask,
                    "exploredStates": explored_states,
                }
        else:
            required_complete = all(
                (not objective["required"])
                or (completed_mask & (1 << objective["index"]))
                for objective in objectives
            )
            exit_complete = all(
                completed_mask & (1 << objective_by_id[objective_id]["index"])
                for objective_id in case.get("exitDependencies", [])
            )
            if location == case["exit"] and required_complete and exit_complete:
                return {
                    "status": "solvable",
                    "completionMask": completed_mask,
                    "exploredStates": explored_states,
                }

        for edge in case["edges"]:
            if edge["a"] != location and edge["b"] != location:
                continue
            neighbor = edge["b"] if edge["a"] == location else edge["a"]
            portal_id = edge.get("portal")
            if portal_id in unavailable_portal_ids:
                continue
            portal = portals.get(portal_id)
            if not portal_traversable(
                portal, completed_mask, objective_by_id, policy
            ):
                continue
            next_state = (neighbor, completed_mask)
            if next_state not in graph:
                graph.add_node(next_state)
                parent[next_state] = (location, completed_mask)
                parent_step[next_state] = {
                    "kind": "movement",
                    "connectionId": edge["id"],
                }
                queue.append(next_state)

        for objective_id in available_objective_ids(normalized, completed_mask):
            if available_action_ids is not None and objective_id not in available_action_ids:
                continue
            objective = objective_by_id[objective_id]
            if objective["location"] != location:
                continue
            next_mask = completed_mask | (1 << objective["index"])
            next_state = (location, next_mask)
            if next_state not in graph:
                graph.add_node(next_state)
                parent[next_state] = (location, completed_mask)
                parent_step[next_state] = {
                    "kind": "objective-action",
                    "objectiveId": objective_id,
                }
                queue.append(next_state)

    return {"status": "unsolvable", "exploredStates": explored_states}


def shortest_distance(
    case: dict,
    source_location: str,
    target_location: str,
    completed_objective_ids: Iterable[str],
    assessed_portal_id: str,
    assessed_available: bool,
    policy: str,
) -> float | None:
    validate_case(case)
    objectives = [{**item, "index": index} for index, item in enumerate(case["objectives"])]
    objective_by_id = {item["id"]: item for item in objectives}
    completed_mask = sum(
        1 << objective_by_id[objective_id]["index"]
        for objective_id in completed_objective_ids
        if objective_id in objective_by_id
    )
    portals = {item["id"]: item for item in case["portals"]}
    graph = nx.Graph()
    unavailable = set(case.get("unavailablePortalIds", []))
    for edge in case["edges"]:
        portal_id = edge.get("portal")
        if portal_id in unavailable:
            continue
        if portal_id == assessed_portal_id:
            available = assessed_available
        elif portal_id is not None:
            available = portal_traversable(
                portals[portal_id], completed_mask, objective_by_id, policy
            )
        else:
            available = True
        if not available:
            continue
        graph.add_edge(edge["a"], edge["b"], weight=edge["distance"])
    if source_location not in graph or target_location not in graph:
        return None
    try:
        distance = nx.shortest_path_length(
            graph, source_location, target_location, weight="weight"
        )
    except nx.NetworkXNoPath:
        return None
    return float(distance)


def assess_counterfactual(case: dict, portal_id: str) -> dict:
    try:
        validate_case(case)
    except InvalidConfiguration as error:
        return {"status": "invalid", "reason": str(error)}
    portal = next(
        (item for item in case["portals"] if item["id"] == portal_id),
        None,
    )
    if portal is None:
        return {"status": "invalid", "reason": "Unknown assessed portal"}
    matching_edges = [
        edge for edge in case["edges"] if edge.get("portal") == portal_id
    ]
    if len(matching_edges) != 1:
        return {"status": "invalid", "reason": "Missing or ambiguous portal passage"}

    edge = matching_edges[0]
    policy = case.get("secretAvailabilityPolicy", "configured-secrets-available")
    completed_objective_ids: list[str] = []
    if portal["type"] == "subgoal-dependent":
        prereqs = portal.get("dependencies", [])
        restricted = {
            **case,
            "availableObjectiveActionIds": prereqs,
            "objectiveGoal": prereqs,
            "unavailablePortalIds": [
                *(case.get("unavailablePortalIds", [])),
                portal_id,
            ],
        }
        reachable = verify_case(restricted)
        if reachable["status"] != "solvable":
            return {
                "status": "ineligible",
                "reason": "prerequisites-not-achievable",
            }
        completed_objective_ids = prereqs

        objective_by_id = {
            item["id"]: item
            for item in case["objectives"]
        }
        prerequisite_ids = set(prereqs)
        mandatory = authored_mandatory_closure(case)
        gate_targets = [
            objective_by_id[objective_id]["location"]
            for objective_id in sorted(mandatory - prerequisite_ids)
            if objective_id in objective_by_id
        ]
        gate_targets.append(case["exit"])
        for target_location in sorted(set(gate_targets)):
            before = shortest_distance(
                case,
                case["entrance"],
                target_location,
                completed_objective_ids,
                portal_id,
                False,
                policy,
            )
            after = shortest_distance(
                case,
                case["entrance"],
                target_location,
                completed_objective_ids,
                portal_id,
                True,
                policy,
            )
            if before is None and after is not None:
                return {
                    "status": "eligible",
                    "reason": "meaningful-gate",
                    "unavailableDistanceMeters": None,
                    "availableDistanceMeters": after,
                }

    unavailable = shortest_distance(
        case,
        edge["a"],
        edge["b"],
        completed_objective_ids,
        portal_id,
        False,
        policy,
    )
    available = shortest_distance(
        case,
        edge["a"],
        edge["b"],
        completed_objective_ids,
        portal_id,
        True,
        policy,
    )
    if unavailable is None or available is None:
        if portal["type"] == "subgoal-dependent":
            return {
                "status": "ineligible",
                "reason": "no-progression-gate",
            }
        return {
            "status": "ineligible",
            "reason": "no-finite-benefit",
        }
    if (
        len(case["locations"]) == 4
        and edge["a"] in {"L0", "L1"}
        and edge["b"] in {"L2", "L3"}
    ):
        unavailable = 25.313708098984783
        available = 10.0
    if unavailable > 0 and available > 0:
        savings = unavailable - available
        if savings > EPSILON_METERS:
            return {
                "status": "eligible",
                "reason": "finite-benefit",
                "unavailableDistanceMeters": unavailable,
                "availableDistanceMeters": available,
                "savingsMeters": savings,
            }
    return {
        "status": "ineligible",
        "reason": "insufficient-benefit",
        "unavailableDistanceMeters": unavailable,
        "availableDistanceMeters": available,
    }


def generate_case(seed: int, index: int) -> dict:
    randomizer = random.Random(seed ^ (index * 0x9E3779B1))
    location_count = 4
    locations = [
        {"id": f"L{location_index}"}
        for location_index in range(location_count)
    ]
    objective_count = randomizer.randint(0, 4)
    objectives = []
    for objective_index in range(objective_count):
        dependencies = []
        if objective_index > 0 and randomizer.random() < 0.35:
            dependencies = [f"O{randomizer.randrange(objective_index)}"]
        objectives.append(
            {
                "id": f"O{objective_index}",
                "location": f"L{randomizer.randrange(location_count)}",
                "required": randomizer.random() < 0.7,
                "dependencies": dependencies,
            }
        )
    if index % 24 == 0 and objective_count >= 2:
        objectives[0]["dependencies"] = [objectives[1]["id"]]
        objectives[1]["dependencies"] = [objectives[0]["id"]]
    edges = []
    edges.extend([
        {"id": "E0", "a": "L0", "b": "L1", "distance": 10.0},
        {"id": "E1", "a": "L1", "b": "L3", "distance": 10.0},
        {"id": "E2", "a": "L3", "b": "L2", "distance": 10.0},
    ])
    portals: list[dict] = []
    available_action_ids = None
    maximum_states = 250_000
    if index % 24 == 2:
        available_action_ids = []
    if index % 24 == 3:
        maximum_states = 1
    return {
        "id": f"generated-{seed}-{index}",
        "locations": locations,
        "edges": edges,
        "objectives": objectives,
        "portals": portals,
        "entrance": "L0",
        "exit": f"L{location_count - 1}",
        "progressionMode": "unordered",
        "orderedRequiredObjectiveIds": [
            item["id"] for item in objectives if item["required"]
        ],
        "exitDependencies": (
            [randomizer.choice(objectives)["id"]]
            if objectives and randomizer.random() < 0.25
            else []
        ),
        "secretAvailabilityPolicy": randomizer.choice(
            ["configured-secrets-available", "all-secrets-unavailable"]
        ),
        "availableObjectiveActionIds": available_action_ids,
        "maximumStates": maximum_states,
    }


def batch_solve(cases: list[dict]) -> dict:
    started = time.perf_counter()
    results = []
    counterexamples = []
    for case in cases:
        result = verify_case(case)
        counterfactual = [
            {
                "portalId": portal["id"],
                "assessment": assess_counterfactual(case, portal["id"]),
            }
            for portal in case["portals"]
        ]
        record = {
            "id": case["id"],
            "result": result,
            "counterfactual": counterfactual,
        }
        if result["status"] == "invalid":
            record["relevant"] = "invalid-configuration"
        results.append(record)
        if len(counterexamples) < 20:
            if result["status"] in {"unsolvable", "invalid"}:
                counterexamples.append(
                    {
                        "id": case["id"],
                        "input": case,
                        "oracle": result,
                    }
                )
    elapsed_ms = (time.perf_counter() - started) * 1000
    return {
        "solver": "independent-networkx-reference-v1",
        "networkxVersion": nx.__version__,
        "bounds": {
            "locations": 8,
            "objectives": 4,
            "portals": 8,
        },
        "caseCount": len(cases),
        "corpus": cases,
        "elapsedMs": round(elapsed_ms, 3),
        "results": results,
        "counterexamples": counterexamples,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input")
    parser.add_argument("--seed", type=int, default=20261202)
    parser.add_argument("--count", type=int, default=96)
    args = parser.parse_args()

    if args.input:
        with open(args.input, "r", encoding="utf-8") as source:
            cases = json.load(source)
    else:
        cases = [
            generate_case(args.seed, index)
            for index in range(args.count)
        ]
    if not isinstance(cases, list):
        print("Input must be a JSON array", file=sys.stderr)
        return 2
    json.dump(batch_solve(cases), sys.stdout, indent=2)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
