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

/-- The prior tracker walks the same history as the ordinary replay. -/
private theorem replayPrior_replay (h : replayPrior p menu s old actions = some (t,last)) :
    replay p s actions = some t := by
  induction actions generalizing s old with
  | nil =>
    cases Option.some.inj h
    rfl
  | cons a rest ih =>
    cases st : transition p s a with
    | none => simp [replayPrior, st] at h
    | some u =>
      have tail := ih (old := priorUpdate menu s old a) (by simpa [replayPrior, st] using h)
      simpa [replay, st] using tail

/-- With one observation and one action, the certificate's replay and visited
replay are both determined by matching at the start and the resulting cursor. -/
private theorem checkCertificate_single {p : Program} {current : Observation} {c : Certificate}
    {a : Action} (hact : c.actions = [a]) {s : State}
    (hrep : replay p {names := c.names} c.history = some s) :
    checkCertificate p [current] c Epoch.sameRun =
      (validProfile p c.names && Epoch.sameRun.permits c.actions &&
        current.matches s a && (transition p s a == some c.target)) := by
  simp only [checkCertificate, hrep, hact, checkWitness, replayVisits]
  cases hm : current.matches s a <;> cases ht : transition p s a <;>
    simp_all [observe, replay, Bool.beq_eq_decide_eq]

def checkPrior (p : Program) (menu : Cursor) (required : Option Nat) (current : Observation)
    (cert : Certificate) := checkCertificate p [current] cert &&
  match cert.actions, replayPrior p menu {names := cert.names} none cert.history with
  | [a],some (s,seen) => seen == required && current.matches s a && transition p s a == some cert.target
  | _,_ => false

/-- The prior tracker already replays the history and the single action, so the
generic certificate replay is redundant. -/
private def checkPriorOnce (p : Program) (menu : Cursor) (required : Option Nat)
    (current : Observation) (cert : Certificate) :=
  match cert.actions, replayPrior p menu {names := cert.names} none cert.history with
  | [a],some (s,seen) =>
    validProfile p cert.names && Epoch.sameRun.permits cert.actions &&
      seen == required && current.matches s a && transition p s a == some cert.target
  | _,_ => false

@[csimp] theorem checkPrior_eq_once : checkPrior = checkPriorOnce := by
  funext p menu required current cert
  cases cert with
  | mk names history actions target =>
    cases actions with
    | nil => simp [checkPrior, checkPriorOnce]
    | cons a rest =>
      cases rest with
      | cons b more => simp [checkPrior, checkPriorOnce]
      | nil =>
        cases prior : replayPrior p menu {names := names} none history with
        | none => simp [checkPrior, checkPriorOnce, prior]
        | some pair =>
          obtain ⟨s,seen⟩ := pair
          have rp := replayPrior_replay prior
          simp only [checkPrior, checkPriorOnce, prior]
          rw [checkCertificate_single (c := ⟨names,history,[a],target⟩) rfl rp]
          simp [Bool.and_assoc, Bool.and_left_comm, Bool.and_comm, Bool.and_self]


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
