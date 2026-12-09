# Reachability results for Steam build 6751983

The search starts at the title screen with an empty store and the default Steam names. It follows every enabled story entry and allows returns to the title screen at legal interrupts and story endings. The set of reachable title stores reached a fixpoint in the exported Lean model.

| Observation | Count |
| --- | ---: |
| Reachable title stores, including the initial empty store | 39,176,337,665 |
| Menus | 309 |
| Dialog prompts | 1 |
| Skill input prompts | 1 |
| Options across all decision sites, counted by site and option index | 684 |
| Menu options alone | 680 |

Two title stores are distinct if they differ in any global register. Grouped by the mode register `g1007`, there are 179,201 stores in mode 0, 37,659,327,744 in mode 1, 1,441,333,248 in mode 2 and 75,497,472 in mode 3.

## Query the results

Run these commands from this directory with Python 3. The query script uses the standard library. Omitting `--title` selects the initial empty store. To supply another store, pass its global registers as a JSON object. Omitted registers have value zero.

```sh
python query.py --site 414 276
python query.py --site 6803 26
python query.py --title '{}' --next-title '{"g20":1}'
```

A site is identified by its scene number and its zero-based instruction index within that scene. The first query returns true for reachability before the next title return. The second returns false from the empty store. That menu, on script line 48 of scene 6803, is reachable before the next return from 226,492,416 other reachable title stores. The third query asks whether a story entry from the supplied store can first return to the title screen with exactly the specified register values.

## Files

- The decision list gives the model hash and closure status. Each decision records its script line, location, input type, option indices, number of eligible starting title stores and the root of its starting condition in the decision diagram. [reachability.json](reachability.json)
- The compressed binary decision diagram stores the exact title set, the starting condition for each decision and 17 groups of first-return transitions. Node IDs 0 and 1 denote false and true. For ID `i >= 2`, `nodes[i-2]` contains the bit index, false child and true child. A register value is encoded by its index in `values`, with bits listed least significant first. Each relation's `written` list identifies registers with explicit outputs. Other registers retain their input values. [reachability.bdd.json.gz](reachability.bdd.json.gz)
- The query script reads both files and runs on Windows and Linux. [query.py](query.py)

## Reproduce and verify

Run the following commands from the repository root using the project's pinned Lean toolchain, Python 3.10 or later on Linux, and BuDDy. On Debian, `libbdd0c2` provides `libbdd.so.0`. Use `--lib` to specify an alternate library path.

```sh
mkdir -p formal/.lake/q134
(cd formal && lake build Clannad.Generated.Program && lake env lean --run ExportModel.lean > .lake/q134/model.stream)
python3 tools/symbolic_reachability.py formal/.lake/q134/model.stream formal/results/steam-6751983/reachability.json
```

The generator computes register transitions from story entry to first title return and the starting conditions for reaching each decision. It applies the transitions starting from the all-zero store. The fifth sweep added no new title stores. A sweep may apply several transitions in succession, so it can cover multiple playthroughs.

- At decision depth 12 on the full model, the symbolic search matched the SQLite search on all 128 depth/site records, 200 depth/option records and seven title stores.
- On five small models, the searches agreed on every site, option, title and first-return pair, including cases with loops, repeated interrupts and title re-entry.
- On the full model, closure under the 11,041 original relations and closure under the 17 grouped relations produced identical title diagrams node for node and identical option coordinates. A separate reader recounted the titles and confirmed membership of all 15,627 concrete replay samples.

These results describe reachability in the model. Guide claims about a particular choice sequence or text presentation still require the corresponding trace checks.
