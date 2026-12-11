import Clannad.Verify.Diagnose

namespace Clannad.Verify
open Generated Solver Lean

private def exampleJoin : HiddenJoin :=
  ⟨(424,249),(424,989)⟩

/-- A local comparison with only one arm compares that arm with itself. -/
private def localAgreementTest : IO Unit := do
  let arm : Arm := default
  match localAgreement program (default : Graph) {} exampleJoin #[arm] with
  | .error _ => pure ()
  | .ok _ => throw (IO.userError "single-arm localAgreement was accepted")
  match localAgreement program (default : Graph) {} exampleJoin #[arm,arm] with
  | .ok _ => pure ()
  | .error why => throw (IO.userError s!"equal two-arm localAgreement failed: {why}")

/-- A zero-option menu is an error, not a branch that silently disappears. -/
private def hiddenArmsTest : IO Unit := do
  let scene := Scene.mk 1 #[] (.flat #[
    ⟨1,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.test (.bin .eq (.read ⟨.f,0⟩) (.lit 0)) 3⟩,
    ⟨3,.returnmenu⟩,
    ⟨4,.menu ⟨.f,1⟩ #[]⟩])
  let p := Program.mk [scene] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let some root := ({state := {}} : Path).step p (.enter 0)
    | throw (IO.userError "hidden arm fixture lost its title entry")
  match walkArms p root .title with
  | .error _ => pure ()
  | .ok arms => throw (IO.userError s!"zero-option menu dropped into {arms.size} arm(s)")
  -- Gamebook and partner arm groups must contain exactly the pair {0,1}.
  let retry ← IO.ofExcept (atLine program 555 20)
  let caller : Cursor := ⟨1,0⟩
  let bookRoot : Path := {state := {stack := [caller]}}
  let bookArm (stack : List Cursor) (option : Nat) : Arm :=
    ⟨{state := {cursor := some (if option == 0 then retry else caller),stack}},
      [(if option == 0 then retry else caller,option)],none⟩
  let bookPair : ArmReplay := fun _ _ _ => .ok #[bookArm [caller] 0,bookArm [] 1]
  discard <| IO.ofExcept (bookArmsAt program bookRoot bookPair)
  let bookDuplicate : ArmReplay := fun _ _ _ => .ok #[bookArm [caller] 0,bookArm [caller] 0]
  match bookArmsAt program bookRoot bookDuplicate with
  | .error _ => pure ()
  | .ok _ => throw (IO.userError "duplicate gamebook arms were accepted")
  let menu : GameMenu := ⟨⟨0,0⟩,0,#[]⟩
  let variant : Guide.Variant := {id := "audit",active := true,choices := #[]}
  let partnerArm (option : Nat) (route : Cursor) : Arm :=
    ⟨{state := {cursor := some route}},[(menu.cursor,option)],none⟩
  let partnerPair : ArmReplay := fun _ _ _ =>
    .ok #[partnerArm 0 ⟨6445,0⟩,partnerArm 1 ⟨6501,0⟩]
  discard <| IO.ofExcept (partnerArmsAt program menu variant {} partnerPair)
  let partnerDuplicate : ArmReplay := fun _ _ _ =>
    .ok #[partnerArm 1 ⟨6501,0⟩,partnerArm 1 ⟨6501,0⟩]
  match partnerArmsAt program menu variant {} partnerDuplicate with
  | .error _ => pure ()
  | .ok _ => throw (IO.userError "duplicate partner arms were accepted")
  let partnerOutOfRange : ArmReplay := fun _ _ _ =>
    .ok #[partnerArm 0 ⟨6445,0⟩,partnerArm 2 ⟨6501,0⟩]
  match partnerArmsAt program menu variant {} partnerOutOfRange with
  | .error _ => pure ()
  | .ok _ => throw (IO.userError "an out-of-range partner arm was accepted")

private def indexOne (p : Program) (trace : Trace) : IO Corpus :=
  IO.ofExcept (({} : Corpus).indexTrace p {} trace)

/-- The menu row must replay the recorded execution. A forged index or a
checkpoint at the menu without that option is not evidence, and read mode has
the same coverage as the live corpus. -/
private def menuEvidenceTest : IO Unit := do
  let scene := Scene.mk 1 #[] (.flat #[
    ⟨1,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.returnmenu⟩])
  let p := Program.mk [scene] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let menu : GameMenu := ⟨⟨1,0⟩,1,#[⟨1,some 1⟩,⟨2,some 2⟩]⟩
  let trace : Trace := ⟨.steamDefault,#[(.enter 0,1),(.choose 0,1),(.advance,1)]⟩
  let db ← indexOne p trace
  let live := menuFindings p #[menu] db
  let liveOne := live.find? (·.id == "0001:1/1")
  let liveZero := live.find? (·.id == "0001:1/0")
  unless liveZero.any (·.status == "PASS") && liveOne.any (·.status == "EVIDENCE_GAP") do
    throw (IO.userError "read-mode menu coverage changed an unexecuted option")
  -- A stored occurrence whose recorded action is a different option is forged.
  let chooseZero := db.choiceHits[(menu.cursor,0)]!
  let forged := {db with choiceHits := db.choiceHits.insert (menu.cursor,1) chooseZero}
  let forgedRows := menuFindings p #[menu] forged
  unless forgedRows.find? (·.id == "0001:1/1") |>.any (·.status == "EVIDENCE_GAP") do
    throw (IO.userError "a forged menu hit was accepted")
  -- A hit that points at a nonexistent trace cannot become PASS.
  let dangling : Hit := ⟨0,1,99⟩
  let danglingDb := {db with choiceHits := ({} : Std.HashMap (Cursor × Nat) Hit).insert (menu.cursor,1) dangling}
  unless (menuFindings p #[menu] danglingDb).find? (·.id == "0001:1/1")
      |>.any (·.status == "EVIDENCE_GAP") do
    throw (IO.userError "a dangling menu trace was accepted")
  -- Live corpus and the raw-cache round trip must agree.
  IO.FS.withTempDir fun dir => do
    let file := dir / "menu.json"
    writeTapes db.traces file
    let read ← Corpus.read p {} file
    let readRows := menuFindings p #[menu] read
    let key := fun (f : Finding) => (f.kind,f.id,f.status)
    unless live.toList.map key == readRows.toList.map key do
      throw (IO.userError "live and raw-cache menu rows disagree")

/-- A retry that later chooses the exit is not the original option's exit. -/
private def menuRetryThenExitTest : IO Unit := do
  let caller := Scene.mk 1 #[] (.flat #[⟨1,.call 2 0⟩,⟨2,.returnmenu⟩])
  let menu := Scene.mk 2 #[] (.flat #[
    ⟨1,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.test (.bin .eq (.read ⟨.f,0⟩) (.lit 0)) 3⟩,
    ⟨3,.ret⟩,
    ⟨4,.go 0⟩])
  let p := Program.mk [caller,menu] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let trace : Trace := ⟨.steamDefault,#[
    (.enter 0,1),(.advance,1),(.choose 1,1),(.advance,1),(.advance,1),
    (.choose 0,1),(.advance,1),(.advance,1)]⟩
  let db ← indexOne p trace
  let menuCursor : Cursor := ⟨2,0⟩
  unless (menuExitWitness? p db menuCursor 0).isSome do
    throw (IO.userError "the direct menu exit was rejected")
  if (menuExitWitness? p db menuCursor 1).isSome then
    throw (IO.userError "a retry followed by a later exit was accepted")

private def updateMenu (table : Guide.Menus) (scriptMenuId : String)
    (f : Guide.Menu → Array Guide.Menu) : Guide.Menus :=
  {table with bindings := table.bindings.flatMap fun m =>
    if m.scriptMenuId == scriptMenuId then f m else #[m]}

private def mutateOutcome (table : Guide.Menus)
    (scriptMenuId : String) (change : Guide.Outcome → Option Guide.Outcome) : Guide.Menus :=
  updateMenu table scriptMenuId fun m =>
    #[{m with choices := m.choices.map fun c =>
        if c.index != 4 then c else {c with outcome := c.outcome.bind change}}]

private def renameMenu (table : Guide.Menus) (scriptMenuId : String) :
    Guide.Menus :=
  updateMenu table scriptMenuId fun m =>
    #[{m with scriptMenuId := scriptMenuId ++ "-renamed"}]

private def removeMenu (table : Guide.Menus) (scriptMenuId : String) :
    Guide.Menus :=
  updateMenu table scriptMenuId fun _ => #[]

/-- Locale evidence survives deletion or renaming of its physical declaration. -/
private def menuOutcomeTest (sections : Array Guide.Section) (table : Guide.Menus) :
    IO Unit := do
  let locale ← loadLocaleOutcomes "../data/locales"
  let languages ← loadLocaleLanguages "../data/locales"
  let opts : VerifyOptions := {only := some .menus}
  let keyOf := fun (f : Finding) =>
    f.kind == "menuOutcome" && f.id == "1006:52/04013310"
  let has := fun (text part : String) => (text.splitOn part).length > 1
  let rows := menuOutcomeFindings program table {} locale languages
  unless rows.size == 15 do
    throw (IO.userError s!"expected 15 physical menu outcomes, got {rows.size}")
  let distinct := (rows.map (fun r => (r.id,()))).foldl (fun s (k,_) => s.insert k) ({} : Std.HashSet String)
  unless distinct.size == 15 do
    throw (IO.userError "menu outcome occurrence ids are not distinct")
  unless rows.all (fun r => r.status != "ERROR") do
    throw (IO.userError "the current reviewed locale vocabulary produced a menu outcome error")
  let expectDirect (name expected : String) (changed : Guide.Menus) :
      IO Unit := do
    match (menuOutcomeFindings program changed {} locale languages).find? keyOf with
    | some row => unless row.status == expected do
        throw (IO.userError s!"{name}: expected {expected}, got {row.status}")
    | none => throw (IO.userError s!"{name} erased the finding")
  let retryOutcome := mutateOutcome table "1006:52" fun o => some {o with kind := "retry"}
  let deletedOutcome := mutateOutcome table "1006:52" fun _ => none
  let noText := mutateOutcome table "1006:52" fun o => some {o with textId := none}
  expectDirect "valid declaration without a corpus" "EVIDENCE_GAP" table
  expectDirect "changing the continue outcome to retry" "ERROR" retryOutcome
  expectDirect "deleting the continue outcome" "ERROR" deletedOutcome
  expectDirect "deleting the textId binding" "ERROR" noText
  expectDirect "renaming the continue menu" "ERROR" (renameMenu table "1006:52")
  expectDirect "removing the continue menu" "ERROR" (removeMenu table "1006:52")
  let blankEn := locale.map fun row =>
    if row.scriptMenuId == "1006:52" && row.lang == "en" && row.serial == "04013310" then
      {row with rendered := "   "} else row
  match (menuOutcomeFindings program table {} blankEn languages).find? keyOf with
  | some row => unless row.status == "ERROR" do
      throw (IO.userError "a blank English outcome text was accepted")
  | none => throw (IO.userError "a blank locale text erased the finding")
  let removeEn := locale.filter fun row =>
    !(row.scriptMenuId == "1006:52" && row.lang == "en" && row.serial == "04013310")
  match (menuOutcomeFindings program table {} removeEn languages).find? keyOf with
  | some row => unless row.status == "ERROR" do
      throw (IO.userError "a deleted English locale key was accepted")
  | none => throw (IO.userError "a deleted locale key erased the finding")
  let noEnglishOutcomeKeys := locale.filter (·.lang != "en")
  match (menuOutcomeFindings program table {} noEnglishOutcomeKeys languages).find? keyOf with
  | some row => unless row.status == "ERROR" do
      throw (IO.userError "removing the whole English outcome inventory was accepted")
  | none => throw (IO.userError "removing the whole English outcome inventory erased the finding")
  let withRendered := fun (lang text : String) =>
    locale.map fun row =>
      if row.scriptMenuId == "1006:52" && row.lang == lang && row.serial == "04013310" then
        {row with rendered := text} else row
  let expectLocaleError := fun (name lang text : String) => do
    match (menuOutcomeFindings program table {} (withRendered lang text) languages).find? keyOf with
    | some row => unless row.status == "ERROR" do
        throw (IO.userError s!"{name}: expected ERROR, got {row.status}")
    | none => throw (IO.userError s!"{name} erased the finding")
  expectLocaleError "English exit text replaced by legitimate retry text"
    "en" "Fails; returns to this menu"
  expectLocaleError "Japanese exit text replaced by legitimate retry text"
    "ja" "失敗。このメニューに戻る"
  expectLocaleError "Chinese exit text replaced by legitimate retry text"
    "zh" "失败，返回本菜单"
  expectLocaleError "English exit text replaced by unrecognized prose"
    "en" "Leaves the menu sometimes"
  let diagnostic := fun dir =>
    (·.bind (·.find? keyOf)) <$> diagnoseMenuRows program sections table #[] {} "menuOutcome" dir
  unless (← diagnostic "../data/locales").any (·.status == "EVIDENCE_GAP") do
    throw (IO.userError "diagnose lost the localized outcome without a witness")
  IO.FS.withTempDir fun dir => do
    for lang in languages do
      IO.FS.createDirAll (dir / lang)
      let source ← IO.FS.readFile ("../data/locales" / lang / "menus.json")
      let changed ← if lang != "en" then pure source else do
        let doc ← IO.ofExcept (Json.parse source)
        let values ← IO.ofExcept (doc.getObjVal? "values")
        let key := "menu.1006:52.choice.04013310.outcome"
        let before ← IO.ofExcept (values.getObjValAs? String key)
        unless before == "Leaves the menu (quit)" do
          throw (IO.userError "diagnose mutation requires the reviewed exit phrase")
        let changed := values.setObjVal! key (.str "Fails; returns to this menu")
        pure ((doc.setObjVal! "values" changed).compress)
      IO.FS.writeFile (dir / lang / "menus.json") changed
    unless (← diagnostic dir).any (fun row =>
        row.status == "ERROR" && has row.message "rendered outcome text in en") do
      throw (IO.userError "diagnose accepted the locale-only exit-to-retry mutation")
  let condA := fun lang => match lang with
    | "en" => "Advances / levels up unless already MAX; returns to this menu at MAX"
    | "ja" => "MAXでなければ進行／達成。MAXならこのメニューに戻る"
    | "zh" => "未达MAX则升级/达成；已达MAX则返回本菜单"
    | _ => ""
  let condB := fun lang => match lang with
    | "en" => "Returns to this menu if “take her elsewhere” has already been done twice; otherwise advances / completes"
    | "ja" => "「風子をどこかへ連れて行く」が二回済みならこのメニューに戻る。それ以外は進行／達成"
    | "zh" => "“把风子带走”已执行两次则返回本菜单；否则前进/完成"
    | _ => ""
  let swapConditional := fun (langs : Array String) =>
    locale.map fun row =>
      if row.scriptMenuId == "1006:52" && langs.any (· == row.lang) && has row.textId "1006:52" then
        if row.serial == "17001020" then {row with rendered := condB row.lang}
        else if row.serial == "17001030" then {row with rendered := condA row.lang}
        else row
      else row
  let expectConditionalSwap := fun (name : String) (langs : Array String) => do
    let swapped := menuOutcomeFindings program table {} (swapConditional langs) languages
    for id in ["1006:52/17001020","1006:52/17001030"] do
      match swapped.find? (fun f => f.id == id) with
      | some row => unless row.status == "ERROR" do
          throw (IO.userError s!"{name}: {id} expected ERROR, got {row.status}")
      | none => throw (IO.userError s!"{name}: {id} disappeared")
  expectConditionalSwap "English conditional phrases swapped" #["en"]
  expectConditionalSwap "all three conditional phrases swapped" #["en","ja","zh"]
  let swapAfterSceneFailure := locale.map fun row =>
    if row.lang == "en" && has row.textId "1008:21" then
      if row.serial == "17001030" then {row with rendered := "Fails; returns to this menu"}
      else if row.serial == "17001040" then
        {row with rendered := "Returns to this menu after the scene (does not complete)"}
      else row
    else row
  let afterSceneRows := menuOutcomeFindings program table {} swapAfterSceneFailure languages
  for id in ["1008:21/17001030","1008:21/17001040"] do
    match afterSceneRows.find? (fun f => f.id == id) with
    | some row => unless row.status == "ERROR" do
        throw (IO.userError s!"after-scene/failure swap: {id} expected ERROR, got {row.status}")
    | none => throw (IO.userError s!"after-scene/failure swap: {id} disappeared")
  let swapBreadAdvance := locale.map fun row =>
    if row.lang == "en" && has row.textId "1009:54" then
      if row.serial == "04016300" then {row with rendered := "Advance / level up"}
      else if row.serial == "17001030" then {row with rendered := "Special prank (bread)"}
      else row
    else row
  let breadRows := menuOutcomeFindings program table {} swapBreadAdvance languages
  for id in ["1009:54/17001030","1009:54/04016300"] do
    match breadRows.find? (fun f => f.id == id) with
    | some row => unless row.status == "ERROR" do
        throw (IO.userError s!"bread/advance swap: {id} expected ERROR, got {row.status}")
    | none => throw (IO.userError s!"bread/advance swap: {id} disappeared")
  let status := fun (r : Report) => (r.results.find? keyOf).map (·.status)
  IO.FS.withTempDir fun dir => do
    let file := dir / "corpus.json"
    let expectReportError (name : String) (changed : Guide.Menus) : IO Unit := do
      let report ← verifyBook sections changed {opts with corpus := some file}
      unless report.results.any (fun f => f.status == "ERROR" &&
          (keyOf f || (f.id == "source-inventory" && has f.message "1006:52"))) do
        throw (IO.userError s!"{name} was accepted")
    let live ← verifyBook sections table {opts with saveCorpus := some file}
    unless status live == some "PASS" do
      throw (IO.userError "the continue option has no recorded exit witness")
    let saved ← verifyBook sections table {opts with corpus := some file}
    unless status saved == some "PASS" do
      throw (IO.userError "the saved-corpus replay lost the continue exit")
    let retry ← verifyBook sections retryOutcome {opts with corpus := some file}
    match retry.results.find? keyOf with
    | some row => unless row.status == "ERROR" do
        throw (IO.userError "changing the continue outcome to retry was accepted")
    | none => throw (IO.userError "changing the continue outcome erased the finding")
    expectReportError "deleting the continue outcome" deletedOutcome
    expectReportError "renaming the continue menu" (renameMenu table "1006:52")
    expectReportError "removing the continue menu" (removeMenu table "1006:52")

private def auditMenus : Guide.Menus :=
  let out := fun kind => some ⟨kind,some "audit.outcome"⟩
  let menu : Guide.Menu :=
    { scriptMenuId := "0002:1", parentId := "pmenu",
      scene := "seen0002.ss", menuLine := 1, role := "live-choice",
      choices := #[
        ⟨some "opt0",some "1",0,none,false,out "retry"⟩,
        ⟨some "opt1",some "2",1,none,false,out "exit"⟩] }
  {bindings := #[menu]}

private def auditMenuProgram : Program :=
  let caller := Scene.mk 1 #[] (.flat #[⟨1,.call 2 0⟩,⟨2,.returnmenu⟩])
  let menu := Scene.mk 2 #[] (.flat #[
    ⟨1,.menu ⟨.f,0⟩ #[⟨2,some 1⟩,⟨3,some 2⟩]⟩,
    ⟨4,.test (.bin .eq (.read ⟨.f,0⟩) (.lit 0)) 4⟩,
    ⟨5,.go 0⟩,
    ⟨6,.ret⟩,
    ⟨7,.test (.bin .eq (.read ⟨.f,0⟩) (.lit 1)) 6⟩,
    ⟨8,.ret⟩,
    ⟨9,.ret⟩])
  Program.mk [caller,menu] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]

private def auditMenuSection (retry : Bool) : Array Guide.Section :=
  let target := if retry then [⟨.retry,{sectionId := "audit",nodeId := "pmenu"},some true⟩] else []
  let node0 : Guide.Node := {(default : Guide.Node) with
    id := "opt0", kind := "option", jumps := target.toArray}
  let node1 : Guide.Node := {(default : Guide.Node) with
    id := "opt1", kind := "option"}
  let parent : Guide.Node := {(default : Guide.Node) with
    id := "pmenu", kind := "selection"}
  #[{(default : Guide.Section) with sectionId := "audit", nodes := #[parent,node0,node1]}]

private def menuLoopTest : IO Unit := do
  let p := auditMenuProgram
  let table := {auditMenus with bindings := auditMenus.bindings.map fun m =>
      {m with choices := m.choices.map fun c => {c with outcome := none}}}
  let trace : Trace := ⟨.steamDefault,#[(.enter 0,1),(.advance,1),(.choose 0,1),
    (.advance,1),(.advance,1)]⟩
  let db ← indexOne p trace
  let some good ← diagnoseMenuRows p (auditMenuSection true) table #[] db "menuLoop"
    | throw (IO.userError "diagnose lost the menu-loop report kind")
  unless good.any (fun f => f.id == "0002:1" && f.status == "PASS") do
    throw (IO.userError "a recorded first-decision retry with a chapter retry edge was rejected")
  let noEdge := menuLoopFindings p (auditMenuSection false) table db
  unless noEdge.any (fun f => f.id == "0002:1" && f.status == "ERROR") do
    throw (IO.userError "a recorded retry without a chapter retry edge was accepted")
  let mistarget : Array Guide.Section :=
    let bad := auditMenuSection true
    bad.map fun ch => {ch with nodes := ch.nodes.map fun n =>
      if n.id != "opt0" then n else
        {n with jumps := #[⟨.retry,{sectionId := "audit",nodeId := "opt1"},some true⟩]}}
  unless (menuLoopFindings p mistarget table db).any
      (fun f => f.id == "0002:1" && f.status == "ERROR") do
    throw (IO.userError "a retry edge pointing at another option covered the loop")

/-- #141: a truncated first occurrence must not hide a complete later trace,
in either corpus order; a later choice after a retry is not that retry's outcome. -/
private def auditCrossCallProgram : Program :=
  let caller := Scene.mk 1 #[] (.flat #[⟨1,.call 2 0⟩,⟨2,.returnmenu⟩])
  let menu := Scene.mk 2 #[] (.flat #[
    ⟨1,.menu ⟨.f,0⟩ #[⟨2,some 1⟩,⟨3,some 2⟩]⟩,
    ⟨4,.test (.bin .eq (.read ⟨.f,0⟩) (.lit 0)) 4⟩,
    ⟨5,.call 3 0⟩,
    ⟨6,.go 0⟩,
    ⟨7,.test (.bin .eq (.read ⟨.f,0⟩) (.lit 1)) 8⟩,
    ⟨8,.call 4 0⟩,
    ⟨9,.go 0⟩,
    ⟨10,.ret⟩,
    ⟨11,.ret⟩])
  let retHelper := Scene.mk 3 #[] (.flat #[⟨1,.ret⟩])
  let dialogHelper := Scene.mk 4 #[] (.flat #[⟨1,.dialog ⟨.f,1⟩⟩,⟨2,.ret⟩])
  Program.mk [caller,menu,retHelper,dialogHelper] #[⟨1,1,.lit 1⟩] ⟨.g,0⟩ #[] #[]

/-- A retry through a real call/return stack is found; a call that reaches a
dialog (another player input) before returning is not treated as an automatic
loop. -/
private def menuCrossCallScanTest : IO Unit := do
  let menu : Cursor := ⟨2,0⟩
  let sites := directLoopSites auditCrossCallProgram
  unless sites.any (fun s => s.menu == menu && s.index == 0) do
    throw (IO.userError "the cross-call retry was not found with a real return stack")
  if sites.any (fun s => s.menu == menu && s.index == 1) then
    throw (IO.userError "a dialog-gated path was accepted as an automatic retry")
  unless sites.all (fun s => s.menu == menu) do
    throw (IO.userError "the cross-call fixture produced an unrelated loop site")

/-- Inexpensive inventory guard: the actual program must retain exactly the ten
independently located physical loop cursors. -/
private def menuActualScanTest : IO Unit := do
  let sites := directLoopSites program
  let cursors := sites.foldl (fun found site => found.insert site.menu)
    ({} : Std.HashSet Cursor)
  unless cursors.size == 10 do
    throw (IO.userError s!"expected 10 distinct structural loop cursors, found {cursors.size}")

/-- With a reviewed wording match already established, the VM witness still has
to agree: a declared retry against an exit realization is a contradiction. -/
private def menuVMContradictionTest : IO Unit := do
  let hit : Hit := ⟨0,1,0⟩
  let exitRow : MenuOutcome := ⟨.exit,1,0,hit,⟨2,0⟩,#[]⟩
  let (status,message,_) := judgeOutcome "retry" #[exitRow]
  unless status == "ERROR" && (message.splitOn "declared retry").length > 1 do
    throw (IO.userError "the VM exit contradiction was not reported")

private def menuTraceOrderTest : IO Unit := do
  let p := auditMenuProgram
  let table := auditMenus
  let enter : (Action × Nat) := (.enter 0,1)
  let callerAdvance : (Action × Nat) := (.advance,1)
  let truncated : Trace := ⟨.steamDefault,#[enter,callerAdvance,(.choose 1,1)]⟩
  let complete : Trace := ⟨.steamDefault,#[enter,callerAdvance,(.choose 1,1),
    (.advance,1),(.advance,1),(.advance,1)]⟩
  let retryThenExit : Trace := ⟨.steamDefault,#[enter,callerAdvance,(.choose 0,1),
    (.advance,1),(.advance,1),(.choose 1,1),(.advance,1),(.advance,1),(.advance,1)]⟩
  let statusOf := fun (db : Corpus) id =>
    (menuOutcomeFindings p table db #[]).find? (fun f => f.id == id) |>.map (·.status)
  let shortFirst ← Corpus.indexTapes p {} #[truncated,complete,retryThenExit]
  let fullFirst ← Corpus.indexTapes p {} #[complete,truncated,retryThenExit]
  let truncatedOnly ← Corpus.indexTapes p {} #[truncated]
  for (name,db) in [("short-first",shortFirst),("full-first",fullFirst)] do
    unless statusOf db "0002:1/2" == some "PASS" do
      throw (IO.userError s!"{name}: a complete trace after a truncated first choice was not used")
    unless statusOf db "0002:1/1" == some "PASS" do
      throw (IO.userError s!"{name}: a later exit was accepted as the retry outcome")
  unless statusOf truncatedOnly "0002:1/2" == some "EVIDENCE_GAP" do
    throw (IO.userError "a truncated continuation was accepted as a complete outcome")

/-- A persistent write and the mapped card can share one cursor. The write must
still prove the register change there; two unchanged visits must not pass, while
one genuine change proves both facts in a single execution. -/
private def persistentOrderTest : IO Unit := do
  let slot := Slot.mk .g 43
  let build (unchanged : Bool) : Program :=
    let initial := if unchanged then Op.set slot (.lit 1) else Op.set ⟨.f,1⟩ (.lit 1)
    let caller := Scene.mk 1 #[] (.flat #[
      ⟨1,initial⟩, ⟨2,.call 2 0⟩, ⟨3,.call 2 0⟩, ⟨4,.returnmenu⟩])
    let writer := Scene.mk 2 #[] (.flat #[⟨1,.set slot (.lit 1)⟩, ⟨2,.ret⟩])
    Program.mk [caller,writer] #[⟨1,1,.lit 1⟩] ⟨.g,1007⟩ #[] #[]
  let point : Guide.ScriptPoint := {(default : Guide.ScriptPoint) with scene := "seen0002.ss", line := 1}
  let node : Guide.Node := {(default : Guide.Node) with id := "card", kind := "option", scriptPoints := some #[point], persistentPoints := some #[point]}
  let ch : Guide.Section := {(default : Guide.Section) with sectionId := "audit", nodes := #[node]}
  let setup := fun (p : Program) => do
    let c ← IO.ofExcept (catalog p #[ch] {})
    let claims ← IO.ofExcept (persistentClaims p #[ch] c)
    let some claim := claims.find? (·.key == "0002:1/G43")
      | throw (IO.userError "same-cursor fixture has no persistent claim")
    return (c,claim.bindings.filter (·.write.isSome))
  -- Two calls of the writer in one uninterrupted run, with the value preset.
  let p := build true
  let (c,bindings) ← setup p
  unless !bindings.isEmpty do throw (IO.userError "same-cursor fixture lost its write bindings")
  let moves := .enter 0 :: List.replicate 6 .advance
  let some target := replay p {} moves | throw (IO.userError "same-cursor fixture replay failed")
  let cert : Certificate := ⟨.steamDefault,[],moves,target⟩
  for b in bindings do
    if checkPersistent p c b cert then
      throw (IO.userError "an unchanged same-cursor write was accepted")
    if (completionCut p c b b.goals .steamDefault moves).isSome then
      throw (IO.userError "completionCut accepted an unchanged same-cursor write")
  -- One real change proves the write and the card in the same execution.
  let q := build false
  let (cq,goodBindings) ← setup q
  let good := .enter 0 :: List.replicate 3 .advance
  let some goodTarget := replay q {} good | throw (IO.userError "changing same-cursor replay failed")
  let goodCert : Certificate := ⟨.steamDefault,[],good,goodTarget⟩
  unless goodBindings.any (fun b => checkPersistent q cq b goodCert) do
    throw (IO.userError "a changing same-cursor write was rejected")
  unless goodBindings.any (fun b => (completionCut q cq b b.goals .steamDefault good).isSome) do
    throw (IO.userError "completionCut missed a changing same-cursor write")

/-- The school save supplies the referenced choice, but an excluded option in the
current run still disqualifies the claim. -/
private def savedExclusionTest : IO Unit := do
  let f833 := Slot.mk .f 833
  let g63 := Slot.mk .g 63
  let startScene := Scene.mk 1 #[] (.flat #[
    ⟨1,.set f833 (.lit 1)⟩, ⟨2,.jump 6514 0⟩])
  let saveScene := Scene.mk 6514 #[] (.flat #[
    ⟨738,.set g63 (.read f833)⟩,
    ⟨739,.returnmenu⟩])
  let choiceScene := Scene.mk 7000 #[] (.flat #[
    ⟨1,.menu ⟨.f,0⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.returnmenu⟩])
  let storyScene := Scene.mk 6800 #[] (.flat #[
    ⟨5,.menu ⟨.f,1⟩ #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨6,.event (.background 0)⟩,
    ⟨21,.set f833 (.read g63)⟩,
    ⟨22,.test (.bin .eq (.read f833) (.lit 1)) 4⟩,
    ⟨23,.returnmenu⟩,
    ⟨24,.returnmenu⟩])
  let p := Program.mk [startScene,saveScene,storyScene,choiceScene]
    #[⟨1,1,.lit 1⟩,⟨2,6800,.lit 1⟩] ⟨.g,1007⟩ #[] #[]
  let opt0 : Observation := ⟨⟨7000,0⟩,some (.choose 0),none,none,0⟩
  let excl : Observation := ⟨⟨6800,0⟩,some (.choose 1),none,none,0⟩
  let guard : Observation := ⟨⟨6800,3⟩,none,
    some (.bin .eq (.read f833) (.lit 1),true),none,0⟩
  let n : Guide.Node := {(default : Guide.Node) with id := "after", kind := "selection", choiceRef := some ⟨"school","opt0"⟩, unlessChoice := some ⟨#[⟨"school","excl"⟩]⟩, scriptPoints := some #[{scene := "seen6800.ss", line := 22, branch := true}]}
  let ch : Guide.Section := {(default : Guide.Section) with sectionId := "after-story", nodes := #[n]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "after-story" ch
    nodes := ({} : Std.HashMap String Guide.Node).insert "after" n
    sectionsByNode := ({} : Std.HashMap String String)
      |>.insert "opt0" "school" |>.insert "excl" "school" |>.insert "after" "after-story"
    goals := ({} : Std.HashMap String (Array Observation))
      |>.insert "opt0" #[opt0] |>.insert "excl" #[excl] |>.insert "after" #[guard] }
  let run := fun (storyChoice : Nat) => do
    let steps := [.enter 0,.advance,.advance,.advance,.advance,
      .enter 1,.choose storyChoice,.advance,.advance]
    let some state := replay p {} steps | throw (IO.userError "saved-school fixture replay failed")
    let moves := steps.foldl (fun ms a => push ms a) []
    let path : Path := ⟨state,moves⟩
    let atGuard := fun (pos : Cursor) => if pos == guard.cursor then #[path] else #[]
    let cert : Certificate := ⟨.steamDefault,steps,[.advance],(replay p {} (steps ++ [.advance])).get!⟩
    return (precedingChoice p c n true atGuard,cert)
  let (excluded,cert) ← run 1
  match excluded with
  | .error _ => pure ()
  | .ok _ => throw (IO.userError "a skipped school choice ignored the excluded current option")
  let (allowed,allowedCert) ← run 0
  match allowed with
  | .ok _ => pure ()
  | .error why => throw (IO.userError s!"the valid skipped school choice was rejected: {why}")
  let task := (historyTasks p c ch n {only := some .history}).find? (·.key == ("includesSkipped","after"))
  let some task := task | throw (IO.userError "missing saved skip task")
  if task.accepts cert then
    throw (IO.userError "the saved skip task accepted an excluded current option")
  unless task.accepts allowedCert do
    throw (IO.userError "the saved skip task rejected the valid current run")

/-- The award completion must replay the legal suffix and end on its declared
target; passing the later guard halfway through is not enough. -/
private def completedAwardTest : IO Unit := do
  let flag := Slot.mk .g 15
  let light := Slot.mk .g 0
  let clear := Expr.bin .eq (.read flag) (.lit 0)
  let awardScene := Scene.mk 1 #[] (.flat #[
    ⟨1,.syscom true⟩,
    ⟨2,.test clear 4⟩,
    ⟨3,.set flag (.lit 1)⟩,
    ⟨4,.set light (.bin .add (.read light) (.lit 1))⟩,
    ⟨5,.nar none⟩,
    ⟨6,.returnmenu⟩])
  let guardScene := Scene.mk 2 #[] (.flat #[
    ⟨1,.test (.bin .eq (.read flag) (.lit 1)) 3⟩,
    ⟨2,.returnmenu⟩,
    ⟨3,.returnmenu⟩])
  let p := Program.mk [awardScene,guardScene]
    #[⟨1,1,.lit 1⟩,⟨2,2,.lit 1⟩] ⟨.g,1007⟩ #[] #[]
  let lightNode : Guide.Node := {(default : Guide.Node) with id := "light", kind := "option", scriptPoints := some #[{scene := "seen1.ss", line := 4}]}
  let ending : Guide.Node := {(default : Guide.Node) with id := "ending", kind := "quit", scriptPoints := some #[{scene := "seen1.ss", line := 6},{scene := "seen2.ss", line := 1}]}
  let award : Guide.ClearAward := ⟨"seen1.ss",3,15,"light"⟩
  let ch : Guide.Section := {(default : Guide.Section) with sectionId := "audit", nodes := #[lightNode,ending], clearAwards := some #[award], edges := #[⟨"award-ending","light","ending",none⟩]}
  let c ← IO.ofExcept (catalog p #[ch] {})
  let (_,bindings) ← IO.ofExcept (clearAwardBindings p c ch award)
  let some binding := bindings[0]? | throw (IO.userError "completed-award fixture lost its binding")
  let moves := [.enter 0,.advance,.advance,.advance,.advance,.advance,.advance,
    .enter 1,.advance,.advance]
  let some target := replay p {} moves | throw (IO.userError "completed-award replay failed")
  let guard : Observation := ⟨⟨2,0⟩,none,
    some (.bin .eq (.read flag) (.lit 1),true),none,0⟩
  let cert : Certificate := ⟨.steamDefault,[],moves,target⟩
  unless completedAward p c ch binding "ending" guard cert do
    throw (IO.userError "a legal completed award was rejected")
  let forged : Certificate := {cert with target := (replay p {} moves.dropLast).get!}
  if completedAward p c ch binding "ending" guard forged then
    throw (IO.userError "completedAward ignored a forged endpoint")
  let badSuffix : Certificate := {cert with actions := moves ++ [.advance]}
  if completedAward p c ch binding "ending" guard badSuffix then
    throw (IO.userError "completedAward accepted an illegal suffix")

/-- The live report and a raw-cache replay must produce the same final-corpus
rows, including the downstream hidden outcomes. This is the report path, so a
stale expansion cache cannot keep a PASS that the saved corpus does not. -/
private def reportRoundTripTest (sections : Array Guide.Section) (table : Guide.Menus) :
    IO Unit := do
  let opts : VerifyOptions := {sectionId := some "nagisa", only := some .persistent}
  IO.FS.withTempDir fun dir => do
    let file := dir / "corpus.json"
    let live ← verifyBook sections table {opts with saveCorpus := some file}
    let json ← IO.ofExcept (Json.parse (← IO.FS.readFile file))
    let saved ← IO.ofExcept (fromJson? (α := Array Trace) json)
    if saved.isEmpty then throw (IO.userError "scoped discovery saved no traces")
    let read ← verifyBook sections table {opts with corpus := some file}
    let rows := fun (r : Report) => r.results.toList.map fun f => (f.kind,f.id,f.status)
    unless rows live == rows read do
      throw (IO.userError "live and raw-cache reports disagree on the final corpus")
    let hidden := live.results.filter (·.kind == "hiddenOutcome")
    if hidden.isEmpty || hidden.any (·.status != "PASS") then
      throw (IO.userError "scoped discovery did not prove the hidden outcomes")
    writeTapes #[] file
    let empty ← verifyBook sections table {opts with corpus := some file}
    unless empty.results.any (fun f => f.status == "EVIDENCE_GAP" &&
        live.results.any (fun g => g.kind == f.kind && g.id == f.id && g.status == "PASS")) do
      throw (IO.userError "an empty explicit corpus inherited live evidence")

private def scopedHistoryTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let report ← verifyBook sections table {sectionId := some "gunfight", only := some .history}
  unless report.results.any (·.kind == "choiceRef") && report.results.all (·.status == "PASS") do
    throw (IO.userError "scoped gunfight history did not prove every declared claim")

/-- Declare a new direct edge in its own two-card section. Reversing the edge
must lose its witness even though both source mappings remain reachable. -/
private def addedClaimTest (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  let card := fun id line =>
    ({id, kind := "option", jumps := #[], routeBadges := #[],
      scriptPoints := some #[{scene := "seen0414.ss",line}]} : Guide.Node)
  let sectionId := "maintenance"
  let src := card "maintenance-start" 28
  let dst := card "maintenance-next" 697
  let opts : VerifyOptions := {sectionId := some sectionId, only := some .graph}
  for reverse in [false,true] do
    let edge : Guide.Edge := {
      id := "new-edge", fromId := if reverse then dst.id else src.id
      to := if reverse then src.id else dst.id}
    let ch : Guide.Section := {sectionId, route := "", subgraphs := #[], nodes := #[src,dst], edges := #[edge]}
    let report ← verifyBook (sections.push ch) table opts
    let some row := report.results.find? (fun f => f.kind == "edge" && f.id == "maintenance/new-edge")
      | throw (IO.userError "newly declared edge missing from the production report")
    unless (if reverse then ["ERROR","EVIDENCE_GAP"].contains row.status else
        row.status == "PASS" && row.steps.any (· > 0)) do
      throw (IO.userError s!"new edge reverse={reverse}: {row.status} {row.message}")

/-- Removing a historical dependency may not erase the verifier's finding.
Run the strict CLI path, including its failure decision and serialized report. -/
private def conditionRefDeletionTest (sections : Array Guide.Section) (table : Guide.Menus) :
    IO Unit := do
  let sectionId := "public/apr-15"
  let nodeId := "apr15_0230"
  let some chapter := sections.find? (·.sectionId == sectionId)
    | throw (IO.userError "missing April 15 condition deletion fixture")
  let some original := chapter.nodes.find? (·.id == nodeId)
    | throw (IO.userError "missing condition deletion fixture node")
  unless original.conditionRef.isSome && original.conditionBasis.isNone do
    throw (IO.userError "expected the April 15 condition to declare a historical dependency")
  IO.FS.withTempDir fun dir => do
    let file := dir / "short.json"
    let report := dir / "history.json"
    writeTapes #[{names := .steamDefault, moves := #[(.enter 0,1),(.advance,308),(.choose 0,1)]}] file
    let opts : VerifyOptions := {
      sectionId := some sectionId
      only := some .history
      strict := true
      corpus := some file
      output := some report.toString }
    let run := fun (n : Guide.Node) => do
      let book := sections.map fun ch =>
        if ch.sectionId == sectionId then {ch with nodes := ch.nodes.map fun card =>
          if card.id == nodeId then n else card} else ch
      let rejected ← try
        verifyAll opts book table
        pure false
      catch e =>
        unless e.toString.endsWith "guide verification failed" do throw e
        pure true
      let json ← IO.ofExcept (Json.parse (← IO.FS.readFile report))
      let rows ← IO.ofExcept (fromJson? (α := Report) json)
      let target := rows.results.filter (fun r => r.kind == "conditionRef" && r.id == nodeId)
      return (rejected, target.map (·.status))
    let baseline ← run original
    unless baseline == (true, #["EVIDENCE_GAP"]) do
      throw (IO.userError "short corpus unexpectedly proved the original condition")
    let removed := {original with conditionRef := none}
    unless (← run removed) == (true, #["ERROR"]) do
      throw (IO.userError "deleting the historical binding hid an obligation")
    unless (← run original) == baseline do
      throw (IO.userError "restoring the historical binding did not restore the original report")
    unless (← run {removed with conditionBasis := some .retired}) == (false, #[]) do
      throw (IO.userError "an explicit retirement did not remove the historical obligation")
    unless (← run {original with conditionBasis := some .retired}) == (true, #["ERROR"]) do
      throw (IO.userError "condition basis masked an existing historical obligation")

def auditTests (sections : Array Guide.Section) (table : Guide.Menus) : IO Unit := do
  localAgreementTest
  hiddenArmsTest
  menuEvidenceTest
  menuRetryThenExitTest
  menuOutcomeTest sections table
  menuLoopTest
  menuCrossCallScanTest
  menuActualScanTest
  menuVMContradictionTest
  menuTraceOrderTest
  persistentOrderTest
  savedExclusionTest
  completedAwardTest
  scopedHistoryTest sections table
  conditionRefDeletionTest sections table
  addedClaimTest sections table
  reportRoundTripTest sections table
  IO.println "Checked the audit negatives for local agreement, hidden arms, menu evidence, menu outcomes, report replay and explicit corpus scope."

end Clannad.Verify
