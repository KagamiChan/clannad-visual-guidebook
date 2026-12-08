import Clannad.Replay

namespace Clannad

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

private theorem narration_steps {p : Program} {code : Code} (loc : ∀ pc, p.fetch ⟨sid,pc⟩ = code.fetch pc)
    (cur : s.cursor = some ⟨sid,pc⟩) (room : n ≤ code.narrations pc) :
    replay p s (List.replicate n .advance) = some {s with cursor := some ⟨sid,pc+n⟩} := by
  induction n with
  | zero => cases s; simp_all [replay]
  | succ n ih =>
    rw [List.replicate_succ',replay_append,ih (by omega)]
    obtain ⟨line,serial,ins⟩ := Code.narrations_fetch (i := n) (pc := pc) (by omega : n < code.narrations pc)
    simp [replay,transition,loc,ins,execute,Nat.add_assoc]

inductive BatchAction where
  | act (a : Action)
  | narration (n : Nat)
  deriving Repr, Inhabited

def BatchAction.actions : BatchAction → List Action
  | .act a => [a]
  | .narration n => List.replicate n .advance

def localAction (p : Program) (id : Nat) (code : Code) (s : State) (b : BatchAction) : Option State := do
  let c ← s.cursor
  guard (c.scene == id)
  match b with
  | .act a => execute p s c (← code.fetch c.pc).op a
  | .narration n =>
    guard (n ≤ code.narrations c.pc)
    return {s with cursor := some {c with pc := c.pc+n}}

private theorem localAction_sound {p : Program} {code : Code} {id : Nat}
    (loc : ∀ pc, p.fetch ⟨id,pc⟩ = code.fetch pc) (h : localAction p id code s b = some t) :
    replay p s b.actions = some t := by
  cases cur : s.cursor with
  | none => simp [localAction,cur] at h
  | some c =>
    obtain ⟨sc,pc⟩ := c
    by_cases eq : sc = id
    · subst sc
      cases b with
      | act a =>
        cases ins : code.fetch pc with
        | none => simp [localAction,cur,ins,guard] at h
        | some i =>
          simp [localAction,cur,ins,guard] at h
          simp [BatchAction.actions,replay,transition,cur,loc,ins,h]
      | narration n =>
        by_cases room : n ≤ code.narrations pc
        · simp [localAction,cur,guard,room] at h
          cases h
          exact narration_steps loc cur room
        · simp [localAction,cur,guard,room] at h; contradiction
    · simp [localAction,cur,guard,eq] at h; contradiction

def localReplay (p : Program) (id : Nat) (code : Code) (s : State) : List BatchAction → Option State
  | [] => some s
  | b::rest => (localAction p id code s b).bind (fun t => localReplay p id code t rest)

theorem localReplay_sound {p : Program} {code : Code} {id : Nat} (loc : ∀ pc, p.fetch ⟨id,pc⟩ = code.fetch pc)
    (h : localReplay p id code s bs = some t) : replay p s (bs.flatMap BatchAction.actions) = some t := by
  induction bs generalizing s with
  | nil => exact h
  | cons b rest ih =>
    cases step : localAction p id code s b with
    | none => simp [localReplay,step] at h
    | some u =>
      simp only [List.flatMap_cons,replay_append,localAction_sound loc step,Option.bind_some]
      exact ih (by simpa [localReplay,step] using h)

theorem batch_reachable {p : Program} {code : Code} {id : Nat} (loc : ∀ pc, p.fetch ⟨id,pc⟩ = code.fetch pc)
    (h : localReplay p id code s bs = some t) : Reachable p s t :=
  checkWitness_sound p ⟨s,bs.flatMap BatchAction.actions,t⟩ (decide_eq_true (localReplay_sound loc h))

theorem Reachable.trans (a : Reachable p s u) (b : Reachable p u t) : Reachable p s t := by
  induction a with
  | refl => exact b
  | cons step _ ih => exact .cons step (ih b)

structure SceneView (p : Program) where
  id : Nat
  code : Code
  lookup : ∀ pc, p.fetch ⟨id,pc⟩ = code.fetch pc

def SceneView.ofFind {p : Program} (id : Nat) (sc : Scene)
    (found : p.sceneList.find? (·.id == id) = some sc) : SceneView p :=
  ⟨id,sc.stream,fun pc => by simp [Program.fetch,found]⟩

inductive Block (p : Program) where
  | single (a : Action)
  | scene (view : SceneView p) (bs : List BatchAction)

def Block.run (p : Program) (s : State) : Block p → Option State
  | .single a => transition p s a
  | .scene v bs => localReplay p v.id v.code s bs

def Block.actions {p : Program} : Block p → List Action
  | .single a => [a]
  | .scene _ bs => bs.flatMap BatchAction.actions

private theorem block_sound {p : Program} {b : Block p} (h : b.run p s = some t) :
    replay p s b.actions = some t := by
  cases b with
  | single a => change transition p s a = some t at h; simp [Block.actions,replay,h]
  | scene v bs => exact localReplay_sound v.lookup h

def scriptRun (p : Program) (s : State) : List (Block p) → Option State
  | [] => some s
  | b::tail => (b.run p s).bind (fun u => scriptRun p u tail)

theorem script_replay {p : Program} {bs : List (Block p)} (ok : scriptRun p s bs = some t) :
    replay p s (bs.flatMap Block.actions) = some t := by
  induction bs generalizing s with
  | nil => exact ok
  | cons b tail ih =>
    cases h : b.run p s with
    | none => simp [scriptRun,h] at ok
    | some u =>
      simp only [List.flatMap_cons,replay_append,block_sound h,Option.bind_some]
      exact ih (by simpa [scriptRun,h] using ok)

theorem script_reachable {p : Program} {bs : List (Block p)} (ok : scriptRun p s bs = some t) : Reachable p s t :=
  checkWitness_sound p ⟨s,bs.flatMap Block.actions,t⟩ (decide_eq_true (script_replay ok))

end Clannad
