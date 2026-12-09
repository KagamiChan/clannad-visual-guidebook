# Batch E seeds: Fuuko, Kappei/events-48 and the cold-run bonus rows

This branch is based on merged master `780377e` (the #124 checker audit). It
adds the first reviewed Batch E evidence installment without changing any
checker, guide mapping or axiom. The delivery is a production input change: the
normal cold `clannad-verify --strict-gaps` run appends a fixed set of real,
replayed supplemental tapes before the final report is rebuilt.

## Result

Against the #124 baseline (`3839 PASS, 0 ERROR, 46 EVIDENCE_GAP`):

- **3877 PASS, 0 ERROR, 0 WARN, 8 EVIDENCE_GAP**
- 38 former gaps now PASS; no previously passing row regressed.
- The 8 remaining gaps are listed below and are not suppressed or withdrawn.

The merged evidence corpus (the #124 production corpus plus the fourteen
supplemental tapes) reproduces the same `3877 / 0 / 8` status.

### Gained rows

Fuuko (12):

- `conditionRef p46_box_12_0`
- `choiceRef p46_box_13_0`
- `choiceRef p46_box_13_1`
- `includesSkipped p46_box_13_0`
- `conditionRef p46_box_16_3`
- `choiceRef p46_box_17_2`
- `choiceRef p46_box_17_3`
- `includesSkipped p46_box_17_3`
- `conditionRef p46_box_18_0`
- `choiceRef p46_box_19_0`
- `choiceRef p46_box_19_1`
- `includesSkipped p46_box_19_0`

Kappei / events-48 (15):

- `conditionRef p37_box_1_0`
- `edge kappei/37/p37_box_1_0-p37_box_2_0`
- `edge kappei/37/p37_box_2_0-p37_box_3_0`
- `edge kappei/37/p37_box_3_0-p37_box_4_0`
- `edge kappei/37/p37_box_3_0-p37_box_4_1`
- `edge kappei/37/p37_box_4_0-p37_box_5_0`
- `edge kappei/37/p37_box_4_1-p37_box_7_0`
- `edge kappei/37/p37_box_5_0-p37_box_7_0`
- `choiceRef p37_box_2_0`
- `choiceRef p37_box_2_1`
- `includesSkipped p37_box_2_1`
- `jump p37_box_5_0 → p49_box_9_0`
- `jump p49_return_5_p37 → p37_box_5_0`
- `edge events/48/p49_box_14_0-p49_return_5_p37`
- `edge events/48/p49_box_15_0-p49_return_5_p37`

Cold-exploration bonus rows (11):

- `edge events/48/p49_box_5_0-p49_return_4_p22`
- `edge events/48/p49_box_10_1-p49_return_5_p37`
- `edge events/48/p49_box_12_0-p49_return_5_p37`
- `edge events/48/p49_box_13_0-p49_return_5_p37`
- `edge gunfight/59/p61_box_15_0-p61_box_16_0`
- `edge gunfight/59/p61_box_16_0-p61_box_17_0`
- `conditionRef p61_box_15_0`
- `choiceRef p61_box_16_0`
- `choiceRef p61_box_16_1`
- `includesSkipped p61_box_16_1`
- `persistentOutcome 9999:1002/G42`

## Inputs and provenance

`Clannad/SeedTraces.lean` is the durable, reviewed source of the supplemental
tapes. It contains fourteen compact tapes and no synthetic states or hand-edited
movies:

- S4 Fuuko traces at zero-based positions 43 and 45 (248 move groups each).
  These real replays also carry the skipped-menu history needed by the three
  Fuuko `includesSkipped`/`choiceRef` rows, so the other 45 Fuuko tapes are not
  imported.
- Two Fuuko 7[3] "replace him" traces that take option 1 at the shared school
  menu, bypassing `seen1511.ss:315`, so `f136=1` and `f144=0` reach
  `seen1517.ss:200`. The existing guards then match as authored; no guide data
  change is made.
- Three Kappei tapes (110, 110 and 108 move groups) derived from the verified
  two-waypoint Kappei playthrough.
- Seven accepted cold-exploration witnesses (one trace each for the four
  events-48 returns, the two gunfight edges, the gunfight choice/skip/condition
  rows and `9999:1002/G42`; some of these rows share a trace). They were
  selected from the cold run's final replayed corpus after the accepted
  witnesses were identified by the normal proof index.

The lead independently replayed the union of the #124 production corpus and the
cold corpus and compared all `(kind, id)` statuses: that union is
`3873 PASS, 0 ERROR, 12 EVIDENCE_GAP`, with no false PASS and no regression.
The two Fuuko 7[3] tapes were then verified separately on current tracked data,
turning the four remaining Fuuko rows into PASS. This branch reproduces the
combined `3873 + 4` result through the normal cold production entry point.

## Production wiring

- `Clannad/Verify/Corpus.lean`: `Corpus.indexTapes` accepts a trace-number
  offset so the supplemental batch can be merged into the same corpus with
  global trace numbering.
- `Clannad/Report.lean`: after ordinary input/worklist discovery, the verifier
  indexes `supplementalTraces` at `db.traces.size`, merges the batch and rebuilds
  the report proof index from that final snapshot. `mergeTrace` on an empty
  batch is a no-op, so `supplementalTraces` may stay empty. This preserves the
  original #124 search ordering and all of its passing rows while adding the
  checked evidence tapes.
- The existing `global` flag (`only.isNone && sectionId.isNone`) gates the
  append, so scoped `--section`/`--only` runs and `--test` keep the original
  seed-only start.
- `Clannad/SeedTraces.lean`: the fourteen compact tapes.

The audit round-trip test now also saves a scoped corpus, parses it back and
fails if any bundled full-book tape leaked into it, then compares the scoped
live and raw-cache reports. This is the small behavioural regression for the
external `9` vs `23` scoped-corpus reproduction. Every supplemental tape is
replayed by `Corpus.indexTrace`; an illegal action fails the run.

## Remaining gaps

The full-book run still reports exactly these 8 rows:

- Gunfight: `conditionRef p60_box_10_2`, `choiceRef p60_box_10_3`.
- E5: `includesSkipped p30_box_7_1`, `includesSkipped p30_box_12_2`,
  `includesSkipped p51_box_6_1`, `edge fujibayashi/34/p35_box_16_0-p35_box_17_0`.
- E1: `edge yukine/31/p31_box_11_0-p31_box_14_0`.
- Persistent outcome: `2511:1081/G23`.

### Gunfight `p60` mapping finding

`conditionRef p60_box_10_2` / `choiceRef p60_box_10_3` are not a search-budget
problem. Both arms of the currently mapped fork reach `444:37` with `f307=1`:
index 1 at the mapped menu `seen3424:1483` is not the last bento-refusal chance,
because the other arm goes through `424:908 f307==0` → `3425:484` (default
index 0) → `f307=1` at `3425:688` → `444`. The existing `checkFork` therefore
correctly reports that the two arms do not produce opposite guard outcomes.
The evidence points to a book mapping error, not a checker gap: the card should
be remapped to a genuinely forkable card in the `fujibayashi/34` `3425:484`
family, or the two references should be explicitly withdrawn. This PR leaves
the rows as gaps and does not weaken `checkFork`.

## Verification

Local gates on this head:

```
lake build
lake env lean Axioms.lean
lake exe test-engine
lake exe clannad-verify --test
```

The full cold run is:

```
lake exe clannad-verify --strict-gaps --json verification.json \
  --save-corpus cold-tapes.json
```

The cold run on this head finished in 4m19s with 1027 ordinary discovery
replays and produced **3877 PASS, 0 ERROR, 0 WARN, 8 EVIDENCE_GAP**. A fresh
`--corpus` replay of the saved final corpus produced the same status, and
`clannad-verify diff` reported no key changes. Against the #124 baseline the
key-by-key comparison shows 38 gains, 0 regressions and exactly the 8 remaining
rows above.
