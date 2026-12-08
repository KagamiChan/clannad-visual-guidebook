import Clannad.Verify.Discovery

namespace Clannad.Verify
open Generated Solver Lean

def verifyBook (book : Array Guide.Section) (menuPages : Array Guide.Page) : IO Report := do
  let p := program
  let c ← match catalog p book menuPages with
    | .ok c => pure c
    | .error msg => return ⟨#[⟨"menu","source-inventory","ERROR",msg,none⟩]⟩
  let outcomes ← match persistentClaims p book c with
    | .ok claims => pure claims
    | .error msg => return ⟨#[⟨"persistentOutcome","guide-mappings","ERROR",msg,none⟩]⟩
  let mut report : Report := ⟨book.flatMap (mappingFindings c)⟩
  for (src,dst) in missingMenuEdges c book do
    report := ⟨report.results.push ⟨"menu",src ++ " → " ++ dst,"ERROR","game option has no successor edge",none⟩⟩
  let index := watchLight p (tags book c)
  let forks ← inputCorpus p index
  let (initial,_) ← downstream p c book menuPages index forks
  let discovery ← discover p (workItems p book c outcomes) index initial
  let (corpus,findings) ← downstream p c book menuPages index discovery.db
  report := ⟨report.results ++ findings⟩
  for m in gameMenus p do
    for i in [:m.choices.size] do
      let id := s!"{scriptKey m.cursor.scene m.line}/{i}"
      report := ⟨report.results.push (if corpus.seenChoices.contains (m.cursor,i) then
        ⟨"menuOption",id,"PASS","executed the physical option from a reachable prefix",none⟩ else
        ⟨"menuOption",id,"EVIDENCE_GAP","mapped physical option not observed in legal replays",none⟩)⟩
  for ch in book do
    for e in ch.edges do
      let key := ch.sectionId ++ "/" ++ e.id
      let evidence := do
        if let some count := discovery.proved[("edge",key)]? then return count
        let some src := c.goals[e.fromId]? | throw s!"missing source anchor {e.fromId}"
        let some dst := c.goals[e.to]? | throw s!"missing target anchor {e.to}"
        unless src.any (fun a => dst.any (directCoverage c ch a ·)) do
          throw s!"incomplete intermediate card coverage in {ch.sectionId}"
        let cert ← edgeFromTrace p c ch corpus e.fromId e.to
        validateEnding p c e cert
        return cert.history.length+cert.actions.length
      report := ⟨report.results.push (result "edge" key evidence)⟩
  let passedEdges := Std.HashSet.ofList <| report.results.toList.filterMap fun f =>
    if f.kind == "edge" && f.status == "PASS" then some f.id else none
  for key in Ending.presentationKeys do
    let declared := book.toList.flatMap fun ch => ch.edges.toList.filterMap fun e =>
      if c.nodes[e.to]?.bind (·.presentation) == some key then some (ch.sectionId ++ "/" ++ e.id) else none
    let proved := declared.any passedEdges.contains
    report := ⟨report.results.push ⟨"endingPresentation",key,if proved then "PASS" else "EVIDENCE_GAP",
      if proved then "replayed the full source presentation on its declared incoming edge"
      else if declared.isEmpty then "missing guide mapping for this distinct source presentation"
      else "no checked incoming edge for the full presentation",none⟩⟩
  for claim in outcomes do
    let evidence := match discovery.proved[("persistentOutcome",claim.key)]? with
      | some steps => .ok steps
      | none => persistentEvidence p c corpus claim
    report := ⟨report.results.push (result "persistentOutcome" claim.key evidence
      "replayed the changing register and its mapped guide card")⟩
  report := ⟨report.results ++ missingObserved p c book corpus⟩
  let lookup := corpus.atSite
  let mut choices : Std.HashMap String (R Nat) := {}
  for ch in book do
    for n in ch.nodes do
      if n.choiceRef.isSome then
        choices := choices.insert n.id (match discovery.proved[("choiceRef",n.id)]? with
          | some steps => .ok steps
          | none => precedingChoice p c n false lookup lookup false)
  for ch in book do
    for n in ch.nodes do
      for j in n.jumps do
        let key := n.id ++ " → " ++ j.target.nodeId
        report := ⟨report.results.push (result "jump" key (do
          if let some steps := discovery.proved[("jump",key)]? then return steps
          unless c.goals.contains n.id do throw s!"missing jump source {n.id}"
          unless c.goals.contains j.target.nodeId do throw s!"missing jump target {j.target.nodeId}"
          jumpClaim p c book corpus ch n j))⟩
      if let some evidence := choices[n.id]? then
        report := ⟨report.results.push (result "choiceRef" n.id evidence
          (if usesSchoolSave c n then "replayed both school choices through the accepted save, load and current test"
           else "replayed the current-run choice and checked the alternate guard outcome"))⟩
        let skipped := match discovery.proved[("includesSkipped",n.id)]? with
          | some steps => .ok steps
          | none => precedingChoice p c n true lookup lookup false
        if let some row := skipFinding p c ch n evidence skipped then
          report := ⟨report.results.push row⟩
      else if n.includesSkipped == some true then
        report := ⟨report.results.push ⟨"includesSkipped",n.id,"ERROR","no referenced choice",none⟩⟩
      if let some ref := n.conditionRef then
        let evidence := conditionEvidence p c ch n ref choices lookup false
        report := ⟨report.results.push (result "conditionRef" n.id evidence)⟩
      for (gi,g) in (n.comment.bind (·.optionGroups) |>.getD #[]).toList.enum do
        for (ci,choice) in g.choices.toList.enum do
          let key := s!"{n.id}/{gi}/{ci}"
          report := ⟨report.results.push (commentOptionFinding p c corpus key choice.choiceRef)⟩
  let findings := report.results.map fun f =>
    if f.status == "EVIDENCE_GAP" && discovery.limits.contains (f.kind,f.id) then
      {f with message := f.message ++ " (mapped target, sliced search reached its state budget)"}
    else f
  return ⟨findings⟩

def writeReport (file : System.FilePath) (r : Report) : IO Unit := do
  if let some parent := file.parent then IO.FS.createDirAll parent
  IO.FS.writeFile file ((toJson r).pretty ++ "\n")

def verifyAll (strict : Bool) (file : Option String)
    (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let report ← verifyBook sections pages
  if let some name := file then writeReport name report
  let errors := report.count "ERROR"
  let warnings := report.count "WARN"
  let gaps := report.count "EVIDENCE_GAP"
  IO.println s!"{report.count "PASS"} PASS, {errors} ERROR, {warnings} WARN, {gaps} EVIDENCE_GAP"
  if errors > 0 || (strict && (warnings+gaps > 0)) then throw (IO.userError "guide verification failed")

def diffReports (left right : String) : IO Unit := do
  let read := fun (path : String) => do
    let json ← IO.ofExcept (Json.parse (← IO.FS.readFile path))
    IO.ofExcept (fromJson? (α := Report) json)
  let before ← read left
  let after ← read right
  let key := fun f : Finding => (f.kind,f.id)
  let old := Std.HashMap.ofList (before.results.toList.map fun f => (key f,f.status))
  let new := Std.HashMap.ofList (after.results.toList.map fun f => (key f,f.status))
  for k in ((old.toList ++ new.toList).map Prod.fst).eraseDups do
    if old[k]? != new[k]? then IO.println s!"{k.1} {k.2}: {old[k]?.getD "absent"} → {new[k]?.getD "absent"}"

end Clannad.Verify
