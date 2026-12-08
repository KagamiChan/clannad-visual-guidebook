import Clannad.Replay

namespace Clannad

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
    return s.afterNarrations c n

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
