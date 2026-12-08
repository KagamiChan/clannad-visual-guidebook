import Clannad.Semantics
import Std

namespace Checks
open Clannad

/-- Only these two non-menu flags occur in the terminal guards. All other reads
are unconstrained. Check their global write domains before using the abstraction. -/
private def booleanSlot (r : Slot) := r.bank == .f && [3,224].contains r.index

private def writesBool : Op → Bool
  | .set r e => !booleanSlot r || e == .lit 0 || e == .lit 1
  | .menu r choices => !booleanSlot r || choices.size ≤ 2
  | _ => true

private structure AbstractPc where
  pc : Nat
  f3 : Bool
  f224 : Bool
  selection : Option Nat
  deriving BEq, Hashable, Inhabited

private def known (s : AbstractPc) : Expr → Bool
  | .lit _ => true
  | .read r => booleanSlot r || (r == ⟨.f,1089⟩ && s.selection.isSome)
  | .bin _ x y => known s x && known s y

private def evaluate (s : AbstractPc) (e : Expr) :=
  e.eval [(⟨.f,3⟩,truth s.f3),(⟨.f,224⟩,truth s.f224),(⟨.f,1089⟩,s.selection.getD 0)]

private def anyAt (pc : Nat) : List AbstractPc :=
  [false,true].flatMap fun x => [false,true].map fun y => ⟨pc,x,y,none⟩

private def successors (s : AbstractPc) (op : Op) : List AbstractPc := Id.run do
  let next := {s with pc := s.pc+1}
  match op with
  | .ret | .returnmenu | .jump .. => return []
  | .call .. => return anyAt (s.pc+1)
  | .go pc => return [{s with pc}]
  | .test e pc =>
    if known s e then return [if evaluate s e != 0 then next else {s with pc}]
    return [next, {s with pc}]
  | .menu r options =>
    if r == ⟨.f,1089⟩ then return (List.range options.size).map fun n => {next with selection := some n}
    return anyAt next.pc
  | .set r e =>
    if r == ⟨.f,3⟩ then return [{next with f3 := evaluate s e != 0}]
    if r == ⟨.f,224⟩ then return [{next with f224 := evaluate s e != 0}]
    if r == ⟨.f,1089⟩ then return [{next with selection := none}]
    return [next]
  | .nameCheck r .. | .skillInput r | .dialog r =>
    if booleanSlot r || r == ⟨.f,1089⟩ then return anyAt next.pc
    return [next]
  | _ => return [next]

private def excludeEof (scene : Scene) (entries : List Nat) : Except String Unit := do
  let mut seen : Std.HashSet AbstractPc := {}
  let mut pending := entries.flatMap anyAt
  while !pending.isEmpty do
    let s := pending.head!
    pending := pending.tail!
    if seen.contains s then continue
    seen := seen.insert s
    let some i := scene.stream.fetch s.pc | throw s!"possible fallthrough at seen{scene.id} pc {s.pc}"
    pending := successors s i.op ++ pending

def checkControlFlow (p : Program) : Except String Unit := do
  let mut entries : Std.HashMap Nat (List Nat) := {}
  let mut risk := #[]
  for sc in p.scenes do
    let mut tailRisk := false
    let code := sc.code
    for i in code do
      unless writesBool i.op do throw s!"unbounded terminal guard at seen{sc.id}:{i.line}"
      match i.op with
      | .call id pc | .jump id pc =>
        unless (p.fetch ⟨id,pc⟩).isSome do throw s!"invalid transfer at seen{sc.id}:{i.line}"
        entries := entries.insert id (pc :: (entries[id]?).getD [])
      | .test _ pc | .go pc =>
        if pc > code.size then throw s!"invalid local target at seen{sc.id}:{i.line}"
        if pc == code.size then tailRisk := true
      | _ => pure ()
    let last : Option Op := code.back?.map Instr.op
    match last with
    | some .ret | some .returnmenu | some (.jump ..) | some (.go _) => pure ()
    | _ => tailRisk := true
    if tailRisk then risk := risk.push sc
  for sc in risk do excludeEof sc (0 :: (entries[sc.id]?).getD [])

end Checks
