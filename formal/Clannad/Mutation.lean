import Clannad.Generated.Program
import Clannad.Semantics

namespace Clannad

/-- All explicit instructions satisfy the predicate. Packed leaves contain only narration. -/
def Code.checkExplicit (test : Instr → Bool) : Code → Bool
  | .flat rows => rows.all test
  | .narration .. => true
  | .branch _ l r => l.checkExplicit test && r.checkExplicit test

theorem Code.checkExplicit_sound {code : Code} (passed : code.checkExplicit test = true)
    (nar : ∀ line serial, test ⟨line,.nar (some serial)⟩ = true)
    (fetched : code.fetch pc = some ins) : test ins = true := by
  induction code generalizing pc with
  | flat rows =>
    exact Array.all_eq_true_iff_forall_mem.mp passed ins (Array.mem_of_getElem? fetched)
  | narration n lines serials =>
    simp only [Code.fetch] at fetched
    split at fetched
    · cases fetched; apply nar
    · contradiction
  | branch k l r il ir =>
    simp only [Code.checkExplicit, Bool.and_eq_true] at passed
    obtain ⟨hl,hr⟩ := passed
    simp only [Code.fetch] at fetched
    split at fetched
    · exact il hl fetched
    · exact ir hr fetched

def Program.checkExplicit (p : Program) (test : Instr → Bool) : Bool :=
  p.sceneList.all fun sc => sc.stream.checkExplicit test

theorem Program.checkExplicit_sound {p : Program} {test : Instr → Bool} (passed : p.checkExplicit test = true)
    (nar : ∀ line serial, test ⟨line,.nar (some serial)⟩ = true)
    (fetched : p.fetch c = some i) : test i = true := by
  unfold Program.fetch at fetched
  cases hs : p.sceneList.find? (·.id == c.scene) with
  | none => simp [hs] at fetched
  | some sc =>
    apply Code.checkExplicit_sound (List.all_eq_true.mp passed sc (List.mem_of_find?_eq_some hs)) nar
    simpa [hs] using fetched

namespace Mutation

abbrev clearFlag : Slot := ⟨.g,1⟩
abbrev mode : Slot := ⟨.g,1007⟩

private def replaceClear (i : Instr) : Instr :=
  if i.line == 713 && i.op == .set clearFlag (.lit 1) then ⟨713,.set clearFlag (.lit 0)⟩ else i

private def changeScene : Code → Code
  | .flat rows => .flat (rows.map replaceClear)
  | .branch n l r => .branch n (changeScene l) (changeScene r)
  | block@(.narration ..) => block

def blockClear (p : Program) : Program :=
  {p with sceneTable := p.sceneList.map fun sc =>
    if sc.id == 6514 then {sc with stream := changeScene sc.stream} else sc}

def mutant := blockClear Generated.program

def allowed : Op → Bool
  | .set r e => r != mode && (r != clearFlag || e == .lit 0)
  | .menu r _ | .nameCheck r .. | .dialog r | .skillInput r => r != mode && r != clearFlag
  | .call scene _ | .jump scene _ => scene != 6800
  | _ => true

set_option maxRecDepth 100000 in
set_option maxHeartbeats 0 in
theorem audited : mutant.checkExplicit (fun i => allowed i.op) = true := by decide +kernel

end Mutation
end Clannad
