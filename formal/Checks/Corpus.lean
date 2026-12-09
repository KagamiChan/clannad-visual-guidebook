import Clannad.Report

namespace Clannad.Checks
open Verify Lean

def checkPackedForks : IO Unit := do
  let scene := Scene.mk 1 #[] (.branch 5 (.narration 5 0 0) (.flat #[⟨6,.returnmenu⟩]))
  let p := Program.mk [scene] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some root := ({} : Solver.Path).step p (.enter 0) | throw (IO.userError "missing entry")
  let goal : Observation := ⟨⟨1,3⟩,some .advance,none,none,0⟩
  let plain := Solver.buildGraph p #[]
  let anchored := Solver.buildGraph p #[goal]
  if plain.nodes[plain.vertex goal.cursor]?.any (·.pos == goal.cursor) then
    throw (IO.userError "expected the plain graph to skip the narration")
  unless anchored.nodes[anchored.vertex goal.cursor]?.any (·.pos == goal.cursor) do
    throw (IO.userError "packed graph dropped a query anchor inside a narration leaf")
  let (cert,_) ← IO.ofExcept (search p [goal] root)
  unless checkCertificate p [goal] cert do throw (IO.userError "packed query failed replay")
  for fuel in [:8] do
    let slow := (List.range fuel).foldl (fun path _ => (path.step p .advance).getD path) root
    let fast := Solver.continueFork p root fuel
    unless fast.state == slow.state && fast.moves == slow.moves do
      throw (IO.userError "packed fork crossed its fuel boundary")
  let #[arm] ← IO.ofExcept (walkArms p root (.cursors [⟨1,4⟩]) (some ⟨1,2⟩))
    | throw (IO.userError "expected one ending arm")
  unless arm.path.state.cursor == some ⟨1,4⟩ && arm.suffix == some [⟨1,3⟩,⟨1,2⟩] do
    throw (IO.userError "packed arm crossed a stop or lost its interior ending marker")
  let db ← Corpus.indexTapes p {} #[⟨.steamDefault,#[(.enter 0,1),(.advance,5)]⟩]
  for throughStop in [false,true] do
    let #[saved] ← IO.ofExcept (savedArms p db root (.cursors [⟨1,4⟩]) (some ⟨1,2⟩) true throughStop)
      | throw (IO.userError "missing saved packed arm")
    let expected := if throughStop then some (⟨1,4⟩ :: arm.suffix.get!) else arm.suffix
    unless saved.suffix == expected && saved.path.state.cursor == some ⟨1,if throughStop then 5 else 4⟩ do
      throw (IO.userError "saved packed replay lost its stopping action or marker")

def checkCorpusCompaction : IO Unit := do
  let menu := Op.menu ⟨.f,0⟩ #[⟨1,none⟩,⟨2,none⟩]
  let scene := Scene.mk 1 #[] (.flat #[⟨1,menu⟩,⟨2,.returnmenu⟩])
  let write := Scene.mk 2 #[] (.flat #[⟨1,.set ⟨.g,9⟩ (.lit 1)⟩])
  let other := Scene.mk 3 #[] (.flat #[⟨1,menu⟩])
  let p := Program.mk [scene,write,other] #[⟨1,1,.lit 1⟩,⟨2,2,.lit 1⟩,⟨3,3,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some root := ({} : Solver.Path).step p (.enter 0) | throw (IO.userError "missing menu")
  let short := fun i => Trace.mk .steamDefault #[(.enter 0,1),(.choose i,1)]
  let arm := fun i => {(short i) with moves := (short i).moves.push (.advance,1)}
  let writeOnly : Trace := ⟨.steamDefault,#[(.enter 1,1),(.advance,1)]⟩
  let branchOnly : Trace := ⟨.steamDefault,#[(.enter 2,1),(.choose 1,1)]⟩
  let joint := fun db => (savedArms p db root .title none).isOk
  let index := fun (ts : Array Trace) => IO.ofExcept
    (ts.foldlM (fun db t => db.indexTrace p {} t) ({} : Corpus))
  for i in [0,1] do
    if joint (← index #[arm i,short (1-i)]) then throw (IO.userError "accepted an incomplete arm")
  let tapes := #[short 0,short 1,arm 0,arm 1,writeOnly,branchOnly]
  let repeated := Array.mkArray 17 (arm 0) ++ tapes
  let sequential ← index repeated
  let parallel ← Corpus.indexTapes p {} repeated
  let points := fun (db : Corpus) => db.newPoints.map fun (pos,pt) => (pos,pt.path.moves,pt.origins)
  unless parallel.traces == sequential.traces && points parallel == points sequential &&
      parallel.titles.map (·.moves) == sequential.titles.map (·.moves) &&
      parallel.writes[Cursor.mk 2 0]!.trace == sequential.writes[Cursor.mk 2 0]!.trace &&
      parallel.seenChoices[(Cursor.mk 1 0,0)]? == sequential.seenChoices[(Cursor.mk 1 0,0)]? do
    throw (IO.userError "parallel indexing changed trace order or first witnesses across batches")
  let all ← index (tapes.push (arm 0))
  let jointArms ← IO.ofExcept (savedArms p all root .title none)
  let jointIds := jointArms.toList.filterMap (·.trace)
  unless jointIds.length == 2 && jointIds.all (· > 1) do
    throw (IO.userError "savedArms did not expose the two actual joint traces")
  -- The two completed arms are joint witnesses. Their features cover the early
  -- short prefixes, so the later feature pass must not retain those prefixes.
  let witness := finding "hiddenMenu" "joint arms" "PASS" "" (some 1) jointIds
  let kept := compactTapes all #[witness]
  unless kept == #[arm 0,arm 1,writeOnly,branchOnly] do
    throw (IO.userError "witness-first compaction retained short prefixes or lost a feature owner")
  let reread ← index kept
  unless joint reread do throw (IO.userError "compaction lost the joint multi-trace witness")
  let errorRow := finding "missingSuccessor" "silent edge" "ERROR" "" (some 1) [4]
  let withError := compactTapes all #[witness,errorRow]
  unless withError.contains writeOnly do
    throw (IO.userError "compaction dropped the trace named by a real ERROR row")
  let menu : GameMenu := ⟨⟨1,0⟩,1,#[⟨1,none⟩,⟨2,none⟩]⟩
  let menuRows := menuFindings #[menu] all
  unless menuRows[0]!.traces == [0] && menuRows[1]!.traces == [1] do
    throw (IO.userError "menuFindings lost the first-owner checkpoint trace")
  let json := toJson witness
  let back ← IO.ofExcept (fromJson? (α := Finding) json)
  unless back.traces.isEmpty && toJson back == json do
    throw (IO.userError "report JSON changed shape after adding internal trace provenance")
  let empty : Corpus := {}
  let nonEmpty : Corpus := {traces := #[arm 0]}
  let rescan : VerifyOptions := {rescan := true}
  let reuse : VerifyOptions := {}
  unless rescan.needsInputCorpus empty && rescan.needsInputCorpus nonEmpty &&
      reuse.needsInputCorpus empty && !reuse.needsInputCorpus nonEmpty do
    throw (IO.userError "saved corpus reuse or --rescan selection changed")
  unless (parseOptions ["--rescan","--corpus","witnesses.json"]) matches .error _ &&
      (parseOptions ["--rescan","--update-corpus","witnesses.json"]).toOption.any (·.rescan) do
    throw (IO.userError "--rescan accepted read mode or was lost in update mode")

def checkTitleFrontier : IO Unit := do
  let flag : Slot := ⟨.g,1⟩
  let menu := Op.menu ⟨.f,0⟩ #[⟨1,none⟩]
  let code := (Array.range 193).map fun i => Instr.mk i menu
  let first := Scene.mk 1 #[] (.flat (code ++ #[⟨194,.set flag (.lit 1)⟩,⟨195,.nar none⟩,
    ⟨196,.set flag (.lit 0)⟩,⟨197,.returnmenu⟩]))
  let second := Scene.mk 2 #[] (.flat #[⟨1,.returnmenu⟩])
  let p := Program.mk [first,second] #[⟨1,1,.lit 1⟩,⟨2,2,.read flag⟩] ⟨.g,0⟩ #[] #[]
  let db ← IO.ofExcept (({} : Corpus).indexTrace p {} ⟨.steamDefault,#[(.enter 0,1),(.choose 0,193)]⟩)
  let goal : Observation := ⟨⟨2,0⟩,some .advance,none,none,0⟩
  let key := ("fixture","title after the first batch")
  let task : Verify.Task := ⟨key,[[goal]],fun _ => false,(fun cert => checkCertificate p [goal] cert),false,{},none,false,none⟩
  let found ← discover p (Solver.buildGraph p #[goal]) #[task] {} db
  unless db.newPoints.size == 193 && found.proved.contains key do
    throw (IO.userError "pending title successors were lost at the worklist batch boundary")
  -- These runs reach the same checkpoint. Reusing its interrupt suffix must
  -- keep the earlier playthrough in the second run's certificate.
  let start : Solver.Path := {}
  let some entered := start.step p (.enter 0) | throw (IO.userError "missing fixture entry")
  let some back := entered.step p .interrupt | throw (IO.userError "missing fixture interrupt")
  let some again := back.step p (.enter 0) | throw (IO.userError "missing repeated entry")
  let points : Array (Cursor × Checkpoint) := #[entered,again].map fun path =>
    (Cursor.mk 1 0, {path := path, memory := {}, hit := default, origins := []})
  let atMenu : Observation := ⟨⟨1,0⟩,some (.choose 0),none,none,0⟩
  let task := {task with plans := [[atMenu]], accepts := fun cert =>
    cert.history == [.enter 0,.interrupt,.enter 0,.interrupt,.enter 0] && checkCertificate p [atMenu] cert}
  let found ← discover p (Solver.buildGraph p #[atMenu]) #[task] {} {newPoints := points}
  unless found.proved.contains key do throw (IO.userError "discarded a distinct title history")

def checkTitleBadgeSuccessor (p : Program) (book : Array Guide.Section) (pages : Array Guide.Page) : IO Unit :=
  IO.FS.withTempDir fun dir => do
    let file := dir / "badge.json"
    let src := "p1_box_7_0"
    let dst := "p1_box_8_0"
    let tape : Trace := ⟨.steamDefault, #[(.enter 0,1),(.advance,308),(.choose 0,1)]⟩
    writeTapes #[tape] file
    -- The source is a badge whose successor is declared only on the chapter
    -- edge list. Its old jump must not mask the chapter-edge index.
    let badgeBook := book.map fun chapter =>
      if chapter.sectionId != "public/1" then chapter else
        {chapter with nodes := chapter.nodes.map fun n =>
          if n.id != src then n else
            {n with kind := "title_badge", attachedTo := some dst, jumps := n.jumps.filter fun j => j.target.nodeId != dst}}
    let c ← IO.ofExcept (catalog p badgeBook pages)
    let ch := c.chapters["public/1"]!
    let some e := ch.edges.find? fun edge => edge.fromId == src && edge.to == dst
      | throw (IO.userError "missing title_badge fixture edge")
    let idx := tags p badgeBook c
    let db ← Corpus.read p idx file
    -- The badge outgoing edge belongs to the jump index, not the ordinary one.
    unless (db.edgeHits ch.sectionId src dst).isEmpty &&
        !(db.jumps[(src,dst)]?.getD #[]).isEmpty do
      throw (IO.userError "title_badge successor was indexed as an ordinary edge")
    -- Consumer 1: the indexed proof replay used before graphFindings.
    let key := ("edge",ch.sectionId ++ "/" ++ e.id)
    let tasks := workItems p badgeBook c #[] #[] {only := some .graph}
    let some task := tasks.find? (·.key == key)
      | throw (IO.userError "workItems omitted the title_badge chapter edge")
    let proved ← replayProofs p #[task] db
    unless proved[key]?.any (fun expected => expected.trace == 0 && expected.stop == 310) do
      throw (IO.userError "replayProofs lost the title_badge chapter-edge witness")
    -- Consumer 2: an independent read through verifyBook, without either live object.
    let report ← verifyBook badgeBook pages
      {mode := .read file, sectionId := some "public/1", only := some .graph}
    let row := report.results.find? fun finding => finding.kind == "edge" && finding.id == key.2
    unless row.any (fun finding => finding.status == "PASS" && finding.traces == [0]) do
      throw (IO.userError "verifyBook .read did not pass the title_badge chapter edge")
    -- A failed outcome must still carry the witnesses the caller supplied.
    let bad := outcomeFinding p c badgeBook {} 6429 true true [7,9]
    unless bad.status == "ERROR" && bad.traces == [7,9] do
      throw (IO.userError "outcomeFinding ERROR dropped its supplied trace IDs")
    -- Consumer 3: the direct interval reader, tested last so the other two
    -- consumers cannot hide a badge-index fallback failure.
    let (cert,hit) ← IO.ofExcept (edgeFromTrace p c ch db src dst)
    unless cert.history.length + cert.actions.length == 310 && hit.trace == 0 do
      throw (IO.userError "direct edgeFromTrace lost the title_badge chapter-edge witness")

def checkSavedSuccessor (p : Program) (book : Array Guide.Section) (pages : Array Guide.Page) : IO Unit :=
  IO.FS.withTempDir fun dir => do
    let file := dir / "corpus.json"
    let oldTape : Trace := ⟨.steamDefault, #[(.enter 0,1)]⟩
    let tape : Trace := ⟨.steamDefault, #[(.enter 0,1),(.advance,308),(.choose 0,1)]⟩
    let invalid := {tape with names := .custom p.nameProfiles.size}
    if (({} : Corpus).indexTrace p {} invalid).isOk then
      throw (IO.userError "an out-of-range name profile supplied physical menu coverage")
    IO.FS.writeFile file (toJson #[oldTape]).compress
    let c ← IO.ofExcept (catalog p book pages)
    let ch := c.chapters["public/1"]!
    let src := "p1_box_7_0"
    let dst := "p1_box_8_0"
    let idx := tags p book c
    let derived := c.nodes["p13_box_12_1"]!.conditionRef.get!
    let opts := (conditionMenuRefs p c derived).flatMap fun r => (liveOptions p c r).toOption.getD #[]
    let pos : Cursor := ⟨2421,12⟩
    unless opts.any (·.1 == pos) && idx.historySites.contains pos do
      throw (IO.userError "lost the menu used by the Yoshino condition")
    let state : State := {cursor := some pos}
    let visit := idx.record p {} state (.choose 1)
    let other : State := {cursor := some ⟨0,0⟩}
    let omitted := idx.record p visit other (.choose 0)
    let save := idx.record p omitted {cursor := some (← IO.ofExcept (atLine p 6514 738))} .advance
    let enter := idx.record p save {} (.enter 1)
    let load := idx.record p enter {cursor := some (← IO.ofExcept (atLine p 6800 21))} .advance
    unless omitted.current == [(state,1)] && enter.current.isEmpty && load.loaded == some [(state,1)] do
      throw (IO.userError "irrelevant choice, title entry or school transfer changed retained menu history")
    let db ← Corpus.read p idx file
    let db ← IO.ofExcept (db.indexTrace p idx tape)
    let (cert,hit) ← IO.ofExcept (edgeFromTrace p c ch db src dst)
    unless cert.history.length + cert.actions.length == 310 && hit.trace == 1 do
      throw (IO.userError "wrong length or nonzero trace for the appended prologue choice")
    let removed := {ch with edges := ch.edges.filter fun e => !(e.fromId == src && e.to == dst)}
    let isMissing := fun (f : Finding) =>
      f.kind == "missingSuccessor" && f.id == src ++ " → " ++ dst && f.status == "ERROR" &&
        f.steps == some 310 && f.traces == [1]
    unless !(missingObserved p c #[ch] db).any isMissing && (missingObserved p c #[removed] db).any isMissing do
      throw (IO.userError "deleting the declared prologue choice did not expose the saved counterexample")
    let audit := missingObserved p c #[removed] db
    unless audit.any isMissing do
      throw (IO.userError "saved successor ERROR lost its exact appended trace")
    let kept := compactTapes db audit
    unless kept.contains tape do throw (IO.userError "compaction dropped the real missingObserved trace")
    -- Append the nonzero witness to the unrelated valid tape already on disk.
    let appended := compactTapes db audit 1
    unless appended.size == 2 && appended.contains oldTape && appended.contains tape do
      throw (IO.userError "append did not preserve the old tape and the new witness")
    writeTapes appended file
    let reread ← Corpus.read p idx file
    unless reread.traces.size == 2 && reread.traces.contains oldTape && reread.traces.contains tape do
      throw (IO.userError "written corpus lost one of the two persisted tapes")
    let replayed := missingObserved p c #[removed] reread
    unless replayed.any isMissing do
      throw (IO.userError "independent --corpus replay lost the nonzero missingSuccessor trace")
    -- Independent verification reads the file through verifyBook, not the live corpus.
    let removedBook := book.map fun chapter => if chapter.sectionId == "public/1" then removed else chapter
    let report ← verifyBook removedBook pages
      {mode := .read file, sectionId := some "public/1", only := some .graph}
    unless report.results.any isMissing do
      throw (IO.userError "verifyBook --corpus replay did not reproduce the missingSuccessor finding")
    checkTitleBadgeSuccessor p book pages

/-- Batch 3 regressions: report gates, jump ids, unique writer identity, the
simulated shared/exclusive corpus lock and restricted cold starts. -/
def checkBatchThreeCorrectness : IO Unit := do
  -- 1. A hidden strategy group with an ERROR row must not open the menu gate.
  let pass := finding "hiddenOutcome" "strategy/pass" "PASS" "" (some 1)
  let err := finding "hiddenOutcome" "strategy/error" "ERROR" "unchecked arm" none
  let (emptyRows,emptyOk) := strategyGate #[] true
  unless emptyRows.size == 2 && emptyRows.all (·.status == "EVIDENCE_GAP") && !emptyOk do
    throw (IO.userError "a missing strategy inventory did not become two explicit gaps")
  let (errorRows,errorOk) := strategyGate #[pass,err] true
  unless errorRows.size == 2 && errorRows.any (·.status == "ERROR") &&
      !errorRows.any (·.status == "EVIDENCE_GAP") && !errorOk do
    throw (IO.userError "an ERROR strategy row was replaced or still opened the hidden-menu gate")
  let (checkedRows,checkedOk) := strategyGate #[pass] true
  unless checkedRows.size == 1 && checkedOk do
    throw (IO.userError "a fully checked strategy inventory closed its gate")
  -- 2. Equal-target jumps keep separate ids; unique targets keep the old id.
  let jp := Program.mk [Scene.mk 1 #[] (.flat #[⟨1,.set ⟨.g,1⟩ (.lit 1)⟩,⟨2,.returnmenu⟩])]
    #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let dst : Guide.Node := { (default : Guide.Node) with id := "dst",kind := "option",page := 1,anchors := #["anc"],scriptPoints := some #[{scene := "seen1.ss",line := 2}]}
  let jump : Guide.Jump := {kind := "gotolink",target := ⟨"test","dst"⟩,toAnchor := some "anc",toPage := some 1}
  let src : Guide.Node := { (default : Guide.Node) with id := "src",kind := "option",page := 1,scriptPoints := some #[{scene := "seen1.ss",line := 1}],jumps := #[jump,jump]}
  let ch : Guide.Section := { (default : Guide.Section) with sectionId := "test",route := "test",nodes := #[src,dst]}
  let c ← IO.ofExcept (catalog jp #[ch] #[])
  let tasks := workItems jp #[ch] c #[] #[] {only := some .jumps}
  let produced := (tasks.filter (·.key.1 == "jump")).map (·.key.2)
  unless produced.size == 2 && produced.toList.eraseDups.length == 2 &&
      produced == #[jumpKey src 0,jumpKey src 1] do
    throw (IO.userError "equal-target jumps shared a production id")
  let consumed := (jumpFindings jp c #[ch] ch ({} : Corpus)
    ({ (("jump",jumpKey src 0), ({ start := 0, stop := 1, trace := 0 } : Hit)) } : Proved)).filter (·.kind == "jump")
  unless consumed.map (·.id) == produced do
    throw (IO.userError "jump production and report consumption disagree")
  let first := consumed.find? (·.id == jumpKey src 0)
  let second := consumed.find? (·.id == jumpKey src 1)
  unless first.any (·.status == "PASS") && !second.any (·.status == "PASS") do
    throw (IO.userError "a proof for one equal-target jump qualified the other")
  let unique := {src with jumps := #[jump]}
  unless jumpKey src 0 != jumpKey src 1 && jumpKey unique 0 == "src → dst" do
    throw (IO.userError "a unique jump lost its historical id")
  -- 3. A slot with no indexed writer is not uniquely written.
  let writer := Scene.mk 1 #[] (.flat #[⟨1,.set ⟨.f,3⟩ (.lit 1)⟩,⟨2,.set ⟨.g,0⟩ (.lit 1)⟩,
    ⟨3,.returnmenu⟩])
  let wp := Program.mk [writer] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  unless uniqueWrite wp ⟨.f,3⟩ ⟨1,0⟩ && !uniqueWrite wp ⟨.f,4⟩ ⟨1,0⟩ &&
      !uniqueWrite wp ⟨.g,0⟩ ⟨1,1⟩ do
    throw (IO.userError "uniqueWrite accepted a missing writer or the title mode")
  let twice := Scene.mk 1 #[] (.flat #[⟨1,.set ⟨.f,5⟩ (.lit 1)⟩,⟨2,.set ⟨.f,5⟩ (.lit 1)⟩])
  let wp2 := Program.mk [twice] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  unless !uniqueWrite wp2 ⟨.f,5⟩ ⟨1,0⟩ && !uniqueWrite wp2 ⟨.f,5⟩ ⟨1,1⟩ do
    throw (IO.userError "uniqueWrite accepted a second writer")
  -- 4. Cross-process probing observes the real Windows lock: a reader excludes
  -- a writer while admitting another reader, and an update excludes both.
  IO.FS.withTempDir fun dir => do
    let file := dir / "corpus.json"
    let exe ← IO.appPath
    let probe := fun () => do
      let out ← IO.Process.output { cmd := exe.toString, args := #["--lock-probe",file.toString] }
      unless out.exitCode == 0 do
        throw (IO.userError s!"lock probe failed: {out.stderr}")
      return out.stdout.trim.splitOn " "
    let free ← probe ()
    unless free == ["true","true"] do
      throw (IO.userError "an uncontended lock probe was refused")
    withCorpusLock file false do
      let held ← probe ()
      unless held == ["true","false"] do
        throw (IO.userError "reader lock did not exclude a writer or admit another reader")
    withCorpusLock file true do
      let held ← probe ()
      unless held == ["false","false"] do
        throw (IO.userError "update lock did not exclude readers")
  -- 5. A restricted update with an empty corpus seeds without whole-book input.
  let sc := Scene.mk 1 #[] (.flat #[⟨1,.set ⟨.g,1⟩ (.lit 1)⟩,⟨2,.returnmenu⟩])
  let cp := Program.mk [sc] #[⟨0,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let graph := Solver.buildGraph cp #[]
  let idx : Tags := {}
  let seedTape : Trace := ⟨.steamDefault,#[(.enter 0,1),(.advance,1)]⟩
  let savedTape : Trace := ⟨.steamDefault,#[(.enter 0,1)]⟩
  let seedValue : Corpus := {traces := #[seedTape]}
  let saved : Corpus := {traces := #[savedTape]}
  let seedCalls ← IO.mkRef 0
  let expandCalls ← IO.mkRef 0
  let seed := do seedCalls.modify (·+1); pure seedValue
  let expand := fun (c : Corpus) => do expandCalls.modify (·+1); pure c
  let reset := do seedCalls.set 0; expandCalls.set 0
  let run := fun (opts : VerifyOptions) (start : Corpus) =>
    primeCorpus cp graph idx opts start (seed := seed) (expand := expand)
  let restricted : VerifyOptions := {sectionId := some "test",only := some .graph}
  let restrictedEmpty ← run restricted {}
  unless (← seedCalls.get) == 1 && (← expandCalls.get) == 0 && restrictedEmpty.traces == #[seedTape] do
    throw (IO.userError "a restricted empty corpus skipped its seeds or ran whole-book input")
  reset
  let restrictedSaved ← run restricted saved
  unless (← seedCalls.get) == 0 && (← expandCalls.get) == 0 && restrictedSaved.traces == saved.traces do
    throw (IO.userError "a restricted update re-seeded or re-explored a saved corpus")
  reset
  let globalEmpty ← run ({} : VerifyOptions) {}
  unless (← seedCalls.get) == 1 && (← expandCalls.get) == 1 && globalEmpty.traces == #[seedTape] do
    throw (IO.userError "a global empty corpus did not seed and explore once")
  reset
  let rescan : VerifyOptions := {rescan := true}
  let globalRescan ← run rescan saved
  unless (← seedCalls.get) == 0 && (← expandCalls.get) == 1 && globalRescan.traces == saved.traces do
    throw (IO.userError "a global rescan did not explore the saved corpus once")
  reset
  let globalReuse ← run ({} : VerifyOptions) saved
  unless (← seedCalls.get) == 0 && (← expandCalls.get) == 0 && globalReuse.traces == saved.traces do
    throw (IO.userError "an existing global corpus was re-explored without --rescan")
  IO.println "Checked Batch 3 gates, jump ids, writer identity, corpus locks and restricted cold starts."

end Clannad.Checks
