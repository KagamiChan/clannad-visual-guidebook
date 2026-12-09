import Clannad.BatchReplay
import Clannad.Solver

namespace Clannad

abbrev MenuVisits := List (State × Nat)

structure Choices where
  current : MenuVisits := []
  saved : Option MenuVisits := none
  loaded : Option MenuVisits := none
  deriving Inhabited

/-- The declared school save/load transfer at one instruction, if any. The
archive bank keeps a copy of an `.f` school event across playthroughs. -/
def schoolTransferPair (p : Program) (pos : Cursor) (save : Bool) : Option (Slot × Slot) :=
  (p.fetch pos).bind fun ins => do
    guard (if save then pos.scene == 6514 else pos.scene == 6800)
    if save then
      let .set archive (.read school) := ins.op | none
      guard (school.bank == .f && archive.bank == .g)
      guard ((school.index == 826 && archive.index == 58 && ins.line == 733) ||
        (school.index == 833 && archive.index == 63 && ins.line == 738))
      return (school,archive)
    else
      let .set school (.read archive) := ins.op | none
      guard (school.bank == .f && archive.bank == .g)
      guard ((school.index == 826 && archive.index == 58 && ins.line == 16) ||
        (school.index == 833 && archive.index == 63 && ins.line == 21))
      return (school,archive)

/-- Last copy in each uninterrupted block of fourteen transfers. Both source
location and transfer direction are checked against the executing program. This
is the final F833/G63 copy only; `recordChoice` uses it to record the whole
school menu block once. The per-register D2 checks use `schoolTransferPair`. -/
def schoolTransfer (p : Program) (pos : Cursor) (save : Bool) : Bool :=
  let school := Slot.mk .f 833
  let archive := Slot.mk .g 63
  (if save then pos.scene == 6514 else pos.scene == 6800) &&
    (p.fetch pos).any fun ins =>
      if save then ins.line == 738 && ins.op == .set archive (.read school)
      else ins.line == 21 && ins.op == .set school (.read archive)

def recordChoice (p : Program) (mem : Choices) (s : State) (a : Action) : Choices :=
  match a,s.cursor with
  | .enter _,_ => {saved := mem.saved}
  | .choose i,some _ => {mem with current := (s,i)::mem.current}
  | .advance,some pos =>
    if schoolTransfer p pos true then {mem with saved := some mem.current}
    else if schoolTransfer p pos false then {mem with loaded := mem.saved}
    else mem
  | _,_ => mem

structure CardSite where
  id : String
  site : Observation
  prior : Option (Array Observation) := none
  skipped : Bool := false
  fromSave : Bool := false
  excludedChoices : Array (Array Observation) := #[]
  deriving Inhabited

def lastVisit (opts : Array Observation) (mem : MenuVisits) : Option (State × Nat) :=
  mem.find? fun (prev,i) => opts.any fun o => ({o with action := none} : Observation).matches prev (.choose i)

/-- A nested question is shown only if the earlier option did not already
decide the result. Missing game mappings cannot establish an absence. -/
def allowsHistory (excluded : Array (Array Observation)) (mem : Choices) : Bool :=
  excluded.all fun opts => !opts.isEmpty && !(lastVisit opts mem.current).any fun (s,i) =>
    opts.any fun o => o.matches s (.choose i)

def CardSite.matches (card : CardSite) (s : State) (a : Action) (mem : Choices) :=
  card.site.matches s a && allowsHistory card.excludedChoices mem && card.prior.all fun opts =>
    let visits := if card.fromSave then mem.loaded else some mem.current
    visits.any fun history => match lastVisit opts history with
    | some (prev,i) => opts.any fun o => o.matches prev (.choose i)
    | none => !opts.isEmpty && card.skipped

abbrev CardIndex := Std.HashMap Cursor (Array CardSite)

/-- Simultaneous cards at the same display level stay grouped. An endpoint only
identifies a single card if its history and scope resolve the whole group. -/
def layers (idx : CardIndex) (s : State) (a : Action) (mem : Choices) : List (List String) := Id.run do
  let some pos := s.cursor | return []
  let some cards := idx[pos]? | return []
  let hits := cards.toList.filter (fun card => card.matches s a mem)
  let ranks := (hits.map (·.site.order)).eraseDups.mergeSort (· ≤ ·)
  return ranks.map fun i => ((hits.filter (·.site.order == i)).map (·.id)).eraseDups

def withHistory (p : Program) (s : State) (mem : Choices) : List Action → Option (State × Choices)
  | [] => some (s,mem)
  | a::rest => do withHistory p (← transition p s a) (recordChoice p mem s a) rest

private def withHistoryPacked (p : Program) :=
  PackedReplay.track p (fun _ _ room => room) (fun s m a => recordChoice p m s a)

private theorem recordChoice_narration {s : State} (h : i < p.narrationRoom pos) :
    recordChoice p m (s.afterNarrations pos i) .advance = m := by
  obtain ⟨line,serial,ins⟩ := PackedReplay.fetch p h
  simp [recordChoice,State.afterNarrations,schoolTransfer,PackedReplay.offset] at ins ⊢
  simp [ins]

@[csimp] theorem withHistory_eq_packed : withHistory = withHistoryPacked := by
  funext p s m xs
  apply Eq.symm
  apply PackedReplay.track_eq (withHistory p) (fun _ _ => rfl) (fun _ _ _ _ => rfl)
    (fun _ _ _ => Nat.le_refl _)
  intro s m pos i h
  exact recordChoice_narration h

private def runRoom (p : Program) (s : State) (a : Action) : Nat :=
  if a == .advance then (s.cursor.map p.narrationRoom).getD 0 else 0

@[specialize] private def scanRun (p : Program) (update : State → α → Action → α)
    (batch : α → Nat → α) (a : Action) (s : State) (m : α) : (count : Nat) → Option (State × α)
  | 0 => some (s,m)
  | left+1 =>
    let n := min (left+1) (runRoom p s a)
    if h : 0 < n then
      scanRun p update batch a (s.afterNarrations s.cursor.get! n) (batch m n) (left+1-n)
    else do
      scanRun p update batch a (← transition p s a) (update s m a) left
termination_by count => count
decreasing_by all_goals omega

/-- Solver paths store newest runs first. Reverse the runs once and consume their
counts directly, retaining the checker's update at every ordinary action. -/
@[inline] def PackedReplay.scanMoves (p : Program) (update : State → α → Action → α)
    (batch : α → Nat → α) (s : State) (m : α) (moves : Solver.Moves) :=
  moves.reverse.foldlM (fun (u,k) (a,n) => scanRun p update batch a u k n) (s,m)

def withHistoryMoves (p : Program) (s : State) (m : Choices) (moves : Solver.Moves) :=
  PackedReplay.scanMoves p (fun u k a => recordChoice p k u a) (fun k _ => k) s m moves

private theorem history_span (pos : Cursor) (cur : s.cursor = some pos)
    (bound : n ≤ p.narrationRoom pos) (rest : List Action) :
    withHistory p s m (List.replicate n .advance ++ rest) =
      withHistory p (s.afterNarrations pos n) m rest := by
  induction n generalizing rest with
  | zero => cases s; simp_all [State.afterNarrations]
  | succ n ih =>
    rw [List.replicate_succ',List.append_assoc,ih (by omega)]
    simp [withHistory,PackedReplay.advance p s (by omega : n < p.narrationRoom pos),
      recordChoice_narration (by omega : n < p.narrationRoom pos)]

private theorem scanRun_history (s : State) (m : Choices) (a : Action) (n : Nat) (rest : List Action) :
    (scanRun p (fun u k a => recordChoice p k u a) (fun k _ => k) a s m n).bind
      (fun x => withHistory p x.1 x.2 rest) = withHistory p s m (List.replicate n a ++ rest) := by
  induction n using Nat.strongRecOn generalizing s m with
  | ind n ih =>
    cases n with
    | zero => simp [scanRun]
    | succ n =>
      rw [scanRun]
      split
      next posSteps =>
        cases a <;> simp [runRoom] at posSteps
        case advance =>
          cases cur : s.cursor with
          | none => simp [cur] at posSteps
          | some pos =>
            let k := min (n+1) (p.narrationRoom pos)
            have hk : 0 < k := by simpa [k,cur] using posSteps
            have le : k ≤ n+1 := Nat.min_le_left ..
            simp only [runRoom,beq_self_eq_true,↓reduceIte,cur,Option.map_some,Option.getD_some,
              Option.get!_some]
            refine (ih (n+1-k) (by omega) (s.afterNarrations pos k) m).trans ?_
            have splitCount : n+1 = k + (n+1-k) := by omega
            conv => rhs; rw [splitCount,← List.append_replicate_replicate,List.append_assoc]
            exact (history_span pos cur (Nat.min_le_right ..) _).symm
      next =>
        rw [List.replicate_succ,List.cons_append,withHistory]
        cases step : transition p s a with
        | none => rfl
        | some u => exact ih n (by omega) u (recordChoice p m s a)

theorem withHistoryMoves_eq (p : Program) (s : State) (m : Choices) (moves : Solver.Moves) :
    withHistoryMoves p s m moves = withHistory p s m (Solver.expand moves) := by
  unfold withHistoryMoves PackedReplay.scanMoves Solver.expand
  rw [List.foldl_eq_foldr_reverse]
  induction moves.reverse generalizing s m with
  | nil => rfl
  | cons run rest ih =>
    obtain ⟨a,n⟩ := run
    simp only [List.foldlM_cons,List.foldr_cons]
    change Option.bind _ _ = _
    rw [← scanRun_history]
    congr 1
    funext ⟨u,k⟩
    exact ih u k

inductive Recorded (p : Program) : State → Choices → State → Choices → Prop where
  | nil : Recorded p s m s m
  | cons : transition p s a = some u → Recorded p u (recordChoice p m s a) t last → Recorded p s m t last

theorem withHistory_sound (h : withHistory p s m actions = some (t,last)) : Recorded p s m t last := by
  induction actions generalizing s m with
  | nil => cases Option.some.inj h; exact .nil
  | cons a rest ih =>
    cases step : transition p s a with
    | none => simp [withHistory,step] at h
    | some u => exact .cons step (ih (by simpa [withHistory,step] using h))

def sameStepEdge (src dst : String) : List (List String) → Bool
  | x::y::rest => (x == [src] && y == [dst]) || sameStepEdge src dst (y::rest)
  | _ => false

inductive NextMapped (p : Program) (idx : CardIndex) (dst : String) : State → Choices → State → Prop where
  | hit : (layers idx s a mem).head? = some [dst] → transition p s a = some u → NextMapped p idx dst s mem u
  | skip : layers idx s a mem = [] → transition p s a = some u →
      NextMapped p idx dst u (recordChoice p mem s a) t → NextMapped p idx dst s mem t

def nextMapped (p : Program) (idx : CardIndex) (dst : String) (s : State) (mem : Choices) :
    List Action → Option State
  | [] => none
  | [a] => if (layers idx s a mem).head? == some [dst] then transition p s a else none
  | a::b::rest => do
    guard ((layers idx s a mem).isEmpty)
    nextMapped p idx dst (← transition p s a) (recordChoice p mem s a) (b::rest)

private def unmappedRoom (idx : CardIndex) (pos : Cursor) : Nat → Nat
  | 0 => 0
  | n+1 => if idx[pos]?.isSome then 0 else unmappedRoom idx (PackedReplay.offset pos 1) n + 1

private theorem unmappedRoom_clear (h : i < unmappedRoom idx pos n) :
    i < n ∧ idx[PackedReplay.offset pos i]? = none := by
  induction n generalizing pos i with
  | zero => contradiction
  | succ n ih =>
    cases entry : idx[pos]? with
    | some => simp [unmappedRoom,entry] at h
    | none =>
      simp only [unmappedRoom,entry,Option.isSome_none,Bool.false_eq_true,↓reduceIte] at h
      cases i with
      | zero => simpa [PackedReplay.offset] using entry
      | succ i =>
        obtain ⟨bound,miss⟩ := ih (Nat.lt_of_succ_lt_succ h)
        exact ⟨by omega,by simpa [PackedReplay.offset,Nat.add_assoc,Nat.add_comm 1] using miss⟩

private def nextMappedPacked (p : Program) (idx : CardIndex) (dst : String) :=
  PackedReplay.run p true (fun pos _ room => unmappedRoom idx pos room)
    (fun s m a => do
      guard (layers idx s a m).isEmpty
      return (← transition p s a,recordChoice p m s a))
    (fun _ _ => none) (fun s m a =>
      if (layers idx s a m).head? == some [dst] then transition p s a else none)

@[csimp] theorem nextMapped_eq_packed : nextMapped = nextMappedPacked := by
  funext p idx dst s m xs
  apply Eq.symm
  apply PackedReplay.run_eq (nextMapped p idx dst) (fun _ _ => rfl) (fun _ _ _ => rfl)
  · intro s m a b rest
    cases ls : layers idx s a m <;> cases st : transition p s a <;> simp [nextMapped,ls,st,guard] <;> rfl
  · intro s m pos i h tail terminal
    obtain ⟨room,miss⟩ := unmappedRoom_clear h
    have noLayers : layers idx (s.afterNarrations pos i) .advance m = [] := by
      change idx[(⟨pos.scene,pos.pc+i⟩ : Cursor)]? = none at miss
      simp [layers,State.afterNarrations,miss,Id.run]
    cases tail with
    | nil => exact (terminal rfl rfl).elim
    | cons b rest =>
      simp only [nextMapped.eq_3,noLayers,PackedReplay.advance p s room,recordChoice_narration room]; rfl

theorem nextMapped_sound (h : nextMapped p idx dst s mem acts = some t) : NextMapped p idx dst s mem t := by
  induction acts generalizing s mem with
  | nil => contradiction
  | cons a tail ih =>
    cases tail with
    | nil =>
      simp only [nextMapped] at h
      split at h
      · exact .hit (eq_of_beq (by assumption)) h
      · contradiction
    | cons b tail =>
      cases ls : layers idx s a mem with
      | nil =>
        cases step : transition p s a with
        | none => simp [nextMapped,ls,step,guard] at h
        | some u => exact .skip ls step (ih (by simpa [nextMapped,ls,step,guard] using h))
      | cons => simp [nextMapped,ls,guard] at h; contradiction

inductive DirectMapped (p : Program) (idx : CardIndex) (src dst : String) : State → Choices → State → Prop where
  | together : sameStepEdge src dst (layers idx s a mem) = true → transition p s a = some t →
      DirectMapped p idx src dst s mem t
  | apart : (layers idx s a mem).getLast? = some [src] → transition p s a = some u →
      NextMapped p idx dst u (recordChoice p mem s a) t → DirectMapped p idx src dst s mem t

def mappedSegment (p : Program) (idx : CardIndex) (src dst : String) (s : State) (mem : Choices) :
    List Action → Option State
  | [] => none
  | [a] => if sameStepEdge src dst (layers idx s a mem) then transition p s a else none
  | a::b::rest => do
    guard ((layers idx s a mem).getLast? == some [src])
    nextMapped p idx dst (← transition p s a) (recordChoice p mem s a) (b::rest)

theorem mappedSegment_sound (h : mappedSegment p idx src dst s mem acts = some t) :
    DirectMapped p idx src dst s mem t := by
  cases acts with
  | nil => contradiction
  | cons a more =>
    cases more with
    | nil =>
      simp only [mappedSegment] at h
      split at h
      · exact .together (by assumption) h
      · contradiction
    | cons b more =>
      by_cases last : (layers idx s a mem).getLast? = some [src]
      · cases step : transition p s a with
        | none => simp [mappedSegment,last,step,guard] at h
        | some u => exact .apart last step (nextMapped_sound (by simpa [mappedSegment,last,step,guard] using h))
      · simp [mappedSegment,last,guard] at h; contradiction

def checkMapped (p : Program) (idx : CardIndex) (src dst : String) (cert : Certificate) :=
  checkCertificate p [] cert && ((withHistory p {names := cert.names} {} cert.history).bind
    (fun (s,m) => mappedSegment p idx src dst s m cert.actions)) == some cert.target

/-- Both parts execute the supplied actions. Check the mapped replay's endpoint
directly, retaining the profile and same-run restrictions on the certificate. -/
private def checkMappedOnce (p : Program) (idx : CardIndex) (src dst : String) (cert : Certificate) :=
  validProfile p cert.names && Epoch.sameRun.permits cert.actions &&
    ((withHistory p {names := cert.names} {} cert.history).bind
    (fun (s,m) => mappedSegment p idx src dst s m cert.actions)) == some cert.target

theorem withHistory_replay (h : withHistory p s m acts = some (t,last)) :
    replay p s acts = some t := by
  induction acts generalizing s m with
  | nil => cases Option.some.inj h; rfl
  | cons a rest ih =>
    cases step : transition p s a with
    | none => simp [withHistory,step] at h
    | some u => simpa [replay,step] using ih (by simpa [withHistory,step] using h)

private theorem nextMapped_replay (h : nextMapped p idx dst s mem acts = some t) :
    replay p s acts = some t := by
  induction acts generalizing s mem with
  | nil => contradiction
  | cons a rest ih =>
    cases rest with
    | nil =>
      simp [nextMapped] at h
      simpa [replay] using h.2
    | cons b more =>
      simp [nextMapped,Option.bind_eq_some,guard] at h
      obtain ⟨_,u,step,tail⟩ := h
      rw [replay,step]; exact ih tail

private theorem mappedSegment_replay (h : mappedSegment p idx src dst s mem acts = some t) :
    replay p s acts = some t := by
  cases acts with
  | nil => contradiction
  | cons a rest =>
    cases rest with
    | nil =>
      simp [mappedSegment] at h
      simpa [replay] using h.2
    | cons b more =>
      simp [mappedSegment,Option.bind_eq_some,guard] at h
      obtain ⟨_,u,step,tail⟩ := h
      rw [replay,step]; exact nextMapped_replay tail

private theorem replayVisits_empty (h : replay p s acts = some t) :
    replayVisits p s [] acts = some (t,[]) := by
  induction acts generalizing s with
  | nil => cases Option.some.inj h; rfl
  | cons a rest ih =>
    cases step : transition p s a with
    | none => simp [replay,step] at h
    | some u => simpa [replayVisits,step,observe] using ih (by simpa [replay,step] using h)

@[csimp] theorem checkMapped_eq_once : checkMapped = checkMappedOnce := by
  funext p idx src dst cert
  cases hist : withHistory p {names := cert.names} {} cert.history with
  | none => simp [checkMapped,checkMappedOnce,hist]
  | some pair =>
    obtain ⟨s,m⟩ := pair
    by_cases hit : mappedSegment p idx src dst s m cert.actions = some cert.target
    · have run := mappedSegment_replay hit
      simp [checkMapped,checkMappedOnce,hist,hit,checkCertificate,withHistory_replay hist,
        checkWitness,run,replayVisits_empty run]
    · simp [checkMapped,checkMappedOnce,hist,beq_eq_false_iff_ne.mpr hit]

theorem checkMapped_sound (ok : checkMapped p idx src dst cert = true) :
    validProfile p cert.names = true ∧ Epoch.sameRun.permits cert.actions = true ∧
    Reachable p {names := cert.names} cert.target ∧ ∃ s m,
    Recorded p {names := cert.names} {} s m ∧ DirectMapped p idx src dst s m cert.target := by
  simp only [checkMapped,Bool.and_eq_true,beq_iff_eq] at ok
  obtain ⟨profile,epoch,s,legal,suffix,_,_⟩ := checkCertificate_sound ok.1
  refine ⟨profile,epoch,legal.trans suffix,?_⟩
  cases hist : withHistory p {names := cert.names} {} cert.history with
  | none => simp [hist] at ok
  | some pair =>
    obtain ⟨t,m⟩ := pair
    exact ⟨t,m,withHistory_sound hist,mappedSegment_sound (by simpa [hist] using ok.2)⟩

end Clannad
