import Clannad.Report

namespace Clannad.Verify
open Solver Generated

/-- A clear and its light card are two different writes under one source guard.
A repeat entry, an interruptible gap or a different destination cannot certify them. -/
def persistentTest : IO Unit := do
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
  let bound := clear.bindings[0]!
  let moves := [.enter 0,.advance,.advance,.advance,.advance]
  let state ← IO.ofExcept ((replay p {} moves).elim (.error "illegal first clear") pure)
  let cert := Certificate.mk .steamDefault moves.dropLast [.advance] state
  let db ← IO.ofExcept (({} : Corpus).add p (tags #[ch] c) ⟨state,moves.foldl (fun acc a => push acc a) []⟩)
  let again := moves ++ [.advance,.enter 0,.advance,.advance]
  let repeatState ← IO.ofExcept ((replay p {} again).elim (.error "illegal repeat") pure)
  let repeated := Certificate.mk .steamDefault again.dropLast [.advance] repeatState
  unless (persistentEvidence p c db clear).isOk && checkPersistent p c bound cert &&
      !checkPersistent p c bound repeated && !(mapping p {award with flag := 8}).isOk &&
      !(mapping p {award with cardId := "unrelated"}).isOk &&
      !(mapping (programFor (code.set! 2 ⟨3,.nar none⟩)) award).isOk &&
      !(mapping (programFor (code.set! 3 ⟨4,.set lights (.lit 0)⟩)) award).isOk do
    throw (IO.userError "first-clear award accepted a wrong register, card, interval or repeat")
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
  let maskedDb ← IO.ofExcept (({} : Corpus).add p (tags #[ch] masked) ⟨state,moves.foldl (fun acc a => push acc a) []⟩)
  for claim in maskedClaims do
    unless maskedDb.writes.contains claim.change.cursor && !(persistentEvidence p masked maskedDb claim).isOk do
      throw (IO.userError "out-of-scope register change discharged the mapped obligation")
  IO.println "Checked the paired clear and light changes, repeat entry, scope and source mutations."

end Clannad.Verify
