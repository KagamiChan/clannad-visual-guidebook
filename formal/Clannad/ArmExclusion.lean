import Clannad.ReadFlow
import Clannad.AfterStory

namespace Clannad.ArmExclusion

/-- A write before the next visit to the controlling menu in this playthrough.
Returning to the title terminates the path. Other inputs are unrestricted. -/
inductive CanWrite (p : Program) (menu writer : Cursor) : State → Prop where
  | hit : s.cursor = some writer → CanWrite p menu writer s
  | step : s.cursor = some c → c ≠ menu → p.fetch c = some ins →
      execute p s c ins.op a = some t → CanWrite p menu writer t → CanWrite p menu writer s

private def outside (menu writer c : Cursor) : Bool :=
  !(c.scene == writer.scene && menu.pc < c.pc && c.pc ≤ writer.pc)

private def closedAt (menu writer c : Cursor) (op : Op) : Bool :=
  let safe := outside menu writer
  let next := Cursor.mk c.scene (c.pc+1)
  if c == menu || !safe c then true else
    match op with
    | .test _ pc => safe next && safe ⟨c.scene,pc⟩
    | .go pc => safe ⟨c.scene,pc⟩
    | .jump sc pc => safe ⟨sc,pc⟩
    | .call sc pc => safe ⟨sc,pc⟩ && safe next
    | .ret | .returnmenu => true
    | _ => safe next

/-- No control-flow edge from outside the interval can enter it except through
the menu. Calls also check their saved continuation. -/
def closed (p : Program) (menu writer : Cursor) :=
  p.sceneList.all fun sc => (List.range (ReadFlow.limit sc.stream)).all fun pc =>
    (sc.stream.fetch pc).all fun i => closedAt menu writer ⟨sc.id,pc⟩ i.op

private def packedClosed (m w : Cursor) (scene base n : Nat) : Bool :=
  !(scene == w.scene && m.scene != w.scene && m.pc < w.pc &&
    base ≤ m.pc && m.pc < base+n)

private theorem narration_closedAt (m w : Cursor) (scene pc : Nat) (serial) :
    closedAt m w ⟨scene,pc⟩ (.nar serial) = true ↔
    ¬ (scene = w.scene ∧ m.scene ≠ w.scene ∧ m.pc < w.pc ∧ pc = m.pc) := by
  obtain ⟨ms,mp⟩ := m
  obtain ⟨ws,wp⟩ := w
  by_cases s : scene = ws <;> by_cases t : scene = ms <;> by_cases e : pc = mp <;>
    simp_all [closedAt, outside, Cursor.mk.injEq] <;> omega

private theorem packedClosed_iff (m w : Cursor) (scene base n _lines serials : Nat) :
    packedClosed m w scene base n = true ↔ ∀ j < n,
      closedAt m w ⟨scene,base+j⟩ (.nar (some ((serials >>> (32*j)) % 2^32))) = true := by
  rw [packedClosed, Bool.not_eq_true', Bool.eq_false_iff]
  simp only [ne_eq, Bool.and_eq_true,
    beq_iff_eq, bne_iff_ne, decide_eq_true_eq, narration_closedAt]
  constructor
  · rintro h j hj ⟨hs,hm,hw,eqn⟩
    exact h ⟨⟨⟨⟨hs,hm⟩,hw⟩,by omega⟩,by omega⟩
  · rintro h ⟨⟨⟨⟨hs,hm⟩,hw⟩,hb⟩,he⟩
    exact h (m.pc-base) (by omega) ⟨hs,hm,hw,by omega⟩

def closedCode (p : Program) (m w : Cursor) : Bool :=
  p.sceneList.all fun sc => ReadFlow.allCode
    (fun pc i => closedAt m w ⟨sc.id,pc⟩ i.op) (packedClosed m w sc.id)
    sc.stream 0 (ReadFlow.limit sc.stream)

@[csimp] theorem closed_eq_closedCode : closed = closedCode := by
  funext p m w
  apply Bool.eq_iff_iff.mpr
  simp only [closed, closedCode, List.all_eq_true, List.mem_range]
  apply forall_congr'
  intro sc
  apply forall_congr'
  intro _
  rw [ReadFlow.allCode_iff (packedClosed_iff m w sc.id)]
  simp only [Nat.zero_add]
  apply forall_congr'
  intro pc
  cases h : sc.stream.fetch pc <;> simp

private theorem checkedAt (h : closed p menu writer = true) (f : p.fetch c = some i) :
    closedAt menu writer c i.op = true := by
  unfold Program.fetch at f
  cases found : p.sceneList.find? (·.id == c.scene) with
  | none => simp [found] at f
  | some sc =>
    have id := eq_of_beq (List.find?_some (p := fun x : Scene => x.id == c.scene) found)
    have ins : sc.stream.fetch c.pc = some i := by simpa [found] using f
    have row := List.all_eq_true.mp h sc (List.mem_of_find?_eq_some found)
    have pc := List.all_eq_true.mp row c.pc (List.mem_range.mpr (ReadFlow.below_limit ins))
    simpa [ins,id] using pc

private def Safe (m w : Cursor) (s : State) : Prop :=
  s.cursor.all (outside m w) = true ∧ s.stack.all (outside m w) = true

private theorem staysOutside {m w c : Cursor} {p : Program} {s t : State}
    (old : Safe m w s) (cur : s.cursor = some c) (diff : c ≠ m)
    (check : closedAt m w c op = true) (step : execute p s c op a = some t) : Safe m w t := by
  obtain ⟨hc,hs⟩ := old
  simp [cur] at hc
  simp only [closedAt,hc,beq_eq_false_iff_ne.mpr diff,Bool.not_true,Bool.false_or,if_false] at check
  cases op <;> cases a <;> simp only [execute,Option.pure_def] at step <;> try contradiction
  all_goals repeat' first | split at step | contradiction
  all_goals try simp only [Option.bind_eq_bind,Option.bind,guard] at step
  all_goals repeat' first | split at step | contradiction
  all_goals cases step
  all_goals simp_all [Safe,title]

private theorem noWriteOutside (bounds : menu.pc < writer.pc)
    (cut : closed p menu writer = true) (safe : Safe menu writer s) :
    ¬ CanWrite p menu writer s := by
  intro path
  induction path with
  | hit cur => simpa [Safe,cur,outside,bounds] using safe.1
  | step cur diff f step _ ih => exact ih (staysOutside safe cur diff (checkedAt cut f) step)

/-- Follow only dispatch instructions whose continuation is fixed for every
store containing the rejected choice. An unrecognized instruction fails closed. -/
private def dispatchNext (slot : Slot) (value : Int) (c : Cursor) : Op → Option Cursor
  | .test e alt => do
    let .lit v := ReadFlow.specialize slot value e | none
    return ⟨c.scene,if v != 0 then c.pc+1 else alt⟩
  | .go pc => some ⟨c.scene,pc⟩
  | .jump sc pc => some ⟨sc,pc⟩
  | .nar _ | .syscom _ | .event _ => some ⟨c.scene,c.pc+1⟩
  | _ => none

private theorem dispatch_sound {p : Program} {s t : State} {slot : Slot}
    (val : s.regs.read slot = v) (h : dispatchNext slot v c op = some dest)
    (step : execute p s c op a = some t) (active : t.cursor = some d) :
    d = dest ∧ t.stack = s.stack ∧ t.regs.read slot = v := by
  cases op <;> cases a <;> simp only [execute,Option.pure_def] at step <;> try contradiction
  all_goals simp only [dispatchNext] at h <;> try contradiction
  all_goals try (split at h <;> try contradiction)
  all_goals repeat' first | split at step | contradiction
  all_goals try simp only [Option.bind_eq_bind,Option.bind,guard] at step
  all_goals repeat' first | split at step | contradiction
  all_goals cases step
  all_goals try simp_all [title,Expr.eval,ReadFlow.specialize_eval val]
  all_goals rename_i e alt unused lit spec _
  all_goals have eqn := ReadFlow.specialize_eval val e
  all_goals rw [spec] at eqn
  all_goals simp_all [Expr.eval]

private def exits (p : Program) (m w : Cursor) (slot : Slot) (v : Int) (c : Cursor) : Nat → Bool
  | 0 => outside m w c
  | fuel+1 => outside m w c || (c != w && ((p.fetch c).bind fun i =>
      dispatchNext slot v c i.op).any fun next => exits p m w slot v next fuel)

private theorem exits_sound (bound : m.pc < w.pc) (cut : closed p m w = true)
    (hs : s.stack.all (outside m w) = true) (val : s.regs.read slot = v)
    (cur : s.cursor = some c) (ok : exits p m w slot v c fuel = true) : ¬ CanWrite p m w s := by
  induction fuel generalizing s c with
  | zero => exact noWriteOutside bound cut ⟨by simpa [cur] using ok,hs⟩
  | succ fuel ih =>
    simp only [exits,Bool.or_eq_true,Bool.and_eq_true,bne_iff_ne] at ok
    rcases ok with safe | ⟨diff,hop⟩
    · exact noWriteOutside bound cut ⟨by simpa [cur] using safe,hs⟩
    intro path
    cases path with
    | hit pos => exact diff (Option.some.inj (cur.symm.trans pos))
    | @step _ _ i _ t atC _ ins step tail =>
      cases Option.some.inj (cur.symm.trans atC)
      simp only [ins,Option.bind_some] at hop
      have someNext {x : Option Cursor} {f : Cursor → Bool} (h : x.any f = true) :
          ∃ d, x = some d ∧ f d = true := by cases x <;> simp_all
      obtain ⟨dest,next,cont⟩ := someNext hop
      obtain ⟨d,active⟩ : ∃ d, t.cursor = some d := by cases tail with
        | hit h => exact ⟨_,h⟩
        | step h _ _ _ _ => exact ⟨_,h⟩
      obtain ⟨rfl,stack,value⟩ := dispatch_sound val next step active
      exact ih (stack ▸ hs) value active cont tail

/-- Check the rejected arm against arbitrary subsequent inputs. The fuel bounds
only the symbolic dispatch prefix. Success requires an exit into the closed
region's complement, with every real return address outside that region. -/
private def check (p : Program) (m w : Cursor) (slot : Slot) (arm : Nat) (stack : List Cursor) :=
  m.scene == w.scene && m.pc < w.pc && stack.all (outside m w) &&
    exits p m w slot arm ⟨m.scene,m.pc+1⟩ (w.pc-m.pc+1) && closed p m w

private theorem check_sound {p m w slot arm stack s}
    (ok : check p m w slot arm stack = true)
    (cur : s.cursor = some ⟨m.scene,m.pc+1⟩) (val : s.regs.read slot = (arm : Int))
    (stk : s.stack = stack) : ¬ CanWrite p m w s := by
  simp only [check,Bool.and_eq_true,decide_eq_true_eq] at ok
  exact exits_sound ok.1.1.1.2 ok.2 (stk ▸ ok.1.1.2) val cur ok.1.2

def excludes (p : Program) (m w : Cursor) (start : State) (arm : Nat) : Bool :=
  start.cursor == some m && ((p.fetch m).any fun i => match i.op with
    | .menu slot opts => arm < opts.size && check p m w slot arm start.stack
    | _ => false)

theorem excludes_sound {p m w start arm} (h : excludes p m w start arm = true) :
    ∃ next, transition p start (.choose arm) = some next ∧ ¬ CanWrite p m w next := by
  simp only [excludes,Bool.and_eq_true,beq_iff_eq] at h
  obtain ⟨cur,h⟩ := h
  cases f : p.fetch m with
  | none => simp [f] at h
  | some i =>
    cases op : i.op <;> simp [f,op] at h
    case menu slot opts =>
      let next := {start with cursor := some ⟨m.scene,m.pc+1⟩, regs := start.regs.write slot arm}
      refine ⟨next,?_,check_sound (s := next) h.2 rfl ?_ rfl⟩
      · simp [transition,cur,f,op,execute,h.1,guard,next]
      · simp [next,Store.read_write]

end Clannad.ArmExclusion
