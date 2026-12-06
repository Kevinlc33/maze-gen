import itertools
import json
import math
import time
from fractions import Fraction

import networkx as nx


def canonical_edge(first, second):
    return tuple(sorted((first, second)))


def is_path(graph, path, start, end):
    return (
        len(path) == graph.number_of_nodes()
        and len(set(path)) == len(path)
        and path[0] == start
        and path[-1] == end
        and all(graph.has_edge(first, second) for first, second in zip(path, path[1:]))
    )


def chamber_splice(graph, host_path, chamber_path, cut_index):
    if not 0 <= cut_index < len(host_path) - 1:
        raise ValueError("The host cut must identify an internal host-path edge.")
    if set(host_path) & set(chamber_path):
        raise ValueError("Host and chamber vertices must be disjoint.")
    left, right = host_path[cut_index : cut_index + 2]
    entry, exit = chamber_path[0], chamber_path[-1]
    if not graph.has_edge(left, entry) or not graph.has_edge(exit, right):
        return None
    result = host_path[: cut_index + 1] + chamber_path + host_path[cut_index + 1 :]
    if not is_path(graph, result, host_path[0], host_path[-1]):
        return None
    return result


def rectangle_contraction(path, chamber_vertices):
    positions = [index for index, vertex in enumerate(path) if vertex in chamber_vertices]
    if not positions:
        return None
    if positions[-1] - positions[0] + 1 != len(positions):
        return None
    contracted = []
    for vertex in path:
        mapped = "chamber" if vertex in chamber_vertices else vertex
        if not contracted or contracted[-1] != mapped:
            contracted.append(mapped)
    return contracted


def insertion_witness():
    graph = nx.grid_2d_graph(3, 3)
    host = [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2)]
    chamber = [(0, 1), (0, 2), (1, 2), (1, 1)]
    chamber_vertices = set(chamber)
    assert set(host) | chamber_vertices == set(graph.nodes)

    path = chamber_splice(graph, host, chamber, 0)
    assert path is not None
    contracted = rectangle_contraction(path, chamber_vertices)
    assert contracted is not None
    assert len(contracted) == len(host) + 1
    assert contracted[0] == host[0] and contracted[-1] == host[-1]

    return {
        "graph": "complete 3x3 finite undirected simple grid",
        "fixedEndpoints": [list(host[0]), list(host[-1])],
        "hostHamiltonPathBeforeInsertion": [list(vertex) for vertex in host],
        "chamberRectangle": {
            "rows": [0, 1],
            "columns": [1, 2],
            "size": "2x2",
        },
        "chamberInternalHamiltonPath": [list(vertex) for vertex in chamber],
        "replacedHostEdge": [list(host[0]), list(host[1])],
        "actualGridInterfaceEdges": [
            [list(host[0]), list(chamber[0])],
            [list(chamber[-1]), list(host[1])],
        ],
        "expandedHamiltonPath": [list(vertex) for vertex in path],
        "contractedPath": [
            "chamber" if vertex == "chamber" else list(vertex)
            for vertex in contracted
        ],
        "networkxIndependentChecks": {
            "expandedPathValid": is_path(graph, path, host[0], host[-1]),
            "uniqueExpandedCoverage": len(set(path)) == graph.number_of_nodes(),
            "contractedPathVisitsEveryHostNodeAndOneChamber": len(contracted)
            == len(host) + 1,
        },
    }


def noncontiguous_contraction_counterexample():
    graph = nx.grid_2d_graph(3, 3)
    path = [
        (0, 0),
        (0, 1),
        (1, 1),
        (1, 0),
        (2, 0),
        (2, 1),
        (2, 2),
        (1, 2),
        (0, 2),
    ]
    chamber = {(0, 1), (0, 2), (1, 1), (1, 2)}
    assert is_path(graph, path, path[0], path[-1])

    collapsed = [
        "chamber" if vertex in chamber else vertex for vertex in path
    ]
    chamber_positions = [
        index for index, vertex in enumerate(path) if vertex in chamber
    ]
    assert chamber_positions[-1] - chamber_positions[0] + 1 != len(chamber_positions)
    assert collapsed.count("chamber") > 1
    return {
        "graph": "complete 3x3 finite undirected simple grid",
        "fixedEndpoints": [list(path[0]), list(path[-1])],
        "validExpandedHamiltonPath": [list(vertex) for vertex in path],
        "chamberRectangle": {
            "rows": [0, 1],
            "columns": [1, 2],
            "size": "2x2",
        },
        "chamberVisitPositionsOneBased": [index + 1 for index in chamber_positions],
        "naivelyContractedPath": [
            "chamber" if vertex == "chamber" else list(vertex)
            for vertex in collapsed
        ],
        "failedConclusion": "The fixed path does not contract to a path: chamber visits are noncontiguous and the contracted vertex repeats.",
    }


def single_interface_counterexample():
    graph = nx.Graph()
    host = ["h0", "h1", "h2"]
    chamber_cycle = ["c0", "c1", "c2", "c3"]
    graph.add_edges_from(zip(host, host[1:]))
    graph.add_edges_from(
        (chamber_cycle[index], chamber_cycle[(index + 1) % len(chamber_cycle)])
        for index in range(len(chamber_cycle))
    )
    graph.add_edge("h1", "c0")
    assert nx.is_connected(graph)

    spanning_paths = [
        candidate
        for candidate in nx.all_simple_paths(graph, "h0", "h2")
        if len(candidate) == graph.number_of_nodes()
    ]
    assert not spanning_paths
    return {
        "graphModel": "finite connected undirected simple graph",
        "hostPath": host,
        "chamberCycle": chamber_cycle,
        "onlyCrossInterface": ["h1", "c0"],
        "fixedEndpoints": ["h0", "h2"],
        "connected": nx.is_connected(graph),
        "spanningPathsWithFixedEndpoints": len(spanning_paths),
        "cutArgument": "The only host/chamber bridge would have to be traversed twice to visit the chamber and return to a host endpoint, which a simple path cannot do.",
        "scope": "Refutes unconditional chamber insertion, not existence when two compatible interfaces are available.",
    }


def sizing_quantization_checks():
    widths = (Fraction(1), Fraction(3, 2), Fraction(2))
    increments = (Fraction(1, 4), Fraction(1, 2), Fraction(3, 4))
    checks = 0
    examples = []
    for reference_width, increment in itertools.product(widths, increments):
        targets = []
        for factor in (2, 3, 4):
            desired_side = factor * reference_width
            step_count = math.ceil(desired_side / increment)
            quantized_side = step_count * increment
            target_area = quantized_side**2
            targets.append((factor, quantized_side, target_area))
            checks += 1
        assert targets[0][1] <= targets[1][1] <= targets[2][1]
        assert targets[0][2] <= targets[1][2] <= targets[2][2]
        examples.append(
            {
                "referenceCorridorWidthMeters": float(reference_width),
                "constructionIncrementMeters": float(increment),
                "quantizedTargets": [
                    {
                        "categoryFactor": factor,
                        "clearSquareSideMeters": float(side),
                        "clearFloorAreaSquareMeters": float(area),
                    }
                    for factor, side, area in targets
                ],
            }
        )
    return {
        "cases": len(examples),
        "categoryComparisons": checks,
        "result": "Quantized target side length and area are monotone in the proposed 2/3/4 linear factors for these finite positive-width/increment cases.",
        "examples": examples,
        "limitation": "Finite arithmetic checks validate the formula implementation, not perceptual recognizability, physical allocation feasibility, or the normative category thresholds.",
    }


def main():
    started = time.perf_counter()
    witness = insertion_witness()
    report = {
        "diagnostic": "flexible chamber contraction and path-insertion research",
        "productionIntegration": False,
        "graphModel": "finite undirected simple graphs; node paths are vertex-simple",
        "compositionClaim": {
            "statement": "If a host Hamilton path P and a vertex-disjoint chamber Hamilton path Q are given, and the endpoints of one host edge have distinct actual interfaces to the two endpoints of Q, replacing that host edge by the two interfaces and Q yields a Hamilton path with the same host endpoints.",
            "proof": "Deleting the host edge splits P into two path components. Q is a third disjoint path component. The two cross-edges join the three components in a chain; they add one incident edge to each cut endpoint, preserve degree two at all other internal vertices, preserve the original host endpoints, cover every vertex once, and yield a connected graph with |V|-1 edges.",
            "conditions": [
                "The host is a spanning path of the ordinary-node graph with the required fixed endpoints.",
                "The chamber path covers every chamber vertex exactly once and has distinct endpoints.",
                "The host cut edge is replaced, not retained.",
                "Both cross-edges exist in the actual adjacency graph and pass independent physical-interface validation.",
                "For multiple chambers, chosen host edges and interfaces remain disjoint and every operation preserves the path invariant.",
            ],
            "scope": "Sufficient local insertion rule; not a construction or feasibility theorem for arbitrary chamber placements.",
        },
        "verifiedGridWitness": witness,
        "counterexamples": [
            noncontiguous_contraction_counterexample(),
            single_interface_counterexample(),
        ],
        "sizingQuantizationChecks": sizing_quantization_checks(),
        "resourceAndCancellation": {
            "elapsedMs": (time.perf_counter() - started) * 1000,
            "cancellation": "This finite checker is synchronous and does not model production generation cancellation.",
        },
        "versions": {
            "python": __import__("sys").version.split()[0],
            "networkx": nx.__version__,
        },
        "evidenceScope": "Exact checks on the stated finite graphs and finite sizing sample only; no large-grid feasibility or physical-validity claim.",
    }
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
