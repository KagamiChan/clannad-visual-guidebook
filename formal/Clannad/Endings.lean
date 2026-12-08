import Clannad.Generated.EndingCertificate
import Clannad.Generated.Reachability
import Clannad.Presentation

namespace Clannad.Ending
open Clannad.Generated Clannad.Generated.Positive

theorem all_presentations (reachable : Reachable program {names} s) (atStart : s.cursor = some ⟨444,0⟩)
    (played : Presentation program s xs) : xs ∈ templates := by
  obtain ⟨ys,member,matching⟩ := complete_template atStart (GeneratedCertificate.partition names reachable atStart)
  rwa [Presentation.unique played matching]

set_option maxRecDepth 20000

def witnesses : List State := [ending0State,ending1State,ending2State,ending3State,ending4State,ending5State,ending6State]

private theorem legal_witnesses : ∀ s ∈ witnesses, Reachable program ({} : State) s := by
  unfold witnesses
  refine List.forall_mem_cons.mpr ⟨ending0, ?_⟩
  refine List.forall_mem_cons.mpr ⟨ending1, ?_⟩
  refine List.forall_mem_cons.mpr ⟨ending2, ?_⟩
  refine List.forall_mem_cons.mpr ⟨ending3, ?_⟩
  refine List.forall_mem_cons.mpr ⟨ending4, ?_⟩
  refine List.forall_mem_cons.mpr ⟨ending5, ?_⟩
  refine List.forall_mem_cons.mpr ⟨ending6, ?_⟩
  simp

private theorem checked_starts : witnesses.all (fun s => s.cursor == some ⟨444,0⟩) = true := by decide +kernel
private theorem checked_renderings :
    witnesses.map (fun s => render scene444.stream s.regs 0 100) = templates.map some := by decide +kernel

theorem every_presentation_reachable (mem : xs ∈ templates) :
    ∃ s, Reachable program ({} : State) s ∧ s.cursor = some ⟨444,0⟩ ∧ Presentation program s xs := by
  have m := List.mem_map_of_mem (f := some) mem
  rw [← checked_renderings] at m
  obtain ⟨s,hs,rendered⟩ := List.mem_map.mp m
  have start := eq_of_beq (List.all_eq_true.mp checked_starts s hs)
  exact ⟨s,legal_witnesses s hs,start,render_at_entry start rendered⟩

theorem afterStory_reached : ∃ s, Reachable program ({} : State) s ∧ s.cursor = some ⟨6800,1⟩ :=
  ⟨afterStoryState, afterStory, rfl⟩

end Clannad.Ending
