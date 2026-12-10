import Clannad.Syntax

namespace Clannad

abbrev Store := List (Slot × Int)

def Store.read (s : Store) (r : Slot) : Int := (s.lookup r).getD 0

def Store.write (s : Store) (r : Slot) (n : Int) : Store :=
  let rest := s.filter (·.1 != r)
  if n == 0 then rest else (r, n) :: rest

def truth (p : Bool) : Int := if p then 1 else 0

def Expr.eval (s : Store) : Expr → Int
  | .lit n => n
  | .read r => s.read r
  | .bin op a b =>
    let x := a.eval s
    let y := b.eval s
    match op with
    | .add => x+y
    | .sub => x-y
    | .mul => x*y
    | .eq => truth (x == y)
    | .ne => truth (x != y)
    | .lt => truth (x < y)
    | .le => truth (x ≤ y)
    | .gt => truth (x > y)
    | .ge => truth (x ≥ y)
    | .and => truth (x != 0 && y != 0)
    | .or => truth (x != 0 || y != 0)

inductive NameMode where
  | steamDefault
  | custom (profile : Nat)
  deriving DecidableEq, Repr, Inhabited

structure State where
  cursor : Option Cursor := none
  stack : List Cursor := []
  regs : Store := []
  syscomEnabled : Bool := true
  names : NameMode := .steamDefault
  deriving DecidableEq, Repr, Inhabited

inductive Action where
  | advance | interrupt
  | enter (index : Nat)
  | choose (index : Nat)
  | answer (yes : Bool)
  deriving Repr, Inhabited, DecidableEq

/-- Each successful promotion redraws the title and rechecks the next threshold. -/
def titleUpdate (p : Program) (regs : Store) : Store :=
  p.promotions.foldl (fun s rule =>
    if rule.guard.eval s != 0 then s.write p.mode rule.mode else s) regs

def title (p : Program) (s : State) : State :=
  { names := s.names, regs := titleUpdate p (s.regs.filter (·.1.bank == .g)) }

def Program.fetch (p : Program) (c : Cursor) : Option Instr := do
  let scene ← p.sceneList.find? (·.id == c.scene)
  scene.stream.fetch c.pc

private def Program.fetchIndexed (p : Program) (c : Cursor) : Option Instr := do
  let scene ← p.findScene? c.scene
  scene.stream.fetch c.pc

@[csimp] theorem Program.fetch_eq_fetchIndexed : Program.fetch = Program.fetchIndexed := by
  funext p c
  simp only [Program.fetch, Program.fetchIndexed, Program.findScene?, SceneTable.lookup_eq_find, Program.sceneList]

def enterTitle (p : Program) (s : State) (action : Action) : Option State := do
  let .enter i := action | none
  let entry ← p.entries[i]?
  guard (entry.guard.eval s.regs != 0)
  return { names := s.names, cursor := some ⟨entry.scene, 0⟩,
           regs := s.regs.filter (·.1.bank == .g) }

def execute (p : Program) (s : State) (c : Cursor) (op : Op) (action : Action) : Option State := do
  let next : Cursor := { c with pc := c.pc + 1 }
  let advance := { s with cursor := some next }
  let write := fun r n => { advance with regs := s.regs.write r n }
  match op, action with
  | .set r e, .advance => return write r (e.eval s.regs)
  | .test e pc, .advance => return if e.eval s.regs != 0 then advance
      else { s with cursor := some { c with pc } }
  | .go pc, .advance => return { s with cursor := some { c with pc } }
  | .jump id pc, .advance => return { s with cursor := some ⟨id, pc⟩ }
  | .call id pc, .advance => return { s with cursor := some ⟨id, pc⟩, stack := next :: s.stack }
  | .ret, .advance =>
    match s.stack with
    | [] => return title p s
    | dest :: rest => return { s with cursor := some dest, stack := rest }
  | .returnmenu, .advance => return title p s
  | .nar _, .interrupt | .menu .., .interrupt =>
    guard s.syscomEnabled
    return title p s
  | .menu r options, .choose i => guard (i < options.size); return write r i
  | .syscom on, .advance => return { advance with syscomEnabled := on }
  | .nar _, .advance | .event _, .advance => return advance
  | .dialog r, .answer b | .skillInput r, .answer b => return write r (truth b)
  | .nameCheck r i d, .advance =>
    match s.names with
    | .steamDefault => return write r (truth d)
    | .custom index =>
      let bits ← p.nameProfiles[index]?
      return write r (truth (bits.testBit i))
  | _, _ => none

/-- Partial one-step semantics. An action is legal precisely when this returns a state. -/
def transition (p : Program) (s : State) (action : Action) : Option State := do
  let some c := s.cursor | enterTitle p s action
  execute p s c (← p.fetch c).op action

inductive Step (p : Program) (s t : State) : Prop where
  | act (a : Action) (ok : transition p s a = some t) : Step p s t

inductive Reachable (p : Program) : State → State → Prop where
  | refl (s) : Reachable p s s
  | cons : Step p s t → Reachable p t u → Reachable p s u

/-- A property preserved by every step holds at the end of a reachable path. -/
theorem Reachable.invariant {p : Program} {s t : State} {P : State → Prop}
    (reach : Reachable p s t) (step : ∀ s t, Step p s t → P s → P t) (init : P s) :
    P t := by
  induction reach with
  | refl => exact init
  | cons one rest ih => exact ih (step _ _ one init)

end Clannad
