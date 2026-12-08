import Clannad.Syntax
import Lean

namespace Clannad
open Lean

private partial def balanced (xs : Array (Nat × TSyntax `term)) : MacroM (Nat × TSyntax `term) := do
  if xs.isEmpty then return (0, ← `(Code.flat #[]))
  if xs.size == 1 then return xs[0]!
  let mid := xs.size / 2
  let (n,l) ← balanced (xs.extract 0 mid)
  let (m,r) ← balanced (xs.extract mid xs.size)
  return (n+m, ← `(Code.branch $(quote n) $l $r))

/-- Elaborate the compiler's compact text-free source map once. The kernel sees
a balanced instruction index whose leaves contain typed operations or packed narration. -/
macro "sceneData " id:num entries:term:max rows:str "#[" ops:term,* "]" : term => do
  let mut blocks := #[]
  let mut count := 0
  let mut lines := 0
  let mut serials := 0
  let mut instructions := #[]
  let mut index := 0
  for row in rows.getString.splitOn " " do
    match row.splitOn "/" with
    | [ln,sn] =>
      let some line := ln.toNat? | Macro.throwError "invalid source line"
      let some serial := sn.toNat? | Macro.throwError "invalid narration serial"
      unless line < 2^32 && serial < 2^32 do Macro.throwError "source coordinate exceeds 32 bits"
      unless instructions.isEmpty do
        blocks := blocks.push (instructions.size, ← `(Code.flat #[$instructions,*]))
        instructions := #[]
      lines := lines ||| (line <<< (32*count))
      serials := serials ||| (serial <<< (32*count))
      count := count+1
      if count == 32 then
        blocks := blocks.push (count, ← `(Code.narration $(quote count) $(quote lines) $(quote serials)))
        count := 0
        lines := 0
        serials := 0
    | [ln] =>
      if count > 0 then
        blocks := blocks.push (count, ← `(Code.narration $(quote count) $(quote lines) $(quote serials)))
        count := 0
        lines := 0
        serials := 0
      let some line := ln.toNat? | Macro.throwError "invalid source line"
      let some op := ops.getElems[index]? | Macro.throwError "source map exceeds operation stream"
      instructions := instructions.push (← `(Instr.mk $(quote line) $op))
      index := index+1
      if instructions.size == 16 then
        blocks := blocks.push (instructions.size, ← `(Code.flat #[$instructions,*]))
        instructions := #[]
    | _ => Macro.throwError "invalid source coordinate"
  unless index == ops.getElems.size do Macro.throwError "unused operation"
  if count > 0 then blocks := blocks.push (count, ← `(Code.narration $(quote count) $(quote lines) $(quote serials)))
  unless instructions.isEmpty do blocks := blocks.push (instructions.size, ← `(Code.flat #[$instructions,*]))
  let (_,tree) ← balanced blocks
  `(Scene.mk $id $entries $tree)

end Clannad
