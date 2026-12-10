import Clannad.Verify.Corpus

namespace Clannad.Verify
open Generated Lean

/-- Test-only actions leading to the live menu and the later guard. The two
alternative inputs at the menu are supplied independently by the test. -/
private structure AprilRoute where
  names : NameMode
  beforeMenu : Array (Action × Nat)
  afterReturn : Array (Action × Nat)
  deriving FromJson

private def actionsOf (runs : Array (Action × Nat)) :=
  runs.toList.flatMap fun (a,n) => List.replicate n a

private def untilReturn (p : Program) (s : State) : Nat → Option (Nat × State)
  | 0 => none
  | fuel+1 => do
    let pos ← s.cursor
    if (← p.fetch pos).op == .ret then return (0,s)
    let (steps,t) ← untilReturn p (← transition p s .advance) fuel
    return (steps+1,t)

/-- Both April declarations observe the same guard before the two executions
merge. Freeze that observation at its event, then transport the two receipts
through one common continuation after the merge. -/
def aprilHistoryTest (p : Program) (c : Catalog) : IO Unit := do
  let plain := c.nodes["apr24_0110"]!
  let owner := c.nodes["apr24_0120"]!
  let menu ← IO.ofExcept (atLine p 2423 1927)
  let site ← IO.ofExcept (atLine p 2424 748)
  let (opts,gs) ← IO.ofExcept (historyAnchors p c plain)
  let (others,gs') ← IO.ofExcept (historyAnchors p c owner)
  let chosen := fun (xs : Array Observation) (i : Nat) =>
    xs.find? fun o => o.cursor == menu && o.action == some (.choose i)
  let some a := chosen opts 0 | throw (IO.userError "April 23 arm 0 missing")
  let some b := chosen others 2 | throw (IO.userError "April 23 arm 2 missing")
  let some g := gs.find? (fun o => o.cursor == site && o.branch.any (!·.2))
    | throw (IO.userError "April 24 false branch missing")
  let physical := fun (xs : Array Observation) => xs.map fun o => {o with action := none}
  let excluded := excludedOptions c plain
  unless plain.choiceRef.map (·.nodeId) == some "apr23_1170" &&
      owner.choiceRef.map (·.nodeId) == some "apr23_1190" && gs == gs' &&
      physical opts == physical others && excluded == excludedOptions c owner &&
      !plain.includesSkipped.getD false && owner.includesSkipped == some true do
    throw (IO.userError "April declarations do not share the expected history projection")
  let initial := GuardHistory.project opts excluded {} none
  let json ← IO.ofExcept (Json.parse (← IO.FS.readFile "Checks/fixtures/april-history.json"))
  let fixture ← IO.ofExcept (fromJson? (α := AprilRoute) json)
  let some (origin,[mem]) := GuardHistory.run p g {names := fixture.names} [initial] (actionsOf fixture.beforeMenu)
    | throw (IO.userError "April title prefix failed")
  unless origin.cursor == some menu do throw (IO.userError "April title prefix missed the live menu")
  let throughMerge : Nat → Option (State × GuardHistory) := fun (i : Nat) => do
    let (post,[selected]) ← GuardHistory.run p g origin [mem] [.choose i] | none
    let (n,_) ← untilReturn p post 10000
    let (atGuard,[h]) ← GuardHistory.run p g post [selected]
      (List.replicate (n+1) Action.advance ++ actionsOf fixture.afterReturn) | none
    guard (g.matches atGuard .advance)
    let (merged,[record]) ← GuardHistory.run p g atGuard [h]
      (List.replicate 213 Action.advance ++ [.choose 0]) | none
    return (merged,record)
  let some (left,h0) := throughMerge 0 | throw (IO.userError "April arm 0 missed the guard or merge")
  let some (right,h2) := throughMerge 2 | throw (IO.userError "April arm 2 missed the guard or merge")
  unless left.cursor == some ⟨424,488⟩ && left == right do
    throw (IO.userError s!"April full states did not coincide at 424:488 ({repr left.cursor}, {repr right.cursor})")
  let some (_,[leftRecord,rightRecord]) := GuardHistory.run p g left [h0,h2] [.advance]
    | throw (IO.userError "April shared continuation failed")
  let plainSkip := plain.includesSkipped.getD false
  let ownerSkip := owner.includesSkipped.getD false
  unless (checkChoiceGuardHistory leftRecord a plainSkip).any (·.latest.isSome) &&
      (checkChoiceGuardHistory rightRecord b ownerSkip).any (·.latest.isSome) &&
      (checkChoiceGuardHistory rightRecord a plainSkip).isNone &&
      (checkChoiceGuardHistory leftRecord b ownerSkip).isNone do
    throw (IO.userError "April merged histories misclassified a selected arm")
  let (cert,_) ← IO.ofExcept (search p [g])
  let some (t,[skipped]) := GuardHistory.run p g {names := cert.names} [initial] (cert.history ++ cert.actions)
    | throw (IO.userError "April skip replay failed")
  unless t == cert.target && (checkChoiceGuardHistory skipped a plainSkip).isNone do
    throw (IO.userError "April skip reached the wrong target or was accepted by apr24_0110")
  let some ⟨none⟩ := checkChoiceGuardHistory skipped b ownerSkip
    | throw (IO.userError "apr24_0120 did not establish a skipped visit")

end Clannad.Verify
