import Clannad.Generated.Unlock

namespace Clannad.Unlock
open Segment Generated Generated.Unlock

/-- Final school-to-title summary, computed solely from the segment contracts. -/
def result := (walk (attach inputs) segments (initial inputs)).getD default

private theorem composed : walk (attach inputs) segments (initial inputs) = some result := by
  decide +kernel

def entered (s : State) : State :=
  { cursor := some ⟨6800,1⟩, names := s.names,
    regs := (persistent s.regs).write ⟨.f,29⟩ (s.regs.read ⟨.g,51⟩) }

/-- The original entry guard suffices for either name mode and every value
of G51. The first instruction copies that value to F29. -/
theorem entry (atTitle : s.cursor = none) (unlocked : 2 ≤ s.regs.read ⟨.g,1007⟩) :
    Reachable program s (entered s) := by
  let start : State := { cursor := some ⟨6800,0⟩, names := s.names, regs := persistent s.regs }
  refine .cons (.act (.enter 1) (t := start) ?_) (.cons (.act .advance ?_) (.refl _))
  · have get : program.entries[1]? = some ⟨580,6800,.bin .ge (.read ⟨.g,1007⟩) (.lit 2)⟩ := rfl
    simp [transition,atTitle,enterTitle,get,Expr.eval,truth,unlocked,guard,start,persistent]
  · have fetch : program.fetch ⟨6800,0⟩ = some ⟨8,.set ⟨.f,29⟩ (.read ⟨.g,51⟩)⟩ := rfl
    simp [transition,start,fetch,execute,Expr.eval,entered,persistent_read]

theorem unlocked (base : Store) (a : Accepts inputs (persistent base)) :
    ∃ s, Reachable program {regs := persistent base} s ∧ s.cursor = none ∧
      2 ≤ s.regs.read ⟨.g,1007⟩ ∧ Frame (persistent base) result.writes result.state.regs s.regs := by
  obtain ⟨s,reach,ctrl,frame⟩ := compose a composed _ (title_start base inputs)
  refine ⟨s,reach,(congrArg State.cursor ctrl).trans (show result.state.cursor = none by decide +kernel),?_,frame⟩
  rw [frame]
  simp only [show covered result.writes ⟨.g,1007⟩ = true by decide +kernel, if_true]
  decide +kernel

theorem reached (base : Store) (a : Accepts inputs (persistent base)) :
    ∃ t, Reachable program {regs := persistent base} t ∧ t.cursor = some ⟨6800,1⟩ ∧
      ∀ k, (⟨.g,k⟩ : Slot) ∉ result.writes → t.regs.read ⟨.g,k⟩ = base.read ⟨.g,k⟩ := by
  obtain ⟨s,reach,atTitle,mode,frame⟩ := unlocked base a
  refine ⟨entered s,reach.trans (entry atTitle mode),rfl,fun k hk => ?_⟩
  simp [entered, Store.read_write, persistent_read, frame ⟨.g,k⟩, covered, localSlot, hk]

theorem fresh : ∃ t, Reachable program ({} : State) t ∧ t.cursor = some ⟨6800,1⟩ := by
  obtain ⟨t,h,c,_⟩ := reached [] (accepts_of_all (by decide +kernel))
  exact ⟨t,h,c⟩

end Clannad.Unlock
