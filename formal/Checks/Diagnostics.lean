import Clannad.Report
import Clannad.Verify.Worklist
import Clannad.Verify.Menus

namespace Clannad.Verify
open Generated Solver Lean

private def expect (ok : Bool) (message : String) : IO Unit :=
  unless ok do throw (IO.userError message)

/-- The expansion and hidden pop budgets are separate stops. A straight run
without branch expansion must report the pop cut, while a menu immediately
reports the expansion cut. -/
private def searchLimitTest : IO Unit := do
  let goal : Observation := ⟨⟨1,200⟩,some .advance,none,none,0⟩
  let rows := ((List.range 200).map fun i => (⟨i+1,.set ⟨.g,(i % 49)⟩ (.lit 1)⟩ : Instr)).toArray
  let code := Code.flat (rows.push ⟨201,.returnmenu⟩)
  let p : Program := ⟨[Scene.mk 1 #[] code],#[⟨1,1,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let graph := buildGraph p #[goal]
  let ret := graph.returnDistances
  let slices := prepare graph ret #[goal]
  let start : Path := {state := {cursor := some ⟨1,0⟩}}
  let report := searchSlices p graph ret #[goal] slices #[start] 0
  expect report.hitPoppedLimit "a long straight search did not report the popped budget"
  expect (!report.hitExpandedLimit) "the popped cut was misreported as the expansion budget"
  expect (report.furthest == 0) "a popped search claimed an unobserved stage"

  let menuCode := Code.flat #[⟨10,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,⟨11,.returnmenu⟩]
  let menuProgram : Program := ⟨[Scene.mk 2 #[] menuCode],#[⟨1,2,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let menuGoal : Observation := ⟨⟨2,0⟩,some (.choose 0),none,none,0⟩
  let menuGraph := buildGraph menuProgram #[menuGoal]
  let menuRet := menuGraph.returnDistances
  let menuSlices := prepare menuGraph menuRet #[menuGoal]
  let menuStart : Path := {state := {cursor := some ⟨2,0⟩}}
  let menuReport := searchSlices menuProgram menuGraph menuRet #[menuGoal] menuSlices #[menuStart] 0
  expect menuReport.hitExpandedLimit "a branching search did not report the expansion budget"
  expect (!menuReport.hitPoppedLimit) "the expansion cut was misreported as the popped budget"

  let missingGoal : Observation := ⟨⟨99,0⟩,some .advance,none,none,0⟩
  let (missingSlices,reason) := prepareChecked menuGraph menuRet #[missingGoal]
  expect missingSlices.isEmpty "a missing goal still prepared slices"
  expect (reason.isSome) "a missing goal lost its reason"
  let missingReport := searchSlices menuProgram menuGraph menuRet #[missingGoal] missingSlices #[menuStart] 0
  expect missingReport.missingGoal "a missing goal was silently exhausted"
  expect (missingReport.exhausted == 0) "a missing goal claimed roots were tried"

private def searchDiagTest : IO Unit := do
  let report : SearchReport := {
    result := .limit 3 2
    exhausted := 0
    rejected := #[true,true]
    goalCount := 5
    furthest := 2
    expanded := 3
    checkerRejections := 7 }
  let diag := SearchDiag.ofReport report 2 4
    (sampleRejection := some "direct checker text") (checker := some "edge")
  expect (diag.checkerRejections == 7) "actual checker rejections were replaced by rejected roots"
  expect (diag.maxStage == (2,5)) "maxStage did not keep stage and that plan's goal count"
  expect (diag.expandedStates == 3) "expanded states were folded into the stage denominator"
  expect (diag.indexedHitsTried == 4 && diag.rootsTried == 1) "roots or indexed tries were misreported"
  let other : SearchDiag := {
    hitPoppedLimit := true
    maxStage := (4,9)
    sampleRejection := some "other checker text"
    checker := some "jump" }
  let merged := diag.merge other
  expect (merged.maxStage == (4,9)) "merged maxStage mixed stage and goal count from different plans"
  expect (merged.sampleRejection == some "direct checker text" &&
    merged.checker == some "edge") "sample rejection and checker attribution came from different rejections"
  let reversed := other.merge diag
  expect (reversed.maxStage == (4,9) && reversed.sampleRejection == some "other checker text" &&
    reversed.checker == some "jump") "merged sample/checker pair was split"
  let missing : SearchReport := { result := .exhausted, exhausted := 0, rejected := #[], missingGoal := true }
  let missingDiag := SearchDiag.ofReport missing 5 0
  expect (missingDiag.rootsTried == 0 && missingDiag.missingGoal) "a missing goal claimed attempt roots"
  let emptyDiag : SearchDiag := {}
  let zeroWithGoal : SearchDiag := { maxStage := (0,4) }
  expect ((emptyDiag.merge zeroWithGoal).maxStage == (0,4) &&
    (zeroWithGoal.merge emptyDiag).maxStage == (0,4))
    "merged maxStage discarded a real (0,N) plan pair"
  let extractDiag : SearchDiag := {
    sampleRejection := some "unknown trace"
    sampleSource := some "replay/extract" }
  let fromExtract := extractDiag.merge diag
  expect (fromExtract.sampleRejection == some "unknown trace" &&
    fromExtract.sampleSource == some "replay/extract" && fromExtract.checker.isNone)
    "extract sample was attributed to a task checker or lost its source"

/-- The replay pipeline must keep an extract error as a real sample while a
Bool-only rejection counts as a checker rejection without inventing a reason. -/
private def replayDiagnosticsTest : IO Unit := do
  let menuCode := Code.flat #[⟨10,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,⟨11,.returnmenu⟩]
  let p : Program := ⟨[Scene.mk 4 #[] menuCode],#[⟨1,4,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let some root := ({} : Path).step p (.enter 0) | throw (IO.userError "missing replay entry")
  let some chosen := root.step p (.choose 0) | throw (IO.userError "missing replay arm")
  let some ended := chosen.step p .advance | throw (IO.userError "missing replay ending")
  let mut db : Corpus := {}
  db ← IO.ofExcept (db.add p {} ended)
  let task : String → Hit → (Certificate → Bool) → Task := fun id hit accepts => {
    key := ("edge",id)
    plans := ([] : List (List Observation))
    covered := fun _ => false
    accepts
    indexed := some fun _ => #[hit] }
  let badTask := task "badReplay" ⟨0,1,999⟩ (fun _ => false)
  let (_,badDiags) ← replayProofsDetailed p #[badTask] db
  let bad := badDiags[badTask.reportKey]?.getD {}
  expect (bad.sampleRejection == some "unknown trace" && bad.sampleSource == some "replay/extract")
    "extract error lost its real text or source"
  expect (bad.checkerRejections == 0 && bad.checker.isNone)
    "extract error was counted or attributed as a task checker rejection"
  expect (diagNote bad == some "candidate replay/extract failed: unknown trace")
    "the report note dropped the real extract error"
  let boolTask := task "boolReplay" ⟨0,1,0⟩ (fun _ => false)
  let (_,boolDiags) ← replayProofsDetailed p #[boolTask] db
  let boolDiag := boolDiags[boolTask.reportKey]?.getD {}
  expect (boolDiag.checkerRejections == 1 && boolDiag.sampleRejection.isNone)
    "a Bool-only rejection invented a reason or was not counted"
  expect (boolDiag.checker == some "edge") "a Bool-only rejection lost its checker identity"

/-- Compare fresh replay against the actual memoized pass across corpus changes. -/
private def replayMemoTest : IO Unit := do
  let code := Code.flat #[⟨10,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,⟨11,.returnmenu⟩]
  let p : Program := ⟨[Scene.mk 4 #[] code],#[⟨1,4,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let arm := fun i => Trace.mk .steamDefault #[(.enter 0,1),(.choose i,1)]
  let a : Hit := ⟨1,2,0⟩
  let b : Hit := ⟨1,2,1⟩
  let key := ("edge","memo replay")
  let task : Task := {
    key, plans := [], covered := fun _ => false
    accepts := fun cert => cert.actions == [.choose 1]
    indexed := some fun db => db.jumps[key]?.getD #[] }
  let db := fun (traces : Array Trace) (hits : Array Hit) =>
    ({traces, jumps := ({} : Std.HashMap (String × String) (Array Hit)).insert key hits} : Corpus)
  let comparePass := fun (run : Corpus → IO (Proved × Std.HashMap (String × String) SearchDiag))
      (task : Task) (snapshot : Corpus) (witness : Option Nat) => do
    let (cached,diags) ← run snapshot
    let (fresh,reference) ← replayProofsDetailed p #[task] snapshot
    let hit := fun (m : Proved) => m[key]?.map fun h => (h.trace,h.start,h.stop)
    let diag := fun (m : Std.HashMap (String × String) SearchDiag) =>
      let d := m[key]?.getD {}
      (d.indexedHitsTried,d.checkerRejections,d.sampleRejection,d.sampleSource,d.checker)
    expect (cached[key]?.map (·.trace) == witness && hit cached == hit fresh &&
      diag diags == diag reference) "memoized replay changed the witness or diagnostics"
  let traces := #[arm 0,arm 1]
  let run ← newProofReplay p #[task]
  comparePass run task (db traces #[a]) none
  comparePass run task (db traces #[a,b]) (some 1) -- A negative list grew.
  comparePass run task (db traces #[b,a]) (some 1) -- Earlier rejection removed.
  comparePass run task (db traces #[b]) (some 1) -- Suffix outside the checked prefix.
  comparePass run task (db (traces.push (arm 1)) #[⟨1,2,2⟩,b]) (some 2)
  comparePass run task (db #[arm 0,arm 0,arm 0] #[⟨1,2,2⟩,b]) none -- Same hit, different tape.
  let missing ← newProofReplay p #[task]
  comparePass missing task (db #[arm 0] #[b]) none
  comparePass missing task (db traces #[b]) (some 1) -- The formerly unknown trace exists.
  let changed := {task with accepts := fun _ => false}
  let next ← newProofReplay p #[changed] -- Same key and hits, new declaration.
  comparePass next changed (db traces #[b]) none
  let sibling := {task with
    key := ("edge","sibling"), reportKey := key,
    accepts := fun _ => false, indexed := some fun _ => #[b] }
  let shared ← newProofReplay p #[task,sibling]
  let snapshot := db traces #[b]
  discard <| shared snapshot
  let (proofs,diags) ← shared snapshot
  let diag := diags[key]?.getD {}
  expect (proofs.contains key && !proofs.contains sibling.key && diag.indexedHitsTried == 2 &&
    diag.checkerRejections == 1)
    "memoized tasks sharing a report row lost a witness or merged diagnostics"

/-- A saved corpus arm group missing one option must keep the real seen/arity
text, and the strategy gate must attach a checker error instead of discarding it. -/
private def menusDiagnosticsTest : IO Unit := do
  let menuCode := Code.flat #[⟨10,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,⟨11,.returnmenu⟩]
  let p : Program := ⟨[Scene.mk 3 #[] menuCode],#[⟨1,3,.lit 1⟩],⟨.g,0⟩,#[],#[]⟩
  let some root := ({} : Path).step p (.enter 0) | throw (IO.userError "missing menu entry")
  let some chosen := root.step p (.choose 0) | throw (IO.userError "missing menu arm")
  let some ended := chosen.step p .advance | throw (IO.userError "missing arm ending")
  let mut db : Corpus := {}
  db ← IO.ofExcept (db.add p {} ended)
  match savedArms p db root .title none true with
  | .ok _ => throw (IO.userError "savedArms accepted an incomplete arm group")
  | .error message =>
    expect ((message.splitOn "1/2").length > 1) s!"savedArms hid the missing branch counts: {message}"
    let hiddenLine := hiddenMenuMessage false (some message)
    expect ((hiddenLine.splitOn "no checked downstream comparison").length > 1 &&
      (hiddenLine.splitOn "1/2").length > 1)
      "an ordinary hiddenMenu GAP dropped the real savedArms error"
    let errors := ({} : Std.HashMap (Nat × Nat) (Option String)).insert (7500,1243) (some message)
    expect (hiddenMenuLastError errors none 7500 1243 == some message)
      "an ordinary hiddenMenu did not read the error for its own scene"
    let sameScene := ({} : Std.HashMap (Nat × Nat) (Option String)).insert (425,1663) (some "first group")
      |>.insert (425,1758) (some "second group")
    expect (hiddenMenuLastError sameScene none 425 1663 == some "first group" &&
      hiddenMenuLastError sameScene none 425 1758 == some "second group")
      "two groups in one scene overwrote each other's failure reason"
    let groupNote := hiddenMenuGroupNote sameScene 425
    expect (groupNote.any fun note =>
      (note.splitOn "425:1663").length > 1 && (note.splitOn "425:1758").length > 1)
      "a nested menu did not keep the labelled root positions of its same-scene groups"
    expect (hiddenMenuLastError errors (some "strategy savedArms failed") 6428 4542 ==
      some "strategy savedArms failed")
      "the 6428 hiddenMenu lost the strategy inventory failure"
    expect (((hiddenMenuMessage false none
      (hiddenMenuLastError errors (some "strategy savedArms failed") 6428 4542)).splitOn
      "strategy savedArms failed").length > 1)
      "the 6428 hiddenMenu output line dropped its real failure reason"
    let outcomeError := strategyFailure
      #[finding "hiddenOutcome" "6429/light/false/meeting/false" "ERROR" "real outcome failure" none]
      (some "older savedArms error")
    expect (outcomeError == some "real outcome failure")
      "a real ERROR outcome was replaced by the previous savedArms error"
  let (rows,_) := strategyGate #[] true (some "saved corpus is missing a completed arm")
  expect (rows.size == 2 && rows.all (fun row => (row.message.splitOn "saved corpus is missing").length > 1))
    "strategyGate dropped the real checker error"
  expect (appendLastError "stage" (some "real error") == "stage: real error")
    "last checker text was not preserved"

def diagnosticsTest : IO Unit := do
  searchLimitTest
  searchDiagTest
  replayDiagnosticsTest
  replayMemoTest
  menusDiagnosticsTest

end Clannad.Verify
