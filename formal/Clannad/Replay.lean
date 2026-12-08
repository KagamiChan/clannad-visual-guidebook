import Clannad.Semantics

namespace Clannad

structure Witness where
  start : State
  actions : List Action
  target : State

def replay (p : Program) (s : State) : List Action → Option State
  | [] => some s
  | a :: rest => (transition p s a).bind (replay p · rest)

/-- Number of packed narration instructions that can be advanced at this PC in one leaf. -/
def Code.narrations : Code → Nat → Nat
  | .flat _, _ => 0
  | .narration n .., pc => n-pc
  | .branch k l r, pc => if pc < k then min (k-pc) (l.narrations pc) else r.narrations (pc-k)

theorem Code.narrations_fetch {code : Code} (h : i < code.narrations pc) :
    ∃ line serial, code.fetch (pc+i) = some ⟨line,.nar (some serial)⟩ := by
  induction code generalizing pc with
  | flat => contradiction
  | narration n _ _ =>
    simp only [Code.narrations] at h
    simp [Code.fetch,show pc+i < n by omega]
  | branch k l r il ir =>
    simp only [Code.narrations] at h
    split at h
    · simp only [Nat.lt_min] at h
      simpa [Code.fetch,show pc+i < k by omega] using il h.2
    · simpa [Code.fetch,show ¬pc+i < k by omega,show pc+i-k = pc-k+i by omega] using ir h

theorem replay_append (p : Program) (s : State) (left right : List Action) :
    replay p s (left ++ right) = (replay p s left).bind (fun t => replay p t right) := by
  induction left generalizing s with
  | nil => rfl
  | cons a tl ih =>
    cases e : transition p s a <;> simp [replay,e,ih]

theorem narration_steps {p : Program} {code : Code} (loc : ∀ pc, p.fetch ⟨sid,pc⟩ = code.fetch pc)
    (cur : s.cursor = some ⟨sid,pc⟩) (room : n ≤ code.narrations pc) :
    replay p s (List.replicate n .advance) = some {s with cursor := some ⟨sid,pc+n⟩} := by
  induction n with
  | zero => cases s; simp_all [replay]
  | succ n ih =>
    rw [List.replicate_succ',replay_append,ih (by omega)]
    obtain ⟨line,serial,ins⟩ := Code.narrations_fetch (i := n) (pc := pc) (by omega : n < code.narrations pc)
    simp [replay,transition,loc,ins,execute,Nat.add_assoc]

/-- Bound a fast-forward by the actual packed leaf at the indexed scene and PC. -/
def Program.narrationRoom (p : Program) (pos : Cursor) : Nat :=
  ((p.findScene? pos.scene).map (fun sc => sc.stream.narrations pos.pc)).getD 0

def State.afterNarrations (s : State) (pos : Cursor) (n : Nat) : State :=
  {s with cursor := some {pos with pc := pos.pc+n}}

theorem replay_narrations (cur : s.cursor = some pos) (room : n ≤ p.narrationRoom pos) :
    replay p s (List.replicate n .advance) = some (s.afterNarrations pos n) := by
  cases h : p.findScene? pos.scene with
  | none =>
    simp [Program.narrationRoom,h] at room
    subst n
    cases s
    simp_all [replay,State.afterNarrations]
  | some sc =>
    have found := p.sceneTable.lookup_eq_find pos.scene
    change p.findScene? pos.scene = _ at found
    have loc : ∀ pc, p.fetch ⟨pos.scene,pc⟩ = sc.stream.fetch pc := by
      intro pc
      simp [Program.fetch,Program.sceneList,← found,h]
    exact narration_steps loc cur (by simpa [Program.narrationRoom,h] using room)

private def advanceMany (p : Program) (s : State) (count : Nat) : Option State :=
  match count with
  | 0 => some s
  | left+1 =>
    match s.cursor with
    | none => none
    | some pos =>
      let n := min (left+1) (p.narrationRoom pos)
      if hn : 0 < n then
        advanceMany p (s.afterNarrations pos n) (left+1-n)
      else
        (transition p s .advance).bind (fun next => advanceMany p next left)
termination_by count
decreasing_by all_goals omega

private theorem advanceMany_eq (p : Program) (s : State) (count : Nat) :
    advanceMany p s count = replay p s (List.replicate count .advance) := by
  induction count using Nat.strongRecOn generalizing s with
  | ind count ih =>
    cases count with
    | zero => rw [advanceMany]; rfl
    | succ k =>
      rw [advanceMany]
      cases cur : s.cursor with
      | none =>
        simp [List.replicate_succ,replay,transition,cur,enterTitle]
      | some pos =>
        simp only
        split
        · let n := min (k+1) (p.narrationRoom pos)
          have hn : n > 0 := by assumption
          have bound : n ≤ k+1 := Nat.min_le_left ..
          have room : n ≤ p.narrationRoom pos := Nat.min_le_right ..
          rw [ih (k+1-n) (by omega)]
          conv => rhs; rw [show k+1 = n+(k+1-n) by omega, ← List.append_replicate_replicate, replay_append]
          rw [replay_narrations cur room]
          rfl
        · simp [List.replicate_succ,replay,ih k (by omega)]

/-- Accumulate only consecutive advance actions. Every other input, including an
interrupt inside a packed leaf, is executed at its original cursor. -/
private def replayRuns (p : Program) (s : State) (count : Nat) : List Action → Option State
  | [] => advanceMany p s count
  | .advance :: rest => replayRuns p s (count+1) rest
  | a :: rest => do
    let before ← advanceMany p s count
    replayRuns p (← transition p before a) 0 rest

private theorem replayRuns_eq (p : Program) (s : State) (count : Nat) (actions : List Action) :
    replayRuns p s count actions = replay p s (List.replicate count .advance ++ actions) := by
  induction actions generalizing count s with
  | nil => simp [replayRuns,advanceMany_eq]
  | cons a rest ih =>
    cases a <;> simp [replayRuns,ih,List.replicate_succ',List.append_assoc,replay_append,
      advanceMany_eq,replay,Option.bind_assoc]

private def replayFast (p : Program) (s : State) := replayRuns p s 0

@[csimp] theorem replay_eq_replayFast : replay = replayFast := by
  funext p s actions
  simpa [replayFast] using (replayRuns_eq p s 0 actions).symm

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
