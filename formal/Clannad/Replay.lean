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

theorem checkWitness_sound (p : Program) (w : Witness) :
    checkWitness p w = true → Reachable p w.start w.target :=
  fun h => replay_sound (of_decide_eq_true h)

end Clannad
