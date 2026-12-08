import Clannad.Solver

namespace Clannad.ReadFlow
open Solver

/-- Substitute a single differing register and fold closed arithmetic. This also
recognizes tests such as F816 = 3 or F816 = 4 on each of the values 0, 1, 2. -/
def specialize (k : Slot) (v : Int) : Expr → Expr
  | .lit n => .lit n
  | .read r => if r == k then .lit v else .read r
  | .bin op x y =>
    match specialize k v x, specialize k v y with
    | .lit a,.lit b => .lit ((Expr.bin op (.lit a) (.lit b)).eval [])
    | a,b => .bin op a b

theorem specialize_eval (h : s.read k = v) (e : Expr) : (specialize k v e).eval s = e.eval s := by
  induction e with
  | lit => rfl
  | read r => by_cases same : r = k <;> simp [specialize,Expr.eval,same,h]
  | bin op a b ha hb =>
    cases x : specialize k v a <;> cases y : specialize k v b <;>
      simp [specialize,x,y,Expr.eval] at ha hb ⊢ <;> rw [← ha,← hb]

inductive Flow where
  | stop | hazard | ret
  | go (to : Cursor)
  | fork (a b : Cursor)
  | call (callee returnTo : Cursor)
  deriving Inhabited

abbrev Observers := Std.HashMap Cursor (Array Expr)

def flow (obs : Observers) (k : Slot) (x y : Int) (c : Cursor) (op : Op) : Flow := Id.run do
  let different := fun e => specialize k x e != specialize k y e
  if (obs[c]?.getD #[]).any different then return .hazard
  let next := Cursor.mk c.scene (c.pc+1)
  match op with
  | .set r e =>
    if different e then return .hazard
    return if r == k then .stop else .go next
  | .menu r _ | .skillInput r | .nameCheck r .. | .dialog r =>
    return if r == k then .stop else .go next
  | .test e alt =>
    if different e then return .hazard
    match specialize k x e with
    | .lit v => return .go (if v != 0 then next else ⟨c.scene,alt⟩)
    | _ => return .fork next ⟨c.scene,alt⟩
  | .returnmenu => return .stop
  | .ret => return .ret
  | .go pc => return .go ⟨c.scene,pc⟩
  | .jump sc pc => return .go ⟨sc,pc⟩
  | .call sc pc => return .call ⟨sc,pc⟩ next
  | _ => return .go next

structure Summary where
  hazard : Bool := false
  returns : Bool := false
  deriving BEq, Inhabited

def effect (tab : Cursor → Summary) : Flow → Summary
  | .stop => {}
  | .hazard => ⟨true,false⟩
  | .ret => ⟨false,true⟩
  | .go a => tab a
  | .fork a b => ⟨(tab a).hazard || (tab b).hazard,(tab a).returns || (tab b).returns⟩
  | .call a b => ⟨(tab a).hazard || ((tab a).returns && (tab b).hazard),
                     (tab a).returns && (tab b).returns⟩

/-- The two may-properties allow a callee to return without first overwriting k.
An overwrite stops the comparison of the incoming values. -/
def within (a b : Summary) := (a.hazard → b.hazard) ∧ (a.returns → b.returns)

def safeStack (tab : Cursor → Summary) : List Cursor → Prop
  | [] => True
  | c :: stack => (tab c).hazard = false ∧ ((tab c).returns → safeStack tab stack)

inductive Exposed (f : Cursor → Flow) : List Cursor → Prop where
  | hazard : f c = .hazard → Exposed f (c::stack)
  | ret : f c = .ret → Exposed f stack → Exposed f (c::stack)
  | go : f c = .go a → Exposed f (a::stack) → Exposed f (c::stack)
  | left : f c = .fork a b → Exposed f (a::stack) → Exposed f (c::stack)
  | right : f c = .fork a b → Exposed f (b::stack) → Exposed f (c::stack)
  | call : f c = .call a b → Exposed f (a::b::stack) → Exposed f (c::stack)

theorem no_exposure {f tab} (closed : ∀ c, within (effect tab (f c)) (tab c))
    (initial : safeStack tab stk) : ¬ Exposed f stk := by
  have bound {c op} (atPC : f c = op) : within (effect tab op) (tab c) := atPC ▸ closed c
  intro path
  induction path with
  | hazard src =>
    have h := (bound src).1 rfl
    exact Bool.noConfusion (h.symm.trans initial.1)
  | ret src _ ih =>
    apply ih (initial.2 _)
    exact (bound src).2 rfl
  | @go c a stk src _ ih =>
    have h := bound src
    simp only [effect] at h
    apply ih ⟨?_,fun ret => initial.2 (h.2 ret)⟩
    cases bad : (tab a).hazard
    · rfl
    · exact Bool.noConfusion ((h.1 bad).symm.trans initial.1)
  | @left c a b stk src _ ih =>
    have h := bound src
    simp only [effect] at h
    apply ih ⟨?_,fun r => initial.2 (h.2 (by simp [r]))⟩
    cases bad : (tab a).hazard
    · rfl
    · exact Bool.noConfusion ((h.1 (by simp [bad])).symm.trans initial.1)
  | @right c a b stk src _ ih =>
    have h := bound src
    simp only [effect] at h
    apply ih ⟨?_,fun r => initial.2 (h.2 (by simp [r]))⟩
    cases bad : (tab b).hazard
    · rfl
    · exact Bool.noConfusion ((h.1 (by simp [bad])).symm.trans initial.1)
  | @call c a b stk src _ ih =>
    have h := bound src
    simp only [effect] at h
    apply ih
    constructor
    · cases bad : (tab a).hazard
      · rfl
      · exact Bool.noConfusion ((h.1 (by simp [bad])).symm.trans initial.1)
    · intro r
      refine ⟨?_, fun t => initial.2 (h.2 (by simp [r,t]))⟩
      cases bad : (tab b).hazard
      · rfl
      · exact Bool.noConfusion ((h.1 (by simp [r,bad])).symm.trans initial.1)

def limit : Code → Nat
  | .flat xs => xs.size
  | .narration n .. => n
  | .branch split _ r => split + limit r

theorem below_limit {code : Code} (hit : code.fetch pc = some i) : pc < limit code := by
  induction code generalizing pc with
  | flat xs =>
    exact (Array.getElem?_eq_some_iff.mp hit).1
  | narration n =>
    simp only [Code.fetch] at hit
    split at hit
    · assumption
    · contradiction
  | branch k l r _ ih =>
    simp only [Code.fetch] at hit
    split at hit
    · simp only [limit]; omega
    · have h := ih hit
      simp only [limit]; omega

def bounded (a b : Summary) := (!a.hazard || b.hazard) && (!a.returns || b.returns)

theorem bounded_sound (h : bounded a b = true) : within a b := by
  cases a with | mk ah ar =>
    cases b with | mk bh br =>
      cases ah <;> cases ar <;> cases bh <;> cases br <;> simp_all [bounded,within]

def programFlow (p : Program) (obs : Observers) (k : Slot) (x y : Int) (c : Cursor) : Flow :=
  ((p.fetch c).map (fun i => flow obs k x y c i.op)).getD .stop

def closedCheck (p : Program) (obs : Observers) (k : Slot) (x y : Int) (tab : Cursor → Summary) :=
  p.sceneList.all fun sc => (List.range (limit sc.stream)).all fun pc =>
    (sc.stream.fetch pc).all fun i =>
      let pos := Cursor.mk sc.id pc
      bounded (effect tab (flow obs k x y pos i.op)) (tab pos)

theorem closedCheck_sound {p obs k x y tab} (h : closedCheck p obs k x y tab = true) (c : Cursor) :
    within (effect tab (programFlow p obs k x y c)) (tab c) := by
  obtain ⟨id,pc⟩ := c
  unfold programFlow Program.fetch
  cases found : p.sceneList.find? (·.id == id) with
  | none => simp [effect,within]
  | some sc =>
    have sid : sc.id = id := eq_of_beq (List.find?_some (p := fun x : Scene => x.id == id) found)
    cases ins : sc.stream.fetch pc with
    | none => simp [ins,effect,within]
    | some i =>
      have hs := List.all_eq_true.mp h sc (List.mem_of_find?_eq_some found)
      have hc := List.all_eq_true.mp hs pc (List.mem_range.mpr (below_limit ins))
      simpa [ins,sid] using bounded_sound (by simpa [ins,sid] using hc :
        bounded (effect tab (flow obs k x y ⟨id,pc⟩ i.op)) (tab ⟨id,pc⟩) = true)

def safeB (tab : Cursor → Summary) : List Cursor → Bool
  | [] => true
  | c :: stk => !(tab c).hazard && (!(tab c).returns || safeB tab stk)

theorem safeB_sound (yes : safeB tab stk = true) : safeStack tab stk := by
  induction stk with
  | nil => trivial
  | cons c stk ih =>
    simp only [safeB,Bool.and_eq_true,Bool.not_eq_true'] at yes
    exact ⟨yes.1,fun r => ih (by simpa [r] using yes.2)⟩

/-- Produce summaries on the compressed graph. Check closure again at the
original instruction positions, including the cues compressed out of the graph. -/
def summaries (g : Graph) (obs : Observers) (k : Slot) (x y : Int) : Array Summary := Id.run do
  let flows := g.nodes.map fun n => flow obs k x y n.pos n.ins.op
  let mut rows : Array Summary := Array.mkArray (g.nodes.size+1) {}
  let mut pending := (List.range g.nodes.size).reverse
  while !pending.isEmpty do
    let i := pending.head!
    pending := pending.tail!
    let row := effect (fun c => rows[g.vertex c]!) flows[i]!
    if row != rows[i]! then
      rows := rows.set! i row
      pending := g.pred[i]! ++ pending
  return rows

def check (p : Program) (g : Graph) (obs : Observers) (k : Slot) (x y : Int) (stack : List Cursor) :=
  let rows := summaries g obs k x y
  let tab := fun c => rows[g.vertex c]!
  k.bank != .g && safeB tab stack && closedCheck p obs k x y tab

theorem check_sound {p g obs k x y stack} (h : check p g obs k x y stack = true) :
    k.bank ≠ .g ∧ ¬ Exposed (programFlow p obs k x y) stack := by
  simp only [check,Bool.and_eq_true,bne_iff_ne] at h
  exact ⟨h.1.1,no_exposure (closedCheck_sound h.2) (safeB_sound h.1.2)⟩

end Clannad.ReadFlow
