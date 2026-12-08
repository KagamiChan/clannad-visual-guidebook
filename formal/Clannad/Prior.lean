import Clannad.Certificate

namespace Clannad

/-- Most recent selection at a particular menu in the current playthrough.
Every entry from the title clears the observation, even if the selection itself
has a lasting effect on the persistent store. -/
def priorUpdate (menu : Cursor) (s : State) (old : Option Nat) : Action → Option Nat
  | .enter _ => none
  | .choose i => if s.cursor == some menu then some i else old
  | _ => old

inductive ChoiceHistory (p : Program) (menu : Cursor) : State → Option Nat → State → Option Nat → Prop where
  | nil : ChoiceHistory p menu s old s old
  | cons : transition p s a = some t → ChoiceHistory p menu t (priorUpdate menu s old a) u last →
      ChoiceHistory p menu s old u last

def replayPrior (p : Program) (menu : Cursor) (s : State) (old : Option Nat) :
    List Action → Option (State × Option Nat)
  | [] => some (s,old)
  | a::rest => do
    let t ← transition p s a
    replayPrior p menu t (priorUpdate menu s old a) rest

private def replayPriorPacked (p : Program) (menu : Cursor) :=
  PackedReplay.track p (fun _ _ room => room) (priorUpdate menu)

@[csimp] theorem replayPrior_eq_packed : replayPrior = replayPriorPacked := by
  funext p menu s m xs
  exact (PackedReplay.track_eq (replayPrior p menu) (fun _ _ => rfl) (fun _ _ _ _ => rfl)
    (fun _ _ _ => Nat.le_refl _) (fun _ _ _ _ _ => rfl) s m xs).symm

theorem replayPrior_sound (ok : replayPrior p menu s old as = some (t,last)) :
    ChoiceHistory p menu s old t last := by
  induction as generalizing s old with
  | nil => cases Option.some.inj ok; exact .nil
  | cons a more ih =>
    cases h : transition p s a with
    | none => simp [replayPrior,h] at ok
    | some u => exact .cons h (ih (by simpa [replayPrior,h] using ok))

theorem ChoiceHistory.reachable (h : ChoiceHistory p menu s before t after) : Reachable p s t := by
  induction h with
  | nil => exact .refl _
  | cons step _ ih => exact .cons (.act _ step) ih

def checkPrior (p : Program) (menu : Cursor) (required : Option Nat) (current : Observation)
    (cert : Certificate) := checkCertificate p [current] cert &&
  match cert.actions, replayPrior p menu {names := cert.names} none cert.history with
  | [a],some (s,seen) => seen == required && current.matches s a && transition p s a == some cert.target
  | _,_ => false

theorem checkPrior_sound {p : Program} {current : Observation}
    (h : checkPrior p menu required current cert = true) :
    validProfile p cert.names = true ∧ ∃ s a,
      ChoiceHistory p menu {names := cert.names} none s required ∧ current.matches s a = true ∧
      transition p s a = some cert.target ∧ Reachable p {names := cert.names} s := by
  simp only [checkPrior,Bool.and_eq_true] at h
  obtain ⟨profile,_,_⟩ := checkCertificate_sound h.1
  cases as : cert.actions with
  | nil => simp [as] at h
  | cons a rest =>
    cases rest with
    | cons => simp [as] at h
    | nil =>
      cases trace : replayPrior p menu {names := cert.names} none cert.history with
      | none => simp [as,trace] at h
      | some pair =>
        obtain ⟨s,k⟩ := pair
        simp only [as,trace,Bool.and_eq_true,beq_iff_eq] at h
        obtain ⟨⟨same,hit⟩,step⟩ := h.2
        subst k
        have observed := replayPrior_sound trace
        exact ⟨profile,s,a,observed,hit,step,observed.reachable⟩

end Clannad
