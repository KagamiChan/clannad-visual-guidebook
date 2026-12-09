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

/-- The observed replay also determines the ordinary replay endpoint. -/
private theorem replayVisits_replay (h : replayVisits p s os actions = some (t,[])) :
    replay p s actions = some t := by
  induction actions generalizing s os with
  | nil =>
    cases Option.some.inj h
    rfl
  | cons a rest ih =>
    cases e : transition p s a with
    | none => simp [replayVisits, e] at h
    | some u =>
      have tail := ih (os := observe s a os) (by simpa [replayVisits, e] using h)
      simpa [replay, e] using tail

/-- An empty observation list stays empty, so it cannot constrain the replay. -/
private theorem replayVisits_nil (p : Program) (s : State) (actions : List Action) :
    replayVisits p s [] actions = (replay p s actions).map (fun t => (t,[])) := by
  induction actions generalizing s with
  | nil => rfl
  | cons a rest ih =>
    cases e : transition p s a with
    | none => simp [replayVisits, replay, e]
    | some u => simp [replayVisits, replay, e, observe, ih]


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

/-- The visited replay already determines the endpoint, so the separate witness
replay is redundant. This version executes the actions only once. -/
private def checkCertificateOnce (p : Program) (os : List Observation) (c : Certificate)
    (epoch := Epoch.sameRun) : Bool :=
  match replay p {names := c.names} c.history with
  | none => false
  | some start => validProfile p c.names && epoch.permits c.actions &&
    decide (replayVisits p start os c.actions = some (c.target,[]))

@[csimp] theorem checkCertificate_eq_once : @checkCertificate = @checkCertificateOnce := by
  funext p os c epoch
  cases hist : replay p {names := c.names} c.history with
  | none => simp [checkCertificate, checkCertificateOnce, hist]
  | some start =>
    by_cases vis : replayVisits p start os c.actions = some (c.target,[])
    · have run := replayVisits_replay vis
      simp [checkCertificate, checkCertificateOnce, hist, vis, checkWitness, run]
    · simp [checkCertificate, checkCertificateOnce, hist, vis]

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

private def cursorLE (a b : Cursor) : Bool :=
  a.scene < b.scene || (a.scene == b.scene && a.pc ≤ b.pc)

/-- First cursor at or after the current instruction, in (scene, PC) order. -/
private def lookupPC (xs : Array Cursor) (pos : Cursor) (lo hi : Nat) : Nat :=
  if lo < hi then
    let mid := (lo+hi)/2
    if cursorLE pos xs[mid]! then lookupPC xs pos lo mid else lookupPC xs pos (mid+1) hi
  else lo
termination_by hi-lo

private theorem lookupPC_spec (xs : Array Cursor) (pos : Cursor)
    (sorted : ∀ i j : Fin xs.size, i ≤ j → cursorLE xs[i] xs[j] = true)
    (lo hi : Nat) (bound : hi ≤ xs.size)
    (left : ∀ j : Fin xs.size, j.val < lo → cursorLE pos xs[j] = false)
    (right : ∀ j : Fin xs.size, hi ≤ j.val → cursorLE pos xs[j] = true) :
    ∀ j : Fin xs.size, cursorLE pos xs[j] = true ↔ lookupPC xs pos lo hi ≤ j.val := by
  rw [lookupPC]
  split
  · rename_i h
    let mid : Fin xs.size := ⟨(lo+hi)/2, by omega⟩
    have midVal : xs[(lo+hi)/2]! = xs[mid] := by simp [mid, getElem!_pos, show (lo+hi)/2 < xs.size by omega]
    dsimp only
    split
    · rename_i hit
      apply lookupPC_spec xs pos sorted lo mid.val (by omega) left
      intro j ge
      have le := sorted mid j ge
      rw [midVal] at hit
      simp [cursorLE] at *; omega
    · rename_i miss
      apply lookupPC_spec xs pos sorted (mid.val+1) hi bound _ right
      intro j lt
      have le := sorted j mid (show j.val ≤ mid.val by omega)
      rw [midVal] at miss
      simp [cursorLE] at *; omega
  · intro j
    constructor
    · intro found
      by_cases lt : j.val < lo
      · cases found.symm.trans (left j lt)
      · omega
    · intro ge
      apply right; omega
termination_by hi-lo

private def orderedPCs (cards : List Observation) :=
  ((cards.map (·.cursor)).mergeSort cursorLE).toArray

private theorem orderedPCs_sorted (cards : List Observation) :
    ∀ i j : Fin (orderedPCs cards).size, i ≤ j →
      cursorLE (orderedPCs cards)[i] (orderedPCs cards)[j] = true := by
  have sorted := List.sorted_mergeSort (le := cursorLE)
    (by intros; simp [cursorLE] at *; omega)
    (by intros; simp [cursorLE]; omega) (cards.map (·.cursor))
  intro i j le
  by_cases same : i = j
  · subst j; simp [cursorLE]
  · have lt : i.val < j.val := by have ne : i.val ≠ j.val := fun h => same (Fin.ext h); change i.val ≤ j.val at le; omega
    exact List.pairwise_iff_getElem.mp sorted i j (by simpa [orderedPCs] using i.isLt)
      (by simpa [orderedPCs] using j.isLt) lt

private def indexedRoom (xs : Array Cursor) (pos : Cursor) (room : Nat) :=
  match xs[lookupPC xs pos 0 xs.size]? with
  | none => room
  | some site => PackedReplay.before pos site room

private theorem indexedRoom_clear (h : i < indexedRoom (orderedPCs cards) pos room) :
    i < room ∧ ∀ o ∈ cards, PackedReplay.offset pos i ≠ o.cursor := by
  let xs := orderedPCs cards
  let k := lookupPC xs pos 0 xs.size
  have spec := lookupPC_spec xs pos (orderedPCs_sorted cards) 0 xs.size (by omega)
    (by intro j lt; omega) (by intro j ge; have := j.isLt; omega)
  change i < (match xs[k]? with | none => room | some site => PackedReplay.before pos site room) at h
  constructor
  · split at h
    · exact h
    · exact Nat.lt_of_lt_of_le h PackedReplay.before_le
  intro o mem eq
  have member : o.cursor ∈ xs := by simp [xs,orderedPCs,List.mem_mergeSort]; exact ⟨o,mem,rfl⟩
  obtain ⟨j,hj,site⟩ := Array.mem_iff_getElem.mp member
  have target : cursorLE pos xs[j] = true := by rw [site,← eq]; simp [cursorLE,PackedReplay.offset]
  have kj := (spec ⟨j,hj⟩).mp target
  have hk : k < xs.size := by omega
  have first := (spec ⟨k,hk⟩).mpr (Nat.le_refl _)
  have last := orderedPCs_sorted cards ⟨k,hk⟩ ⟨j,hj⟩ kj
  simp only [getElem?_pos xs k hk] at h
  change cursorLE xs[k] xs[j] = true at last
  rw [site,← eq] at last
  change cursorLE pos xs[k] = true at first
  simp [cursorLE,PackedReplay.offset] at first last

  have sc : pos.scene = xs[k].scene := by omega
  have pc : pos.pc ≤ xs[k].pc := by omega
  simp [sc] at last
  have close := Nat.lt_of_lt_of_le h (show PackedReplay.before pos xs[k] room ≤ xs[k].pc-pos.pc by simpa [PackedReplay.before,sc,pc] using Nat.min_le_right room (xs[k].pc-pos.pc))
  omega
private abbrev Buckets := Std.HashMap Cursor (Array Observation)
private def addCard (m : Buckets) (o : Observation) :=
  m.insert o.cursor ((m[o.cursor]?.getD #[]).push o)

private theorem bucket_mem (cards : List Observation) (m : Buckets) (pos : Cursor) (o : Observation) :
    o ∈ ((cards.foldl addCard m)[pos]?.getD #[]) ↔
      o ∈ (m[pos]?.getD #[]) ∨ (o ∈ cards ∧ o.cursor = pos) := by
  induction cards generalizing m with
  | nil => simp
  | cons a cards ih =>
    rw [List.foldl_cons, ih]
    by_cases h : a.cursor = pos
    all_goals by_cases eq : o = a <;> simp_all [addCard,Std.HashMap.getElem?_insert,or_assoc]

private def bucketAny (os : Array Observation) (s : State) (a : Action) (inside : Observation → Bool) :=
  os.any fun o => inside o && o.matches s a

private def matchesAt (m : Buckets) (s : State) (a : Action) (inside : Observation → Bool) :=
  bucketAny ((s.cursor.bind (m[·]?)).getD #[]) s a inside

private theorem matchesAt_eq (cards : List Observation) (s : State) (a : Action) (inside : Observation → Bool) :
    matchesAt (cards.foldl addCard {}) s a inside = cards.any (fun o => inside o && o.matches s a) := by
  unfold matchesAt
  cases pos : s.cursor with
  | none =>
    apply Bool.eq_iff_iff.mpr
    simp [pos,bucketAny,Array.any_eq_true',List.any_eq_true,Observation.matches]
  | some pc =>
    change bucketAny ((cards.foldl addCard ({} : Buckets))[pc]?.getD #[]) s a inside = _
    apply Bool.eq_iff_iff.mpr
    simp only [pos,Option.bind_some,bucketAny,Array.any_eq_true',List.any_eq_true,Bool.and_eq_true,bucket_mem]
    constructor
    · rintro ⟨o,old | ⟨mem,_⟩,hit⟩
      · simp at old
      · exact ⟨o,mem,hit⟩
    · rintro ⟨o,mem,inside,hit⟩
      have site : pc = o.cursor := by
        by_cases h : pc = o.cursor
        · exact h
        · simp [Observation.matches,pos,h] at hit
      exact ⟨o,Or.inr ⟨mem,site.symm⟩,inside,hit⟩


private def untilCardPacked (p : Program) (cards : List Observation) (dst : Observation) (s : State) :=
  let pcs := orderedPCs cards
  let buckets := cards.foldl addCard {}
  PackedReplay.run p true (fun pos _ room => indexedRoom pcs pos room)
    (fun s _ a => do
      guard (!matchesAt buckets s a (fun _ => true))
      return (← transition p s a,()))
    (fun _ _ => none) (fun s _ a =>
      if dst.matches s a && !matchesAt buckets s a (fun o => o.order < dst.order) then transition p s a else none) s ()

@[csimp] theorem untilCard_eq_packed : untilCard = untilCardPacked := by
  funext p cards dst s xs
  unfold untilCardPacked
  simp only [matchesAt_eq,Bool.true_and]
  apply Eq.symm
  apply PackedReplay.run_eq (fun s (_ : Unit) => untilCard p cards dst s) (fun _ _ => rfl) (fun _ _ _ => rfl)
  · intro s _ a b rest
    by_cases hit : cards.any (·.matches s a) <;> cases st : transition p s a <;> simp [untilCard,hit,st,guard] <;> rfl
  · intro s _ pos i h tail terminal
    obtain ⟨room,clear⟩ := indexedRoom_clear h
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

private theorem untilCard_replay (h : untilCard p cards dst s actions = some t) :
    replay p s actions = some t := by
  induction actions generalizing s with
  | nil => simp [untilCard] at h
  | cons a rest ih =>
    cases rest with
    | nil =>
      simp only [untilCard] at h
      split at h
      · simpa [replay] using h
      · contradiction
    | cons b more =>
      cases anyHit : cards.any (·.matches s a) <;> simp [untilCard, anyHit, guard] at h
      · cases st : transition p s a with
        | none => simp [st] at h
        | some u => rw [replay, st]; exact ih (by simpa [st] using h)
      · contradiction

private theorem directRun_replay (h : directRun p cards src dst s actions = some t) :
    replay p s actions = some t := by
  cases actions with
  | nil => simp [directRun] at h
  | cons a rest =>
    cases first : src.matches s a with
    | false => simp [directRun, first, guard] at h; contradiction
    | true =>
      cases step : transition p s a with
      | none => simp [directRun, first, step, guard] at h
      | some u =>
        cases rest with
        | nil =>
          simp only [directRun,first,step,guard,Bool.true_eq,if_true,List.isEmpty_nil,
            Option.pure_def, Option.bind_some, Bool.and_eq_true, decide_eq_true_eq] at h
          split at h
          · cases h
            simp [replay, step]
          · contradiction
        | cons b more =>
          cases clear : clearLayer cards s a (src.order < ·) with
          | false => simp [directRun, first, step, clear, guard] at h; contradiction
          | true =>
            have tail := untilCard_replay (by simpa [directRun, first, step, clear, guard] using h)
            rw [replay, step]
            exact tail

private theorem directRun_replayVisits_empty (h : directRun p cards src dst s actions = some t) :
    replayVisits p s [] actions = some (t,[]) := by
  rw [replayVisits_nil, directRun_replay h]
  rfl

/-- The direct run already replays the actions to the target, so the generic
certificate replay does not need a second traversal. -/
private def checkDirectOnce (p : Program) (cards : List Observation) (src dst : Observation)
    (c : Certificate) (epoch := Epoch.sameRun) : Bool :=
  match replay p {names := c.names} c.history with
  | none => false
  | some s => validProfile p c.names && epoch.permits c.actions &&
    decide (directRun p cards src dst s c.actions = some c.target)

@[csimp] theorem checkDirect_eq_once : @checkDirect = @checkDirectOnce := by
  funext p cards src dst cert epoch
  cases hist : replay p {names := cert.names} cert.history with
  | none => simp [checkDirect, checkDirectOnce, hist]
  | some s =>
    cases run : directRun p cards src dst s cert.actions with
    | none => simp [checkDirect, checkDirectOnce, hist, run]
    | some t =>
      by_cases eq : t = cert.target
      · subst eq
        have reach := directRun_replay run
        have vis := directRun_replayVisits_empty run
        simp [checkDirect, checkDirectOnce, hist, run, checkCertificate, checkWitness, reach, vis]
      · simp [checkDirect, checkDirectOnce, hist, run, eq, checkCertificate, checkWitness]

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
