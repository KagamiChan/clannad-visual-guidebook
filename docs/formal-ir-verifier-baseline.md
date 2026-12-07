# Formal IR verifier baseline — Phase 2 (PR 2)

Read-only baseline captured against the committed snapshot:

```bash
node scripts/verify-script-consistency.ts --json tmp/ir-consistency-report.json
```

- IR: `data/provenance/game-logic-ir.json`, `schemaVersion` 1, build `6751983`
- IR SHA-256: `6068a66517f616091f013daec071bd6bef5299f5406c5a91f1aabd1843bbe18f`
- Guide: 35 sections, 393 menu occurrences, **301 live-choice menus**
- Rule 1 coverage: **301 / 301 live menus match the IR `(scene, line, serial[])` exactly**
- Exit: `1` because one real `ERROR` remains until PR 4 splits that ending

This file records the measured baseline for review. It is **not** a
suppression ledger: the verifier never reads it, and Phase 2 accepts exit `1`
only when a fresh report is parseable and its `counts.error` agrees with the
process exit code.

## Counts by rule and level

| Rule | ERROR | WARN | EVIDENCE_GAP | INFO |
| --- | ---: | ---: | ---: | ---: |
| `MENU_BIJECTION` | 0 | 0 | 0 | 21 |
| `UNREACHABLE_EDGE` | 0 | 0 | 79 | 0 |
| `MISSING_GUIDE_EDGE` | 0 | 0 | 717 | 0 |
| `INCOMPATIBLE_ENDING_MERGE` | 1 | 0 | 31 | 0 |
| `POTENTIAL_DUPLICATE_ENDING` | 0 | 0 | 0 | 0 |
| `CONDITION_REF` | 0 | 0 | 65 | 102 |
| **Total** | **1** | **0** | **892** | **123** |

## The single baseline ERROR

`INCOMPATIBLE_ENDING_MERGE` — `nagisa/51`, node `p55_box_6_0`.

The merged ending quit is reached from two anchored choices in `seen6511` that
produce different closing presentations after the last menu (route-specific
monologue/staging before the terminal `title-menu`). The manual §1.5 E plan
already names `nagisa/51` for three neutral `渚 Bad Ending 1..3` nodes; splitting
this quit is PR 4 work. A deliberate split of the same fixture presentations has
zero errors, and remerging them is rejected by the mutation suite.

## Largest evidence-gap categories

| Code | Count | Why it is a gap, not an ERROR |
| --- | ---: | --- |
| `SUCCESSOR_UNSUPPORTED_WITNESS` | 470 | The successor guard reads a register written before the anchored menu; the live IR has no save/route entry state to prove the incoming value. |
| `SUCCESSOR_TRAVERSAL_INCOMPLETE` | 118 | The path crosses an `opaque` boundary, unresolved call continuation or traversal gap. |
| `REF_DEPENDENCE_PARTIAL` | 99 | A condition card references a menu parent, so only a shared derived-register dependence can be proven, not a card-specific guard. |
| `SUCCESSOR_NOT_DETERMINISTIC` | 79 | Some path-invariant branch terminates or retries before a unique next menu; the state-aware walker did not resolve it to one supported site. |
| `GUIDE_EDGE_FEASIBILITY_LIMIT` | 50 | Guarded feasibility hit the evidence budget, an unsupported external/call value, or an unframed return with an unknown caller. |
| `REF_NO_DOWNSTREAM_GUARD` | 47 | The referenced choice value is never consulted by a later retained guard. |
| `GUIDE_EDGE_SCENE_END` | 25 | The IR reaches a scene end/title return before the guide edge target. |
| `MERGED_RETRY_QUIT_ENDING_REVIEW` | 20 | Merged retry/return quits need a per-source ending boundary anchor. |
| `ENDING_TERMINAL_UNPROVEN` | 11 | A merged terminal quit has no complete single-presentation anchored trace. |
| `IR_MENU_WITHOUT_LIVE_ANCHOR` | 21 | Real IR menus (mostly system/event menus) have no live-choice guide anchor; informational. |

Remaining gaps cover cross-occurrence successors, intervening non-live menus,
ambiguous occurrences, call continuations, and the one explicit p67 condition
witness whose branch target is not proven offline.

The measured numbers moved from the first Phase 2 candidate after menu dispatch
was resolved from actual post-menu state (intervening assignments, F1089
canonicalization and opaque boundaries) and initial register domains were keyed
canonically. That removed unproven successor witnesses without manufacturing new
ERRORs; preserving explicit JUMP entries removed 5 more.

The current baseline is **892** evidence gaps: the previous 863 plus 29
unframed-return uncertainties. An unframed Siglus `RETURN` has an unknown
external caller, so it can neither distinguish two merged endings nor prove a
guide edge infeasible. Those paths now stop with
`unframed-return-caller-unknown` (`ENDING_TERMINAL_UNPROVEN` or
`GUIDE_EDGE_FEASIBILITY_LIMIT`) instead of being treated as complete terminal
evidence.

## What this baseline does not claim

- Absence of a `MISSING_GUIDE_EDGE` ERROR is not a completeness proof for paths
  whose required state comes from a save or an earlier route segment. Those are
  `EVIDENCE_GAP`.
- The IR omits dialogue text and exact interior serial-to-line mapping inside a
  coalesced `nar` span. Ending witnesses therefore use span first/last/count and
  the serial-list hash; an interior serial is `unresolved`, never guessed.
- `opaque` boundaries (system dialogs/minigame loops) invalidate downstream
  state witnesses instead of producing false errors.
- Guide condition cards have no script anchor of their own. Rule 4 proves exact
  choice values only for an exact `choiceRef`; parent-card `conditionRef`s stay
  partial.
- Ending edge witnesses must be reachable from the exact source choice under its
  guard state, in the claimed scene, with the full line/serial/asset identity.
  Endpoint-only or path-insensitive matches are rejected.

## Phase 2 CI policy

`scripts/check-verifier-baseline.ts` removes any stale report, runs the
verifier programmatically (so exceptions propagate), and requires:

- exit `0` or `1` (never `2`),
- a fresh, parseable `§1.5 B` report,
- `counts.error + counts.warn + counts.evidenceGap + counts.info === findings.length`,
- exit `1` **iff** `counts.error > 0`.

`node scripts/verify-script-consistency.ts --test` remains a hard failure. Once
PR 4 clears the one ERROR, the wrapper can be replaced by the plain verifier and
the `0 ERROR` gate becomes active.
