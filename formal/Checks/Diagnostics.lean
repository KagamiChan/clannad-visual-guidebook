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
  let (rows,_) := strategyGate #[] true (some "saved corpus is missing a completed arm")
  expect (rows.size == 2 && rows.all (fun row => (row.message.splitOn "saved corpus is missing").length > 1))
    "strategyGate dropped the real checker error"
  expect (appendLastError "stage" (some "real error") == "stage: real error")
    "last checker text was not preserved"

def diagnosticsTest : IO Unit := do
  searchLimitTest
  searchDiagTest
  menusDiagnosticsTest

end Clannad.Verify
