import Clannad.BatchReplay
import Clannad.EndingFlow

namespace Clannad.Segment

def Accepts (input base : Store) := ∀ r v, input.lookup r = some v → base.read r = v
abbrev Writes := List Slot
def localSlot (r : Slot) := r.bank != .g
def covered (w : Writes) (r : Slot) := localSlot r || w.contains r

/-- Locals and explicitly updated globals come from the reference execution.
Every other global retains its value from this particular input. -/
def Frame (base : Store) (w : Writes) (ref actual : Store) :=
  ∀ r, actual.read r = if covered w r then ref.read r else base.read r

structure Snapshot where
  state : State
  writes : Writes := []
  deriving DecidableEq, Inhabited

def Represents (base : Store) (x : Snapshot) (s : State) :=
  s = { x.state with regs := s.regs } ∧ Frame base x.writes x.state.regs s.regs

def valid (input : Store) (x : Snapshot) (r : Slot) :=
  covered x.writes r || input.lookup r == some (x.state.regs.read r)

theorem eval_agrees (a : Accepts input base) (h : Frame base x.writes x.state.regs regs)
    (ok : Ending.readsOnly (valid input x) e = true) : e.eval regs = e.eval x.state.regs :=
  Ending.eval_eq_on_reads (fun r hr => by
    rw [h r]
    by_cases hc : covered x.writes r = true
    · simp [hc]
    · simpa [hc] using a r _ (by simpa [valid, hc] using hr)) ok

def mark (w : Writes) (r : Slot) :=
  if localSlot r || w.contains r then w else r :: w

theorem covered_mark : covered (mark w d) r = (r == d || covered w r) := by
  by_cases eq : r = d <;> by_cases loc : localSlot d <;> by_cases mem : d ∈ w <;>
    simp_all [mark, covered, List.contains_iff_mem, List.contains_cons, Bool.or_left_comm]

theorem frame_write (h : Frame base w ref regs) :
    Frame base (mark w d) (ref.write d v) (regs.write d v) := fun r => by
  by_cases e : r = d <;> simp [Store.read_write, covered_mark, e, h r]

def persistent (s : Store) : Store := s.filter (·.1.bank == .g)

theorem persistent_read (s : Store) (r : Slot) :
    (persistent s).read r = if r.bank == .g then s.read r else 0 := by
  unfold persistent Store.read
  rw [Store.lookupFilter s (fun k => k.bank == .g)]
  split <;> rfl

theorem frame_persistent (h : Frame base w ref regs) :
    Frame base w (persistent ref) (persistent regs) := fun r => by
  rw [persistent_read, persistent_read]
  cases r with
  | mk b i => cases b <;> first | exact h _ | simp [covered, localSlot]

def promote (input : Store) (mode : Slot) : List Promotion → Snapshot → Option Snapshot
  | [], x => some x
  | rule :: tail, x => do
    guard (Ending.readsOnly (valid input x) rule.guard)
    let y := if rule.guard.eval x.state.regs != 0 then
      { state := { x.state with regs := x.state.regs.write mode rule.mode }, writes := mark x.writes mode }
      else x
    promote input mode tail y

theorem promote_sound (a : Accepts input base) (h : Frame base x.writes x.state.regs regs)
    (ok : promote input mode rules x = some y) :
    Frame base y.writes y.state.regs (rules.foldl (fun s rule =>
      if rule.guard.eval s != 0 then s.write mode rule.mode else s) regs) := by
  induction rules generalizing x regs with
  | nil => cases ok; exact h
  | cons rule tail ih =>
    simp only [promote, guard, Option.bind_eq_bind] at ok
    split at ok <;> try contradiction
    rename_i bound
    simp only [Option.pure_def, Option.bind] at ok
    simp only [List.foldl_cons, eval_agrees a h bound]
    split at ok <;> rename_i cond <;> simp only [cond, if_true, if_false] <;> first
      | exact ih (x := ⟨_,_⟩) (frame_write h) ok
      | exact ih h ok

def redraw (input : Store) (p : Program) (x : Snapshot) :=
  promote input p.mode p.promotions.toList ⟨{ names := x.state.names, regs := persistent x.state.regs }, x.writes⟩

theorem promote_control (ok : promote input mode rules x = some y) :
    { y.state with regs := r } = { x.state with regs := r } := by
  induction rules generalizing x with
  | nil => cases ok; rfl
  | cons rule tail ih =>
    simp only [promote, guard, Option.bind_eq_bind] at ok
    split at ok <;> try contradiction
    simp only [Option.pure_def, Option.bind] at ok
    split at ok <;> have step := ih ok <;> exact step

theorem redraw_sound (a : Accepts input base) (h : Represents base x s)
    (ok : redraw input p x = some y) : Represents base y (title p s) := by
  have ctrl := promote_control (r := (title p s).regs) ok
  have names := congrArg State.names h.1
  constructor
  · rw [ctrl]
    simp [title, names]
  · simpa [title, titleUpdate, Array.foldl_toList] using
      promote_sound (x := ⟨_,x.writes⟩) a (frame_persistent h.2) ok

def permitted (input : Store) (x : Snapshot) : Op → Bool
  | .set _ e | .test e _ => Ending.readsOnly (valid input x) e
  | _ => true

def afterWrites (w : Writes) (op : Op) :=
  match op.destination with
  | some d => mark w d
  | none => w

private theorem execute_lift (a : Accepts input base) (h : Frame base x.writes x.state.regs regs)
    (bound : permitted input x op = true) (ok : execute p x.state c op action = some t) :
    ∃ u, execute p { x.state with regs } c op action = some u ∧
      (if t.cursor.isNone then u = title p { x.state with regs }
       else Represents base ⟨t, afterWrites x.writes op⟩ u) := by
  cases op <;> cases action <;>
    simp only [execute, Option.pure_def, Option.bind_eq_bind, guard] at ok ⊢ <;> try contradiction
  all_goals try rw [eval_agrees a h bound]
  all_goals repeat' first | split at ok | contradiction
  all_goals simp_all only [Option.bind, Option.some.injEq, if_true, if_false]
  all_goals repeat' first | split at ok | contradiction
  all_goals try simp_all only [Option.some.injEq]
  all_goals subst t
  all_goals refine ⟨_, rfl, ?_⟩
  all_goals first | rfl | exact ⟨rfl,h⟩ | exact ⟨rfl,frame_write h⟩

def instruction (input : Store) (p : Program) (x : Snapshot) (c : Cursor) (op : Op)
    (action : Action) : Option Snapshot := do
  guard (permitted input x op)
  let t ← execute p x.state c op action
  if t.cursor.isNone then redraw input p x else return ⟨t, afterWrites x.writes op⟩

theorem instruction_sound (a : Accepts input base) (h : Represents base x s)
    (cur : x.state.cursor = some c) (fetch : p.fetch c = some ins)
    (ok : instruction input p x c ins.op act = some y) :
    ∃ t, Step p s t ∧ Represents base y t := by
  cases permitted_eq : permitted input x ins.op <;>
    simp only [instruction, permitted_eq, guard, Option.bind_eq_bind, Option.pure_def, Option.bind] at ok
  · contradiction
  cases ex : execute p x.state c ins.op act with
  | none => simp [ex] at ok
  | some result =>
    obtain ⟨t, real, relation⟩ := execute_lift a h.2 permitted_eq ex
    refine ⟨t, .act act ?_, ?_⟩
    · rw [h.1]
      simpa [transition,cur,fetch] using real
    · cases atTitle : result.cursor <;> simp [ex,atTitle] at ok relation
      · rw [relation]
        exact redraw_sound a ⟨rfl,h.2⟩ ok
      · cases ok; exact relation

def enter (input : Store) (p : Program) (x : Snapshot) (i : Nat) : Option Snapshot := do
  guard x.state.cursor.isNone
  let entry ← p.entries[i]?
  guard (Ending.readsOnly (valid input x) entry.guard)
  let t ← enterTitle p x.state (.enter i)
  return ⟨t,x.writes⟩

theorem enter_sound (a : Accepts input base) (h : Represents base x s)
    (ok : enter input p x i = some y) : ∃ t, Step p s t ∧ Represents base y t := by

  cases cur : x.state.cursor <;> cases entry : p.entries[i]? <;>
    simp [enter,cur,entry,guard,Option.bind, failure] at ok
  rename_i e
  by_cases bound : Ending.readsOnly (valid input x) e.guard = true <;>
    simp [bound,enterTitle,entry,guard,Option.bind,failure] at ok
  by_cases enabled : e.guard.eval x.state.regs = 0 <;> simp [enabled,Option.bind,failure] at ok
  subst y
  refine ⟨{ cursor := some ⟨e.scene,0⟩, names := x.state.names, regs := persistent s.regs }, .act (.enter i) ?_, ⟨rfl,frame_persistent h.2⟩⟩
  rw [h.1]
  simp [transition,cur,enterTitle,entry,guard,eval_agrees a h.2 bound,enabled,persistent]

def localStep (input : Store) (v : SceneView p) (x : Snapshot) (b : BatchAction) : Option Snapshot := do
  let c ← x.state.cursor
  guard (c.scene == v.id)
  match b with
  | .act action => instruction input p x c (← v.code.fetch c.pc).op action
  | .narration n =>
    guard (n ≤ v.code.narrations c.pc)
    return {x with state := x.state.afterNarrations c n}

abbrev Lifts (p : Program) (base : Store) (x y : Snapshot) :=
  ∀ s, Represents base x s → ∃ t, Reachable p s t ∧ Represents base y t

theorem Lifts.trans (l : Lifts p base x y) (r : Lifts p base y z) : Lifts p base x z :=
  fun s hs => let ⟨t,st,ht⟩ := l s hs
              let ⟨u,tu,hu⟩ := r t ht
              ⟨u,st.trans tu,hu⟩

theorem localStep_sound {v : SceneView p} (a : Accepts input base) (ok : localStep input v x b = some y) :
    Lifts p base x y := by
  intro s h
  cases cur : x.state.cursor with
  | none => simp [localStep,cur] at ok
  | some c =>
    obtain ⟨sc,pc⟩ := c
    by_cases eq : sc = v.id
    · subst sc
      cases b with
      | act action =>
        cases ins : v.code.fetch pc with
        | none => simp [localStep,cur,ins,guard] at ok
        | some i =>
          obtain ⟨t,step,ht⟩ := instruction_sound a h cur ((v.lookup pc).trans ins)
            (by simpa [localStep,cur,ins,guard] using ok)
          exact ⟨t,.cons step (.refl _),ht⟩
      | narration n =>
        by_cases room : n ≤ v.code.narrations pc <;> simp [localStep,cur,guard,room,failure] at ok
        subst y
        have cs : s.cursor = some ⟨v.id,pc⟩ := (congrArg State.cursor h.1).trans cur
        exact ⟨s.afterNarrations ⟨v.id,pc⟩ n,
          replay_sound (narration_steps v.lookup cs room), by
            exact ⟨congrArg (fun z => z.afterNarrations ⟨v.id,pc⟩ n) h.1,h.2⟩⟩
    · simp [localStep,cur,eq,guard,failure] at ok

def walk (step : α → Snapshot → Option Snapshot) : List α → Snapshot → Option Snapshot
  | [], x => some x
  | b :: tail, x => (step b x).bind (walk step tail)

theorem walk_sound {step : α → Snapshot → Option Snapshot}
    (sound : ∀ b x y, step b x = some y → Lifts p base x y)
    (ok : walk step bs x = some y) : Lifts p base x y := by
  induction bs generalizing x with
  | nil => cases ok; exact fun s hs => ⟨s,.refl _,hs⟩
  | cons b tail ih =>
    cases one : step b x with
    | none => simp [walk,one] at ok
    | some z => exact (sound b x z one).trans (ih (by simpa [walk,one] using ok))

inductive Part (p : Program) where
  | enter (i : Nat)
  | scene (v : SceneView p) (steps : List BatchAction)

def Part.run (input : Store) : Part p → Snapshot → Option Snapshot
  | .enter i, x => Segment.enter input p x i
  | .scene v steps, x => walk (fun b z => localStep input v z b) steps x

theorem checked {parts : List (Part p)} (a : Accepts input base) (ok : walk (Part.run input) parts x = some y) :
    Lifts p base x y := by
  apply walk_sound (bs := parts) _ ok
  intro b z u h
  cases b with
  | enter i =>
    intro s hs
    obtain ⟨t,one,ht⟩ := enter_sound a hs h
    exact ⟨t,.cons one (.refl _),ht⟩
  | scene v steps => exact walk_sound (fun b z _ hb => localStep_sound (v := v) (b := b) (x := z) a hb) h

def initial (input : Store) : Snapshot :=
  ⟨{regs := persistent (input.filter (·.2 != 0))},[]⟩

/-- A checked segment can be instantiated at every admissible title. -/
structure Certified (p : Program) where
  input : Store
  exit : Snapshot
  parts : List (Part p)
  sound : ∀ base, Accepts input base → Lifts p base (initial input) exit

def Certified.ofParts (input : Store) (exit : Snapshot) (parts : List (Part p))
    (ok : walk (Part.run input) parts (initial input) = some exit) : Certified p :=
  ⟨input,exit,parts,fun _ a => checked a ok⟩

def overlay (w : Writes) (after before : Store) : Store :=
  after.filter (covered w ·.1) ++ before.filter (!covered w ·.1)

theorem overlay_read : (overlay w after before).read r =
    if covered w r then after.read r else before.read r := by
  unfold overlay Store.read
  rw [List.lookup_append, Store.lookupFilter, Store.lookupFilter before (fun k => !covered w k)]
  cases covered w r <;> simp

def combine (before after : Snapshot) : Snapshot :=
  ⟨{after.state with regs := overlay after.writes after.state.regs before.state.regs},
    after.writes ++ before.writes⟩

theorem frame_chain (ab : Frame base x.writes x.state.regs mid)
    (bc : Frame mid y.writes y.state.regs last) :
    Frame base (combine x y).writes (combine x y).state.regs last := fun r => by
  rw [bc r, ab r]
  by_cases loc : localSlot r <;> by_cases b : r ∈ x.writes <;> by_cases c : r ∈ y.writes <;>
    simp [combine,overlay_read,covered,loc,b,c]

def attach (input : Store) (seg : Certified p) (x : Snapshot) : Option Snapshot := do
  guard (x.state == {regs := persistent x.state.regs})
  guard (seg.input.all fun (r,v) => valid input x r && x.state.regs.read r == v)
  return combine x seg.exit

theorem attach_sound (a : Accepts input base) (seg : Certified p)
    (ok : attach input seg x = some y) : Lifts p base x y := by
  intro s hs
  simp only [attach,guard,Option.bind_eq_bind,Option.pure_def,Option.bind] at ok
  split at ok <;> try contradiction
  rename_i title
  split at ok <;> try contradiction
  rename_i required
  split at title <;> try contradiction
  split at required <;> try contradiction
  cases ok
  have ctrl : x.state = {regs := persistent x.state.regs} := eq_of_beq (by assumption)
  have fits : Accepts seg.input s.regs := by
    intro r v found
    obtain ⟨l₁,l₂,eq,_⟩ := List.lookup_eq_some_iff.mp found
    have mem : (r,v) ∈ seg.input := by simp [eq]
    have pair := List.all_eq_true.mp (by assumption : seg.input.all (fun (r,v) => valid input x r && x.state.regs.read r == v) = true) _ mem
    simp only [Bool.and_eq_true,beq_iff_eq] at pair
    exact (eval_agrees (e := .read r) a hs.2 pair.1).trans pair.2
  have start : Represents s.regs (initial seg.input) s := by
    constructor
    · exact hs.1.trans (congrArg (fun z : State => {z with regs := s.regs}) ctrl)
    · intro r
      cases loc : localSlot r
      · simp [initial,covered,loc]
      · have ng : (r.bank == .g) = false := by simpa [localSlot] using loc
        have eq := congrArg (fun z : State => z.regs.read r) ctrl
        simpa [hs.2 r,initial,covered,loc,persistent_read,ng] using eq
  obtain ⟨t,reach,ht⟩ := seg.sound s.regs fits s start
  exact ⟨t,reach,ht.1,frame_chain hs.2 ht.2⟩

/-- Compose certified exits without inspecting either segment's instructions. -/
theorem compose {segments : List (Certified p)} (a : Accepts input base) (ok : walk (attach input) segments x = some y) :
    Lifts p base x y :=
  walk_sound (fun seg _ _ h => attach_sound a seg h) ok

theorem accepts_of_all (h : input.all (fun (r,v) => base.read r == v) = true) : Accepts input base := by
  intro r v found
  obtain ⟨l₁,l₂,eq,_⟩ := List.lookup_eq_some_iff.mp found
  exact eq_of_beq (List.all_eq_true.mp h (r,v) (by simp [eq]))

theorem title_start (base input : Store) :
    Represents (persistent base) (initial input) {regs := persistent base} := by
  refine ⟨rfl, fun r => ?_⟩
  by_cases g : r.bank = .g <;> simp [initial,covered,localSlot,persistent_read,g]

end Clannad.Segment
