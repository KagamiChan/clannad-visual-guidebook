# Checker soundness audit for issue #123

This branch is based on merged #121 at `c6d2fcb` and hardens the domain
checkers above the Lean proof kernel. It keeps the section 1 sibling skip/fork
fixes from #121 and adds the master regressions, the shared
validated-certificate boundary and the final-corpus reporting fixes from issue
#123. No Batch E seed or data changes are included.

## Master regressions

- **Same-cursor persistent write and card** (`Clannad/Persistent.lean`).
  `PersistentBinding.goals` now carries an explicit `BindingGoal.mappedCard`
  tag. The write goal always checks its own register-change scope; the card goal
  keeps the prior/skip/exclusion semantics. The tag, not cursor equality,
  selects the checker. `checkOrderedRun` and `completionCut` consume the longest
  prefix of goals proved by one execution, so a write and a card on the same
  physical instruction can be proved by one real change, while two unchanged
  calls of that instruction are rejected. The regression calls a writer
  subroutine twice in one uninterrupted run and checks both `checkPersistent`
  and `completionCut`, plus a single changing call that must pass.
- **School-saved choice with an excluded current option**
  (`Clannad/GuideHistory.lean`, `Clannad/Verify/History.lean`). The
  `usesSchoolSave` branch of `precedingChoice`, the saved certificate `accepts`
  function, and `historyTasks` eligibility now all enforce
  `allowsHistory (excludedOptions c n)`. The regression builds a skipped school
  choice and chooses an excluded option in the current After Story run; the
  domain evidence and the saved skip task both reject it, while the clean run
  passes.
- **Single-arm local agreement** (`Clannad/Hidden.lean`). `localAgreement`
  requires at least two arms; a singleton is an error, not a self-comparison.
- **Zero-option hidden menus and arm distinctness** (`Clannad/Hidden.lean`).
  `walkArmsLoop` returns an error on a menu with no options. `bookArmsAt` and
  `partnerArmsAt` require exactly the declared pair `{0,1}`: duplicate arms are
  rejected, and a partner shot outside that pair is rejected even though it
  would reuse the 6501 route.
- **Completed award suffix and endpoint** (`Clannad/GuideHistory.lean`).
  `completedAward` replays the whole certificate, does not return at the later
  guard, and requires the final state to equal `cert.target`. The regression
  accepts a legal award, rejects a forged endpoint, and rejects an illegal
  suffix.

## Trust gaps

- **Shared validated-certificate boundary** (`Clannad/GuideHistory.lean`).
  `CheckedRun`/`checkRun` replay the certificate history once, then replay only
  its actions from that cut, and require a valid profile and an endpoint equal
  to `cert.target`. `checkRun_sound`, `siblingChoiceCheck_sound`,
  `siblingSkipCheck_sound` and `carryCheck_sound` connect their Bool/Option
  returns to `Reachable` replay facts. `siblingFork`, `siblingSkipCheck` and
  `carryCheck` use the shared boundary.
- **Menu options are replayed, not booked** (`Clannad/Verify/Corpus.lean`,
  `Clannad/Verify/Menus.lean`). `seenChoices : (cursor, option) → trace number`
  is replaced by `choiceHits : (cursor, option) → Hit (trace, cut)`. Coverage,
  discovery and `menuFindings` all use the same `menuChoiceWitness?`, which
  extracts the recorded interval, requires its action to be that option, and
  runs `checkCertificate`. A forged or dangling hit is a gap. A live tape that
  executed only option 0 keeps option 1 as a gap; discovery can add a real
  trace for option 1.
- **Final-corpus reports** (`Clannad/Report.lean`). `checkDomains` no longer
  accepts a discovery/expansion `Downstream` cache. Both `--corpus` and live
  runs recompute groups, strategies, partner arms, menu rows and light
  outcomes from the final corpus, so a stale cache cannot keep a `PASS`.

## Tests

`Checks/Audit.lean` is wired into `clannad-verify --test` and covers every
negative above, plus menu-evidence forgery and a live/raw-cache report
round-trip. The round-trip saves the live corpus, reads it back, and compares
all final-corpus rows, including `hiddenOutcome` rows produced through
`Downstream`.

The four required gates are run on the branch:

```
lake build
lake env lean Axioms.lean
lake exe test-engine
lake exe clannad-verify --test
```

## Verification

The full book on this branch is **3839 PASS, 0 ERROR, 0 WARN, 46
EVIDENCE_GAP**. The key-by-key diff against the corrected #121 report
(`gap-ci-121-reviewed`, merged #121 `c6d2fcb`) is empty: no row changed status,
so no previously passing claim was lost. In particular `conditionRef
p67_box_3_0` and `persistentOutcome 6803:433/G43` remain PASS.

Provenance: the full live `--save-corpus` run and the separate `--corpus`
replay were verified by the lead on code revision `835234d`, whose Lean code is
identical to the delivery head `9b08ed6` (the delta between those revisions is
documentation only), against merged #121 `c6d2fcb`. All 3885 keys are
identical, with 3839 PASS, 0 ERROR and 46 EVIDENCE_GAP, and witness steps
match. Only diagnostic messages differ on 35 rows; no status or step changes.

A scoped live/raw-cache round-trip is part of `--test`.
