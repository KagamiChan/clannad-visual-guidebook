# Batch E seeds: Fuuko and Kappei/events-48 coverage

This branch is based on merged master `780377e` (the #124 checker audit). It
adds the first reviewed Batch E evidence installment without changing any
checker, guide mapping or axiom. The delivery is a production input change: the
normal cold `clannad-verify --strict-gaps` run now starts its global input
exploration from five additional **real, replayed** tapes.

## Result

Against the #124 baseline (`3839 PASS, 0 ERROR, 46 EVIDENCE_GAP`):

- **3862 PASS, 0 ERROR, 0 WARN, 23 EVIDENCE_GAP**
- 23 former gaps now PASS; no previously passing row regressed.
- The 23 remaining gaps are listed below and are not suppressed or withdrawn.

### Gained rows

Fuuko (8):

- `conditionRef p46_box_12_0`
- `choiceRef p46_box_13_0`
- `choiceRef p46_box_13_1`
- `includesSkipped p46_box_13_0`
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

## Inputs and provenance

The five bundled tapes are the compact combined input prepared and independently
checked by the lead:

- S4 Fuuko traces at zero-based positions 43 and 45 from
  `formal/.lake/s4-fuuko-traces.json` (248 move groups each). These two real
  replays also carry the skipped-menu history needed by the three Fuuko
  `includesSkipped`/`choiceRef` rows, so the other 45 Fuuko tapes are not
  imported.
- Three Kappei tapes (110, 110 and 108 move groups) derived from the verified
  two-waypoint Kappei playthrough. The lead replayed `1074 + 3` tapes and
  compared all 3885 `(kind, id)` statuses against #124; the only changes are
  the 23 gains above.

The combined source of truth for this PR is
`formal/.lake/lead-e-release-inputs.json`; `Clannad/SeedTraces.lean` is generated
from exactly those five tapes and contains no synthetic states or hand-edited
movies. The tapes were replayed with the merged #124 binary and with the cold
production path in this branch.

## Production wiring

- `Clannad/Verify/Corpus.lean`: `Corpus.indexTapes` accepts a trace-number
  offset so a second independent tape batch can be merged into one corpus
  without colliding with the seed-block trace numbers.
- `Clannad/Verify/Explore.lean`: `inputCorpus` appends
  `supplementalTraces` and indexes them through `Corpus.indexTrace` **before**
  deriving input profiles. Each tape is therefore replayed from its own title
  entry by the real interpreter; an illegal action fails the run. Their
  decisions then participate in the ordinary input expansion, rather than
  bypassing the checker.
- `Clannad/SeedTraces.lean`: the five compact tapes.

Scoped runs (`--section`, `--only`) and `--test` still use only the distributed
reachability seeds, so this does not enlarge scoped fixtures or weaken any
checker.

## Remaining gaps

The full-book run still reports exactly these 23 rows:

- Kappei/events-48: `edge events/48/p49_box_5_0-p49_return_4_p22`,
  `p49_box_10_1-p49_return_5_p37`, `p49_box_12_0-p49_return_5_p37`,
  `p49_box_13_0-p49_return_5_p37`.
- Gunfight: both `p61_box_15_0/16_0` edges, `conditionRef p60_box_10_2`,
  `choiceRef p60_box_10_3`, `conditionRef p61_box_15_0`,
  `choiceRef p61_box_16_0/16_1`, `includesSkipped p61_box_16_1`.
- Fuuko: `conditionRef p46_box_16_3`, `choiceRef p46_box_17_2/17_3`,
  `includesSkipped p46_box_17_3`.
- E5: `includesSkipped p30_box_7_1`, `includesSkipped p30_box_12_2`,
  `includesSkipped p51_box_6_1`, `edge fujibayashi/34/p35_box_16_0-p35_box_17_0`.
- E1: `edge yukine/31/p31_box_11_0-p31_box_14_0`.
- Persistent outcomes: `2511:1081/G23`, `9999:1002/G42`.

### Event-return investigation

The four events-48 return rows are not reached by the three sufficient Kappei
tapes. The failing return cards declare `seen0424.ss:32` with `taken: false`,
while the passing `_to_` sibling edges and the Kappei route use
`taken: true`; their extra Kappei scope is `seen0425.ss:252 taken: true`.
`p49_return_5_p37` additionally requires both. Direct bounded searches to the
return instruction with that scope combination exhaust their budget at stage
1/2 (`furthest: 1`), while the same return lines are reached on the `taken:
true` branch. This is retained as an outstanding evidence row, not converted to
PASS and not withdrawn.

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

and a fresh `--corpus cold-tapes.json` replay is compared key by key with the
live report. The expected status is `3862 PASS, 0 ERROR, 23 EVIDENCE_GAP`; the
23 remaining rows are the outstanding gaps above.
