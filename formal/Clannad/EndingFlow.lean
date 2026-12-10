import Clannad.AfterStory

namespace Clannad.Ending

def relevant (r : Slot) := r.bank == .f && [305,306,307,314,320,321,512,513].contains r.index

def signature (s : Store) : Store := s.filter (relevant ·.1)

theorem read_sig {r : Slot} (keep : relevant r = true) :
    (signature s).read r = s.read r := by
  simp only [Store.read, signature, Store.lookupFilter s relevant r, keep, if_true]

private theorem write_sig (s : Store) (r : Slot) (v : Int) :
    signature (s.write r v) = if relevant r then (signature s).write r v else signature s := by
  have drop : (s.filter (·.1 != r)).filter (relevant ·.1) =
      (signature s).filter (·.1 != r) := by simp [signature, List.filter_filter, Bool.and_comm]
  cases keep : relevant r <;> by_cases zero : v = 0 <;>
    simp [signature, Store.write, zero, keep, List.filter_cons, drop, signature]
  all_goals apply List.filter_congr
            intro x hx
            by_cases e : x.1 = r <;> simp [e,keep]

def readsOnly (allow : Slot → Bool) : Expr → Bool
  | .lit _ => true
  | .read r => allow r
  | .bin _ x y => readsOnly allow x && readsOnly allow y

/-- Expressions only depend on the registers they read. -/
theorem eval_eq_on_reads {e : Expr} {allow : Slot → Bool} {s t : Store}
    (same : ∀ r, allow r = true → s.read r = t.read r)
    (bound : readsOnly allow e = true) : e.eval s = e.eval t := by
  induction e with
  | lit _ => rfl
  | read r => exact same r bound
  | bin _ x y ix iy =>
    simp only [readsOnly, Bool.and_eq_true] at bound
    simp [Expr.eval, ix bound.1, iy bound.2]

def known : Expr → Bool := readsOnly relevant

theorem known_eval {e : Expr} (h : known e = true) : e.eval (signature r) = e.eval r :=
  eval_eq_on_reads (allow := relevant) (s := signature r) (t := r)
    (fun _ keep => read_sig keep) h

abbrev Control := List Cursor
abbrev AbstractState := Control × Store

def keep (marked : Nat → Bool) (pos : Cursor) (stack : Control) :=
  if marked pos.scene then pos :: stack else stack

def frames (marked : Nat → Bool) (stack : List Cursor) := stack.filter (marked ·.scene)

theorem frames_cons : frames marked (c::cs) = keep marked c (frames marked cs) := by
  simp [frames, keep, List.filter_cons]

/-- Overapproximate one real instruction. A transfer into an entirely unobserved
procedure leaves its caller's continuation on the projected stack. -/
def successors (marked : Nat → Bool) (c : Cursor) (stk : Control) (sig : Store) (op : Op) :
    Option (List AbstractState) :=
  let goto := fun pos => keep marked pos stk
  let next := goto ⟨c.scene,c.pc+1⟩
  let advance := some [(next,sig)]
  match op with
  | .set r e => if relevant r then
      if known e then some [(next,sig.write r (e.eval sig))] else none
    else advance
  | .test e pc =>
    let alt := goto ⟨c.scene,pc⟩
    if known e then some [(if e.eval sig != 0 then next else alt,sig)]
    else some [(next,sig),(alt,sig)]
  | .go pc => some [(goto ⟨c.scene,pc⟩,sig)]
  | .jump id pc => some [(goto ⟨id,pc⟩,sig)]
  | .call id pc => some [(keep marked ⟨id,pc⟩ next,sig)]
  | .ret => some [(stk,sig)]
  | .returnmenu => some []
  | .menu r _ | .skillInput r | .nameCheck r .. | .dialog r =>
    if relevant r then none else advance
  | _ => advance

theorem successors_sound {marked : Nat → Bool} {p : Program} {s t : State}
    (realStep : execute p s c op a = some t) (active : t.cursor = some d)
    (computed : successors marked c (frames marked s.stack) (signature s.regs) op = some out) :
    (keep marked d (frames marked t.stack),signature t.regs) ∈ out := by
  cases op <;> cases a <;> simp only [execute, Option.pure_def] at realStep <;> try contradiction
  all_goals repeat' first | split at realStep | contradiction
  all_goals try simp only [Option.bind_eq_bind, Option.bind, guard] at realStep
  all_goals repeat' first | split at realStep | contradiction
  all_goals cases realStep
  all_goals try contradiction
  all_goals simp only [State.cursor, Option.some.injEq] at active
  all_goals try subst d
  all_goals simp only [successors] at computed
  all_goals repeat' first | split at computed | contradiction
  all_goals cases computed
  all_goals simp_all [write_sig, known_eval, frames_cons, List.mem_cons, title, keep]

end Clannad.Ending
