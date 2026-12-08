import Clannad.EndingInvariant

namespace Clannad.Ending

/-- A complete, uninterrupted presentation to the next title return. Each emitted
item identifies the source position and the actual presentation operation. -/
def visible (i : Instr) : List Instr := match i.op with
  | .event _ | .nar _ => [i]
  | _ => []

inductive Presentation (p : Program) : State → List Instr → Prop where
  | title : s.cursor = none → Presentation p s []
  | showStep : s.cursor = some c → p.fetch c = some i → transition p s .advance = some t →
      Presentation p t tail → Presentation p s (visible i ++ tail)

theorem Presentation.unique (a : Presentation p s xs) (b : Presentation p s ys) : xs = ys := by
  induction a generalizing ys with
  | title none =>
    cases b with
    | title => rfl
    | showStep cursor _ _ _ => simp_all
  | showStep cursor ins step _ ih =>
    cases b with
    | title => simp_all
    | showStep cur' ins' step' tail =>
      have eq := Option.some.inj (cursor.symm.trans cur')
      cases eq
      cases Option.some.inj (ins.symm.trans ins')
      cases Option.some.inj (step.symm.trans step')
      rw [ih tail]

def flags : List Slot := [⟨.f,314⟩,⟨.f,512⟩,⟨.f,513⟩,⟨.f,307⟩,⟨.f,321⟩]
def agrees (r model : Store) := ∀ k ∈ flags, r.read k = model.read k

def observedExpr : Expr → Bool
  | .lit _ => true
  | .read r => flags.contains r
  | .bin _ x y => observedExpr x && observedExpr y

private theorem observed_eval (h : agrees r model) (bound : observedExpr e = true) :
    e.eval r = e.eval model := by
  induction e with
  | lit => rfl
  | read k => exact h k (List.contains_iff_mem.mp bound)
  | bin op x y ix iy =>
    simp only [observedExpr,Bool.and_eq_true] at bound
    simp [Expr.eval,ix bound.1,iy bound.2]

/-- A template can only read the five ending flags, update unrelated slots, present
source instructions, and follow local branches to the title. -/
def render (code : Code) (model : Store) (pc : Nat) : Nat → Option (List Instr)
  | 0 => none
  | n+1 => do
    let i ← code.fetch pc
    let next := pc+1
    match i.op with
    | .returnmenu => return []
    | .nar _ | .event _ => return i :: (← render code model next n)
    | .set k _ => guard (!flags.contains k); render code model next n
    | .test e alt => guard (observedExpr e); render code model (if e.eval model != 0 then next else alt) n
    | .go target => render code model target n
    | _ => none

theorem render_sound {p : Program} {code : Code} (lookup : ∀ pc, p.fetch ⟨sc,pc⟩ = code.fetch pc)
    (cur : s.cursor = some ⟨sc,pc⟩) (h : agrees s.regs model)
    (ok : render code model pc fuel = some xs) : Presentation p s xs := by
  induction fuel generalizing s pc xs with
  | zero => contradiction
  | succ n ih =>
    cases ins : code.fetch pc with
    | none => simp [render,ins] at ok
    | some i =>
      have game := (lookup pc).trans ins
      have stepEq : transition p s .advance = execute p s ⟨sc,pc⟩ i.op .advance := by simp [transition,cur,game]
      cases op : i.op <;> simp [render,ins,op,guard] at ok <;> try contradiction
      all_goals rw [op] at stepEq
      case set k e =>
        split at ok <;> try contradiction
        rename_i away
        let u : State := {s with cursor := some ⟨sc,pc+1⟩, regs := s.regs.write k (e.eval s.regs)}
        have ag : agrees u.regs model := by
          intro r member
          have ne : r ≠ k := by intro eq; subst k; contradiction
          simpa [u,Store.read_write,ne] using h r member
        simpa [visible,op] using Presentation.showStep cur game stepEq (ih (s := u) rfl ag ok)
      case test e alt =>
        split at ok <;> try contradiction
        rename_i read
        by_cases z : e.eval model = 0
        · let u : State := {s with cursor := some ⟨sc,alt⟩}
          have step : transition p s .advance = some u := by simp [stepEq,execute,observed_eval h read,z,u]
          simpa [visible,op] using Presentation.showStep cur game step (ih (s := u) rfl h (by simpa [z] using ok))
        · let u : State := {s with cursor := some ⟨sc,pc+1⟩}
          have step : transition p s .advance = some u := by simp [stepEq,execute,observed_eval h read,z,u]
          simpa [visible,op] using Presentation.showStep cur game step (ih (s := u) rfl h (by simpa [z] using ok))
      case go target =>
        let u : State := {s with cursor := some ⟨sc,target⟩}
        simpa [visible,op] using Presentation.showStep cur game stepEq (ih (s := u) rfl h ok)
      case returnmenu =>
        subst xs
        simpa [visible,op] using Presentation.showStep cur game stepEq (.title (s := title p s) rfl)
      all_goals
        cases tail : render code model (pc+1) n <;> simp [tail] at ok
        subst xs
        let u : State := {s with cursor := some ⟨sc,pc+1⟩}
        simpa [visible,op] using Presentation.showStep cur game stepEq (ih (s := u) rfl h tail)

open Clannad.Generated

def model (d y1 y2 ky ka : Int) : Store :=
  [(⟨.f,314⟩,d),(⟨.f,512⟩,y1),(⟨.f,513⟩,y2),(⟨.f,307⟩,ky),(⟨.f,321⟩,ka)]

def models : List Store := [
  model 0 0 0 0 0, model 1 0 0 0 0, model 0 0 0 1 0, model 1 0 0 1 0, model 0 0 0 0 1,
  model 0 1 0 0 0, model 0 1 0 1 0, model 0 0 1 0 0, model 0 0 1 1 0]

def templates : List (List Instr) := [
  model 0 0 0 0 0, model 1 0 0 0 0, model 0 0 0 1 0, model 1 0 0 1 0, model 0 0 0 0 1,
  model 0 1 0 0 0, model 0 0 1 0 0].map (fun m => (render scene444.stream m 0 100).getD [])

set_option maxRecDepth 20000 in
theorem distinct_templates : templates.length = 7 ∧ templates.Pairwise (· ≠ ·) := by decide +kernel

set_option maxRecDepth 20000 in
private theorem models_covered : models.all (fun m => (render scene444.stream m 0 100).any
    (fun xs => templates.contains xs)) = true := by decide +kernel

private theorem agree_on {r m : Store} (xs : List Slot) (h : xs.map r.read = xs.map m.read) :
    ∀ k ∈ xs, r.read k = m.read k := by
  induction xs with
  | nil => simp
  | cons k more ih =>
    simp only [List.map_cons,List.cons.injEq] at h
    simpa using And.intro h.1 (ih h.2)

set_option maxRecDepth 20000 in
private theorem source444 (pc : Nat) : program.fetch ⟨444,pc⟩ = scene444.stream.fetch pc := rfl

theorem render_at_entry (cur : s.cursor = some ⟨444,0⟩)
    (ok : render scene444.stream s.regs 0 100 = some xs) : Presentation program s xs :=
  render_sound source444 cur (fun _ _ => rfl) ok

theorem complete_template (cur : s.cursor = some ⟨444,0⟩) (legal : seven (signature s.regs) = true) :
    ∃ xs ∈ templates, Presentation program s xs := by
  have covered : flags.map (signature s.regs).read ∈ models.map (fun m => flags.map m.read) :=
    List.contains_iff_mem.mp legal
  obtain ⟨m,mem,equal⟩ := List.mem_map.mp covered
  have ag := agree_on flags equal.symm
  have ok := List.all_eq_true.mp models_covered m mem
  cases result : render scene444.stream m 0 100 with
  | none => simp [result] at ok
  | some xs =>
    refine ⟨xs,by simpa [result] using ok,render_sound source444 cur ?_ result⟩
    intro k hk
    have bound : relevant k = true := by
      simp [flags] at hk
      rcases hk with h|h|h|h|h <;> subst k <;> decide
    exact (read_sig bound).symm.trans (ag k hk)

end Clannad.Ending
