import Clannad.Semantics

namespace Clannad

structure Witness where
  start : State
  actions : List Action
  target : State

def replay (p : Program) (s : State) : List Action → Option State
  | [] => some s
  | a :: rest => (transition p s a).bind (replay p · rest)

/-- Successfully executed instructions, including zero-effect presentation cues. Title
selection has no scene cursor and contributes no instruction to this trace. -/
def replayTrace (p : Program) (s : State) : List Action → Option (List (Cursor × Instr))
  | [] => some []
  | a :: rest => do
    let next ← transition p s a
    let tail ← replayTrace p next rest
    match s.cursor with
    | none => return tail
    | some c => return (c, ← p.fetch c) :: tail

def checkWitness (p : Program) (w : Witness) : Bool :=
  decide (replay p w.start w.actions = some w.target)

theorem replay_sound (h : replay p s actions = some t) : Reachable p s t := by
  induction actions generalizing s with
  | nil =>
    cases Option.some.inj h
    exact .refl _
  | cons a rest ih =>
    cases e : transition p s a with
    | none => simp [replay, e] at h
    | some u => exact .cons (.act a e) (ih (by simpa [replay, e] using h))

/-- Exact chronological instruction trace. A title action contributes no row.
Every scene action contributes its fetched instruction, including an interrupt
at a narration or menu. -/
inductive ExecutesTrace (p : Program) : State → List Action → List (Cursor × Instr) → State → Prop where
  | nil : ExecutesTrace p s [] [] s
  | title : s.cursor = none → transition p s a = some u → ExecutesTrace p u as rows t →
      ExecutesTrace p s (a::as) rows t
  | scene : s.cursor = some c → p.fetch c = some ins → transition p s a = some u →
      ExecutesTrace p u as rows t → ExecutesTrace p s (a::as) ((c,ins)::rows) t

theorem replayTrace_sound (h : replayTrace p s actions = some rows) :
    ∃ t, replay p s actions = some t ∧ Reachable p s t ∧ ExecutesTrace p s actions rows t := by
  induction actions generalizing s rows with
  | nil =>
    cases Option.some.inj h
    exact ⟨s,rfl,.refl _,.nil⟩
  | cons a rest ih =>
    cases step : transition p s a with
    | none => simp [replayTrace,step] at h
    | some u =>
      cases tail : replayTrace p u rest with
      | none => simp [replayTrace,step,tail] at h
      | some xs =>
        obtain ⟨t,run,reached,exactTail⟩ := ih tail
        refine ⟨t,by simp [replay,step,run],.cons (.act a step) reached,?_⟩
        cases pos : s.cursor with
        | none =>
          simp [replayTrace,step,tail,pos] at h
          subst rows
          exact .title pos step exactTail
        | some c =>
          cases fetch : p.fetch c with
          | none => simp [replayTrace,step,tail,pos,fetch] at h
          | some ins =>
            simp [replayTrace,step,tail,pos,fetch] at h
            subst rows
            exact .scene pos fetch step exactTail

theorem checkWitness_sound (p : Program) (w : Witness) :
    checkWitness p w = true → Reachable p w.start w.target :=
  fun h => replay_sound (of_decide_eq_true h)

end Clannad
