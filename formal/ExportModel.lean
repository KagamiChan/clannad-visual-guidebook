import Clannad.Replay
import Clannad.Presentation
open Clannad Clannad.Generated

/-! Public exporter for the local quotient explorer.

Run from `formal/` and write the line-oriented model to a file:

```
lake build Clannad.Generated.Program Clannad.Presentation Clannad.Replay
lake env lean --run ExportModel.lean > /tmp/clannad-model.stream
```

The explorer reads `entry`, `promotion`, `scene`, and one instruction per
line.  This file contains code only; it does not ship any game data. -/

def slotId (r : Slot) : String :=
  (match r.bank with | .g => "g" | .f => "f" | .a => "a" | .address => "d") ++ toString r.index

def exprText : Expr → String
  | .lit n => toString n
  | .read k => slotId k
  | .bin op x y => exprText x ++ " " ++ exprText y ++ " " ++ (match op with
    | .add => "+" | .sub => "-" | .mul => "*" | .eq => "=" | .ne => "!=" | .lt => "<" | .gt => ">"
    | .le => "<=" | .ge => ">=" | .and => "&" | .or => "|")

def opText : Op → String
  | .set r e => "set " ++ slotId r ++ " " ++ exprText e
  | .test e t => s!"test {t} " ++ exprText e
  | .go t => s!"go {t}"
  | .jump s t => s!"jump {s} {t}"
  | .call s t => s!"call {s} {t}"
  | .ret => "ret"
  | .returnmenu => "title"
  | .nar _ => "nar"
  | .event _ => "event"
  | .syscom b => s!"sys {b}"
  | .nameCheck r i b => s!"name {slotId r} {i} {b}"
  | .menu r opts => s!"menu {slotId r} {opts.size}"
  | .dialog r => s!"dialog {slotId r}"

def main (args : List String) : IO Unit := do
  if args.contains "ending-goals" then
    IO.println (String.intercalate " " (Ending.flags.map slotId))
    for model in Ending.templateModels do
      IO.println (String.intercalate " " (Ending.flags.map fun k => toString (model.read k)))
    return
  for e in program.entries do
    IO.println s!"entry {e.scene} {exprText e.guard}"
  for v in program.promotions do
    IO.println s!"promotion {slotId program.mode} {v.mode} {exprText v.guard}"
  for s in program.sceneList do
    IO.println s!"scene {s.id}"
    let code := s.code
    for h : pc in [:code.size] do
      let i := code[pc]
      let room := if args.contains "narration-room" && (i.op matches .nar _) then
        s!" {s.stream.narrations pc}" else ""
      IO.println s!"{i.line} {opText i.op}{room}"
