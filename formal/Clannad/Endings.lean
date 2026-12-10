import Clannad.Generated.EndingCertificate
import Clannad.Generated.EndingSegments
import Clannad.Presentation
import Clannad.Unlock

namespace Clannad.Ending
open Clannad.Generated

theorem all_presentations (reachable : Reachable program {names} s) (atStart : s.cursor = some ⟨444,0⟩)
    (played : Presentation program s xs) : xs ∈ templates := by
  obtain ⟨ys,member,matching⟩ := complete_template atStart (GeneratedCertificate.partition names reachable atStart)
  rwa [Presentation.unique played matching]

set_option maxRecDepth 20000

open Segment EndingSegments

private theorem checked_inputs :
    endings.all (fun seg => seg.input.all fun kv => Store.read [] kv.1 == kv.2) = true := by decide +kernel

private theorem checked_starts :
    endings.all (fun seg => seg.exit.state.cursor == some ⟨444,0⟩) = true := by decide +kernel

private theorem checked_renderings :
    endings.map (fun seg => render scene444.stream seg.exit.state.regs 0 100) = templates.map some := by decide +kernel

theorem every_presentation_reachable (mem : xs ∈ templates) :
    ∃ s, Reachable program ({} : State) s ∧ s.cursor = some ⟨444,0⟩ ∧ Presentation program s xs := by
  have m := List.mem_map_of_mem (f := some) mem
  rw [← checked_renderings] at m
  obtain ⟨seg,hs,rendered⟩ := List.mem_map.mp m
  obtain ⟨s,reach,ctrl,frame⟩ := seg.sound [] (accepts_of_all (List.all_eq_true.mp checked_inputs _ hs))
    {} (title_start [] seg.input)
  have start := (congrArg State.cursor ctrl).trans (eq_of_beq (List.all_eq_true.mp checked_starts _ hs))
  refine ⟨s,reach,start,render_sound (p := program) (fun _ => rfl) start ?_ rendered⟩
  intro k hk
  have localFlag : localSlot k = true := List.all_eq_true.mp (show flags.all localSlot = true by decide) k hk
  simp [frame k,covered,localFlag]

theorem afterStory_reached : ∃ s, Reachable program ({} : State) s ∧ s.cursor = some ⟨6800,1⟩ :=
  Unlock.fresh

end Clannad.Ending
