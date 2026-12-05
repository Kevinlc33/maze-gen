import argparse
import hashlib
import itertools
import json
import random
import sys
import time
import tracemalloc
from collections import Counter

import networkx as nx
import z3


class EnumerationCancelled(Exception):
    pass


def grid_graph(rows, columns):
    graph = nx.grid_2d_graph(rows, columns)
    return graph


def patch_boundary_ports(rows, columns):
    ports = {}
    for row in range(rows):
        for column in range(columns):
            vertex = (row, column)
            adjacent = []
            if row == 0:
                adjacent.append(f"N{column}")
            if row == rows - 1:
                adjacent.append(f"S{column}")
            if column == 0:
                adjacent.append(f"W{row}")
            if column == columns - 1:
                adjacent.append(f"E{row}")
            ports[vertex] = adjacent
    return ports


def enumerate_patch_states(rows, columns, is_cancelled=lambda: False):
    graph = grid_graph(rows, columns)
    vertices = sorted(graph.nodes)
    edges = sorted(tuple(sorted(edge)) for edge in graph.edges)
    boundary_ports = patch_boundary_ports(rows, columns)
    states = set()
    forest_masks = 0

    for mask in range(1 << len(edges)):
        if is_cancelled():
            raise EnumerationCancelled
        selected_edges = [
            edge for index, edge in enumerate(edges) if mask & (1 << index)
        ]
        if any(
            sum(vertex in edge for edge in selected_edges) > 2
            for vertex in vertices
        ):
            continue

        internal = nx.Graph()
        internal.add_nodes_from(vertices)
        internal.add_edges_from(selected_edges)
        components = [sorted(component) for component in nx.connected_components(internal)]
        if any(
            internal.subgraph(component).number_of_edges() >= len(component)
            for component in components
        ):
            continue
        forest_masks += 1

        component_options = []
        valid = True
        for component in components:
            component_graph = internal.subgraph(component)
            degree = dict(component_graph.degree)
            if len(component) == 1:
                vertex = component[0]
                available = boundary_ports[vertex]
                options = [
                    tuple(sorted(pair))
                    for pair in itertools.combinations(available, 2)
                ]
            else:
                endpoints = [vertex for vertex in component if degree[vertex] == 1]
                if len(endpoints) != 2 or any(
                    degree[vertex] not in (1, 2) for vertex in component
                ):
                    valid = False
                    break
                options = [
                    tuple(sorted((first, second)))
                    for first in boundary_ports[endpoints[0]]
                    for second in boundary_ports[endpoints[1]]
                    if first != second
                ]
            if not options:
                valid = False
                break
            component_options.append(options)
        if not valid:
            continue

        for pairings in itertools.product(*component_options):
            states.add(tuple(sorted(pairings)))

    return {
        "rows": rows,
        "columns": columns,
        "edgeSubsetsEnumerated": 1 << len(edges),
        "acyclicDegreeAtMostTwoSubsets": forest_masks,
        "distinctPortPairingStates": len(states),
        "segmentsByState": dict(
            sorted(Counter(len(state) for state in states).items())
        ),
        "maxSegmentsInOneState": max((len(state) for state in states), default=0),
        "portIdentifiers": sorted(
            {port for options in boundary_ports.values() for port in options}
        ),
    }


def canonical_edge(edge):
    return tuple(sorted(edge))


def solve_seeded_compositions(seed_names, timeout_ms=5_000):
    rows, columns = 4, 6
    tile_rows, tile_columns = 2, 3
    graph = grid_graph(rows, columns)
    vertices = sorted(graph.nodes)
    edges = sorted(canonical_edge(edge) for edge in graph.edges)
    start, end = (0, 0), (3, 4)
    tile_vertices = {}
    for row in range(rows // tile_rows):
        for column in range(columns // tile_columns):
            tile_id = f"tile-{row}-{column}"
            tile_vertices[tile_id] = [
                (r, c)
                for r in range(row * tile_rows, (row + 1) * tile_rows)
                for c in range(column * tile_columns, (column + 1) * tile_columns)
            ]
    tile_for = {
        vertex: tile_id
        for tile_id, patch_vertices in tile_vertices.items()
        for vertex in patch_vertices
    }
    internal_edges = {
        tile_id: [
            edge
            for edge in edges
            if tile_for[edge[0]] == tile_id and tile_for[edge[1]] == tile_id
        ]
        for tile_id in tile_vertices
    }
    cross_edges = [
        edge for edge in edges if tile_for[edge[0]] != tile_for[edge[1]]
    ]
    found = []
    outcomes = []
    query_durations = []

    for seed_name in seed_names:
        seed = sum((index + 1) * ord(char) for index, char in enumerate(seed_name))
        order = list(edges)
        random.Random(seed).shuffle(order)
        selected = {edge: z3.Bool(f"edge_{edges.index(edge)}") for edge in edges}
        solver = z3.Solver()
        solver.set(timeout=timeout_ms, random_seed=seed % 2_147_483_647)

        constraints = []
        for vertex in vertices:
            incident = [selected[edge] for edge in edges if vertex in edge]
            target = 1 if vertex in (start, end) else 2
            constraints.append(
                z3.Sum([z3.If(edge, 1, 0) for edge in incident]) == target
            )

        for tile_id, patch_edges in internal_edges.items():
            patch_vertices = tile_vertices[tile_id]
            for size in range(2, len(patch_vertices) + 1):
                for subset in itertools.combinations(patch_vertices, size):
                    contained = [
                        selected[edge]
                        for edge in patch_edges
                        if edge[0] in subset and edge[1] in subset
                    ]
                    constraints.append(
                        z3.Sum([z3.If(edge, 1, 0) for edge in contained])
                        <= len(subset) - 1
                    )

        # Force one patch to expose multiple disjoint path segments, not one local path.
        constraints.append(
            z3.Sum(
                [z3.If(selected[edge], 1, 0) for edge in internal_edges["tile-0-0"]]
            )
            <= 4
        )

        directed_flow = {}
        for index, (first, second) in enumerate(edges):
            forward = z3.Int(f"flow_{index}_forward")
            reverse = z3.Int(f"flow_{index}_reverse")
            directed_flow[(first, second)] = forward
            directed_flow[(second, first)] = reverse
            constraints.extend(
                (
                    forward >= 0,
                    reverse >= 0,
                    forward + reverse
                    <= len(vertices) * z3.If(selected[(first, second)], 1, 0),
                )
            )
        for vertex in vertices:
            incoming = z3.Sum(
                [
                    directed_flow[(neighbor, vertex)]
                    for neighbor in graph.neighbors(vertex)
                ]
            )
            outgoing = z3.Sum(
                [
                    directed_flow[(vertex, neighbor)]
                    for neighbor in graph.neighbors(vertex)
                ]
            )
            constraints.append(
                outgoing - incoming
                == (len(vertices) - 1 if vertex == start else -1)
            )
        random.Random(seed + 1).shuffle(constraints)
        solver.add(*constraints)

        for previous in found:
            solver.add(
                z3.Or(
                    *[
                        selected[edge] != z3.BoolVal(edge in previous)
                        for edge in order
                    ]
                )
            )

        started = time.perf_counter()
        result = solver.check()
        elapsed_ms = (time.perf_counter() - started) * 1000
        query_durations.append(elapsed_ms)
        outcome = {
            "seed": seed_name,
            "status": str(result),
            "solverMs": elapsed_ms,
            "assertionCount": len(constraints) + len(found),
        }
        if result == z3.unknown:
            outcome["reasonUnknown"] = solver.reason_unknown()
            outcomes.append(outcome)
            continue
        if result == z3.unsat:
            outcomes.append(outcome)
            continue

        model = solver.model()
        chosen = {
            edge for edge in edges if z3.is_true(model.eval(selected[edge]))
        }
        found.append(chosen)
        outcome.update(verify_composition(graph, tile_vertices, tile_for, chosen, start, end))
        outcomes.append(outcome)

    return {
        "graph": f"{rows}x{columns} orthogonal grid split into 2x3 patches",
        "graphModel": "finite undirected simple graph; raw cell adjacency is the interface relation",
        "fixedEndpoints": [list(start), list(end)],
        "forcedMultiSegmentPatch": "tile-0-0 has at most four of its seven internal edges",
        "vertices": graph.number_of_nodes(),
        "edges": graph.number_of_edges(),
        "patchCount": len(tile_vertices),
        "variables": len(edges) + 2 * len(edges),
        "timeoutMsPerQuery": timeout_ms,
        "distinctCanonicalEdgeSets": len({frozenset(path) for path in found}),
        "meanPairwiseJaccardDistance": mean_pairwise_jaccard(found),
        "meanSolverMs": sum(query_durations) / len(query_durations) if query_durations else 0,
        "maxSolverMs": max(query_durations, default=0),
        "outcomes": outcomes,
        "scope": "small exact witness only; no physical geometry or large-grid feasibility claim",
    }


def verify_composition(graph, tile_vertices, tile_for, selected_edges, start, end):
    selected_graph = nx.Graph()
    selected_graph.add_nodes_from(graph.nodes)
    selected_graph.add_edges_from(selected_edges)
    assert selected_graph.number_of_edges() == graph.number_of_nodes() - 1
    assert nx.is_connected(selected_graph)
    assert {node for node, degree in selected_graph.degree if degree == 1} == {start, end}
    assert all(
        selected_graph.degree[node] == (1 if node in (start, end) else 2)
        for node in graph.nodes
    )

    local_component_for = {}
    local_segments = []
    patch_summaries = []
    for tile_id, vertices in tile_vertices.items():
        local = selected_graph.subgraph(vertices).copy()
        assert nx.is_forest(local)
        assert all(degree <= 2 for _, degree in local.degree)
        components = [sorted(component) for component in nx.connected_components(local)]
        if tile_id == "tile-0-0":
            assert len(components) >= 2
        patch_summaries.append(
            {
                "patch": tile_id,
                "internalEdges": local.number_of_edges(),
                "disjointSegments": len(components),
                "boundaryPorts": [],
                "pairings": [],
            }
        )
        for component_index, component in enumerate(components):
            component_id = (tile_id, component_index)
            local_segments.append(component_id)
            for vertex in component:
                local_component_for[vertex] = component_id
            markers = []
            for vertex in component:
                if vertex in (start, end):
                    markers.append(f"terminal:{vertex[0]},{vertex[1]}")
                local_degree = local.degree[vertex]
                external = [
                    canonical_edge((vertex, neighbor))
                    for neighbor in graph.neighbors(vertex)
                    if tile_for[neighbor] != tile_id
                    and canonical_edge((vertex, neighbor)) in selected_edges
                ]
                target = 1 if vertex in (start, end) else 2
                assert target - local_degree == len(external)
                markers.extend(
                    f"port:{edge[0][0]},{edge[0][1]}-{edge[1][0]},{edge[1][1]}"
                    for edge in external
                )
            assert len(markers) == 2, (tile_id, component, markers)
            patch_summaries[-1]["boundaryPorts"].extend(
                marker for marker in markers if marker.startswith("port:")
            )
            patch_summaries[-1]["pairings"].append(sorted(markers))

    parent = {segment: segment for segment in local_segments}

    def find(segment):
        while parent[segment] != segment:
            parent[segment] = parent[parent[segment]]
            segment = parent[segment]
        return segment

    joined_ports = []
    actual_edges = {canonical_edge(edge) for edge in graph.edges}
    for edge in sorted(selected_edges & actual_edges):
        first, second = edge
        first_tile, second_tile = tile_for[first], tile_for[second]
        if first_tile == second_tile:
            continue
        first_segment = local_component_for[first]
        second_segment = local_component_for[second]
        first_root, second_root = find(first_segment), find(second_segment)
        assert first_root != second_root, f"premature closed cycle at interface {edge}"
        parent[first_root] = second_root
        joined_ports.append(edge)

    assert len({find(segment) for segment in local_segments}) == 1
    assert all(graph.has_edge(*edge) for edge in selected_edges)
    path = nx.shortest_path(selected_graph, start, end)
    assert len(path) == graph.number_of_nodes()
    direction_runs = []
    directions = []
    for first, second in zip(path, path[1:]):
        directions.append(
            (second[0] - first[0], second[1] - first[1])
        )
    run_length = 1
    for index in range(1, len(directions)):
        if directions[index] == directions[index - 1]:
            run_length += 1
        else:
            direction_runs.append(run_length)
            run_length = 1
    direction_runs.append(run_length)
    turns = sum(first != second for first, second in zip(directions, directions[1:]))
    motifs_by_bin = {}
    motif_windows_by_bin = Counter()
    for index in range(len(directions) - 7):
        row, column = path[index]
        bin_id = (row // 5, column // 5)
        motif_windows_by_bin[bin_id] += 1
        motifs_by_bin.setdefault(bin_id, set()).add(
            tuple(directions[index : index + 8])
        )
    localized_motif_repetition = sum(
        motif_windows_by_bin[bin_id] - len(motifs)
        for bin_id, motifs in motifs_by_bin.items()
    )
    return {
        "validHamiltonPath": True,
        "networkxIndependentWitnessCheck": True,
        "edgeSetSha256": hashlib.sha256(
            json.dumps(
                [[list(first), list(second)] for first, second in sorted(selected_edges)],
                separators=(",", ":"),
            ).encode()
        ).hexdigest(),
        "uniqueVertexCoverage": len(set(path)) == graph.number_of_nodes(),
        "pathEdges": len(selected_edges),
        "turns": turns,
        "straightRunHistogram": dict(sorted(Counter(direction_runs).items())),
        "maximumStraightRun": max(direction_runs, default=0),
        "localizedMotifRepetition": localized_motif_repetition,
        "patches": patch_summaries,
        "selectedInterfaces": [
            [list(first), list(second)] for first, second in joined_ports
        ],
        "canonicalEdges": [
            [list(first), list(second)] for first, second in sorted(selected_edges)
        ],
    }


def mean_pairwise_jaccard(edge_sets):
    distances = []
    for first_index, first in enumerate(edge_sets):
        for second in edge_sets[first_index + 1 :]:
            union = first | second
            distances.append(1 - len(first & second) / len(union) if union else 0)
    return sum(distances) / len(distances) if distances else 0


def cancellation_probe():
    checks = 0

    def is_cancelled():
        nonlocal checks
        checks += 1
        return checks >= 2

    try:
        enumerate_patch_states(2, 3, is_cancelled)
    except EnumerationCancelled:
        return {
            "status": "cancelled",
            "cancellationChecks": checks,
            "partialCatalogDiscarded": True,
        }
    raise AssertionError("Cancellation probe did not cancel.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=int, default=10)
    parser.add_argument("--timeout-ms", type=int, default=5_000)
    args = parser.parse_args()
    if args.models < 1:
        raise ValueError("--models must be positive.")
    if args.timeout_ms < 1:
        raise ValueError("--timeout-ms must be positive.")

    tracemalloc.start()
    started = time.perf_counter()
    catalog = [
        enumerate_patch_states(2, 2),
        enumerate_patch_states(2, 3),
        enumerate_patch_states(3, 3),
    ]
    seeds = [f"boundary-seed-{index:02d}" for index in range(1, args.models + 1)]
    composition = solve_seeded_compositions(seeds, args.timeout_ms)
    cancellation = cancellation_probe()
    _, peak_python_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    print(
        json.dumps(
            {
                "diagnostic": "F-135 boundary-connectivity-state composition oracle",
                "productionIntegration": False,
                "python": sys.version.split()[0],
                "networkx": nx.__version__,
                "z3": z3.get_version_string(),
                "catalog": catalog,
                "composition": composition,
                "cancellationProbe": cancellation,
                "elapsedMs": (time.perf_counter() - started) * 1000,
                "peakPythonTracedBytes": peak_python_bytes,
                "memoryLimitation": "Python tracemalloc excludes native Z3 allocations.",
                "claims": {
                    "proved": [
                        "A valid composition of disjoint path segments that consumes every interface port, preserves degree 1 at exactly two terminals and degree 2 elsewhere, and joins to one component is a Hamilton path.",
                        "Rejecting an interface join whose endpoints are already in the same partial component prevents closing a cycle before completion.",
                    ],
                    "empirical": [
                        "The finite catalog and seeded small-grid witness counts are reported from this execution only."
                    ],
                    "unresolved": [
                        "No result establishes feasibility, physical constructability, or useful seed diversity for the 505-, 733-, 1,513-node or live chamber allocations."
                    ],
                },
            },
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
