import Clannad.Verify.Worklist

namespace Clannad.Verify
open Generated Solver Lean

private def collectRows (jobs : Array (_root_.Task (Except IO.Error (Array Finding)))) : IO (Array Finding) := do
  let mut rows := #[]
  for job in jobs do rows := rows ++ (← IO.wait job >>= IO.ofExcept)
  return rows

private def scopedMenus (p : Program) (table : Guide.Menus) (localOnly : Bool) : Array GameMenu := Id.run do
  let physical := gameMenus p
  unless localOnly do return physical
  let mut keys : Std.HashSet String := {}
  for menu in table.bindings do
    keys := keys.insert menu.scriptMenuId
    for v in menu.variants.getD #[] do
      let .ok scene := sceneId menu.scene | continue
      for site in physical do
        if site.cursor.scene == scene && exactOptions site.choices v.choices then
          keys := keys.insert (scriptKey scene site.line)
  for menu in table.hidden do keys := keys.insert menu.scriptMenuId
  return physical.filter fun m => keys.contains (scriptKey m.cursor.scene m.line)

def strategyHiddenKeys (table : Guide.Menus) : Std.HashSet String := Id.run do
  let mut keys : Std.HashSet String := {}
  for m in table.hidden do
    if (sceneId m.scene).toOption == some 6428 then
      for opt in m.choices do keys := keys.insert s!"{m.scriptMenuId}/{opt.index}"
  return keys

/-- A strategy inventory task supplies evidence for several downstream rows. -/
def supportingTaskKeys (strategyMenus : Std.HashSet String) (kind id : String) : List (String × String) :=
  if kind == "hiddenOutcome" && id.startsWith "6429/light/" then
    [("strategyInventory",toString (id.endsWith "/empty"))]
  else if kind == "hiddenMenu" && strategyMenus.contains id then
    [("strategyInventory","true"),("strategyInventory","false")]
  else []

private def reportDiag (d : Discovery) (strategyMenus : Std.HashSet String)
    (kind id : String) : Option SearchDiag :=
  let own := d.diags[(kind,id)]?
  match supportingTaskKeys strategyMenus kind id with
  | [] => own
  | keys => some (keys.foldl (fun diag k => diag.merge (d.diags[k]?.getD {})) (own.getD {}))

def diagNote (diag : SearchDiag) : Option String :=
  if diag.missingGoal then
    some (appendLastError "prepared search goal is missing from the graph" diag.missingGoalReason)
  else if diag.hitPoppedLimit then some "sliced search reached its popped-candidate budget"
  else if diag.hitExpandedLimit then some "sliced search reached its expanded-state budget"
  else if diag.titleFrontierLimited then some "title frontier reached its replay budget"
  else if let some sample := diag.sampleRejection then
    match diag.sampleSource with
    | some "replay/extract" => some s!"candidate replay/extract failed: {sample}"
    | _ => some (appendLastError s!"{diag.checker.getD "checker"} rejected a candidate" (some sample))
  else if diag.checkerRejections > 0 then
    let checker := diag.checker.getD "checker"
    some s!"{checker} rejected {diag.checkerRejections} candidate(s) after {diag.indexedHitsTried} indexed hit(s)"
  else if diag.indexedHitsTried > 0 then
    some s!"{diag.indexedHitsTried} indexed hit(s) produced no checked candidate"
  else none

/-- The report is always computed from the final corpus, never from a discovery
or expansion-time `Downstream` cache. Reusing that cache would let a group,
strategy or light outcome checked on an earlier snapshot keep a `PASS` that the
final traces no longer support. `--corpus` and live runs share this path. -/
private def checkDomains (p : Program) (graph : Graph) (c : Catalog) (book chapters : Array Guide.Section)
    (table : Guide.Menus) (menus : Array GameMenu) (claims : Array PersistentClaim)
    (idx : Tags) (locale : Array LocaleOutcome) (languages : Array String)
    (d : Discovery) (opts : VerifyOptions) : IO Report := do
  let mut jobs := #[]
  if opts.includes .graph then
    jobs := jobs.push (← IO.asTask do
      let workers ← chapters.mapM fun ch => IO.asTask (IO.lazyPure fun _ => graphFindings p c ch d.db d.proved)
      let edges ← collectRows workers
      return edges ++ presentationFindings c chapters edges opts.sectionId.isSome)
  if opts.includes .history then
    jobs := jobs.push (← IO.asTask (historyFindings p c chapters d.db d.proved))
  let lights := opts.lights book
  let arms ← IO.asTask do
    unless opts.includes .menus || lights do return #[]
    let (_,_,rows) ← downstream p graph c book table idx d.db false (opts.includes .menus)
      lights {}
    return rows
  if opts.includes .persistent then
    jobs := jobs.push (← IO.asTask do
      let rows ← IO.lazyPure fun _ => persistentFindings p c claims d.db d.proved
      unless lights do return rows
      let hidden ← IO.wait arms >>= IO.ofExcept
      return rows ++ hidden.filter (·.kind == "hiddenOutcome"))
  if opts.includes .menus then
    jobs := jobs.push (← IO.asTask do
      let hidden ← IO.wait arms >>= IO.ofExcept
      return menuFindings p menus d.db ++ menuOutcomeFindings p table d.db locale languages ++
        menuLoopFindings p book table d.db opts.sectionId.isSome ++
        hidden.filter (·.kind != "hiddenOutcome"))
  if opts.includes .jumps then
    jobs := jobs.push (← IO.asTask do
      let workers ← chapters.mapM fun ch => IO.asTask (IO.lazyPure fun _ => jumpFindings p c ch d.db d.proved ++ commentFindings p c ch d.db)
      collectRows workers)
  let rows ← collectRows jobs
  let strategyMenus := strategyHiddenKeys table
  return ⟨rows.map fun f =>
    if f.status == "EVIDENCE_GAP" then
      match reportDiag d strategyMenus f.kind f.id with
      | some diag =>
        match diagNote diag with
        | some note => {f with message := s!"{f.message} ({note})"}
        | none => f
      | none => f
    else f⟩

/-- Resolve existing components through `realPath`, then keep appending the
not-yet-created suffix. `..` and `.` are resolved by walking to the existing
ancestor, so `./x`, `sub/../x` and a symlinked parent all reach one identity. -/
private partial def canonicalPath (file : System.FilePath) : IO System.FilePath := do
  if ← file.pathExists then return ← IO.FS.realPath file
  let cwd ← IO.currentDir
  let absolute := if file.isAbsolute then file else cwd / file
  if ← absolute.pathExists then return ← IO.FS.realPath absolute
  match absolute.fileName with
  | some name =>
    let parent := absolute.parent.getD cwd
    let parent ← canonicalPath parent
    return (parent / name).normalize
  | none =>
    match absolute.parent with
    | some parent =>
      let parent ← canonicalPath parent
      if absolute.toString.endsWith ".." then
        return (parent.parent.getD parent).normalize
      else
        return parent.normalize
    | none => return absolute.normalize

private def pathIdentity (file : System.FilePath) : IO String := do
  let text := (← canonicalPath file).normalize.toString
  return if System.Platform.isWindows then text.toLower else text

/-- Reject a report path that would overwrite an input or output corpus. The
comparison is case-insensitive on Windows and runs before anything is written. -/
def validateOutputPaths (opts : VerifyOptions) : IO Unit := do
  IO.ofExcept opts.checkCorpusModes
  let some name := opts.output | return
  let output ← pathIdentity (System.FilePath.mk name)
  for file in [opts.corpus, opts.saveCorpus].filterMap id do
    if (← pathIdentity file) == output then
      throw (IO.userError "choose distinct files for the corpus and the JSON report")

private def indexedDiags (counts : Std.HashMap (String × String) SearchDiag)
    (base : Std.HashMap (String × String) SearchDiag := {}) :=
  counts.fold (fun diags key count =>
    diags.insert key ((diags[key]?.getD {}).merge count)) base

def verifyBook (book : Array Guide.Section) (table : Guide.Menus) (opts : VerifyOptions) : IO Report := do
  let p := program
  let chapters := book.filter fun ch => opts.sectionMatches ch.sectionId
  if chapters.isEmpty && opts.sectionId.isSome then throw (IO.userError s!"unknown section {opts.sectionId.get!}")
  let c ← match catalog p book table with
    | .ok c => pure c
    | .error msg => return ⟨#[finding "menu" "source-inventory" "ERROR" msg none]⟩
  let nodeIds := Std.HashSet.ofList ((chapters.flatMap (·.nodes)).toList.map (·.id))
  let refs := table.refs.fold (fun acc node ids =>
    if nodeIds.contains node then ids.foldl (·.insert ·) acc else acc) ({} : Std.HashSet String)
  let table := if opts.sectionId.isNone then table else {table with
    bindings := table.bindings.filter fun m => nodeIds.contains m.parentId || refs.contains m.scriptMenuId
    hidden := table.hidden.filter fun m => m.sectionId == opts.sectionId || m.parentId.any nodeIds.contains}
  let menus := scopedMenus p table opts.sectionId.isSome
  let claims ← match (if opts.includes .persistent then persistentClaims p chapters c else pure #[]) with
    | .ok claims => pure (claims.filter fun claim => opts.sectionId.isNone || !claim.bindings.isEmpty)
    | .error msg => return ⟨#[finding "persistentOutcome" "guide-mappings" "ERROR" msg none]⟩
  let idx := watchLight p (tags p book c)
  let tasks := workItems p book c claims menus opts
  let graph := idx.graph p
  let locale ← loadLocaleOutcomes "../data/locales"
  let locale := if opts.sectionId.isNone then locale else locale.filter fun row =>
    refs.contains row.scriptMenuId || table.bindings.any (·.scriptMenuId == row.scriptMenuId)
  let languages ← loadLocaleLanguages "../data/locales"
  let check := fun d => checkDomains p graph c book chapters table menus claims idx locale languages d opts
  let lights := opts.lights book
  let expand := fun (db : Corpus) (cache : Downstream) => do
    unless opts.includes .menus || lights do return (db,cache)
    let (next,cache,_) ← downstream p graph c book table idx db true (opts.includes .menus) lights cache
    return (next,cache)
  match opts.corpus with
  | some file =>
    let db ← Corpus.read p idx file
    let (proved,indexed) ← replayProofsDetailed p tasks db
    check ⟨db,proved,indexedDiags indexed,0⟩
  | none =>
    let initial ← initialCorpus idx
    let global := opts.only.isNone && opts.sectionId.isNone
    let exploreInputs := global || (opts.sectionId.isNone && opts.only == some .menus)
    let explored ← if exploreInputs then inputCorpus p idx graph initial else pure initial
    let (db,cache) ← expand explored {}
    let beforeDiscover := db.traces.size
    let (initialProofs,initialIndexed) ← replayProofsDetailed p tasks db
    let d ← discover p graph tasks idx db initialProofs (c := c) (book := book)
    let (db,cache) ← if d.db.traces.size == beforeDiscover then pure (d.db,cache) else expand d.db cache
    -- Reuse the pre-discover replay when the corpus did not grow. After growth,
    -- re-run the same replay pass on the final snapshot: both the report and a
    -- later `--corpus` replay then pick their Hit from the same final indexes.
    let (proved,indexed) ← if db.traces.size == beforeDiscover then pure (initialProofs,initialIndexed)
      else replayProofsDetailed p tasks db
    let mut report ← check {d with db,proved,diags := indexedDiags indexed d.diags}
    let mut final := db
    let mut cache := cache
    let cg := Thunk.mk fun _ => callGraph p graph
    let strategyMenus := strategyHiddenKeys table
    let passes := [EntryPass.title,.checkpoint,.inventory]
    -- Only a scoped report still missing evidence reaches the input fallback.
    -- Its donors come from the outstanding declarations' own checkpoints.
    let passes := if exploreInputs then passes ++ [.finish]
      else passes ++ [.transfer,.neighbors,.checkpoint,.inventory,.finish]
    for pass in passes do
      let gaps := report.results.filter (·.status == "EVIDENCE_GAP")
      if gaps.isEmpty then break
      let missing := Std.HashSet.ofList (gaps.toList.flatMap fun f =>
        (f.kind,f.id) :: supportingTaskKeys strategyMenus f.kind f.id)
      IO.println s!"Entry exploration: {gaps.size} open rows, {final.traces.size} checked replays."
      (← IO.getStdout).flush
      let refined ← discoverEntries p graph cg.get tasks idx final missing pass
      if refined.traces.size == final.traces.size then continue
      (final,cache) ← expand refined cache
      let (proofs,counts) ← replayProofsDetailed p tasks final
      report ← check {d with db := final, proved := proofs, diags := indexedDiags counts d.diags}
    if let some file := opts.saveCorpus then
      if let some dir := file.parent then IO.FS.createDirAll dir
      writeTapes final.traces file
    return report

def writeReport (file : System.FilePath) (r : Report) : IO Unit := do
  if let some parent := file.parent then IO.FS.createDirAll parent
  IO.FS.writeFile file ((toJson r).pretty ++ "\n")

def verifyAll (opts : VerifyOptions)
    (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  validateOutputPaths opts
  let report ← verifyBook sections table opts
  if let some name := opts.output then writeReport name report
  let errors := report.count "ERROR"
  let warnings := report.count "WARN"
  let gaps := report.count "EVIDENCE_GAP"
  IO.println s!"{report.count "PASS"} PASS, {errors} ERROR, {warnings} WARN, {gaps} EVIDENCE_GAP"
  if errors > 0 || (opts.strict && (warnings+gaps > 0)) then throw (IO.userError "guide verification failed")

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
