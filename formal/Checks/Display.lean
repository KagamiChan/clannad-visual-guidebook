import Clannad.Generated.Reachability.Part24
import Clannad.BatchReplay

namespace Checks

open Clannad
open Clannad.Generated
open Clannad.Generated.Positive

/-- The checked after-story return path reaches the two centered Kappei
epilogue displays in source order. Each display is one advance-only event, so
the path adds no choice or interrupt around them. -/
def centeredDisplayRegression : IO Unit := do
  let actions := blocks120.flatMap Block.actions
  let mut s := state119
  let mut offset := 0
  let mut displays : List (Nat × Nat) := []
  let mut decisions := 0
  for a in actions do
    if let some ins := s.cursor.bind program.fetch then
      match ins.op with
      | .event (.centered serial) =>
        if s.cursor.map (·.scene) == some 7600 then
          if s.syscomEnabled then
            throw (IO.userError s!"centered display {serial} was shown with the system menu enabled")
          unless a == .advance do
            throw (IO.userError s!"centered display {serial} was not advance-only")
          displays := displays ++ [(ins.line, serial)]
      | _ => pure ()
    let isDecision := match a with
      | .choose _ | .answer _ | .interrupt | .enter _ => true
      | .advance => false
    if isDecision then decisions := decisions + 1
    let some t := transition program s a
      | throw (IO.userError s!"centered-display path rejected at offset {offset}")
    s := t
    offset := offset + 1
  unless displays == [(8861, 11030050), (9656, 11032270)] do
    throw (IO.userError s!"centered display observations differ: {repr displays}")
  unless decisions == 0 do
    throw (IO.userError s!"centered-display path added {decisions} player decisions or interrupts")
  unless s == state120 do
    throw (IO.userError "centered-display path no longer ends at state120")
  IO.println s!"Checked centered displays {displays} in order with disabled syscom, advance-only events and the same end state."

end Checks
