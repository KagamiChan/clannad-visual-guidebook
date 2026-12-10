import Clannad.Unlock

namespace Clannad.Checks.Segment
open Clannad.Segment Generated Generated.Unlock Unlock

theorem framed_example (n : Int) :
    ∃ t, Reachable program {regs := [(⟨.g,777⟩,n)]} t ∧
      t.cursor = some ⟨6800,1⟩ ∧ t.regs.read ⟨.g,777⟩ = n := by
  have ok : Accepts inputs (persistent [(⟨.g,777⟩,n)]) := by
    apply accepts_of_all
    rfl
  obtain ⟨t,h,c,f⟩ := reached _ ok
  exact ⟨t,h,c,f 777 (by decide +kernel)⟩

-- Remove the final first-return award from the production derivation. Its
-- predecessor is still a certified title, but cannot take the entry action.
private def incomplete := walk (attach inputs) segments.dropLast (initial inputs)

example : incomplete.any (fun x => x.state.cursor.isNone &&
    x.state.regs.read ⟨.g,31⟩ == 0 &&
    (enterTitle program x.state (.enter 1)).isNone) = true := by decide +kernel

-- The guard cannot borrow an unmentioned global from a reference store.
example : instruction [] program ⟨{regs := [(⟨.g,7⟩,1)]},[]⟩ ⟨414,0⟩
    (.test (.read ⟨.g,7⟩) 4) .advance = none := by decide +kernel

-- An unknown initial value cannot satisfy a required zero by default.
example : attach [] g1 (initial []) = none := by decide +kernel

-- An unrelated title cell survives the complete composed production proof.
example : ∃ t, Reachable program {regs := [(⟨.g,777⟩,91)]} t ∧
    t.cursor = some ⟨6800,1⟩ ∧ t.regs.read ⟨.g,777⟩ = 91 := framed_example 91

end Clannad.Checks.Segment
