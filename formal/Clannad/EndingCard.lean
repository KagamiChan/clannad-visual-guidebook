import Clannad.Presentation
import Clannad.Certificate

namespace Clannad.Ending
open Generated

/-- Section-local ending numbers are editorial. Their keys identify a whole
presentation from the original background and both monologue decisions. -/
def presentationKeys := ["bg010","bg010y","bg010-kyou","bg010y-kyou","bg010-kappei","bg010-yukine-28","bg010-yukine-33"]

def templateFor (key : String) : Option (List Instr) := do
  templates[← presentationKeys.findIdx? (· == key)]?

def entryGuard (xs : List Instr) : Expr :=
  (models.filter (fun m => render scene444.stream m 0 100 == some xs)).foldl
    (fun acc m => .bin .or acc (flags.foldl
      (fun e k => .bin .and e (.bin .eq (.read k) (.lit (m.read k)))) (.lit 1))) (.lit 0)

def checkEndingCard (s : State) (xs : List Instr) (source : Instr) :=
  s.cursor == some ⟨444,0⟩ && xs.contains source && render scene444.stream s.regs 0 100 == some xs

theorem checkEndingCard_sound {s xs source} (h : checkEndingCard s xs source = true) :
    source ∈ xs ∧ Presentation program s xs := by
  simp only [checkEndingCard,Bool.and_eq_true,beq_iff_eq,List.contains_iff_mem] at h
  exact ⟨h.1.2,render_at_entry h.1.1 h.2⟩

end Clannad.Ending
