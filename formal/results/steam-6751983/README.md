# Reachability results for Steam build 6751983

The search starts at the title screen with an empty store and the default Steam names. It follows every enabled story entry and allows returns to the title screen at legal interrupts and story endings. The set of reachable title stores reached a fixpoint in the exported Lean model.

| Observation | Count |
| --- | ---: |
| Reachable title stores, including the initial empty store | 39,176,337,665 |
| Menus | 309 |
| Dialog prompts | 1 |
| Options across all decision sites, counted by site and option index | 682 |
| Menu options alone | 680 |

Two title stores are distinct if they differ in any global register. Grouped by the mode register `g1007`, there are 179,201 stores in mode 0, 37,659,327,744 in mode 1, 1,441,333,248 in mode 2 and 75,497,472 in mode 3.

## Fuko skill-master boundary

The 24 `@風子スキルマスター` calls in eight scenes store a `$mes_sel` message and call `seen9070` entry `#Z01`. Lines 153–169 of that routine search the message and write the presentation registers `A[0100]` and `A[0200]`. Those registers drive the routine's menu, sound and BGM presentation; no guide-relevant story state reads them.

The supplied build databases were decoded with `siglus-ssu 0.5.9 -d --x`:

```sh
siglus-ssu -d --x game-originals <decoded-dir>
```

The match uses serial column `500`, Japanese column `0` and Chinese column `2`. The 27 serials cover both registers (26 for `A[0100]` alone): each source `@mes_str` serial was compared with the rank serials `17001060`/`17001070` and the nose serial `17001080`. Both language columns agree: `A[0100]` would be ON only at `seen1009.ss:574` and `seen1430.ss:1816`, and OFF at the other 22 calls; `A[0200]` would be ON only at `seen1430.ss:1810`. The compact per-call mapping and the two table digests are in [fuko-skill.json](fuko-skill.json); no message text is retained. The guide model still omits these presentation registers because no guide-relevant observation reads them. This is a projection boundary, not a missing source.

The call is still automatic: the system menu is disabled, the shared routine runs, the system menu is enabled, and `RETURN` reaches the caller. The previous `skill` decision at `seen9070` instruction 2 (line 153) and its two options are gone. The 310 decision sites are 309 menus plus 1 dialog prompt; the 682 options are 680 menu options plus the dialog's two answers.

## Centered Kappei epilogue displays

`seen7600.ss:8861` and `:9656` call `$disp_centering_mojiobj` with message serials `11030050` and `11032270`. `_system_adv.ss:800` creates a centered string object for each call. The supplied `text11.dbs` has non-empty Japanese and Simplified Chinese entries for both serials, so each line is reader-visible rather than a source-only fallback.

The compiled model emits each call as one advance-only `.event (.centered serial)`. Using the seed-free path in `Clannad.Generated.EndingSegments`, `Checks.centeredDisplayRegression` replays `displayParts` from the fresh default-name title to `displayExit.state`. It then replays `epilogueParts` to the title state `epilogue.exit.state`, observing both displays in source order with the system menu disabled. Every action in this epilogue is an advance. The compact record includes the model hash and the `text11.dbs` digest. [centered-display.json](centered-display.json)

## Query the results

Run these commands from this directory with Python 3. The query script uses the standard library. Omitting `--title` selects the initial empty store. To supply another store, pass its global registers as a JSON object. Omitted registers have value zero.

```sh
python query.py --site 414 276
python query.py --site 6803 26
python query.py --title '{}' --next-title '{"g20":1}'
```

A site is identified by its scene number and its zero-based instruction index within that scene. The first query returns true for reachability before the next title return. The second returns false from the empty store. That menu, on script line 48 of scene 6803, is reachable before the next return from 226,492,416 other reachable title stores. The third query asks whether a story entry from the supplied store can first return to the title screen with exactly the specified register values.

## Files

- The decision list gives the model hash and closure status. This model is `sha256:9fcc5ed494dad9c9beebc7eba9a91e3b1f8a31ba3546c55e8aec64815f7678fb`. Each decision records its script line, location, input type, option indices, number of eligible starting title stores and the root of its starting condition in the decision diagram. [reachability.json](reachability.json)
- The compressed binary decision diagram stores the exact title set, the starting condition for each decision and 17 groups of first-return transitions. Node IDs 0 and 1 denote false and true. For ID `i >= 2`, `nodes[i-2]` contains the bit index, false child and true child. A register value is encoded by its index in `values`, with bits listed least significant first. Each relation's `written` list identifies registers with explicit outputs. Other registers retain their input values. [reachability.bdd.json.gz](reachability.bdd.json.gz)
- The query script reads both files and runs on Windows and Linux. [query.py](query.py)
- The Fuko skill-master check records the 24 source calls, the decoded true/false flags for `A[0100]` and `A[0200]`, and the `text04.dbs`/`text17.dbs` digests without message text. [fuko-skill.json](fuko-skill.json)
- The centered-display check records the two scene 7600 source lines and serials, the `text11.dbs` digest, and both stages of the replay from the fresh title through the Kappei epilogue. No message text is retained. [centered-display.json](centered-display.json)

## Reproduce and verify

Run the following commands from the repository root using the project's pinned Lean toolchain, Python 3.10 or later on Linux, and BuDDy. On Debian, `libbdd0c2` provides `libbdd.so.0`. Use `--lib` to specify an alternate library path.

```sh
mkdir -p formal/.lake/q134
(cd formal && lake build Clannad.Generated.Program Clannad.Presentation Clannad.Replay && lake env lean --run ExportModel.lean > .lake/q134/model.stream)
python3 tools/symbolic_reachability.py formal/.lake/q134/model.stream formal/results/steam-6751983/reachability.json
```

The generator computes register transitions from story entry to first title return and the starting conditions for reaching each decision. It applies the transitions starting from the all-zero store. The fifth sweep added no new title stores. A sweep may apply several transitions in succession, so it can cover multiple playthroughs.

- At decision depth 12, the symbolic search and the local SQLite check both reported 128 depth/site records, 200 depth/option records and seven title stores.
- The full closed search finished after five sweeps in 96 seconds with a 316 MB maximum resident set, using BuDDy 2.4. The reachable-title count stayed at 39,176,337,665 and the search again produced 17 grouped return relations.
- Prior-model validation (`sha256:aff41d147dd69ec1258bd94efc38df8fb3918101d4b05ed6fa4d4313f2660229`): on five small models, the searches agreed on every site, option, title and first-return pair, including cases with loops, repeated interrupts and title re-entry.
- Prior-model validation (`sha256:aff41d147dd69ec1258bd94efc38df8fb3918101d4b05ed6fa4d4313f2660229`): closure under the 11,041 original relations and closure under the 17 grouped relations produced identical title diagrams node for node and identical option coordinates. A separate reader recounted the titles and confirmed membership of all 15,627 concrete replay samples.

These results describe reachability in the model. The guide verifier starts with certified unlock and ending segments and searches reachable entries for witnesses. Choice sequences and text presentations are checked by replay in the VM.
