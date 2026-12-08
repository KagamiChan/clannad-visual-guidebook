import Clannad.BatchReplay
import Lean

namespace Clannad
open Lean

/-- Compact text-free witness data elaborates to ordinary batch instructions. -/
macro "batch! " encoded:str : term => do
  let mut groups := #[]
  for word in encoded.getString.splitOn " " do
    let tag := word.take 1
    let count := (word.drop 1).toNat?
    let term ← match tag,count with
      | "n",some n => `([BatchAction.narration $(quote n)])
      | "a",some n => `(List.replicate $(quote n) (BatchAction.act Action.advance))
      | "c",some i => `([BatchAction.act (Action.choose $(quote i))])
      | "y",none => `([BatchAction.act (Action.answer true)])
      | "f",none => `([BatchAction.act (Action.answer false)])
      | "i",none => `([BatchAction.act Action.interrupt])
      | _,_ => Macro.throwError s!"invalid witness instruction {word}"
    groups := groups.push term
  `(List.flatten [$groups,*])

end Clannad
