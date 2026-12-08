import Clannad.GuideHistory
import Clannad.Verify.Corpus

namespace Clannad.Verify
open Generated Solver Lean

/-- A skipped menu has no selected arm. Two historical answers can therefore
describe the same bypass, but only within the same question, guard and history. -/
private def skipSiblings (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Array Guide.Node := Id.run do
  let .ok (opts,guards) := historyAnchors p c n | return #[]
  let parents := ch.edges.filter (·.to == n.id) |>.map (·.fromId)
  let sites := fun (xs : Array Observation) => xs.map fun o => {o with action := none}
  return ch.nodes.filter fun other => Id.run do
    if other.id == n.id || other.choiceRef.isNone ||
        !ch.edges.any (fun e => e.to == other.id && parents.contains e.fromId &&
          (c.nodes[e.fromId]?).any (·.kind == "condition")) then return false
    let .ok (os,gs) := historyAnchors p c other | return false
    return opts != os && sites opts == sites os && guards == gs &&
      usesSchoolSave c n == usesSchoolSave c other && excludedOptions c n == excludedOptions c other

def skipFinding (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (explicit skipped : R Nat) : Option Finding := Id.run do
  let declared := n.includesSkipped == some true
  let both := explicit >>= fun _ => skipped
  let .ok count := skipped | return if declared then some (result "includesSkipped" n.id both) else none
  let siblings := skipSiblings p c ch n
  let marked := fun (node : Guide.Node) => node.routeBadges.any fun b =>
    b.effect == "untrigger" && b.key == "not-triggered"
  let err := fun msg => some (Finding.mk "includesSkipped" n.id "ERROR" msg (some count))
  if declared then
    if siblings.any (·.includesSkipped == some true) then
      return err "multiple historical answers claim the same checked bypass"
    if !marked n && siblings.any marked then
      return err "the checked bypass belongs to the sibling with the guide's skipped-menu badge"
    return some (result "includesSkipped" n.id both)
  if !marked n && siblings.any (fun other => marked other || other.includesSkipped == some true) then
    return none
  if explicit.isOk || marked n then
    return err (if usesSchoolSave c n then "the loaded school run skipped the referenced menu"
      else "the guard also matches with no visit to the referenced menu in this run")
  return none

end Clannad.Verify
