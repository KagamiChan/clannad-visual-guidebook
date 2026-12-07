# Formal IR verifier baseline — Phase 2

Read-only baseline captured against the committed snapshot:

```bash
node scripts/verify-script-consistency.ts --json tmp/ir-consistency-report.json
```

- IR: `data/provenance/game-logic-ir.json`, `schemaVersion` 1, build `6751983`
- IR SHA-256: `6068a66517f616091f013daec071bd6bef5299f5406c5a91f1aabd1843bbe18f`
- Guide: 35 sections, 393 menu occurrences, **301 live-choice menus**
- Rule 1 coverage: **301 / 301 live menus match the IR `(scene, line, serial[])` exactly**
- Exit: `0` with zero `ERROR` findings; `WARN` and `EVIDENCE_GAP` remain non-fatal

This file records the measured baseline for review. It is **not** a
suppression ledger: the verifier never reads it, and CI gates on the verifier's
own exit code, which is `1` when any proven `ERROR` remains.

## Counts by rule and level

| Rule | ERROR | WARN | EVIDENCE_GAP | INFO |
| --- | ---: | ---: | ---: | ---: |
| `MENU_BIJECTION` | 0 | 0 | 0 | 21 |
| `UNREACHABLE_EDGE` | 0 | 0 | 79 | 0 |
| `MISSING_GUIDE_EDGE` | 0 | 0 | 717 | 0 |
| `INCOMPATIBLE_ENDING_MERGE` | 0 | 0 | 46 | 17 |
| `POTENTIAL_DUPLICATE_ENDING` | 0 | 0 | 0 | 0 |
| `CONDITION_REF` | 0 | 0 | 178 | 178 |
| **Total** | **0** | **0** | **1020** | **216** |

## Zero-ERROR baseline

The final baseline `ERROR` was `INCOMPATIBLE_ENDING_MERGE` — `nagisa/51`, node
`p55_box_6_0`. The merged ending quit was reached from two anchored choices in
`seen6511` that produce different closing presentations after the last menu
(route-specific monologue/staging before the terminal `title-menu`). The split
now names distinct `渚 Bad Ending 1..3` nodes. A deliberate split of the same
fixture presentations has zero errors, and the fixture mutation suite still
rejects remerging distinct terminal presentations.

## Largest evidence-gap categories

| Code | Count | Why it is a gap, not an ERROR |
| --- | ---: | --- |
| `SUCCESSOR_UNSUPPORTED_WITNESS` | 470 | The successor guard reads a register written before the anchored menu; the live IR has no save/route entry state to prove the incoming value. |
| `SUCCESSOR_TRAVERSAL_INCOMPLETE` | 118 | The path crosses an `opaque` boundary, unresolved call continuation or traversal gap. |
| `REF_NO_DOWNSTREAM_GUARD` | 109 | The referenced choice value is never consulted by a later retained guard. |
| `REF_DEPENDENCE_PARTIAL` | 99 | A condition card references a menu parent, so only a shared derived-register dependence can be proven, not a card-specific guard. |
| `SUCCESSOR_NOT_DETERMINISTIC` | 79 | Some path-invariant branch terminates or retries before a unique next menu; the state-aware walker did not resolve it to one supported site. |
| `REF_CHOICE_OUTCOME_UNPROVEN` | 51 | The referenced choice outcome is not proven consumed by a guide-edge IR guard. |
| `GUIDE_EDGE_FEASIBILITY_LIMIT` | 50 | Guarded feasibility hit the evidence budget, an unsupported external/call value, or an unframed return with an unknown caller. |
| `GUIDE_EDGE_SCENE_END` | 25 | The IR reaches a scene end/title return before the guide edge target. |
| `MERGED_RETRY_QUIT_ENDING_REVIEW` | 19 | Merged retry/return quits need a per-source ending boundary anchor. |
| `SUCCESSOR_CALL_CONTINUATION` | 16 | The successor depends on a `FARCALL` continuation. |

Remaining gaps cover cross-occurrence successors, intervening non-live menus,
ambiguous occurrences, call continuations, and the one explicit p67 condition
witness whose branch target is not proven offline.

The current baseline is **1020** evidence gaps. An unframed Siglus `RETURN` has
an unknown external caller, so it can neither distinguish two merged endings nor
prove a guide edge infeasible. Those paths stop with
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

CI runs the verifier directly against the committed IR and writes the raw JSON
report:

```bash
node scripts/verify-script-consistency.ts --json tmp/ir-consistency-report.json
```

- `0`: zero proven `ERROR`; `WARN` and `EVIDENCE_GAP` do not fail the job.
- `1`: at least one proven `ERROR`, so the job fails.
- `2`: invalid CLI arguments, unreadable input, or an invalid IR, so the job fails.

`node scripts/verify-script-consistency.ts --test` runs as a separate hard
requirement. Its fixture mutations deliberately introduce menu, edge, ending and
IR-structure contradictions, and each must keep failing with exit `1`.
