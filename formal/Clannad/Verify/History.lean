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
    (explicit skipped : R Nat) (skippedTraces : List Nat := []) : Option Finding := Id.run do
  let declared := n.includesSkipped == some true
  let both := explicit >>= fun _ => skipped
  let traced := fun (row : Finding) =>
    if row.traces.isEmpty then {row with traces := skippedTraces} else row
  let .ok count := skipped | return if declared then some (traced (result "includesSkipped" n.id both)) else none
  let siblings := skipSiblings p c ch n
  let marked := fun (node : Guide.Node) => node.routeBadges.any fun b =>
    b.effect == "untrigger" && b.key == "not-triggered"
  let err := fun msg => some (traced (finding "includesSkipped" n.id "ERROR" msg (some count)))
  if declared then
    if siblings.any (·.includesSkipped == some true) then
      return err "multiple historical answers claim the same checked bypass"
    if !marked n && siblings.any marked then
      return err "the checked bypass belongs to the sibling with the guide's skipped-menu badge"
    return some (traced (result "includesSkipped" n.id both))
  if !marked n && siblings.any (fun other => marked other || other.includesSkipped == some true) then
    return none
  if explicit.isOk || marked n then
    return err (if usesSchoolSave c n then "the loaded school run skipped the referenced menu"
      else "the guard also matches with no visit to the referenced menu in this run")
  return none

private abbrev ChoiceResults := Std.HashMap String (R Evidence)

def historyLookup (corpus : Corpus) : Cursor → Array (Path × Option Nat) :=
  fun cursor => (corpus.atSiteHits cursor).map fun (path,hit) => (path,some hit.trace)

/-- The final report's choice evidence for one menu node: a proved witness on the
exact branch, otherwise the original preceding-choice search. -/
def nodeChoiceEvidence (p : Program) (c : Catalog) (lookup : Cursor → Array (Path × Option Nat))
    (proved : Proved) (n : Guide.Node) : R Evidence :=
  match proved[("choiceRef",n.id)]? with
  | some hit => .ok ⟨hit.stop,[hit.trace]⟩
  | none => precedingChoice p c n false lookup lookup false

/-- Choice evidence for the explicit children of one condition node only. -/
def childChoiceEvidence (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (lookup : Cursor → Array (Path × Option Nat)) (proved : Proved) :
    Std.HashMap String (R Evidence) := Id.run do
  let mut choices : Std.HashMap String (R Evidence) := {}
  for child in (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]? do
    if child.choiceRef.isSome then
      choices := choices.insert child.id (nodeChoiceEvidence p c lookup proved child)
  return choices

/-- A saved proof pins the trace on the exact successful branch. The original
preceding-choice search remains the fallback, including its def-use, fork and
reverse school-save branches. -/
private def chapterChoices (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) : ChoiceResults := Id.run do
  let lookup := historyLookup corpus
  let mut choices : ChoiceResults := {}
  for n in ch.nodes do
    if n.choiceRef.isSome then
      choices := choices.insert n.id (nodeChoiceEvidence p c lookup proved n)
  return choices

private def chapterHistory (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) (choices : ChoiceResults) : Array Finding := Id.run do
  let lookup := historyLookup corpus
  let mut rows := #[]
  for n in ch.nodes do
    if let some evidence := choices[n.id]? then
      rows := rows.push (result "choiceRef" n.id (evidence.map (·.steps))
        (if usesSchoolSave c n then "replayed both school choices through the accepted save, load and current test"
         else "replayed the current-run choice and checked the alternate guard outcome")
        ((evidence.toOption.map (·.traces)).getD []))
      let skipped : R Evidence := match proved[("includesSkipped",n.id)]? with
        | some hit => .ok ⟨hit.stop,[hit.trace]⟩
        | none => precedingChoice p c n true lookup lookup false
      let skippedSteps := skipped.map (·.steps)
      let skippedTraces := (skipped.toOption.map (·.traces)).getD []
      if let some row := skipFinding p c ch n (evidence.map (·.steps)) skippedSteps skippedTraces then
        rows := rows.push row
    else if n.includesSkipped == some true then
      rows := rows.push (finding "includesSkipped" n.id "ERROR" "no referenced choice" none)
    if let some ref := n.conditionRef then
      let evidence := conditionEvidence p c ch n ref choices lookup false
      rows := rows.push (result "conditionRef" n.id (evidence.map (·.steps))
        (traces := (evidence.toOption.map (·.traces)).getD []))
  return rows

def historyFindings (p : Program) (c : Catalog) (book : Array Guide.Section) (corpus : Corpus)
    (proved : Proved) : IO (Array Finding) := do
  let jobs ← book.mapM fun ch => IO.asTask (IO.lazyPure fun _ => chapterChoices p c ch corpus proved)
  let mut choices : ChoiceResults := {}
  for job in jobs do
    choices := (← IO.wait job >>= IO.ofExcept).fold (fun m k v => m.insert k v) choices
  let jobs ← book.mapM fun ch => IO.asTask (IO.lazyPure fun _ => chapterHistory p c ch corpus proved choices)
  let mut rows := #[]
  for job in jobs do rows := rows ++ (← IO.wait job >>= IO.ofExcept)
  return rows

end Clannad.Verify
