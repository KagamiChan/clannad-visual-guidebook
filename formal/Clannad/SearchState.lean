import Clannad.Certificate

namespace Clannad.Solver

private structure RankedValue where
  rank : Nat
  value : Int
  deriving Inhabited

/-- The live, nonzero first value of each slot carries its last-write rank.
An external seed can also contain explicit zeros or shadowed rows. Keep those
at their original ranks until a write removes every old row for that slot. -/
structure FastStore where
  private values : Std.HashMap Slot RankedValue := {}
  private extraRows : Std.HashMap Slot (List RankedValue) := {}
  private nextRank : Nat := 0
  deriving Inhabited

def FastStore.ofStore (rows : Store) : FastStore := Id.run do
  let mut regs : FastStore := {nextRank := rows.length}
  let mut rank := regs.nextRank
  for (slot,value) in rows do
    rank := rank-1
    let row := RankedValue.mk rank value
    if value == 0 || regs.values.contains slot || regs.extraRows.contains slot then
      regs := {regs with extraRows := regs.extraRows.alter slot fun old => some (row::old.getD [])}
    else
      regs := {regs with values := regs.values.insert slot row}
  return regs

def FastStore.read (regs : FastStore) (slot : Slot) : Int :=
  (regs.values[slot]?.map (·.value)).getD 0

def FastStore.write (regs : FastStore) (slot : Slot) (value : Int) : FastStore :=
  let values := if value == 0 then regs.values.erase slot else regs.values.insert slot ⟨regs.nextRank,value⟩
  ⟨values,regs.extraRows.erase slot,regs.nextRank+1⟩

private def FastStore.persistent (regs : FastStore) : FastStore :=
  {regs with
    values := regs.values.filter (fun slot _ => slot.bank == .g)
    extraRows := regs.extraRows.filter (fun slot _ => slot.bank == .g)}

def FastStore.toStore (regs : FastStore) : Store := Id.run do
  let mut rows := regs.values.toList
  for (slot,extra) in regs.extraRows do
    for row in extra do rows := (slot,row)::rows
  return (rows.mergeSort (fun x y => x.2.rank ≥ y.2.rank)).map fun (slot,row) => (slot,row.value)

def slotCode (r : Slot) : Nat :=
  4*r.index + match r.bank with | .f => 0 | .g => 1 | .a => 2 | .address => 3

/-- A slice can mention many registers absent from a particular path. Visit
only stored rows, retaining original row order within each live register. -/
def FastStore.project (regs : FastStore) (mask : Nat) : List (Nat × Int) := Id.run do
  if mask == 0 then return []
  let mut key := []
  for (slot,row) in regs.values do
    let code := slotCode slot
    if mask.testBit code then key := (code,row)::key
  for (slot,extra) in regs.extraRows do
    let code := slotCode slot
    if mask.testBit code then
      for row in extra do key := (code,row)::key
  let ordered := key.mergeSort fun (a,x) (b,y) => a < b || (a == b && x.rank ≥ y.rank)
  return ordered.map fun (code,row) => (code,row.value)

def FastStore.eval (regs : FastStore) : Expr → Int
  | .lit n => n
  | .read slot => regs.read slot
  | .bin op a b =>
    let x := regs.eval a
    let y := regs.eval b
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

structure FastState where
  cursor : Option Cursor := none
  stack : List Cursor := []
  regs : FastStore := {}
  syscomEnabled : Bool := true
  names : NameMode := .steamDefault
  deriving Inhabited

def FastState.ofState (s : State) : FastState :=
  ⟨s.cursor,s.stack,FastStore.ofStore s.regs,s.syscomEnabled,s.names⟩

def FastState.toState (s : FastState) : State :=
  ⟨s.cursor,s.stack,s.regs.toStore,s.syscomEnabled,s.names⟩

def FastState.matches (s : FastState) (o : Observation) (a : Action) : Bool :=
  s.cursor == some o.cursor && a != .interrupt && o.action.all (· == a) &&
    o.branch.all (fun (e,taken) => (s.regs.eval e != 0) == taken) &&
    o.scope.all (fun (e,taken) => (s.regs.eval e != 0) == taken)

private def FastState.title (s : FastState) (p : Program) : FastState :=
  let regs := p.promotions.foldl (fun regs rule =>
    if regs.eval rule.guard != 0 then regs.write p.mode rule.mode else regs) s.regs.persistent
  {regs,names := s.names}

def FastState.enter (s : FastState) (p : Program) (i : Nat) : Option FastState := do
  guard s.cursor.isNone
  let entry ← p.entries[i]?
  guard (s.regs.eval entry.guard != 0)
  return {cursor := some ⟨entry.scene,0⟩,regs := s.regs.persistent,names := s.names}

/-- Execute a fetched instruction on search registers. Evidence returned to callers
is still checked by the ordinary list-store semantics. -/
def FastState.execute (s : FastState) (p : Program) (pos : Cursor) (op : Op) (a : Action) : Option FastState := do
  let next := {pos with pc := pos.pc+1}
  let advance := {s with cursor := some next}
  let write := fun slot value => {advance with regs := s.regs.write slot value}
  match op,a with
  | .set slot expr,.advance => return write slot (s.regs.eval expr)
  | .test expr pc,.advance => return if s.regs.eval expr != 0 then advance else {s with cursor := some {pos with pc}}
  | .go pc,.advance => return {s with cursor := some {pos with pc}}
  | .jump id pc,.advance => return {s with cursor := some ⟨id,pc⟩}
  | .call id pc,.advance => return {s with cursor := some ⟨id,pc⟩,stack := next::s.stack}
  | .ret,.advance => match s.stack with
    | [] => return s.title p
    | dest::rest => return {s with cursor := some dest,stack := rest}
  | .returnmenu,.advance => return s.title p
  | .nar _,.interrupt | .menu ..,.interrupt => guard s.syscomEnabled; return s.title p
  | .menu slot options,.choose i => guard (i < options.size); return write slot i
  | .syscom on,.advance => return {advance with syscomEnabled := on}
  | .nar _,.advance | .event _,.advance => return advance
  | .dialog slot,.answer b | .skillInput slot,.answer b => return write slot (truth b)
  | .nameCheck slot i defaultValue,.advance =>
    match s.names with
    | .steamDefault => return write slot (truth defaultValue)
    | .custom profile => return write slot (truth ((← p.nameProfiles[profile]?).testBit i))
  | _,_ => none

end Clannad.Solver
