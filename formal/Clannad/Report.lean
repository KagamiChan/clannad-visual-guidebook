import Clannad.Verify.Discovery

namespace Clannad.Verify
open Generated Solver Lean

private def collectRows (jobs : Array (_root_.Task (Except IO.Error (Array Finding)))) : IO (Array Finding) := do
  let mut rows := #[]
  for job in jobs do rows := rows ++ (← IO.ofExcept job.get)
  return rows

private def scopedMenus (p : Program) (pages : Array Guide.Page) (localOnly : Bool) : Array GameMenu := Id.run do
  let physical := gameMenus p
  unless localOnly do return physical
  let mut keys : Std.HashSet String := {}
  for page in pages do
    for menu in page.menus ++ page.referencedMenus do
      keys := keys.insert menu.scriptMenuId
      for v in menu.variants.getD #[] do
        let .ok scene := sceneId menu.scene | continue
        for site in physical do
          if site.cursor.scene == scene && exactOptions site.choices v.choices then
            keys := keys.insert (scriptKey scene site.line)
    for menu in page.hiddenMenus do keys := keys.insert menu.scriptMenuId
  return physical.filter fun m => keys.contains (scriptKey m.cursor.scene m.line)

private def checkDomains (p : Program) (c : Catalog) (book chapters : Array Guide.Section)
    (pages : Array Guide.Page) (menus : Array GameMenu) (claims : Array PersistentClaim)
    (idx : Tags) (d : Discovery) (opts : VerifyOptions) : IO Report := do
  let mut jobs := #[]
  if opts.includes .graph then
    jobs := jobs.push (← IO.asTask do
      let workers ← chapters.mapM fun ch => IO.asTask do return graphFindings p c ch d.db d.proved
      let edges ← collectRows workers
      return edges ++ presentationFindings c chapters edges opts.sectionId.isSome)
  if opts.includes .history then
    jobs := jobs.push (← IO.asTask do return historyFindings p c chapters d.db d.proved)
  let lights := opts.sectionId.all (· == "nagisa/51")
  if opts.includes .persistent then
    jobs := jobs.push (← IO.asTask do
      let rows := persistentFindings p c claims d.db d.proved
      unless lights do return rows
      let (_,hidden) ← downstream p c book #[] idx d.db false false true
      return rows ++ hidden.filter (·.kind == "hiddenOutcome"))
  if opts.includes .menus then
    jobs := jobs.push (← IO.asTask do
      let (_,hidden) ← downstream p c book pages idx d.db false true false
      return menuFindings menus d.db ++ hidden.filter (·.kind != "hiddenOutcome"))
  if opts.includes .jumps then
    jobs := jobs.push (← IO.asTask do return jumpFindings p c book chapters d.db d.proved)
  let rows ← collectRows jobs
  return ⟨rows.map fun f =>
    if f.status == "EVIDENCE_GAP" && d.limits.contains (f.kind,f.id) then
      {f with message := f.message ++ " (mapped target, sliced search reached its state budget)"}
    else f⟩

def verifyBook (book : Array Guide.Section) (menuPages : Array Guide.Page) (opts : VerifyOptions) : IO Report := do
  let p := program
  let chapters := book.filter fun ch => opts.sectionId.all (· == ch.sectionId)
  if chapters.isEmpty && opts.sectionId.isSome then throw (IO.userError s!"unknown section {opts.sectionId.get!}")
  let c ← match catalog p book menuPages with
    | .ok c => pure c
    | .error msg => return ⟨#[⟨"menu","source-inventory","ERROR",msg,none⟩]⟩
  let pages := menuPages.filter fun page =>
    opts.sectionId.isNone || chapters.any (fun ch => ch.sourcePages.contains page.page)
  let menus := scopedMenus p pages opts.sectionId.isSome
  let claims ← match (if opts.includes .persistent then persistentClaims p chapters c else pure #[]) with
    | .ok claims => pure (claims.filter fun claim => opts.sectionId.isNone || !claim.bindings.isEmpty)
    | .error msg => return ⟨#[⟨"persistentOutcome","guide-mappings","ERROR",msg,none⟩]⟩
  let idx := watchLight p (tags p book c)
  let tasks := workItems p chapters c claims menus opts
  let check := checkDomains p c book chapters pages menus claims idx
  match opts.mode with
  | .read file =>
    let db ← Corpus.read p idx file
    check ⟨db,replayProofs p tasks db,{}⟩ opts
  | .update file =>
    if let some dir := file.parent then IO.FS.createDirAll dir
    IO.FS.withFile (file.toString ++ ".lock") .append fun lock => do
      lock.lock
      let db ← if ← file.pathExists then Corpus.read p idx file
        else if opts.only.isNone && opts.sectionId.isNone then inputCorpus p idx
        else pure {}
      let expand := fun (db : Corpus) => do
        if opts.includes .persistent || opts.includes .menus then
          let (next,_) ← downstream p c book pages idx db true (opts.includes .menus) (opts.includes .persistent)
          return next
        return db
      let initial ← expand db
      let graph := buildGraph p ((idx.sites.toList.map fun (pc,_) => Observation.mk pc none none none 0).toArray)
      let d ← discover p graph tasks idx initial (replayProofs p tasks initial)
      let db ← expand d.db
      let report ← check {d with db} opts
      db.write file
      return report

def writeReport (file : System.FilePath) (r : Report) : IO Unit := do
  if let some parent := file.parent then IO.FS.createDirAll parent
  IO.FS.writeFile file ((toJson r).pretty ++ "\n")

def verifyAll (opts : VerifyOptions)
    (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let report ← verifyBook sections pages opts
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
