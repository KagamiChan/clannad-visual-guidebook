"""Query the saved CLANNAD result with Python's standard library."""

import argparse
import gzip
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_title(raw):
    title = json.loads(raw)
    if not isinstance(title, dict) or any(
        type(value) is not int for value in title.values()
    ):
        raise ValueError("A title must be a JSON object with integer register values")
    return {name: value for name, value in title.items() if value}


def encode(encoding, title, field):
    if title.keys() - encoding.keys():
        return None
    bits = set()
    for name, register in encoding.items():
        try:
            code = register["values"].index(title.get(name, 0))
        except ValueError:
            return None
        bits.update(bit for i, bit in enumerate(register[field]) if code >> i & 1)
    return bits


def accepts(nodes, root, bits):
    while root > 1:
        bit, low, high = nodes[root - 2]
        root = high if bit in bits else low
    return root == 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--title", default="{}", type=load_title, help="input title as sparse JSON"
    )
    query = parser.add_mutually_exclusive_group()
    query.add_argument("--site", nargs=2, type=int, metavar=("SCENE", "PC"))
    query.add_argument(
        "--next-title", type=load_title, help="candidate first return as sparse JSON"
    )
    args = parser.parse_args()
    with gzip.open(HERE / "reachability.bdd.json.gz", "rt", encoding="utf-8") as stream:
        graph = json.load(stream)
    encoding, nodes = graph["encoding"], graph["nodes"]
    bits = encode(encoding, args.title, "input_bits")
    reachable = bits is not None and accepts(nodes, graph["title_root"], bits)
    result = {"reachable_title": reachable}
    if args.site is not None:
        data = json.loads((HERE / "reachability.json").read_text(encoding="utf-8"))
        site = next(
            (d for d in data["decisions"] if [d["scene"], d["pc"]] == args.site), None
        )
        result["reachable_before_return"] = bool(
            reachable and site and accepts(nodes, site["guard_root"], bits)
        )
    if args.next_title is not None:
        after = encode(encoding, args.next_title, "output_bits")
        changed = {
            k
            for k in args.title.keys() | args.next_title.keys()
            if args.title.get(k, 0) != args.next_title.get(k, 0)
        }
        result["possible_first_return"] = bool(
            reachable
            and after is not None
            and any(
                changed.issubset(relation["written"])
                and accepts(nodes, relation["root"], bits | after)
                for relation in graph["returns"]
            )
        )
    print(json.dumps(result))


if __name__ == "__main__":
    main()
