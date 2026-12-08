import Clannad.ArmExclusion

namespace Checks.StructuralClosure
open Clannad ReadFlow

private def programOf (code : Code) : Program :=
  { (default : Program) with sceneTable := [Scene.mk 7 #[] code] }

private def pos (pc : Nat) := Cursor.mk 7 pc
private def slot := Slot.mk .f 1
private def packed (n : Nat) := Code.narration n 0 0

-- Split 2 clips the packed left leaf to [0,2). The split inside the right
-- child leaves a hole at [2,5), followed by a singleton at PC 5.
private def gaps := programOf (.branch 2 (packed 9) (.branch 3 (packed 0) (packed 1)))
private def cut (m : Cursor) (writer := pos 9) := ArmExclusion.closed gaps m writer

#guard !cut ⟨8,0⟩ && !cut ⟨8,1⟩ && cut ⟨8,2⟩ && cut ⟨8,4⟩ && !cut ⟨8,5⟩ && cut ⟨8,6⟩
#guard cut (pos 1) && cut ⟨8,1⟩ (pos 1) && cut ⟨8,5⟩ (pos 4) && cut ⟨8,1⟩ ⟨6,9⟩

private def dispatch (tail : Op) : Program := programOf (.branch 2
  (.flat #[⟨0,.menu slot #[⟨0,none⟩,⟨1,none⟩]⟩,⟨1,.go 5⟩])
  (.branch 2 (packed 2) (.flat #[⟨4,.set slot (.lit 0)⟩,⟨5,tail⟩])))

#guard ArmExclusion.excludes (dispatch .returnmenu) (pos 0) (pos 4) { cursor := pos 0 } 1
#guard !ArmExclusion.excludes (dispatch (.go 3)) (pos 0) (pos 4) { cursor := pos 0 } 1

private def scene := programOf (packed 5)
private def spike (pc : Nat) (c : Cursor) : Summary := { hazard := c == pos pc }
private def observed (pc : Nat) : Observers := (∅ : Observers).insert (pos pc) #[.read slot]
private def accepts (p : Program) (obs : Observers) (src : Cursor → Summary) :=
  closedCheckCode p obs slot 0 1 (summaryTable p obs src)

-- The endpoints agree, but the edge 1 → 2 violates closure for this arbitrary
-- table. The constructed quiet leaf makes every interior cell equal by design.
#guard !closedCheck scene ∅ slot 0 1 (spike 2)
#guard !closedCheckCode scene ∅ slot 0 1 ⟨spike 2, fun _ => .detail⟩
#guard !(tabOf (summaryTable scene ∅ (spike 2)) (pos 2)).hazard
#guard accepts scene ∅ (spike 2)
#guard !accepts scene ∅ (spike 5)

-- An observer forces detailed checking in its own leaf, even when both
-- endpoint rows are safe. An observer just past the leaf leaves it uniform.
#guard [0,2,4].all (fun pc => !accepts scene (observed pc) (fun _ => {}))
#guard (tabOf (summaryTable scene (observed 3) (spike 2)) (pos 2)).hazard
#guard accepts scene (observed 5) (spike 2)
#guard !accepts gaps ∅ (spike 2) && !accepts gaps ∅ (spike 6)
#guard accepts gaps (observed 4) (fun _ => {})

-- The first scene supplies the table even when a shadowed scene shares its
-- ID. The latter's longer packed leaf cannot rely on the first leaf's value.
private def repeated : Program := { scene with sceneTable :=
  [Scene.mk 7 #[] (packed 1), Scene.mk 7 #[] (packed 5)] }
#guard !accepts repeated ∅ (spike 3)

-- Exercise the normal checker with a compressed graph missing the observer.
-- Its candidate is rejected even with an empty initial stack.
private def graph := Solver.buildGraph scene #[]
#guard check scene graph ∅ slot 0 1 [pos 0]
#guard !check scene graph (observed 2) slot 0 1 []

end Checks.StructuralClosure
