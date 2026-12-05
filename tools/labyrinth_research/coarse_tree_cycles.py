import argparse
import json
import random
import statistics
import time

import networkx as nx


def grid_graph(rows, columns):
    graph = nx.grid_2d_graph(rows, columns)
    return graph


def wilson_tree(graph, seed):
    randomizer = random.Random(seed)
    root = min(graph.nodes)
    in_tree = {root}
    tree = nx.Graph()
    tree.add_nodes_from(graph.nodes)
    while len(in_tree) < graph.number_of_nodes():
        start = randomizer.choice(sorted(set(graph.nodes) - in_tree))
        walk = [start]
        position = {start: 0}
        while walk[-1] not in in_tree:
            current = walk[-1]
            following = randomizer.choice(sorted(graph.neighbors(current)))
            if following in position:
                walk = walk[: position[following] + 1]
                position = {node: index for index, node in enumerate(walk)}
            else:
                position[following] = len(walk)
                walk.append(following)
        for first, second in zip(walk, walk[1:]):
            tree.add_edge(first, second)
            in_tree.add(first)
            in_tree.add(second)
    return tree


def randomized_prim_tree(graph, seed):
    randomizer = random.Random(seed)
    nodes = sorted(graph.nodes)
    root = randomizer.choice(nodes)
    in_tree = {root}
    tree = nx.Graph()
    tree.add_nodes_from(nodes)
    frontier = [(root, neighbor) for neighbor in sorted(graph.neighbors(root))]
    while len(in_tree) < len(nodes):
        if not frontier:
            raise RuntimeError("Prim frontier emptied before spanning the grid.")
        index = randomizer.randrange(len(frontier))
        first, second = frontier[index]
        frontier[index] = frontier[-1]
        frontier.pop()
        if second in in_tree:
            continue
        tree.add_edge(first, second)
        in_tree.add(second)
        frontier.extend(
            (second, neighbor)
            for neighbor in sorted(graph.neighbors(second))
            if neighbor not in in_tree
        )
    return tree


def randomized_kruskal_tree(graph, seed):
    randomizer = random.Random(seed)
    parent = {node: node for node in graph.nodes}
    rank = {node: 0 for node in graph.nodes}

    def find(node):
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    def union(first, second):
        first_root = find(first)
        second_root = find(second)
        if first_root == second_root:
            return False
        if rank[first_root] < rank[second_root]:
            first_root, second_root = second_root, first_root
        parent[second_root] = first_root
        if rank[first_root] == rank[second_root]:
            rank[first_root] += 1
        return True

    tree = nx.Graph()
    tree.add_nodes_from(graph.nodes)
    edges = list(graph.edges)
    randomizer.shuffle(edges)
    for first, second in edges:
        if union(first, second):
            tree.add_edge(first, second)
            if tree.number_of_edges() == graph.number_of_nodes() - 1:
                break
    return tree


def tile_edges(block_row, block_column):
    row = block_row * 2
    column = block_column * 3
    cells = [
        (row, column),
        (row, column + 1),
        (row, column + 2),
        (row + 1, column + 2),
        (row + 1, column + 1),
        (row + 1, column),
    ]
    return list(zip(cells, cells[1:] + cells[:1]))


def rooted_tree_edges(tree):
    root = min(tree.nodes)
    pending = [root]
    seen = {root}
    edges = []
    while pending:
        current = pending.pop(0)
        for neighbor in sorted(tree.neighbors(current)):
            if neighbor in seen:
                continue
            seen.add(neighbor)
            pending.append(neighbor)
            edges.append((current, neighbor))
    if len(seen) != tree.number_of_nodes():
        raise RuntimeError("Input tree is not connected.")
    return edges


def splice_tiles(graph, first_block, second_block, randomizer):
    first_row, first_column = first_block
    second_row, second_column = second_block
    if first_row == second_row:
        left_column = min(first_column, second_column)
        row = first_row * 2
        left_edge = ((row, left_column * 3 + 2), (row + 1, left_column * 3 + 2))
        right_column = left_column + 1
        right_edge = (
            (row, right_column * 3),
            (row + 1, right_column * 3),
        )
        crossing = [
            ((row, left_column * 3 + 2), (row, right_column * 3)),
            ((row + 1, left_column * 3 + 2), (row + 1, right_column * 3)),
        ]
    elif first_column == second_column:
        top_row = min(first_row, second_row)
        column = first_column * 3
        offset = randomizer.randrange(2)
        left_edge = (
            (top_row * 2 + 1, column + offset),
            (top_row * 2 + 1, column + offset + 1),
        )
        right_edge = (
            ((top_row + 1) * 2, column + offset),
            ((top_row + 1) * 2, column + offset + 1),
        )
        crossing = [
            ((top_row * 2 + 1, column + offset), ((top_row + 1) * 2, column + offset)),
            (
                (top_row * 2 + 1, column + offset + 1),
                ((top_row + 1) * 2, column + offset + 1),
            ),
        ]
    else:
        raise RuntimeError("Coarse tree contains a non-grid edge.")
    if not graph.has_edge(*left_edge) or not graph.has_edge(*right_edge):
        raise RuntimeError("Cycle merge tried to remove a missing tile edge.")
    graph.remove_edge(*left_edge)
    graph.remove_edge(*right_edge)
    graph.add_edges_from(crossing)
    if any(graph.degree[node] != 2 for edge in crossing for node in edge):
        raise RuntimeError("Cycle splice did not preserve degree two.")


def refine_tree_to_cycle(tree, rows, columns, seed):
    if rows % 2 or columns % 3:
        raise ValueError("Cycle refinement requires 2x3 tile-aligned dimensions.")
    coarse_rows = rows // 2
    coarse_columns = columns // 3
    if tree.number_of_nodes() != coarse_rows * coarse_columns:
        raise ValueError("Coarse tree size does not match the refined rectangle.")
    graph = nx.Graph()
    graph.add_nodes_from((row, column) for row in range(rows) for column in range(columns))
    for block_row in range(coarse_rows):
        for block_column in range(coarse_columns):
            graph.add_edges_from(tile_edges(block_row, block_column))
    randomizer = random.Random(f"{seed}:tile-splice")
    for first, second in rooted_tree_edges(tree):
        splice_tiles(graph, first, second, randomizer)
    if graph.number_of_nodes() != rows * columns:
        raise RuntimeError("Refinement omitted grid vertices.")
    if graph.number_of_edges() != graph.number_of_nodes():
        raise RuntimeError("Refinement did not produce a cycle edge count.")
    if any(degree != 2 for _, degree in graph.degree):
        raise RuntimeError("Refinement is not 2-regular.")
    if not nx.is_connected(graph):
        raise RuntimeError("Refinement produced disconnected cycles.")
    return graph


def cycle_order(graph):
    start = min(graph.nodes)
    previous = None
    current = start
    order = []
    while True:
        order.append(current)
        neighbors = sorted(graph.neighbors(current))
        following = next(node for node in neighbors if node != previous)
        if following == start:
            break
        previous, current = current, following
    if len(order) != graph.number_of_nodes():
        raise RuntimeError("Cycle traversal did not cover every node once.")
    return order


def cycle_metrics(graph):
    order = cycle_order(graph)
    directions = []
    for index, first in enumerate(order):
        second = order[(index + 1) % len(order)]
        row_delta = second[0] - first[0]
        column_delta = second[1] - first[1]
        directions.append(
            "N" if row_delta == -1 else
            "S" if row_delta == 1 else
            "E" if column_delta == 1 else "W"
        )
    turn_indices = [
        index for index in range(len(directions))
        if directions[index] != directions[index - 1]
    ]
    runs = []
    for index, start in enumerate(turn_indices):
        stop = turn_indices[(index + 1) % len(turn_indices)]
        length = (stop - start) % len(directions)
        runs.append(length or len(directions))
    motifs = [
        "".join(directions[(index + offset) % len(directions)] for offset in range(8))
        for index in range(len(directions))
    ]
    direction_counts = {direction: directions.count(direction) for direction in "NESW"}
    horizontal = direction_counts["E"] + direction_counts["W"]
    vertical = direction_counts["N"] + direction_counts["S"]
    return {
        "turns": len(turn_indices),
        "turn_density": len(turn_indices) / len(order),
        "maximum_straight_run": max(runs),
        "straight_run_histogram": {
            str(length): runs.count(length) for length in sorted(set(runs))
        },
        "distinct_eight_edge_motifs": len(set(motifs)),
        "repeated_eight_edge_motifs": len(motifs) - len(set(motifs)),
        "direction_counts": direction_counts,
        "horizontal_fraction": horizontal / len(directions),
        "vertical_fraction": vertical / len(directions),
    }


def endpoint_cut_counterexample():
    graph = grid_graph(2, 3)
    cycle = refine_tree_to_cycle(nx.grid_2d_graph(1, 1), 2, 3, "endpoint-cut")
    start = (0, 0)
    end = (1, 2)
    path = [(0, 0), (1, 0), (1, 1), (0, 1), (0, 2), (1, 2)]
    path_is_valid = (
        len(path) == graph.number_of_nodes()
        and len(set(path)) == graph.number_of_nodes()
        and all(graph.has_edge(first, second) for first, second in zip(path, path[1:]))
    )
    if not path_is_valid or graph.has_edge(start, end):
        raise RuntimeError("The fixed-endpoint cycle-cut witness is invalid.")
    if (
        cycle.number_of_nodes() != graph.number_of_nodes()
        or cycle.number_of_edges() != graph.number_of_nodes()
        or any(degree != 2 for _, degree in cycle.degree)
        or not nx.is_connected(cycle)
    ):
        raise RuntimeError("The endpoint counterexample cycle is invalid.")
    return {
        "graph": "2x3 undirected simple grid",
        "vertices": graph.number_of_nodes(),
        "cycleExists": True,
        "fixedEndpoints": [start, end],
        "endpointColorsOpposite": sum(start) % 2 != sum(end) % 2,
        "endpointsAdjacent": graph.has_edge(start, end),
        "validHamiltonPath": path,
        "pathVerified": path_is_valid,
        "singleCycleEdgeCutCanProduceEndpoints": cycle.has_edge(start, end),
        "obstruction":
            "deleting one cycle edge makes its two adjacent vertices the path endpoints; the prescribed nonadjacent endpoints cannot result, although a Hamilton path between them exists",
    }


def summarize(samples):
    distances = []
    for first_index, first in enumerate(samples):
        for second in samples[first_index + 1 :]:
            left = first["edges"]
            right = second["edges"]
            distances.append(1 - len(left & right) / len(left | right))
    metrics = [sample["metrics"] for sample in samples]
    run_histogram = {}
    for metric in metrics:
        for length, count in metric["straight_run_histogram"].items():
            run_histogram[length] = run_histogram.get(length, 0) + count
    elapsed = [sample["elapsed_ms"] for sample in samples]
    return {
        "fixedSeeds": [sample["seed"] for sample in samples],
        "samples": len(samples),
        "uniqueEdgeSets": len({tuple(sorted(sample["edges"])) for sample in samples}),
        "pairwiseJaccardEdgeDistance": {
            "mean": statistics.mean(distances),
            "minimum": min(distances),
            "maximum": max(distances),
        },
        "meanTurns": statistics.mean(item["turns"] for item in metrics),
        "meanTurnDensity": statistics.mean(item["turn_density"] for item in metrics),
        "meanMaximumStraightRun": statistics.mean(
            item["maximum_straight_run"] for item in metrics
        ),
        "meanDistinctEightEdgeMotifs": statistics.mean(
            item["distinct_eight_edge_motifs"] for item in metrics
        ),
        "meanRepeatedEightEdgeMotifs": statistics.mean(
            item["repeated_eight_edge_motifs"] for item in metrics
        ),
        "meanHorizontalFraction": statistics.mean(
            item["horizontal_fraction"] for item in metrics
        ),
        "meanVerticalFraction": statistics.mean(
            item["vertical_fraction"] for item in metrics
        ),
        "pooledStraightRunHistogram": {
            length: run_histogram[length] for length in sorted(run_histogram, key=int)
        },
        "meanCycleConstructionMs": statistics.mean(elapsed),
        "maximumCycleConstructionMs": max(elapsed),
    }


def run_algorithm(name, tree_builder, coarse, rows, columns, seed_values):
    samples = []
    for seed in seed_values:
        started = time.perf_counter()
        tree = tree_builder(coarse, seed)
        if tree.number_of_edges() != tree.number_of_nodes() - 1:
            raise RuntimeError(f"{name} did not return a spanning tree.")
        if not nx.is_connected(tree):
            raise RuntimeError(f"{name} returned a disconnected tree.")
        cycle = refine_tree_to_cycle(tree, rows, columns, seed)
        elapsed_ms = (time.perf_counter() - started) * 1000
        samples.append(
            {
                "seed": seed,
                "edges": {tuple(sorted(edge)) for edge in cycle.edges},
                "metrics": cycle_metrics(cycle),
                "elapsed_ms": elapsed_ms,
            }
        )
    return {
        "method": name,
        "resultType": "Hamiltonian cycle; not a valid fixed-endpoint path",
        **summarize(samples),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--rows", type=int, default=38)
    parser.add_argument("--columns", type=int, default=39)
    parser.add_argument("--count", type=int, default=10)
    arguments = parser.parse_args()
    rows = arguments.rows
    columns = arguments.columns
    if arguments.count < 2:
        raise ValueError("At least two fixed seeds are needed for pairwise diversity.")
    coarse = grid_graph(rows // 2, columns // 3)
    seeds = [f"coarse-tree-{index:02d}" for index in range(1, arguments.count + 1)]
    algorithms = [
        ("wilson", wilson_tree),
        ("randomized-prim", randomized_prim_tree),
        ("randomized-kruskal", randomized_kruskal_tree),
    ]
    started = time.perf_counter()
    results = [
        run_algorithm(name, builder, coarse, rows, columns, seeds)
        for name, builder in algorithms
    ]
    output = {
        "evidence": "finite deterministic prototype; each output is a verified cycle, not a maze candidate",
        "graphModel": {
            "coarse": f"{rows // 2}x{columns // 3} undirected simple grid",
            "refined": f"{rows}x{columns} undirected simple grid",
            "tile": "2x3 perimeter Hamiltonian cycle",
            "vertices": rows * columns,
            "cycleEdges": rows * columns,
        },
        "versions": {"python": __import__("sys").version.split()[0], "networkx": nx.__version__},
        "endpointCutCounterexample": endpoint_cut_counterexample(),
        "results": results,
        "totalElapsedMs": (time.perf_counter() - started) * 1000,
    }
    print(json.dumps(output, sort_keys=True))


if __name__ == "__main__":
    main()
