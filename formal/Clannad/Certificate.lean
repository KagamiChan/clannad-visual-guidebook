import Clannad.PackedReplay

namespace Clannad

/-- A source observation records the instruction actually executed and, for a choice,
the selected action. A state at the same line before interrupting does not count. -/
structure Observation where
  cursor : Cursor
  action : Option Action := none
  branch : Option (Expr × Bool) := none
  scope : Option (Expr × Bool) := none
  stage : Nat := 0
  deriving Repr, DecidableEq, Inhabited

def Observation.matches (o : Observation) (s : State) (a : Action) : Bool :=
  s.cursor == some o.cursor && a != .interrupt && o.action.all (· == a) &&
    o.branch.all (fun (e,taken) => (e.eval s.regs != 0) == taken) &&
    o.scope.all (fun (e,taken) => (e.eval s.regs != 0) == taken)

/-- Positive claims are about ordered observations on one execution from a fresh title. -/
inductive Visits (p : Program) : State → List Observation → State → Prop where
  | done : Visits p s [] s
  | skip : transition p s a = some t → Visits p t os u → Visits p s os u
  | hit : o.matches s a = true → transition p s a = some t →
      Visits p t os u → Visits p s (o :: os) u

def observe (s : State) (a : Action) : List Observation → List Observation
  | [] => []
  | o :: rest => if o.matches s a then rest else o :: rest

def replayVisits (p : Program) (s : State) (os : List Observation) :
    List Action → Option (State × List Observation)
  | [] => some (s,os)
  | a :: rest => do
    let t ← transition p s a
    replayVisits p t (observe s a os) rest

private def observationRoom (pos : Cursor) (goals : List Observation) (room : Nat) :=
  match goals with
  | [] => room
  | goal :: _ => PackedReplay.before pos goal.cursor room

private def replayVisitsPacked (p : Program) :=
  PackedReplay.track p observationRoom (fun s os a => observe s a os)

@[csimp] theorem replayVisits_eq_packed : replayVisits = replayVisitsPacked := by
  funext p s os xs
  apply Eq.symm
  apply PackedReplay.track_eq (replayVisits p) (fun _ _ => rfl) (fun _ _ _ _ => rfl)
  · intro pos goals n; cases goals with
    | nil => exact Nat.le_refl _
    | cons => exact PackedReplay.before_le
  · intro s goals pos i h; cases goals with
    | nil => rfl
    | cons o tail =>
      have ne : (⟨pos.scene,pos.pc+i⟩ : Cursor) ≠ o.cursor := PackedReplay.before_ne h
      simp [observe,Observation.matches,State.afterNarrations,ne]

theorem replayVisits_sound (h : replayVisits p s os actions = some (t,[])) :
    Visits p s os t := by
  induction actions generalizing s os with
  | nil =>
    have eq := Option.some.inj h
    cases eq
    exact .done
  | cons a rest ih =>
    cases e : transition p s a with
    | none => simp [replayVisits, e] at h
    | some u =>
      have tail := ih (s := u) (os := observe s a os) (by simpa [replayVisits, e] using h)
      cases os with
      | nil => exact .skip e tail
      | cons o more =>
        by_cases hit : o.matches s a = true
        · exact .hit hit e (by simpa [observe, hit] using tail)
        · exact .skip e (by simpa [observe, hit] using tail)

structure Certificate where
  names : NameMode := .steamDefault
  history : List Action := []
  actions : List Action
  target : State

def validProfile (p : Program) : NameMode → Bool
  | .steamDefault => true
  | .custom i => i < p.nameProfiles.size

inductive Epoch where
  | sameRun | acrossRuns
  deriving DecidableEq, Repr, Inhabited

def Epoch.permits (epoch : Epoch) (actions : List Action) : Bool :=
  epoch == .acrossRuns || actions.all (fun a => !(a matches .enter _))

def checkCertificate (p : Program) (os : List Observation) (c : Certificate) (epoch := Epoch.sameRun) : Bool :=
  match replay p {names := c.names} c.history with
  | none => false
  | some start => validProfile p c.names && epoch.permits c.actions &&
    checkWitness p ⟨start,c.actions,c.target⟩ && decide (replayVisits p start os c.actions = some (c.target,[]))

theorem checkCertificate_sound (ok : checkCertificate p os c epoch = true) :
    validProfile p c.names = true ∧ epoch.permits c.actions = true ∧
    ∃ start, Reachable p {names := c.names} start ∧ Reachable p start c.target ∧
      Visits p start os c.target ∧ replayVisits p start os c.actions = some (c.target,[]) := by
  cases h : replay p {names := c.names} c.history with
  | none => simp [checkCertificate, h] at ok
  | some start =>
    simp only [checkCertificate, h, Id.run, Bool.and_eq_true, decide_eq_true_eq] at ok
    exact ⟨ok.1.1.1, ok.1.1.2, start, replay_sound h,
      checkWitness_sound p _ ok.1.2, replayVisits_sound ok.2, ok.2⟩

/-- At a selection or test, the guide first presents the question, then its outcome. -/
def Observation.order (o : Observation) : Nat :=
  2 * o.stage + (if o.branch.isSome || (o.action matches some (.choose _)) then 1 else 0)

def clearLayer (cards : List Observation) (s : State) (a : Action)
    (inside : Nat → Bool) : Bool :=
  !cards.any fun o => inside o.order && o.matches s a

/-- The target is the next observed card after leaving the source. Hidden game
instructions may intervene. The endpoints can share one transition (menu/option). -/
inductive NextCard (p : Program) (cards : List Observation) (dst : Observation) :
    State → State → Prop where
  | hit : dst.matches s a = true → clearLayer cards s a (· < dst.order) = true →
      transition p s a = some t → NextCard p cards dst s t
  | skip : (∀ o ∈ cards, o.matches s a = false) → transition p s a = some t →
      NextCard p cards dst t u → NextCard p cards dst s u

def untilCard (p : Program) (cards : List Observation) (dst : Observation) (s : State) :
    List Action → Option State
  | [] => none
  | [a] => if dst.matches s a && clearLayer cards s a (· < dst.order) then transition p s a else none
  | a :: b :: more => do
    guard (!cards.any (·.matches s a))
    untilCard p cards dst (← transition p s a) (b :: more)

private def cardRoom (pos : Cursor) (room : Nat) : List Observation → Nat
  | [] => room
  | o :: tail =>
    if room == 0 then 0 else cardRoom pos (PackedReplay.before pos o.cursor room) tail

private theorem cardRoom_clear (h : i < cardRoom pos room cards) :
    i < room ∧ ∀ o ∈ cards, PackedReplay.offset pos i ≠ o.cursor := by
  induction cards generalizing room with
  | nil => exact ⟨h,by simp⟩
  | cons head tail ih =>
    simp only [cardRoom] at h
    split at h
    · omega
    · obtain ⟨bound,clear⟩ := ih h
      exact ⟨Nat.lt_of_lt_of_le bound PackedReplay.before_le,
        by simpa using And.intro (PackedReplay.before_ne bound) clear⟩

private def untilCardPacked (p : Program) (cards : List Observation) (dst : Observation) (s : State) :=
  PackedReplay.run p true (fun pos _ room => cardRoom pos room cards)
    (fun s _ a => do
      guard (!cards.any (·.matches s a))
      return (← transition p s a,()))
    (fun _ _ => none) (fun s _ a =>
      if dst.matches s a && clearLayer cards s a (· < dst.order) then transition p s a else none) s ()

@[csimp] theorem untilCard_eq_packed : untilCard = untilCardPacked := by
  funext p cards dst s xs
  apply Eq.symm
  apply PackedReplay.run_eq (fun s (_ : Unit) => untilCard p cards dst s) (fun _ _ => rfl) (fun _ _ _ => rfl)
  · intro s _ a b rest
    by_cases hit : cards.any (·.matches s a) <;> cases st : transition p s a <;> simp [untilCard,hit,st,guard] <;> rfl
  · intro s _ pos i h tail terminal
    obtain ⟨room,clear⟩ := cardRoom_clear h
    have miss : cards.any (·.matches (s.afterNarrations pos i) .advance) = false := by
      apply List.any_eq_false.mpr
      intro o mem
      have ne : (⟨pos.scene,pos.pc+i⟩ : Cursor) ≠ o.cursor := clear o mem
      simp [Observation.matches,State.afterNarrations,ne]
    cases tail with
    | nil => exact (terminal rfl rfl).elim
    | cons b rest => simp only [untilCard.eq_3,miss,PackedReplay.advance p s room]; rfl

theorem untilCard_sound {p : Program} {cards : List Observation} {dst : Observation}
    (ok : untilCard p cards dst s actions = some t) : NextCard p cards dst s t := by
  induction actions generalizing s with
  | nil => contradiction
  | cons a rest ih =>
    cases rest with
    | nil =>
      simp only [untilCard] at ok
      split at ok
      · rename_i pair
        simp only [Bool.and_eq_true] at pair
        exact .hit pair.1 pair.2 ok
      · contradiction
    | cons b more =>
      cases anyHit : cards.any (·.matches s a) <;> simp [untilCard, anyHit, guard] at ok
      · cases h : transition p s a with
        | none => simp [h] at ok
        | some next =>
          apply NextCard.skip _ h (ih (by simpa [h] using ok))
          simpa using anyHit
      · contradiction

inductive Direct (p : Program) (cards : List Observation) (src dst : Observation) :
    State → State → Prop where
  | together : src.matches s a = true → dst.matches s a = true → src.order < dst.order →
      clearLayer cards s a (fun n => src.order < n && n < dst.order) = true →
      transition p s a = some t → Direct p cards src dst s t
  | separate : src.matches s a = true → clearLayer cards s a (src.order < ·) = true →
      transition p s a = some u →
      NextCard p cards dst u t → Direct p cards src dst s t

def directRun (p : Program) (cards : List Observation) (src dst : Observation)
    (start : State) : List Action → Option State
  | [] => none
  | a :: rest => do
    guard (src.matches start a)
    let next ← transition p start a
    if rest.isEmpty then
      guard (dst.matches start a && src.order < dst.order &&
        clearLayer cards start a (fun n => src.order < n && n < dst.order))
      return next
    guard (clearLayer cards start a (src.order < ·))
    untilCard p cards dst next rest

theorem directRun_sound {p : Program} {cards : List Observation} {src dst : Observation}
    (ok : directRun p cards src dst s actions = some t) : Direct p cards src dst s t := by
  cases actions with
  | nil => contradiction
  | cons a rest =>
    cases first : src.matches s a with
    | false => simp [directRun, first, guard] at ok; contradiction
    | true =>
      cases step : transition p s a with
      | none => simp [directRun, first, step, guard] at ok
      | some u =>
        cases rest with
        | nil =>
          simp only [directRun,first,step,guard,Bool.true_eq,if_true,List.isEmpty_nil,
            Option.pure_def, Option.bind_some, Bool.and_eq_true, decide_eq_true_eq] at ok
          split at ok
          · rename_i good
            obtain ⟨⟨last,lt⟩,clear⟩ := good
            cases ok
            exact .together first last lt clear step
          · contradiction
        | cons b more =>
          cases clear : clearLayer cards s a (src.order < ·) with
          | false => simp [directRun, first, step, clear, guard] at ok; contradiction
          | true =>
            exact .separate first clear step (untilCard_sound (by simpa [directRun, first, step, clear, guard] using ok))

def checkDirect (p : Program) (cards : List Observation) (src dst : Observation)
    (c : Certificate) (epoch := Epoch.sameRun) : Bool :=
  checkCertificate p [] c epoch && ((replay p {names := c.names} c.history).bind
    (fun s => directRun p cards src dst s c.actions)) == some c.target

theorem checkDirect_sound {p : Program} {cards : List Observation} {src dst : Observation}
    (h : checkDirect p cards src dst cert epoch = true) :
    validProfile p cert.names = true ∧ epoch.permits cert.actions = true ∧
    ∃ s, Reachable p {names := cert.names} s ∧ Reachable p s cert.target ∧ Direct p cards src dst s cert.target := by
  simp only [checkDirect, Bool.and_eq_true, beq_iff_eq] at h
  obtain ⟨profile,policy,_⟩ := checkCertificate_sound h.1
  cases e : replay p {names := cert.names} cert.history with
  | none => simp [e] at h
  | some s =>
    have valid := h.1
    simp only [checkCertificate,e,Bool.and_eq_true] at valid
    exact ⟨profile,policy,s,replay_sound e,checkWitness_sound p _ valid.1.2,
      directRun_sound (by simpa [e] using h.2)⟩

end Clannad
