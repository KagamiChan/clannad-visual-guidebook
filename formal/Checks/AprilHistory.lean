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
  let initial := TrackedHistory.project opts excluded {}
  let json ← IO.ofExcept (Json.parse (← IO.FS.readFile "Checks/fixtures/april-history.json"))
  let fixture ← IO.ofExcept (fromJson? (α := AprilRoute) json)
  let some (origin,mem) := TrackedHistory.run p {names := fixture.names} initial (actionsOf fixture.beforeMenu)
    | throw (IO.userError "April title prefix failed")
  unless origin.cursor == some menu do throw (IO.userError "April title prefix missed the live menu")
  let throughMerge : Nat → Option (State × GuardHistory) := fun (i : Nat) => do
    let post ← transition p origin (.choose i)
    let (n,_) ← untilReturn p post 10000
    let (s,h) ← TrackedHistory.run p post (TrackedHistory.step origin mem (.choose i))
      (List.replicate (n+1) Action.advance ++ actionsOf fixture.afterReturn)
    let mut vm := s
    let mut record : GuardHistory := ⟨h,none⟩
    -- The intervening menu overwrites the VM's choice register. Only the
    -- declaration's guard observation identifies the earlier April 23 arm.
    for action in List.replicate 213 Action.advance ++ [.choose 0] do
      let (t,update) ← guardFrame p g vm action
      record := update record
      vm := t
    return (vm,record)
  let some (left,h0) := throughMerge 0 | throw (IO.userError "April arm 0 missed the guard or merge")
  let some (right,h2) := throughMerge 2 | throw (IO.userError "April arm 2 missed the guard or merge")
  unless left.cursor == some ⟨424,488⟩ && left == right do
    throw (IO.userError s!"April full states did not coincide at 424:488 ({repr left.cursor}, {repr right.cursor})")
  let some (_,resume) := guardFrame p g left .advance | throw (IO.userError "April shared continuation failed")
  let some v0 := (resume h0).observed | throw (IO.userError "April arm 0 lost its guard observation")
  let some v2 := (resume h2).observed | throw (IO.userError "April arm 2 lost its guard observation")
  let accepts := fun (node : Guide.Node) (o : Observation) (v : GuardVisit) =>
    v.supports o false || (node.includesSkipped.getD false && v.supports o true)
  unless accepts plain a v0 && accepts owner b v2 && !accepts plain a v2 && !accepts owner b v0 do
    throw (IO.userError "April merged histories misclassified a selected arm")
  let (cert,_) ← IO.ofExcept (search p [g])
  let actions := cert.history ++ cert.actions
  let some (s,h) := TrackedHistory.run p {names := cert.names} initial actions.dropLast
    | throw (IO.userError "April skip prefix failed")
  let some v := h.observe p g s .advance cert.target | throw (IO.userError "April skip missed the guard")
  unless v.latest.isNone && accepts owner b v && !accepts plain a v do
    throw (IO.userError "April skip did not belong to apr24_0120 alone")

end Clannad.Verify
