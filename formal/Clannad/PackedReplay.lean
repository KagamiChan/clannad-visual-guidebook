import Clannad.Replay

namespace Clannad.PackedReplay

def offset (pos : Cursor) (i : Nat) : Cursor := {pos with pc := pos.pc+i}

theorem fetch (p : Program) (h : i < p.narrationRoom pos) :
    ∃ line serial, p.fetch (offset pos i) = some ⟨line,.nar (some serial)⟩ := by
  cases sc : p.findScene? pos.scene with
  | none => simp [Program.narrationRoom,sc] at h
  | some scene =>
    have found := p.sceneTable.lookup_eq_find pos.scene
    change p.findScene? pos.scene = _ at found
    simpa [Program.fetch,offset,Program.sceneList,← found,sc] using
      Code.narrations_fetch (by simpa [Program.narrationRoom,sc] using h :
        i < scene.stream.narrations pos.pc)

theorem advance (p : Program) (s : State) (h : i < p.narrationRoom pos) :
    transition p (s.afterNarrations pos i) .advance = some (s.afterNarrations pos (i+1)) := by
  obtain ⟨line,serial,ins⟩ := fetch p h
  change p.fetch ⟨pos.scene,pos.pc+i⟩ = _ at ins
  simp [transition,State.afterNarrations,ins,execute,Nat.add_assoc]

/-- Limit a jump to the first PC where the observation can matter. -/
def before (pos site : Cursor) (room : Nat) : Nat :=
  if pos.scene == site.scene && pos.pc ≤ site.pc then min room (site.pc-pos.pc) else room

theorem before_le : before pos site room ≤ room := by
  unfold before; split <;> omega

theorem before_ne (h : i < before pos site room) : offset pos i ≠ site := by
  rintro rfl
  simp [before,offset] at h; omega

private structure Prefix (xs : List Action) (limit : Nat) (keepLast : Bool) where
  count : Nat
  rest : List Action
  bound : count ≤ limit
  split : xs = List.replicate count .advance ++ rest
  terminal : keepLast = true → 0 < count → rest ≠ []

private def takeAdvances (keep : Bool) (limit : Nat) (xs : List Action) : Prefix xs limit keep :=
  go limit 0 xs (by omega) rfl (by omega)
where
  go (fuel count : Nat) (rest : List Action) (size : count+fuel = limit)
      (split : xs = List.replicate count .advance ++ rest)
      (terminal : keep = true → 0 < count → rest ≠ []) : Prefix xs limit keep :=
    match fuel, rest with
    | n+1, .advance :: tail =>
      if stop : keep && tail.isEmpty then ⟨count,_,by omega,split,terminal⟩ else
      go n (count+1) tail (by omega) (by simpa [List.replicate_succ',List.append_assoc] using split)
        (by intro k _ empty; simp [k,empty] at stop)
    | _, remaining => ⟨count,remaining,by omega,split,terminal⟩

/-- Replay an action list in source order. A checker supplies the safe extent
at its current state. Only consecutive advances can consume that extent. -/
@[specialize] private def fold (keepLast : Bool) (room : σ → Nat) (jump : σ → Nat → σ)
    (step : σ → Action → Option σ) (empty : σ → Option β) (last : σ → Action → Option β)
    (s : σ) (xs : List Action) : Option β :=
  match xs with
  | [] => empty s
  | a :: tail =>
    let chunk := takeAdvances keepLast (if a == .advance then room s else 0) (a::tail)
    if 0 < chunk.count then fold keepLast room jump step empty last (jump s chunk.count) chunk.rest
    else if tail.isEmpty then last s a else (step s a).bind (fold keepLast room jump step empty last · tail)
termination_by xs.length
decreasing_by
  · have size := congrArg List.length chunk.split
    simp only [List.length_cons,List.length_append,List.length_replicate] at size
    change chunk.rest.length < tail.length+1
    omega
  · simp

private theorem fold_eq (spec : σ → List Action → Option β)
    (nil_ok : ∀ s, spec s [] = empty s)
    (last_ok : ∀ s a, spec s [a] = last s a)
    (step_ok : ∀ s a b tail, spec s (a::b::tail) = (step s a).bind (spec · (b::tail)))
    (jump_ok : ∀ s n rest, 0 < n → n ≤ room s → (keepLast = true → rest ≠ []) →
      spec s (List.replicate n .advance ++ rest) = spec (jump s n) rest) (s : σ) (xs : List Action) :
    fold keepLast room jump step empty last s xs = spec s xs := by
  generalize len : xs.length = size
  induction size using Nat.strongRecOn generalizing xs s with
  | ind size ih =>
    cases xs with
    | nil => simpa [fold] using (nil_ok s).symm
    | cons a tail =>
      rw [fold]
      let chunk := takeAdvances keepLast (if a == .advance then room s else 0) (a::tail)
      change (if 0 < chunk.count then _ else _) = _
      by_cases positive : 0 < chunk.count
      · rw [if_pos positive]
        have size := congrArg List.length chunk.split
        simp only [List.length_cons,List.length_append,List.length_replicate] at size
        change fold _ _ _ _ _ _ (jump s chunk.count) chunk.rest = _
        rw [ih chunk.rest.length (by simp at len; omega) _ _ rfl]
        have bound := chunk.bound
        split at bound <;> try omega
        exact (jump_ok s _ _ positive bound (fun k => chunk.terminal k positive)).symm.trans
          (congrArg (spec s) chunk.split.symm)
      · rw [if_neg positive]
        cases tail with
        | nil => simpa using (last_ok s a).symm
        | cons b more =>
          simp only [List.isEmpty_cons,Bool.false_eq_true,↓reduceIte,step_ok]
          cases step s a <;> simp [ih (b::more).length (by simp at len ⊢; omega) _ _ rfl]

/-- Chain the individual transparent advances in a certified span. The
terminal-sensitive checkers require another action after its last advance. -/
private theorem span (run : σ → List Action → Option β) (atPC : Nat → σ)
    (single : ∀ i < n, ∀ tail, (keep = true → tail ≠ []) →
      run (atPC i) (.advance :: tail) = run (atPC (i+1)) tail)
    (terminal : keep = true → rest ≠ []) :
    run (atPC 0) (List.replicate n .advance ++ rest) = run (atPC n) rest := by
  induction n generalizing rest with
  | zero => rfl
  | succ n ih =>
    rw [List.replicate_succ',List.append_assoc]
    exact (ih (fun i h => single i (by omega)) (by simp)).trans (single n (by omega) rest terminal)

/-- The checker may narrow a packed leaf at a watched cursor. Memory is held
fixed only over the span for which its checker proves transparency. -/
@[inline] def run (p : Program) (keep : Bool) (limit : Cursor → α → Nat → Nat)
    (step : State → α → Action → Option (State × α)) (empty : State → α → Option β)
    (last : State → α → Action → Option β) (s : State) (m : α) :=
  fold keep (fun (s,m) => (s.cursor.map fun pos => limit pos m (p.narrationRoom pos)).getD 0)
    (fun (s,m) n => (s.afterNarrations s.cursor.get! n,m))
    (fun (s,m) => step s m) (fun (s,m) => empty s m) (fun (s,m) => last s m) (s,m)

theorem run_eq (spec : State → α → List Action → Option β)
    (nil_ok : ∀ s m, spec s m [] = empty s m)
    (last_ok : ∀ s m a, spec s m [a] = last s m a)
    (step_ok : ∀ s m a b tail, spec s m (a::b::tail) =
      (step s m a).bind fun (u,k) => spec u k (b::tail))
    (transparent : ∀ (s : State) m pos i, i < limit pos m (p.narrationRoom pos) → ∀ tail,
      (keep = true → tail ≠ []) →
      spec (s.afterNarrations pos i) m (.advance :: tail) = spec (s.afterNarrations pos (i+1)) m tail)
    (s : State) (m : α) (xs : List Action) :
    run p keep limit step empty last s m xs = spec s m xs := by
  unfold run
  apply fold_eq (σ := State × α) (fun (s,m) => spec s m) (fun (s,m) => nil_ok s m)
    (fun (s,m) => last_ok s m) (fun (s,m) => step_ok s m)
  rintro ⟨s,m⟩ n tail positive bound terminal
  cases cur : s.cursor with
  | none => simp [cur] at bound; omega
  | some pos =>
    simp [cur] at bound ⊢
    have start : s.afterNarrations pos 0 = s := by cases s; simp_all [State.afterNarrations]
    simpa only [start] using span (fun t => spec t m) (s.afterNarrations pos)
      (fun i h => transparent s m pos i (by omega)) terminal

@[inline] def track (p : Program) (limit : Cursor → α → Nat → Nat)
    (update : State → α → Action → α) :=
  let step := fun s m a => (transition p s a).map (·,update s m a)
  run p false limit step (fun s m => some (s,m)) step

theorem track_eq (spec : State → α → List Action → Option (State × α))
    (nil_ok : ∀ s m, spec s m [] = some (s,m))
    (cons_ok : ∀ s m a tail, spec s m (a::tail) =
      (transition p s a).bind fun u => spec u (update s m a) tail)
    (bound : ∀ pos m n, limit pos m n ≤ n)
    (unchanged : ∀ (s : State) m pos i, i < limit pos m (p.narrationRoom pos) →
      update (s.afterNarrations pos i) m .advance = m) (s m xs) :
    track p limit update s m xs = spec s m xs := by
  unfold track
  apply run_eq spec nil_ok
  · intro s m a; rw [cons_ok]; cases transition p s a <;> simp [nil_ok]
  · intro s m a b tail; rw [cons_ok]; cases transition p s a <;> rfl
  · intro s m pos i h tail _
    rw [cons_ok,advance p s (Nat.lt_of_lt_of_le h (bound ..)),unchanged s m pos i h]
    rfl

/-- Replay a supplied history, letting its consumer count a whole narration
span (for example, to retain an exact action offset or a run-length path). -/
@[inline] def scan (p : Program) (update : State → α → Action → α) (advance : α → Nat → α)
    (s : State) (initial : α) :=
  let step := fun (s,m) a => (transition p s a).map (·,update s m a)
  fold false (fun (s,_) => (s.cursor.map p.narrationRoom).getD 0)
    (fun (s,m) n => (s.afterNarrations s.cursor.get! n,advance m n))
    step some step (s,initial)

end Clannad.PackedReplay
