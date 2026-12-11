import Clannad.GuideHistory
import Clannad.Verify.Corpus
import Clannad.Verify.Task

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
  let err := fun msg => some (finding "includesSkipped" n.id "ERROR" msg (some count))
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

private abbrev ChoiceResults := Std.HashMap String (R Evidence)

def historyLookup (corpus : Corpus) : Cursor → Array Path := corpus.atSite

/-- The final report's choice evidence for one menu node: a proved witness on the
exact branch, otherwise the original preceding-choice search. A structurally
declared sibling pair never falls back to an unrelated option: it is proved only
by the named sibling fork, and an inconsistent declaration is an error. -/
def nodeChoiceEvidence (p : Program) (c : Catalog) (ch : Guide.Section)
    (lookup : Cursor → Array Path) (proved : Proved) (n : Guide.Node) : R Evidence :=
  match proved[("choiceRef",n.id)]? with
  | some hit => .ok ⟨hit.stop⟩
  | none =>
    if siblingDeclared p c ch n && !usesSchoolSave c n then
      match siblingChoiceEvidence? p c ch n lookup with
      | some evidence => .ok evidence
      | none =>
        match siblingDeclarationError? p c ch n with
        | some message => .error message
        | none =>
          let arms := siblingOther? p c ch n
          if arms.isEmpty then .error s!"{n.id}: declared sibling fork has no checked witness"
          else precedingChoice p c n false lookup arms
    else precedingChoice p c n false lookup

/-- Choice evidence for the explicit children of one condition node only. -/
def childChoiceEvidence (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node)
    (lookup : Cursor → Array Path) (proved : Proved) :
    Std.HashMap String (R Evidence) := Id.run do
  let mut choices : Std.HashMap String (R Evidence) := {}
  for child in (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]? do
    if child.choiceRef.isSome then
      choices := choices.insert child.id (nodeChoiceEvidence p c ch lookup proved child)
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
      choices := choices.insert n.id (nodeChoiceEvidence p c ch lookup proved n)
  return choices

private def chapterHistory (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus)
    (proved : Proved) (choices : ChoiceResults) : Array Finding := Id.run do
  let lookup := historyLookup corpus
  let mut rows := #[]
  for n in ch.nodes do
    let declaration := siblingDeclarationError? p c ch n
    if n.choiceRef.isSome && declaration.isSome then
      rows := rows.push (finding "choiceRef" n.id "ERROR" declaration.get! none)
      -- A malformed declaration must not remove an independent skip claim from
      -- the report key set. Keep the declared/badged bypass row visible.
      let skippedClaim := n.includesSkipped == some true ||
        n.routeBadges.any fun b => b.effect == "untrigger" && b.key == "not-triggered"
      if skippedClaim then
        rows := rows.push (finding "includesSkipped" n.id "ERROR"
          s!"cannot check the declared bypass: {declaration.get!}" none)
    else if let some evidence := choices[n.id]? then
      rows := rows.push (result "choiceRef" n.id (evidence.map (·.steps))
        (if usesSchoolSave c n then "replayed both school choices through the accepted save, load and current test"
         else "replayed the current-run choice and checked the alternate guard outcome"))
      let skipped : R Evidence := match proved[("includesSkipped",n.id)]? with
        | some hit => .ok ⟨hit.stop⟩
        | none =>
          if siblingDeclared p c ch n && !usesSchoolSave c n then
            match siblingSkipEvidence? p c ch n lookup with
            | some evidence => .ok evidence
            | none =>
              match siblingDeclarationError? p c ch n with
              | some message => .error message
              | none => precedingChoice p c n true lookup
          else precedingChoice p c n true lookup
      let skippedSteps := skipped.map (·.steps)
      if let some row := skipFinding p c ch n (evidence.map (·.steps)) skippedSteps then
        rows := rows.push row
    else if n.includesSkipped == some true then
      rows := rows.push (finding "includesSkipped" n.id "ERROR" "no referenced choice" none)
    if n.conditionBasis.isSome && (n.kind != "condition" || n.conditionRef.isSome) then
      rows := rows.push (finding "conditionRef" n.id "ERROR"
        "conditionBasis is only allowed on a condition without conditionRef" none)
    else if n.kind == "condition" && n.conditionRef.isNone && n.conditionBasis.isNone then
      rows := rows.push (finding "conditionRef" n.id "ERROR"
        "condition card is missing conditionRef or an explicit conditionBasis" none)
    else if let some ref := n.conditionRef then
      let children := (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]?
      let invalid := children.findSome? fun child =>
        if child.choiceRef.isSome then siblingDeclarationError? p c ch child else none
      match invalid with
      | some message =>
        rows := rows.push (finding "conditionRef" n.id "ERROR"
          s!"{n.id}: cannot use an invalid sibling declaration: {message}" none)
      | none =>
        let evidence := conditionEvidence p c ch n ref choices lookup
        rows := rows.push (result "conditionRef" n.id (evidence.map (·.steps)))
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

/-- One bounded witness task per event writer and guard polarity. The positive
task plans through the write; the negative task only needs the guard. -/
private def conditionWriterTasks (p : Program) (c : Catalog) (n : Guide.Node)
    (writers : Array EventWriter) : Array Task := Id.run do
  let mut work := #[]
  for writer in writers do
    let slot := writer.slot
    for (site,(o,e)) in (c.conditionTests[n.id]?.getD #[]).toList.enum do
      for positive in [true,false] do
        let some on := eventGuard e slot o 1 positive | continue
        let some off := eventGuard e slot o 0 (!positive) | continue
        for (v,g) in [(1,on),(0,off)] do
          let check := writer.check p (v == 1) g
          -- A school transfer crosses a title entry, which the instruction graph
          -- does not model; its evidence lives in the trace prefix instead.
          let plan := if writer.transfer.isSome then [g]
            else writer.prior ++ [writer.site] ++ writer.via ++ [g]
          work := work.push {
            key := ("conditionWitness",s!"{n.id}/{writer.site.cursor.scene}/{writer.site.cursor.pc}/{site}/{positive}/{v}")
            reportKey := ("conditionRef",n.id)
            plans := if v == 1 then [plan] else [[g]]
            covered := fun db => (db.atSite g.cursor).any fun path => g.matches path.state .advance &&
              (path.step p .advance).any fun t => check ⟨t.state.names,expand path.moves,[.advance],t.state⟩
            accepts := check
            historySites := Std.HashSet.ofList ((writer.prior ++ [writer.site] ++ writer.via).map (·.cursor))
            indexed := some fun db => (db.atSiteHits g.cursor).map (·.2)
            titleStateOnly := slot.bank != .g && writer.transfer.isNone }
  return work

/-- A sibling choice is accepted only when its option and the sibling option
fork the shared physical test under one tape. The skip task is separate. -/
private def siblingTasks (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) :
    Array Task := Id.run do
  let some (opts,guards) := siblingAnchors p c ch n | return #[]
  let mut work := #[]
  let plans := guards.toList.flatMap fun g => opts.toList.map fun o => [o,g]
  work := work.push {
    key := ("choiceRef",n.id)
    plans := plans
    covered := fun db => siblingChoiceCovered p c ch n db.atSite
    accepts := siblingChoiceCheck p c ch n
    historySites := Std.HashSet.ofList (opts.toList.map (·.cursor))
    indexed := some fun db =>
      (guards.toList.flatMap fun g => (db.atSiteHits g.cursor).toList.map (·.2)).toArray
    titleStateOnly := false }
  if n.includesSkipped == some true then
    let skipPlans := guards.toList.map fun g => [g]
    work := work.push {
      key := ("includesSkipped",n.id)
      plans := skipPlans
      covered := fun db => siblingSkipCovered p c ch n db.atSite
      accepts := siblingSkipCheck p c ch n
      historySites := Std.HashSet.ofList (opts.toList.map (·.cursor))
      indexed := some fun db =>
        (guards.toList.flatMap fun g => (db.atSiteHits g.cursor).toList.map (·.2)).toArray
      titleStateOnly := false }
  return work

/-- History tasks for one chapter: choice, skip, and derived condition arms. -/
def historyTasks (p : Program) (c : Catalog) (ch : Guide.Section) (n : Guide.Node) (scope : VerifyOptions) : Array Task := Id.run do
  let mut work := #[]
  unless scope.includes .history do return work
  let mut arms := if n.choiceRef.isSome then #[(n,"choiceRef",(none : Option String))] else #[]
  if let some ref := n.conditionRef then
    if (checkRefSection c ref).isOk then
      let children := (ch.edges.filter (·.fromId == n.id)).filterMap fun e => c.nodes[e.to]?
      let writers := eventWriters p c ref
      if !writers.isEmpty || c.nodes[ref.nodeId]?.any (·.kind == "quit") then
        work := work ++ conditionWriterTasks p c n writers
      else
        let optionWriters := menuOptionWriters p c n ref
        if !optionWriters.isEmpty then
          work := work ++ conditionWriterTasks p c n optionWriters
        else
          let guards := carryGuards p c n ref
          if !guards.isEmpty then
            for g in guards do
              let check := carryCheck p c n ref
              work := work.push {
                key := ("conditionWitness",s!"{n.id}/carry/{g.cursor.scene}/{g.cursor.pc}")
                reportKey := ("conditionRef",n.id)
                plans := [[g]]
                covered := fun db => carryCovered p c n ref db.atSite
                accepts := check
                historySites := Std.HashSet.ofList
                  ((c.goals[ref.nodeId]?.getD #[]).toList.map (·.cursor))
                indexed := some fun db => (db.atSiteHits g.cursor).map (·.2)
                titleStateOnly := false }
          else if !children.any (·.choiceRef.isSome) then
            let refs := conditionMenuRefs p c ref
            for child in children do
              for opt in refs do
                arms := arms.push ({child with choiceRef := some opt},"conditionChoice/" ++ n.id ++ "/" ++ opt.nodeId,some n.id)
  for (arm,kind,parent) in arms do
    let n := arm
    -- A structurally declared sibling pair is never dispatched through an
    -- unconstrained generic search, even when its declaration is invalid. A
    -- valid pair may still search, but only against the named sibling arm.
    let siblingLimit := if siblingDeclared p c ch n then siblingOther? p c ch n else #[]
    if kind == "choiceRef" && siblingDeclared p c ch n && !usesSchoolSave c n then
      if (siblingAnchors p c ch n).isSome then
        work := work ++ siblingTasks p c ch n
      else
        continue
    let .ok (opts,guards) := historyAnchors p c n | continue
    for skip in [false,true] do
      if skip && kind != "choiceRef" then continue
      let check := fun (cert : Certificate) => Id.run do
        let all := cert.history ++ cert.actions
        let some a := all.getLast? | return false
        let last := {cert with history := all.dropLast, actions := [a]}
        if usesSchoolSave c n then
          let some (_,mem) := withHistory p {names := last.names} {} last.history | return false
          unless allowsHistory (excludedOptions c n) mem do return false
        return guards.any fun g => opts.any fun o =>
          if usesSchoolSave c n then
            if skip then savedVisit p opts o g last true else (savedCounterpart p opts o g last).isSome
          else choiceProof p opts o g last skip (excludedOptions c n) siblingLimit
      let saved := usesSchoolSave c n
      let excluded := excludedOptions c n
      let eligible := fun (mem : Choices) => Id.run do
        let tracked := TrackedHistory.project opts excluded mem
        unless tracked.allowed do return false
        let prior ← if saved then
          let some loaded := mem.loaded | return false
          pure (VisitQuery.mk opts (lastVisit opts loaded))
        else pure tracked.prior
        return if skip then prior.visit.isNone else prior.selected
      let plans := guards.toList.flatMap fun g =>
        [[g]] ++ (if skip || usesSchoolSave c n then [] else opts.toList.map fun o => [o,g])
      let key := (if skip then "includesSkipped" else kind,n.id)
      work := work.push {
        key := key
        reportKey := if parent.isSome then ("conditionRef",parent.get!) else key
        plans := plans
        covered := fun db => guards.any fun g => (db.pool[g.cursor]?.getD #[]).any fun point =>
          g.matches point.path.state .advance && eligible point.memory && (point.path.step p .advance).any fun t =>
            check ⟨t.state.names,expand point.path.moves,[.advance],t.state⟩
        accepts := check
        historySites := Std.HashSet.ofList ((opts ++ (excludedOptions c n).flatten).toList.map (·.cursor))
        indexed := some fun db => Id.run do
          let mut hits := #[]
          for g in guards do
            for point in db.pool[g.cursor]?.getD #[] do
              if g.matches point.path.state .advance && eligible point.memory then hits := hits.push point.hit
          return hits
        titleStateOnly := !saved }
  return work

def commentOptionFinding (p : Program) (c : Catalog) (db : Corpus) (key : String)
    (ref : Guide.Ref) : Finding :=
  match liveOptions p c ref with
  | .error why => finding "comment.choiceRef" key "ERROR" why none
  | .ok opts => result "comment.choiceRef" key (do
      let some h := db.optionCards[ref.nodeId]? | throw "no checked visit to the referenced option"
      let cert ← extract db p h
      let goals := (c.goals[ref.nodeId]?.getD #[]).filter fun o =>
        opts.any fun (pos,i) => o.cursor == pos && o.action == some (.choose i)
      unless goals.any (fun o => checkCertificate p [o] cert) && checkEndpoints p c ref.nodeId ref.nodeId cert do
        throw "referenced option failed replay in its guide context"
      return h.stop) s!"checked the physical option named by {ref.nodeId}"

def commentFindings (p : Program) (c : Catalog) (ch : Guide.Section) (corpus : Corpus) : Array Finding := Id.run do
  let mut rows := #[]
  for n in ch.nodes do
    for (gi,g) in (n.comment.bind (·.optionGroups) |>.getD #[]).toList.enum do
      for (ci,choice) in g.choices.toList.enum do
        let key := s!"{n.id}/{gi}/{ci}"
        rows := rows.push (commentOptionFinding p c corpus key choice.choiceRef)
  return rows

end Clannad.Verify