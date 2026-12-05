import json
import sys
import time

import networkx as nx
import z3


SOLVER_TIMEOUT_MS = 5_000


def graph_from_grid(rows, columns):
    return nx.grid_2d_graph(rows, columns)


def contracted_chamber_graph(rows, columns, chamber_cells):
    raw = graph_from_grid(rows, columns)
    chamber = "chamber"
    contracted = nx.Graph()
    mapping = {
        node: chamber if node in chamber_cells else f"r{node[0]}c{node[1]}"
        for node in raw.nodes
    }
    contracted.add_nodes_from(mapping.values())
    for first, second in raw.edges:
        left, right = mapping[first], mapping[second]
        if left == right:
            continue
        if contracted.has_edge(left, right):
            contracted[left][right]["raw_interfaces"].append((first, second))
        else:
            contracted.add_edge(left, right, raw_interfaces=[(first, second)])
    return contracted


def solver_path(graph, start, end):
    nodes = sorted(graph.nodes, key=str)
    index = {node: position for position, node in enumerate(nodes)}
    if start not in index or end not in index or start == end:
        return "unsat", None, 0
    positions = [z3.Int(f"position_{item}") for item in range(len(nodes))]
    solver = z3.Solver()
    solver.set(timeout=SOLVER_TIMEOUT_MS)
    solver.add(z3.Distinct(positions))
    solver.add(*(position >= 0 for position in positions))
    solver.add(*(position < len(nodes) for position in positions))
    solver.add(positions[index[start]] == 0)
    solver.add(positions[index[end]] == len(nodes) - 1)
    directed_edges = []
    for first, second in graph.edges:
        left, right = index[first], index[second]
        directed_edges.extend(((left, right), (right, left)))
    for rank in range(len(nodes) - 1):
        solver.add(
            z3.Or(
                *(
                    z3.And(
                        positions[first] == rank,
                        positions[second] == rank + 1,
                    )
                    for first, second in directed_edges
                )
            )
        )
    started = time.perf_counter()
    result = solver.check()
    elapsed_ms = (time.perf_counter() - started) * 1000
    if result == z3.unsat:
        return "unsat", None, elapsed_ms
    if result != z3.sat:
        return "unknown", {"reason": solver.reason_unknown()}, elapsed_ms
    model = solver.model()
    path = [None] * len(nodes)
    for node, position in zip(nodes, positions):
        path[model.eval(position).as_long()] = node
    return "sat", path, elapsed_ms


def solver_cycle(graph):
    nodes = sorted(graph.nodes, key=str)
    index = {node: position for position, node in enumerate(nodes)}
    if len(nodes) < 3:
        return "unsat", None, 0
    positions = [z3.Int(f"cycle_position_{item}") for item in range(len(nodes))]
    solver = z3.Solver()
    solver.set(timeout=SOLVER_TIMEOUT_MS)
    solver.add(z3.Distinct(positions))
    solver.add(*(position >= 0 for position in positions))
    solver.add(*(position < len(nodes) for position in positions))
    solver.add(positions[0] == 0)
    directed_edges = []
    for first, second in graph.edges:
        left, right = index[first], index[second]
        directed_edges.extend(((left, right), (right, left)))
    for rank in range(len(nodes)):
        next_rank = (rank + 1) % len(nodes)
        solver.add(
            z3.Or(
                *(
                    z3.And(
                        positions[first] == rank,
                        positions[second] == next_rank,
                    )
                    for first, second in directed_edges
                )
            )
        )
    started = time.perf_counter()
    result = solver.check()
    elapsed_ms = (time.perf_counter() - started) * 1000
    if result == z3.unsat:
        return "unsat", None, elapsed_ms
    if result != z3.sat:
        return "unknown", {"reason": solver.reason_unknown()}, elapsed_ms
    model = solver.model()
    cycle = [None] * len(nodes)
    for node, position in zip(nodes, positions):
        cycle[model.eval(position).as_long()] = node
    return "sat", cycle, elapsed_ms


def valid_path(graph, path, start, end):
    return (
        path is not None
        and len(path) == graph.number_of_nodes()
        and len(set(path)) == graph.number_of_nodes()
        and path[0] == start
        and path[-1] == end
        and all(graph.has_edge(a, b) for a, b in zip(path, path[1:]))
    )


def valid_cycle(graph, cycle):
    return (
        cycle is not None
        and len(cycle) == graph.number_of_nodes()
        and len(set(cycle)) == graph.number_of_nodes()
        and all(
            graph.has_edge(cycle[index], cycle[(index + 1) % len(cycle)])
            for index in range(len(cycle))
        )
    )


def patch_catalog():
    cases = []
    for rows, columns in ((2, 2), (2, 3), (3, 3)):
        graph = graph_from_grid(rows, columns)
        status, cycle, elapsed = solver_cycle(graph)
        expected = "unsat" if rows == 3 and columns == 3 else "sat"
        assert status == expected, (rows, columns, status)
        assert status != "sat" or valid_cycle(graph, cycle)
        cases.append(
            {
                "patch": f"{rows}x{columns} rectangular grid",
                "vertices": graph.number_of_nodes(),
                "cycleStatus": status,
                "cycleWitnessVerifiedByNetworkX": valid_cycle(graph, cycle),
                "solverMs": elapsed,
            }
        )

    odd = graph_from_grid(3, 3)
    odd_path_status, odd_path, odd_path_ms = solver_path(odd, (0, 0), (2, 2))
    parity_obstruction_status, _, parity_obstruction_ms = solver_path(
        odd, (0, 0), (1, 0)
    )
    assert odd_path_status == "sat" and valid_path(odd, odd_path, (0, 0), (2, 2))
    assert parity_obstruction_status == "unsat"
    cases.append(
        {
            "patch": "3x3 odd-node endpoint patch",
            "vertices": 9,
            "sameColorTerminalStatus": odd_path_status,
            "sameColorWitnessVerifiedByNetworkX": valid_path(
                odd, odd_path, (0, 0), (2, 2)
            ),
            "oppositeColorTerminalStatus": parity_obstruction_status,
            "solverMs": odd_path_ms + parity_obstruction_ms,
        }
    )

    chamber_cells = {
        (row, column)
        for row in (1, 2)
        for column in (1, 2)
    }
    chamber_graph = contracted_chamber_graph(4, 4, chamber_cells)
    chamber_status, chamber_cycle, chamber_ms = solver_cycle(chamber_graph)
    assert chamber_status == "sat"
    assert valid_cycle(chamber_graph, chamber_cycle)
    terminal_pairs = [
        ("r0c0", "r0c3"),
        ("r0c0", "r3c3"),
        ("r1c0", "r2c3"),
        ("r0c1", "r3c1"),
        ("r3c0", "r3c3"),
    ]
    chamber_path = None
    terminal_results = []
    for start, end in terminal_pairs:
        status, path, elapsed = solver_path(chamber_graph, start, end)
        terminal_results.append(
            {"terminals": [start, end], "status": status, "solverMs": elapsed}
        )
        if status == "sat":
            assert valid_path(chamber_graph, path, start, end)
            chamber_path = path
            break
        assert status == "unsat"
    assert chamber_path is not None
    chamber_interfaces = [
        {
            "neighbor": neighbor,
            "rawCellInterfaces": [
                [list(first), list(second)]
                for first, second in chamber_graph["chamber"][neighbor][
                    "raw_interfaces"
                ]
            ],
        }
        for neighbor in sorted(chamber_graph.neighbors("chamber"))
    ]
    cases.append(
        {
            "patch": "4x4 grid with central 2x2 chamber contracted",
            "vertices": chamber_graph.number_of_nodes(),
            "chamberNodePresent": "chamber" in chamber_graph,
            "chamberNeighbors": chamber_interfaces,
            "cycleStatus": chamber_status,
            "cycleWitnessVerifiedByNetworkX": valid_cycle(
                chamber_graph, chamber_cycle
            ),
            "prescribedTerminalQueries": terminal_results,
            "pathWitnessVerifiedByNetworkX": valid_path(
                chamber_graph,
                chamber_path,
                terminal_results[-1]["terminals"][0],
                terminal_results[-1]["terminals"][1],
            ),
            "solverMs": chamber_ms,
            "geometryScope": "contracted adjacency and raw boundary-cell interface IDs only; no clearance claim",
        }
    )
    return cases


def verify_cycle_path_splice_exhaustively():
    host_nodes = ("start", "left", "right", "end")
    cycle_nodes = ("a", "b", "c", "d")
    host_edges = (("start", "left"), ("right", "end"))
    cycle_edges = (("b", "c"), ("c", "d"), ("d", "a"))
    ports = (
        ("left", "a"),
        ("left", "b"),
        ("right", "a"),
        ("right", "b"),
    )
    predicted_satisfiable = 0
    solver_satisfiable = 0
    mismatches = []
    total_solver_ms = 0
    for mask in range(1 << len(ports)):
        graph = nx.Graph()
        graph.add_nodes_from(host_nodes + cycle_nodes)
        graph.add_edges_from(host_edges + cycle_edges)
        selected = [
            edge for index, edge in enumerate(ports) if mask & (1 << index)
        ]
        graph.add_edges_from(selected)
        has_pairing = (
            ("left", "a") in selected and ("right", "b") in selected
        ) or (("left", "b") in selected and ("right", "a") in selected)
        predicted_satisfiable += int(has_pairing)
        status, path, elapsed = solver_path(graph, "start", "end")
        total_solver_ms += elapsed
        if status == "unknown":
            raise RuntimeError("Z3 returned unknown in the bounded splice oracle.")
        solver_satisfiable += int(status == "sat")
        if (status == "sat") != has_pairing or (
            status == "sat" and not valid_path(graph, path, "start", "end")
        ):
            mismatches.append(
                {"interfaceMask": mask, "selectedCrossEdges": selected, "status": status}
            )
    assert not mismatches, mismatches
    witness = ["start", "left", "a", "d", "c", "b", "right", "end"]
    return {
        "interfaceSubsetsExhausted": 1 << len(ports),
        "compositionRulePredictedSatisfiable": predicted_satisfiable,
        "Z3HamiltonPathSatisfiable": solver_satisfiable,
        "mismatches": mismatches,
        "hostEndpointsPreservedWitness": witness,
        "witnessVerifiedByNetworkX": len(set(witness)) == 8
        and all(
            nx.Graph(host_edges + cycle_edges + (("left", "a"), ("right", "b"))).has_edge(
                first, second
            )
            for first, second in zip(witness, witness[1:])
        ),
        "aggregateSolverMs": total_solver_ms,
        "scope": "all 16 port-edge subsets for one fixed host path, one 4-cycle, and one pair of cut edges",
    }


def mixed_size_residual_strip():
    rows, columns = 5, 6
    graph = graph_from_grid(rows, columns)
    cycle_tiles = [
        {(row + dy, column + dx) for dy in range(2) for dx in range(3)}
        for row in (0, 2)
        for column in (0, 3)
    ]
    residual = {(4, column) for column in range(columns)}
    covered = set().union(*cycle_tiles, residual)
    assert covered == set(graph.nodes)
    tile_results = []
    for tile in cycle_tiles:
        local = graph.subgraph(tile).copy()
        status, cycle, elapsed = solver_cycle(local)
        assert status == "sat" and valid_cycle(local, cycle)
        tile_results.append(
            {"vertices": local.number_of_nodes(), "cycleStatus": status, "solverMs": elapsed}
        )
    strip_graph = graph.subgraph(residual).copy()
    strip_status, strip_path, strip_ms = solver_path(
        strip_graph, (4, 0), (4, columns - 1)
    )
    assert strip_status == "sat"
    assert valid_path(strip_graph, strip_path, (4, 0), (4, columns - 1))
    whole_status, whole_path, whole_ms = solver_path(graph, (0, 0), (4, 5))
    if whole_status == "sat":
        assert valid_path(graph, whole_path, (0, 0), (4, 5))
    elif whole_status != "unknown":
        raise AssertionError(f"Unexpected exact 5x6 path result: {whole_status}")
    snake_path = [
        (row, column if row % 2 == 0 else columns - column - 1)
        for row in range(rows)
        for column in range(columns)
    ]
    assert valid_path(graph, snake_path, (0, 0), (4, 5))
    upper_ports = ((3, 0), (3, columns - 1))
    return {
        "graph": "5x6 undirected grid",
        "nodeCount": graph.number_of_nodes(),
        "tileCycleCount": len(cycle_tiles),
        "tileCycleWitnessesVerifiedByNetworkX": all(
            result["cycleStatus"] == "sat" for result in tile_results
        ),
        "residualStrip": {
            "nodes": len(residual),
            "pathStatus": strip_status,
            "endpoints": [[4, 0], [4, columns - 1]],
            "pathWitnessVerifiedByNetworkX": valid_path(
                strip_graph, strip_path, (4, 0), (4, columns - 1)
            ),
        },
        "wholeGridFixedEndpointPath": {
            "z3Status": whole_status,
            "z3UnknownReason": (
                whole_path.get("reason")
                if whole_status == "unknown"
                else None
            ),
            "z3ElapsedMs": whole_ms,
            "endpoints": [[0, 0], [4, 5]],
            "independentlyConstructedSnakePathVerifiedByNetworkX": valid_path(
                graph, snake_path, (0, 0), (4, 5)
            ),
        },
        "simpleCycleEdgeCutSpliceForStripTerminals": {
            "requiredUpperEndpoints": [list(node) for node in upper_ports],
            "adjacentInUpperGrid": graph.has_edge(*upper_ports),
            "result": "incompatible: one host-cycle edge cannot have these two nonadjacent endpoints",
        },
        "patches": tile_results,
        "solverMs": strip_ms + whole_ms,
        "scope": "the arithmetic tiling is valid, and the full graph has a Hamilton path, but this prescribed residual-strip attachment cannot use a single cycle-edge cut",
    }


def main():
    started = time.perf_counter()
    catalog = patch_catalog()
    composition = verify_cycle_path_splice_exhaustively()
    residual = mixed_size_residual_strip()
    report = {
        "diagnostic": "F-135 exact constructive patch catalog and composition oracle",
        "productionIntegration": False,
        "graphModel": "finite undirected simple graphs; contraction preserves raw cell-boundary interface lists",
        "solvers": {
            "python": sys.version.split()[0],
            "networkx": nx.__version__,
            "z3": z3.get_version_string(),
            "timeoutMsPerQuery": SOLVER_TIMEOUT_MS,
        },
        "patchCatalog": catalog,
        "cyclePathComposition": composition,
        "mixedSizeOddResidualCase": residual,
        "elapsedMs": (time.perf_counter() - started) * 1000,
        "limitations": [
            "Z3 SAT/UNSAT is exact only for the encoded finite graph and query; unknown is reported rather than reclassified.",
            "The synthetic contracted chamber graph records raw boundary-cell interfaces, not wall geometry, clearance, or passage width.",
            "Composition and residual-strip checks do not prove a general rectangle or chamber construction theorem.",
        ],
    }
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
