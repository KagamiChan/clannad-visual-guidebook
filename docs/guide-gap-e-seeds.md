# Batch E seeds: Fuuko, Kappei/events-48 and the cold-run bonus rows

This branch is based on merged master `780377e` (the #124 checker audit). It
adds the first reviewed Batch E evidence installment without changing any
checker, guide mapping or axiom. The delivery is a production input change: the
normal cold `clannad-verify --strict-gaps` run appends a fixed set of real,
replayed supplemental tapes before the final report is rebuilt.

## Result

Against the #124 baseline (`3839 PASS, 0 ERROR, 46 EVIDENCE_GAP`):

- **3884 PASS, 0 ERROR, 0 WARN, 1 EVIDENCE_GAP**
- 45 former gaps now PASS; no previously passing row regressed.
- The remaining gap is listed below and is not suppressed or withdrawn.

The merged evidence corpus (the #124 production corpus plus the seventeen
supplemental tapes) reproduces the same `3884 / 0 / 1` status.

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

Yukine repeat route (1):

- `edge yukine/31/p31_box_11_0-p31_box_14_0`

Persistent outcome (1):

- `persistentOutcome 2511:1081/G23`

E5 p30 first-run skips (2):

- `includesSkipped p30_box_7_1`
- `includesSkipped p30_box_12_2`

The overall result also includes the Fujibayashi mapping in #133 and the p60
checker in #135; neither is a seed change.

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
tapes. It contains seventeen compact tapes and no synthetic states or hand-edited
movies. The recordings were replayed on the corrected model after removing only
the old Fuko skill-prompt answers; genuine dialog answers and all other inputs
remain:

- S4 Fuuko traces at zero-based positions 43 and 45 (246 move groups each).
  These real replays also carry the skipped-menu history needed by the three
  Fuuko `includesSkipped`/`choiceRef` rows, so the other 45 Fuuko tapes are not
  imported.
- Two Fuuko 7[3] "replace him" traces that take option 1 at the shared school
  menu, bypassing `seen1511.ss:315`, so `f136=1` and `f144=0` reach
  `seen1517.ss:200`. The existing guards then match as authored; no guide data
  change is made.
- Three Kappei tapes (106, 106 and 104 move groups) derived from the verified
  two-waypoint Kappei playthrough.
- One Yukine repeated-route tape (892 move groups) that re-enters `seen5430`
  and reaches `p31_box_14_0` from the declared `p31_box_11_0` predecessor.
- One G23 tape (540 move groups) whose real fresh-title run reaches
  `seen2511.ss:1080` with `f1123=64` and then writes `G23` at `:1081`.
- One p30 tape from a single fresh-title first run that reaches both
  `seen2511.ss` skip guards; the referenced phone/menu points are in
  `seen0417.ss` and `seen0419.ss`. No guide declaration changes.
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
- `Clannad/SeedTraces.lean`: the seventeen compact tapes.

The audit round-trip test now also saves a scoped corpus, parses it back and
fails if any bundled full-book tape leaked into it, then compares the scoped
live and raw-cache reports. This is the small behavioural regression for the
external `9` vs `23` scoped-corpus reproduction. Every supplemental tape is
replayed by `Corpus.indexTrace`; an illegal action fails the run.

## Remaining gap

The full-book run still reports exactly this row:

- E5: `includesSkipped p51_box_6_1` (the Nagisa branch remains separate work).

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

The combined production-corpus replay produced **3884 PASS, 0 ERROR, 0 WARN,
1 EVIDENCE_GAP**. Against the #124 baseline the key-by-key comparison shows
45 gains, 0 regressions and exactly the remaining row above.
