import Clannad.Report
import Checks.PackedReplay
import Checks.SourceIndex
import Checks.SearchState

namespace Clannad.Verify
open Solver Generated

/-- The event reference names the ending after a first-clear light. A later
repeat completion cannot finish an interrupted first-clear certificate. -/
private def awardEndingTest : IO Unit := do
  let flag := Slot.mk .g 15
  let light := Slot.mk .g 0
  let first := Expr.bin .eq (.read flag) (.lit 0)
  let chapter := Scene.mk 1 #[] (.flat #[⟨1,.syscom true⟩,⟨2,.test first 5⟩,⟨3,.set flag (.lit 1)⟩,
    ⟨4,.set light (.bin .add (.read light) (.lit 1))⟩,⟨5,.nar none⟩,⟨6,.returnmenu⟩])
  let later := Scene.mk 2 #[] (.flat #[⟨1,.test (.read flag) 1⟩,⟨2,.returnmenu⟩])
  let p := Program.mk [chapter,later] #[⟨0,1,.lit 1⟩,⟨1,2,.lit 1⟩] ⟨.g,1007⟩ #[] #[]
  let node := fun id kind sc line =>
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[],
      scriptPoints := some #[{scene := sc,line}]} : Guide.Node)
  let lamp := node "light" "option" "seen1.ss" 4
  let ending := node "ending" "quit" "seen1.ss" 6
  let question := node "question" "condition" "seen2.ss" 1
  let ch : Guide.Section := { (default : Guide.Section) with
    sectionId := "test", nodes := #[lamp,ending,question]
    clearAwards := some #[⟨"seen1.ss",3,15,lamp.id⟩], edges := #[⟨"light-ending",lamp.id,ending.id,none⟩]}
  let proof := fun (book : Guide.Section) (history : List Action) => do
    let c ← catalog p #[book] #[]
    let idx := tags p #[book] c
    let mut db : Corpus := {}
    for moves in [[.enter 1,.advance],history ++ [.enter 1,.advance]] do
      let some state := replay p {} moves | throw "illegal fixture history"
      db ← db.add p idx ⟨state,moves.foldl (fun acc a => push acc a) []⟩
    conditionEvidence p c book question ⟨ch.sectionId,ending.id⟩ {} (db.atSite)
  let win := [.enter 0] ++ List.replicate 6 .advance
  let interrupted := [.enter 0] ++ List.replicate 4 .advance ++ [.interrupt,.enter 0,.advance,.advance,.advance]
  let some repeatTitle := replay p {} interrupted | throw (IO.userError "illegal interrupted-clear fixture")
  unless repeatTitle.cursor.isNone && repeatTitle.regs.read flag == 1 do
    throw (IO.userError "repeat control missed the title with the clear flag set")
  discard <| IO.ofExcept (proof ch win)
  let blockingCard := node "interlude" "selection" "seen1.ss" 5
  if (proof ch interrupted).isOk || (proof {ch with edges := #[]} win).isOk ||
      (proof {ch with nodes := ch.nodes.push blockingCard} win).isOk then
    throw (IO.userError "an interrupted award or an undeclared direct ending qualified a historical clear")

/-- A clear and its light card are two different writes under one source guard.
A repeat entry, an interruptible gap or a different destination cannot certify them. -/
def persistentTest : IO Unit := do
  Checks.sourceIndexTests
  Checks.searchStateTests
  Checks.packedReplayTests
  Checks.historyReplayTests
  awardEndingTest
  let flag := Slot.mk .g 9
  let lights := Slot.mk .g 0
  let guardExpr := Expr.bin .eq (.read flag) (.lit 0)
  let increment := Expr.bin .add (.read lights) (.lit 1)
  let code : Array Instr := #[⟨1,.test guardExpr 4⟩,⟨2,.set flag (.lit 1)⟩,
    ⟨3,.set ⟨.f,1⟩ (.lit 7)⟩,⟨4,.set lights increment⟩,⟨5,.returnmenu⟩]
  let programFor := fun rows => Program.mk [Scene.mk 1 #[] (.flat rows)] #[⟨0,1,.lit 1⟩] ⟨.g,1007⟩ #[] #[]
  let p := programFor code
  let point : Guide.ScriptPoint := {(default : Guide.ScriptPoint) with scene := "seen0001.ss", line := 4}
  let card : Guide.Node := {(default : Guide.Node) with id := "light", kind := "option", scriptPoints := some #[point]}
  let award := Guide.ClearAward.mk "seen0001.ss" 2 9 card.id
  let ch : Guide.Section := {(default : Guide.Section) with sectionId := "fixture", nodes := #[card], clearAwards := some #[award]}
  let c ← IO.ofExcept (catalog p #[ch] #[])
  let mapping := fun q a => persistentClaims q #[{ch with clearAwards := some #[a]}] c
  let claims ← IO.ofExcept (mapping p award)
  let some clear := claims.find? (·.key == "0001:2/G9") | throw (IO.userError "missing flag in outcome inventory")
  let some outcomeTask := (persistentTasks p c #[ch] claims {only := some .persistent}).find?
    (·.key == ("persistentOutcome",clear.key))
    | throw (IO.userError "missing persistent outcome task for the clear claim")
  unless outcomeTask.extend do
    throw (IO.userError "persistent outcome task lost its continuation merge")
  let bound := clear.bindings[0]!
  let moves := [.enter 0,.advance,.advance,.advance,.advance]
  let state ← IO.ofExcept ((replay p {} moves).elim (.error "illegal first clear") pure)
  let cert := Certificate.mk .steamDefault moves.dropLast [.advance] state
  unless checkPersistent p c bound {cert with history := moves,actions := []} &&
      !checkPersistent p c {bound with span := 0} cert &&
      checkPersistent p c {bound with span := 0, goals := []} cert &&
      !checkPersistent p c bound {cert with names := .custom 7} &&
      !checkPersistent p c bound {cert with target := {}} do
    throw (IO.userError "persistent history split, empty interval, profile or endpoint changed")
  let db ← IO.ofExcept (({} : Corpus).add p (tags p #[ch] c) ⟨state,moves.foldl (fun acc a => push acc a) []⟩)
  let again := moves ++ [.advance,.enter 0,.advance,.advance]
  let repeatState ← IO.ofExcept ((replay p {} again).elim (.error "illegal repeat") pure)
  let repeated := Certificate.mk .steamDefault again.dropLast [.advance] repeatState
  unless (persistentEvidence p c db clear).isOk && checkPersistent p c bound cert &&
      !checkPersistent p c bound repeated && !(mapping p {award with flag := 8}).isOk &&
      !(mapping p {award with cardId := "unrelated"}).isOk &&
      !(mapping (programFor (code.set! 2 ⟨3,.nar none⟩)) award).isOk &&
      !(mapping (programFor (code.set! 3 ⟨4,.set lights (.lit 0)⟩)) award).isOk do
    throw (IO.userError "first-clear award accepted a wrong register, card, interval or repeat")
  -- A same-step (span 1) binding must also be recoverable from the checked site
  -- pool when the mapped-write index points at a different card.
  let some debit := claims.find? (·.key == "0001:4/G0") |
    throw (IO.userError "missing span-1 debit fixture")
  unless debit.bindings.any (·.span == 1) do
    throw (IO.userError "fixture lost its span-1 binding")
  let some (_,debitHit) := db.mappedWrites[debit.change.cursor]? |
    throw (IO.userError "missing mapped debit write")
  let otherMapped : Corpus :=
    {db with mappedWrites := db.mappedWrites.insert debit.change.cursor ("other-card",debitHit)}
  unless (persistentEvidence p c otherMapped debit).isOk do
    throw (IO.userError "a span-1 binding was skipped when the mapped card disagreed")
  -- A forward jump can shorten the award. A later alternate site for the same
  -- card must not complete a certificate for the earlier increment.
  let shorter := programFor #[⟨1,.test guardExpr 5⟩,⟨2,.set flag (.lit 1)⟩,
    ⟨3,.go 4⟩,⟨3,.set ⟨.f,1⟩ (.lit 7)⟩,⟨4,.set lights increment⟩,⟨5,.returnmenu⟩]
  let alternateCard := {card with scriptPoints := some #[point,{point with line := 5}]}
  let alternateChapter := {ch with nodes := #[alternateCard]}
  let alternate ← IO.ofExcept (catalog shorter #[alternateChapter] #[])
  let alternatives ← IO.ofExcept (persistentClaims shorter #[alternateChapter] alternate)
  let shorterAward := (alternatives.find? (·.key == clear.key)).get!.bindings[0]!
  let endMoves := moves ++ [.advance]
  let title := (replay shorter {} endMoves).get!
  unless !checkPersistent shorter alternate shorterAward ⟨.steamDefault,endMoves.dropLast,[.advance],title⟩ do
    throw (IO.userError "alternate card site accepted after the award")
  -- The write alone can be reached while the mapped card is outside its scope.
  let masked := {c with goals := c.goals.insert card.id #[⟨⟨1,3⟩,none,none,some (.lit 0,true),0⟩]}
  let maskedClaims ← IO.ofExcept (persistentClaims p #[ch] masked)
  let maskedDb ← IO.ofExcept (({} : Corpus).add p (tags p #[ch] masked) ⟨state,moves.foldl (fun acc a => push acc a) []⟩)
  for claim in maskedClaims do
    unless maskedDb.writes.contains claim.change.cursor && !(persistentEvidence p masked maskedDb claim).isOk do
      throw (IO.userError "out-of-scope register change discharged the mapped obligation")
  -- A declared first clear may consume one light orb under the same clear guard.
  let spentFlag := Slot.mk .g 10
  let spentGuard := Expr.bin .eq (.read spentFlag) (.lit 0)
  let debit := Expr.bin .sub (.read lights) (.lit 1)
  let spendCode : Array Instr := #[⟨1,.test spentGuard 4⟩,⟨2,.set spentFlag (.lit 1)⟩,
    ⟨3,.set ⟨.f,1⟩ (.lit 7)⟩,⟨4,.set lights debit⟩,⟨5,.returnmenu⟩]
  let spendPoint : Guide.ScriptPoint :=
    {(default : Guide.ScriptPoint) with scene := "seen0001.ss", line := 4}
  let spendCard : Guide.Node :=
    {(default : Guide.Node) with id := "spend", kind := "option", scriptPoints := some #[spendPoint]}
  let spendAward := Guide.ClearAward.mk "seen0001.ss" 2 10 spendCard.id
  let spendChapter : Guide.Section :=
    {(default : Guide.Section) with sectionId := "spend", nodes := #[spendCard], clearAwards := some #[spendAward]}
  let spendProgram := programFor spendCode
  let spendCatalog ← IO.ofExcept (catalog spendProgram #[spendChapter] #[])
  let spendClaims ← IO.ofExcept (persistentClaims spendProgram #[spendChapter] spendCatalog)
  let some spendClear := spendClaims.find? (·.key == "0001:2/G10") |
    throw (IO.userError "missing light-orb consumption claim")
  let spendBound := spendClear.bindings[0]!
  let spendMoves := [.enter 0,.advance,.advance,.advance,.advance]
  let spendState ← IO.ofExcept ((replay spendProgram {} spendMoves).elim (.error "illegal consumption clear") pure)
  let spendCert := Certificate.mk .steamDefault spendMoves.dropLast [.advance] spendState
  let spendMapping := fun q a =>
    persistentClaims q #[{spendChapter with clearAwards := some #[a]}] spendCatalog
  unless checkPersistent spendProgram spendCatalog spendBound spendCert &&
      !(spendMapping spendProgram {spendAward with flag := 11}).isOk &&
      !(spendMapping (programFor (spendCode.set! 0 ⟨1,.test (.bin .eq (.read spentFlag) (.lit 1)) 4⟩)) spendAward).isOk &&
      !(spendMapping (programFor (spendCode.set! 3 ⟨4,.set lights (.bin .add (.read lights) (.lit 2))⟩)) spendAward).isOk &&
      !(spendMapping (programFor (spendCode.set! 3 ⟨4,.set ⟨.f,0⟩ (.bin .sub (.read lights) (.lit 1))⟩)) spendAward).isOk do
    throw (IO.userError "light-orb consumption accepted a wrong flag, guard, amount or register")
  -- A write-only binding keeps the card's original graph site and must still
  -- require both that site and the write in one run.
  let writeCursor ← IO.ofExcept (atLine p 1 2)
  let some changed := (storyWrites p).toList.findSome? fun (key,o) =>
    if key == "0001:2/G9" then some o.scope else none
    | throw (IO.userError "missing write-only fixture write")
  let writeGoal := Observation.mk writeCursor (some .advance) none changed 0
  let cardSite := (c.goals[card.id]!)[0]!
  let cardGoal := {cardSite with action := some .advance}
  let writeBound : PersistentBinding :=
    { card := card.id, site := cardSite,
      goals := [⟨writeGoal,false⟩,⟨cardGoal,true⟩], span := 0, write := some writeGoal }
  let fullMoves := moves ++ [.advance,.enter 0,.advance]
  let fullState ← IO.ofExcept ((replay p {} fullMoves).elim (.error "illegal write-only continuation") pure)
  let fullCert := Certificate.mk .steamDefault [] fullMoves fullState
  let shortMoves := [.enter 0,.advance,.advance]
  let shortState ← IO.ofExcept ((replay p {} shortMoves).elim (.error "illegal write-only prefix") pure)
  let shortCert := Certificate.mk .steamDefault [] shortMoves shortState
  unless checkPersistent p c writeBound fullCert &&
      !checkPersistent p c writeBound shortCert do
    throw (IO.userError "write-only persistent binding lost the card or rejected a later title entry")
  IO.println "Checked the paired clear and light changes, repeat entry, scope and source mutations."

end Clannad.Verify
