import Clannad.Verify.Worklist

namespace Clannad.Verify
open Generated Solver Lean

private def advAt (scene pc : Nat) : Observation := ⟨⟨scene,pc⟩,some .advance,none,none,0⟩
private def f (n : Nat) : Slot := ⟨.f,n⟩
private def g (n : Nat) : Slot := ⟨.g,n⟩

private def moves : List Action :=
  [.enter 0,.advance,.advance,.advance,.advance,.enter 1,.advance,.advance,.advance]

/-- Build one `.f` school transfer pair. `freshScene` is a second school entry
that reaches the save without writing the event; `guardOnly` is a later entry
whose guard is used to prove a re-entry resets `.f`. -/
private def d2Program (school archive extra : Nat) : Program :=
  let flag := f school
  let archiveSlot := g archive
  let saveLine := if school == 826 then 733 else 738
  let loadLine := if school == 826 then 16 else 21
  let schoolScene := Scene.mk 1 #[] (.flat #[
    ⟨1,.set flag (.lit 1)⟩, ⟨2,.jump 6514 0⟩])
  let freshScene := Scene.mk 2 #[] (.flat #[
    ⟨1,if extra == 1 then .set flag (.lit 1) else .jump 6514 0⟩,
    ⟨2,.jump 6514 0⟩])
  let saveScene := Scene.mk 6514 #[] (.flat #[
    ⟨saveLine,.set archiveSlot (.read flag)⟩,
    ⟨735,if extra == 2 then .set archiveSlot (.lit 0) else .returnmenu⟩,
    ⟨736,.returnmenu⟩])
  let storyScene := Scene.mk 6800 #[] (.flat #[
    ⟨loadLine,.set flag (.read archiveSlot)⟩, ⟨17,.set (f 1112) (.lit 1)⟩,
    ⟨20,.test (.bin .eq (.read flag) (.lit 1)) 4⟩,
    ⟨21,.returnmenu⟩, ⟨22,.returnmenu⟩])
  let guardScene := Scene.mk 6801 #[] (.flat #[
    ⟨1,.test (.bin .eq (.read flag) (.lit 1)) 3⟩, ⟨2,.returnmenu⟩, ⟨3,.returnmenu⟩])
  Program.mk [schoolScene,freshScene,saveScene,storyScene,guardScene]
    #[⟨1,1,.lit 1⟩,⟨16,6800,.lit 1⟩,⟨1,2,.lit 1⟩,⟨1,6801,.lit 1⟩] ⟨.g,0⟩ #[] #[]

private def d2Chapter : Guide.Section :=
  let ref : Guide.Ref := ⟨"test","school"⟩
  let schoolNode : Guide.Node := {
    id := "school", kind := "quit", page := 1,
    scriptPoints := some #[{scene := "seen1.ss", line := 1}],
    jumps := #[], anchors := #[], routeBadges := #[]}
  let guardNode : Guide.Node := {
    id := "guard", kind := "condition", page := 1,
    scriptPoints := some #[{scene := "seen6800.ss", line := 20}],
    jumps := #[], anchors := #[], routeBadges := #[], conditionRef := some ref}
  {sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
    subgraphs := #[], nodes := #[schoolNode,guardNode], edges := #[]}

private def d2PairTest (school archive : Nat) : IO Unit := do
  let p := d2Program school archive 0
  let c ← IO.ofExcept (catalog p #[d2Chapter] #[])
  let ref : Guide.Ref := ⟨"test","school"⟩
  let writers := eventWriters p c ref
  let some w := writers[0]? | do
    IO.println s!"D2 debug F{school}: chain={repr (schoolChainOf p (f school))} transfer={repr (schoolTransferOf p (f school))} goals={repr (c.goals[ref.nodeId]?)}"
    throw (IO.userError "D2: no saved event writer")
  unless w.transfer.isSome do throw (IO.userError "D2: writer is not a school transfer")
  let flag := f school
  let guard := {advAt 6800 2 with branch := some (.bin .eq (.read flag) (.lit 1),true)}
  let some target := replay p {} moves | throw (IO.userError "D2: positive replay failed")
  let positive : Certificate := ⟨.steamDefault,[],moves,target⟩
  unless w.check p true guard positive do
    throw (IO.userError s!"D2 F{school}: positive transfer rejected")
  -- A later save with no new write overwrites the archive with zero.
  let overwrite : List Action :=
    [.enter 0,.advance,.advance,.advance,.advance,.enter 2,.advance,.advance,.advance,
     .enter 1,.advance,.advance,.advance]
  let some target := replay p {} overwrite | throw (IO.userError "D2: overwrite replay failed")
  let cert : Certificate := ⟨.steamDefault,[],overwrite,target⟩
  if w.check p true guard cert then
    throw (IO.userError s!"D2 F{school}: overwritten save accepted")
  -- A new entry after the restore resets `.f`; the guard-only run must not pass.
  let reentry : List Action :=
    [.enter 0,.advance,.advance,.advance,.advance,.enter 1,.advance,.advance,.advance,
     .advance,.enter 3,.advance]
  let some target := replay p {} reentry | throw (IO.userError "D2: re-entry replay failed")
  let guard2 := {advAt 6801 0 with branch := some (.bin .eq (.read flag) (.lit 1),true)}
  let cert : Certificate := ⟨.steamDefault,[],reentry,target⟩
  if w.check p true guard2 cert then
    throw (IO.userError s!"D2 F{school}: re-entry after restore accepted")
  -- An extra source writer or an extra archive writer must break the chain.
  for extra in [1,2] do
    let q := d2Program school archive extra
    let cq ← IO.ofExcept (catalog q #[d2Chapter] #[])
    unless (eventWriters q cq ref).isEmpty do
      throw (IO.userError s!"D2 F{school}: extra writer {extra} kept the transfer chain")

/-- Option 0 reaches the write; option 1 either stops at the title (a proof) or
loops forever (unknown fuel), which must reject the writer. -/
private def optionFuelTest : IO Unit := do
  let menu : Op := .menu (f 1089) #[⟨1,some 1⟩,⟨2,some 2⟩]
  let test : Expr := .bin .eq (.read (f 1089)) (.lit 0)
  let flag := f 405
  let writer : Cursor := ⟨4419,0⟩
  let build (loop : Bool) : Program :=
    let first := Scene.mk 4418 #[] (.flat #[
      ⟨1,menu⟩, ⟨2,.test test (if loop then 4 else 3)⟩, ⟨3,.jump 4419 0⟩,
      ⟨4,.ret⟩, ⟨5,.go 4⟩])
    let second := Scene.mk 4419 #[] (.flat #[
      ⟨1,.set flag (.lit 1)⟩, ⟨2,.ret⟩])
    Program.mk [first,second] #[⟨1,4418,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let w : EventWriter := {
    site := ⟨writer,some .advance,none,some (.bin .ne (.read flag) (.lit 1),true),0⟩
    slot := flag
    choice := some (⟨4418,0⟩,0)
    prior := [⟨⟨4418,0⟩,some (.choose 0),none,none,0⟩] }
  let certOf (p : Program) : IO Certificate := do
    let moves := [.enter 0,.choose 0,.advance,.advance,.advance,.advance]
    let some target := replay p {} moves | throw (IO.userError "option test replay failed")
    return ⟨.steamDefault,[],moves,target⟩
  let guard := advAt 4419 1
  let halted := build false
  unless w.check halted true guard (← certOf halted) do
    throw (IO.userError "option test: title-terminated other arm rejected")
  let looping := build true
  if w.check looping true guard (← certOf looping) then
    throw (IO.userError "option test: exhausted other arm accepted")

/-- A required ending completion must reach the referenced quit site. A write
alone, or a card with no later quit mapping, must fail. -/
private def completionTest : IO Unit := do
  let flag := g 43
  let build (incomplete : Bool) : Program :=
    let guard := if incomplete then 2 else 3
    let scene := Scene.mk 6803 #[] (.flat #[
      ⟨1,.set flag (.lit 1)⟩, ⟨2,.test (.lit (if incomplete then 1 else 0)) guard⟩,
      ⟨3,.ret⟩, ⟨4,.returnmenu⟩])
    Program.mk [scene] #[⟨1,6803,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let node : Guide.Node := {
    id := "ending", kind := "quit", page := 1,
    scriptPoints := some #[{scene := "seen6803.ss", line := 1}, {scene := "seen6803.ss", line := 4}],
    jumps := #[], anchors := #[], routeBadges := #[]}
  let chapter : Guide.Section := {
    sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
    subgraphs := #[], nodes := #[node], edges := #[]}
  let check := fun (incomplete : Bool) => do
    let p := build incomplete
    let c ← IO.ofExcept (catalog p #[chapter] #[])
    let some w := (eventWriters p c ⟨"test","ending"⟩)[0]?
      | throw (IO.userError "completion test: missing writer")
    let moves := [.enter 0,.advance,.advance,.advance]
    let some target := replay p {} moves | throw (IO.userError "completion replay failed")
    let guard := if incomplete then advAt 6803 2 else advAt 6803 3
    return w.check p true guard ⟨.steamDefault,[],moves,target⟩
  unless (← check false) do throw (IO.userError "completion test: positive ending rejected")
  if (← check true) then throw (IO.userError "completion test: write alone accepted")

/-- A historical carry needs the referenced branch before the guard, with no
read-register write and no title entry in between. -/
private def carryTest : IO Unit := do
  let refNode : Guide.Node := {
    id := "ref", kind := "selection", page := 1,
    scriptPoints := some #[{scene := "seen425.ss", line := 1, branch := true}],
    jumps := #[], anchors := #[], routeBadges := #[]}
  let guardNode : Guide.Node := {
    id := "guard", kind := "condition", page := 1,
    scriptPoints := some #[{scene := "seen426.ss", line := 1}],
    jumps := #[], anchors := #[], routeBadges := #[], conditionRef := some ⟨"test","ref"⟩}
  let chapter : Guide.Section := {
    sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
    subgraphs := #[], nodes := #[refNode,guardNode], edges := #[]}
  let build (writeBetween inverted : Bool) : Program :=
    let cond : Expr := .bin .eq (.read (f 844)) (.lit (if inverted then 1 else 0))
    let two : Expr := .bin .eq (.read (f 844)) (.lit 0)
    let first := Scene.mk 425 #[] (.flat #[
      ⟨1,.test cond 1⟩,
      ⟨2,if writeBetween then .set (f 844) (.lit 0) else .jump 426 0⟩,
      ⟨3,if writeBetween then .jump 426 0 else .ret⟩])
    let second := Scene.mk 426 #[] (.flat #[
      ⟨1,.test two 3⟩, ⟨2,.ret⟩, ⟨3,.ret⟩])
    Program.mk [first,second] #[⟨1,425,.lit 1⟩,⟨1,426,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let run := fun (writeBetween inverted : Bool) (fromSecond : Bool) => do
    let p := build writeBetween inverted
    let c ← IO.ofExcept (catalog p #[chapter] #[])
    let moves := if fromSecond then [.enter 1,.advance]
      else if writeBetween then [.enter 0,.advance,.advance,.advance,.advance]
      else [.enter 0,.advance,.advance,.advance]
    let some target := replay p {} moves | throw (IO.userError "carry replay failed")
    return carryCheck p c c.nodes["guard"]! c.nodes["guard"]!.conditionRef.get!
      ⟨.steamDefault,[],moves,target⟩
  unless (← run false false false) do throw (IO.userError "carry test: positive carry rejected")
  if (← run true false false) then throw (IO.userError "carry test: intervening write accepted")
  if (← run false false true) then throw (IO.userError "carry test: unrelated guard state accepted")
  if (← run false true false) then throw (IO.userError "carry test: inverted predicate accepted")
  -- A menu destination writes the same register just like `.set`.
  let cond : Expr := .bin .eq (.read (f 844)) (.lit 0)
  let two : Expr := .bin .eq (.read (f 844)) (.lit 0)
  let menuFirst := Scene.mk 425 #[] (.flat #[
    ⟨1,.test cond 1⟩, ⟨2,.dialog (f 844)⟩,
    ⟨3,.jump 426 0⟩, ⟨4,.ret⟩])
  let menuSecond := Scene.mk 426 #[] (.flat #[⟨1,.test two 3⟩, ⟨2,.ret⟩, ⟨3,.ret⟩])
  let pm : Program := Program.mk [menuFirst,menuSecond]
    #[⟨1,425,.lit 1⟩,⟨1,426,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let cm ← IO.ofExcept (catalog pm #[chapter] #[])
  let menuMoves := [.enter 0,.advance,.answer true,.advance,.advance]
  let some target := replay pm {} menuMoves | throw (IO.userError "carry menu replay failed")
  if carryCheck pm cm cm.nodes["guard"]! cm.nodes["guard"]!.conditionRef.get!
      ⟨.steamDefault,[],menuMoves,target⟩ then
    throw (IO.userError "carry test: menu destination accepted")

/-- A carry needs the referenced branch at a genuinely earlier action. The
final guard advance cannot serve as its own reference, while an earlier visit to
the same physical test can. Direct certificates and indexed evidence agree. -/
private def carryStrictTest : IO Unit := do
  let refNode : Guide.Node := {
    id := "ref", kind := "selection", page := 1,
    scriptPoints := some #[{scene := "seen426.ss", line := 1, branch := true}],
    jumps := #[], anchors := #[], routeBadges := #[]}
  let guardNode : Guide.Node := {
    id := "guard", kind := "condition", page := 1,
    scriptPoints := some #[{scene := "seen426.ss", line := 1}],
    jumps := #[], anchors := #[], routeBadges := #[], conditionRef := some ⟨"test","ref"⟩}
  let chapter : Guide.Section := {
    sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
    subgraphs := #[], nodes := #[refNode,guardNode], edges := #[]}
  let build (revisit writeBetween : Bool) : Program :=
    let cond : Expr := .bin .eq (.read (f 844)) (.lit 0)
    let guard := Scene.mk 426 #[] (.flat #[
      ⟨1,.test cond 1⟩,
      ⟨2,if revisit then .jump 427 0 else .ret⟩])
    let loop := Scene.mk 427 #[] (.flat #[
      ⟨1,if writeBetween then .jump 428 0 else .jump 426 0⟩])
    let writer := Scene.mk 428 #[] (.flat #[
      ⟨1,.set (f 844) (.lit 0)⟩, ⟨2,.jump 426 0⟩])
    Program.mk [guard,loop,writer] #[⟨1,426,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let movesFor (revisit writeBetween : Bool) : List Action :=
    if !revisit then [.enter 0,.advance]
    else if !writeBetween then [.enter 0,.advance,.advance,.advance,.advance]
    else [.enter 0,.advance,.advance,.advance,.advance,.advance,.advance]
  let buildFresh : Program :=
    let cond : Expr := .bin .eq (.read (f 844)) (.lit 0)
    let route := f 845
    let guard := Scene.mk 426 #[] (.flat #[
      ⟨1,.test cond 1⟩,
      ⟨2,.test (.bin .eq (.read route) (.lit 0)) 3⟩,
      ⟨3,.jump 427 0⟩,
      ⟨4,.jump 429 0⟩])
    let writer := Scene.mk 427 #[] (.flat #[
      ⟨1,.set (f 844) (.lit 0)⟩,
      ⟨2,.set route (.lit 1)⟩,
      ⟨3,.jump 426 0⟩])
    let exit := Scene.mk 429 #[] (.flat #[⟨1,.jump 426 0⟩])
    Program.mk [guard,writer,exit] #[⟨1,426,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let freshMoves : List Action :=
    [.enter 0,
     .advance, -- first observation of the shared test
     .advance, .advance,
     .advance, -- overwrite the guard register
     .advance, .advance,
     .advance, -- fresh observation after the overwrite
     .advance, .advance, .advance,
     .advance] -- final guard action
  let check := fun (label : String) (p : Program) (moves : List Action) (expected : Bool) => do
    let c ← IO.ofExcept (catalog p #[chapter] #[])
    let some target := replay p {names := .steamDefault} moves
      | throw (IO.userError s!"strict carry {label}: replay failed")
    let cert : Certificate := ⟨.steamDefault,[],moves,target⟩
    let ref := c.nodes["guard"]!.conditionRef.get!
    let direct := carryCheck p c c.nodes["guard"]! ref cert
    let beforeGuard := moves.dropLast
    let some guardState := replay p {names := cert.names} beforeGuard
      | throw (IO.userError s!"strict carry {label}: guard prefix replay failed")
    let path : Path := ⟨guardState,beforeGuard.foldl (fun ms a => push ms a) []⟩
    let some guardCursor := guardState.cursor
      | throw (IO.userError s!"strict carry {label}: missing guard cursor")
    let point : Checkpoint :=
      {path := path,memory := ({} : Choices),hit := default,origins := []}
    let db : Corpus :=
      {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert guardCursor #[point]}
    let indexed := carryCovered p c c.nodes["guard"]! ref db.atSite
    unless direct == expected do
      throw (IO.userError s!"strict carry {label}: direct check returned {direct}")
    unless indexed == expected do
      throw (IO.userError s!"strict carry {label}: indexed check returned {indexed}")
    unless direct == indexed do
      throw (IO.userError s!"strict carry {label}: direct and indexed checks disagree")
  check "coincident first visit" (build false false) (movesFor false false) false
  check "earlier same-site observation" (build true false) (movesFor true false) true
  check "intervening write" (build true true) (movesFor true true) false
  check "fresh observation after write" buildFresh freshMoves true

/-- Both declared sibling mappings must resolve to the same physical test and
scope with opposite polarity. Swapped refs, same polarity, a different child or
sibling scope, and the same expression at a different source line all fail. -/
private def siblingSwapTest : IO Unit := do
  let menu : Cursor := ⟨40,0⟩
  let testSite : Cursor := ⟨40,1⟩
  let e : Expr := .bin .eq (.read (f 0)) (.lit 0)
  let scene := Scene.mk 40 #[] (.flat #[
    ⟨1,.menu (f 0) #[⟨1,some 1⟩,⟨2,some 2⟩]⟩, ⟨2,.test e 4⟩,
    ⟨3,.ret⟩, ⟨4,.test e 5⟩, ⟨5,.ret⟩, ⟨6,.ret⟩])
  let p : Program := Program.mk [scene] #[⟨1,40,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let guardPoint : Guide.ScriptGuard := {scene := "seen40.ss", line := 2, taken := true}
  let parentPoint : Guide.ScriptPoint :=
    {scene := "seen40.ss", line := 2, predicate := some guardPoint}
  let parent : Guide.Node :=
    {bare "parent" "condition" with scriptPoints := some #[parentPoint]}
  let childPoint : Guide.ScriptPoint := {scene := "seen40.ss", line := 2}
  let child0 : Guide.Node :=
    {bare "child0" "selection" with choiceRef := some ⟨"test","opt0"⟩, scriptPoints := some #[childPoint]}
  let child1 : Guide.Node := {bare "child1" "selection" with choiceRef := some ⟨"test","opt1"⟩, includesSkipped := some true, routeBadges := #[⟨"right","untrigger","not-triggered"⟩], scriptPoints := some #[childPoint]}
  let swapped0 : Guide.Node := {child0 with choiceRef := some ⟨"test","opt1"⟩}
  let swapped1 : Guide.Node := {child1 with choiceRef := some ⟨"test","opt0"⟩}
  let mkSection : Guide.Node → Guide.Node → Guide.Section := fun first second =>
    { sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
      subgraphs := #[], nodes := #[parent,first,second],
      edges := #[⟨"e0","parent","child0",none⟩,⟨"e1","parent","child1",none⟩] }
  let site : Cursor → Observation := fun c => ⟨c,none,none,none,0⟩
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "opt0" #[⟨menu,some (.choose 0),none,none,0⟩]
      |>.insert "opt1" #[⟨menu,some (.choose 1),none,none,0⟩]
      |>.insert "parent" #[site testSite]
      |>.insert "child0" #[⟨testSite,none,some (e,true),none,0⟩]
      |>.insert "child1" #[⟨testSite,none,some (e,false),none,0⟩]
  let sections : Std.HashMap String String :=
    ({} : Std.HashMap String String).insert "parent" "test"
      |>.insert "child0" "test" |>.insert "child1" "test"
      |>.insert "opt0" "test" |>.insert "opt1" "test"
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node)
      |>.insert "parent" parent
      |>.insert "opt0" (bare "opt0" "option") |>.insert "opt1" (bare "opt1" "option")
  let tests : Std.HashMap String (Array (Observation × Expr)) :=
    ({} : Std.HashMap String (Array (Observation × Expr)))
      |>.insert "parent" #[⟨site testSite,e⟩]
  let build : Guide.Node → Guide.Node → Std.HashMap String (Array Observation) → Catalog :=
    fun first second childGoals =>
      { chapters := ({} : Std.HashMap String Guide.Section).insert "test" (mkSection first second)
        nodes := nodes.insert "child0" first |>.insert "child1" second
        sectionsByNode := sections, goals := childGoals, conditionTests := tests }
  let cert := fun (idx : Nat) => do
    let moves := [.enter 0,.choose idx,.advance]
    let some target := replay p {} moves | throw (IO.userError "sibling replay failed")
    return ⟨.steamDefault,[],moves,target⟩
  let c0 := build child0 child1 goals
  unless siblingChoiceCheck p c0 (mkSection child0 child1) child0 (← cert 0) do
    throw (IO.userError "sibling test: true arm rejected")
  unless siblingChoiceCheck p c0 (mkSection child0 child1) child1 (← cert 1) do
    throw (IO.userError "sibling test: skipped false arm rejected")
  let cs := build swapped0 swapped1 goals
  if siblingChoiceCheck p cs (mkSection swapped0 swapped1) swapped0 (← cert 1) then
    throw (IO.userError "sibling test: swapped true arm accepted")
  if siblingChoiceCheck p cs (mkSection swapped0 swapped1) swapped1 (← cert 0) then
    throw (IO.userError "sibling test: swapped skipped arm accepted")
  let e9 : Expr := .bin .eq (.read (f 9)) (.lit 0)
  let badGoals := goals.insert "child0" #[⟨testSite,none,some (e9,true),none,0⟩]
  let cu := build child0 child1 badGoals
  if siblingChoiceCheck p cu (mkSection child0 child1) child0 (← cert 0) then
    throw (IO.userError "sibling test: unrelated child predicate accepted")
  let samePolarity := goals.insert "child1" #[⟨testSite,none,some (e,true),none,0⟩]
  let cp := build child0 child1 samePolarity
  if siblingChoiceCheck p cp (mkSection child0 child1) child0 (← cert 0) then
    throw (IO.userError "sibling test: same-polarity sibling accepted")
  let otherScope := goals.insert "child1"
    #[⟨testSite,none,some (e,false),some (.lit 1,true),0⟩]
  let csc := build child0 child1 otherScope
  if siblingChoiceCheck p csc (mkSection child0 child1) child0 (← cert 0) then
    throw (IO.userError "sibling test: different sibling scope accepted")
  let childScope := goals.insert "child0"
    #[⟨testSite,none,some (e,true),some (.lit 1,true),0⟩]
  let ccs := build child0 child1 childScope
  if siblingChoiceCheck p ccs (mkSection child0 child1) child0 (← cert 0) then
    throw (IO.userError "sibling test: different child scope accepted")
  -- Same expression, different physical source line.
  let offLine : Guide.ScriptGuard := {scene := "seen40.ss", line := 4, taken := true}
  let offPoint : Guide.ScriptPoint :=
    {scene := "seen40.ss", line := 2, predicate := some offLine}
  let offChild0 : Guide.Node := {child0 with scriptPoints := some #[offPoint]}
  let co0 := build offChild0 child1 goals
  if siblingChoiceCheck p co0 (mkSection offChild0 child1) offChild0 (← cert 0) then
    throw (IO.userError "sibling test: child predicate on another line accepted")
  let offChild1 : Guide.Node := {child1 with scriptPoints := some #[offPoint]}
  let co1 := build child0 offChild1 goals
  if siblingChoiceCheck p co1 (mkSection child0 offChild1) child0 (← cert 0) then
    throw (IO.userError "sibling test: sibling predicate on another line accepted")

/-- A skipped certificate must end in a legal advance and replay to its declared
target; the guard uses only the child's declared polarity, and an excluded
option in the current run is rejected. -/
private def siblingSkipTest : IO Unit := do
  let menu : Cursor := ⟨40,0⟩
  let testSite : Cursor := ⟨40,1⟩
  let e : Expr := .bin .eq (.read (f 0)) (.lit 0)
  let first := Scene.mk 40 #[] (.flat #[
    ⟨1,.menu (f 0) #[⟨1,some 1⟩,⟨2,some 2⟩]⟩, ⟨2,.test e 2⟩, ⟨3,.ret⟩])
  let bypass := Scene.mk 41 #[] (.flat #[⟨1,.jump 40 1⟩, ⟨2,.ret⟩])
  let other := Scene.mk 42 #[] (.flat #[
    ⟨1,.menu (f 1) #[⟨1,some 1⟩,⟨2,some 2⟩]⟩, ⟨2,.jump 40 1⟩, ⟨3,.ret⟩])
  let choiceEntry := Scene.mk 43 #[] (.flat #[
    ⟨1,.menu (f 1) #[⟨1,some 1⟩,⟨2,some 2⟩]⟩, ⟨2,.jump 40 0⟩, ⟨3,.ret⟩])
  let p : Program := Program.mk [first,bypass,other,choiceEntry]
    #[⟨1,40,.lit 1⟩,⟨1,41,.lit 1⟩,⟨1,42,.lit 1⟩,⟨1,43,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let guardPoint : Guide.ScriptGuard := {scene := "seen40.ss", line := 2, taken := true}
  let parentPoint : Guide.ScriptPoint := {scene := "seen40.ss", line := 2, predicate := some guardPoint}
  let childPoint : Guide.ScriptPoint := {scene := "seen40.ss", line := 2}
  let parent : Guide.Node := {bare "parent" "condition" with scriptPoints := some #[parentPoint]}
  let child0 : Guide.Node := {bare "child0" "selection" with choiceRef := some ⟨"test","opt0"⟩, scriptPoints := some #[childPoint]}
  let child1 : Guide.Node := {bare "child1" "selection" with choiceRef := some ⟨"test","opt1"⟩, includesSkipped := some true, scriptPoints := some #[childPoint]}
  let other1 : Guide.Node := {bare "other1" "option" with choiceRef := none}
  let other2 : Guide.Node := {bare "other2" "option" with choiceRef := none}
  let excludedChild0 : Guide.Node :=
    {child0 with unlessChoice := some ⟨#[⟨"test","other1"⟩,⟨"test","other2"⟩]⟩}
  let mkSection : Guide.Node → Guide.Section := fun c0 =>
    {sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
      subgraphs := #[], nodes := #[parent,c0,child1,other1,other2],
      edges := #[⟨"e0","parent","child0",none⟩,⟨"e1","parent","child1",none⟩]}
  let site : Cursor → Observation := fun c => ⟨c,none,none,none,0⟩
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "opt0" #[⟨menu,some (.choose 0),none,none,0⟩]
      |>.insert "opt1" #[⟨menu,some (.choose 1),none,none,0⟩]
      |>.insert "other1" #[⟨⟨42,0⟩,some (.choose 1),none,none,0⟩]
      |>.insert "other2" #[⟨⟨43,0⟩,some (.choose 1),none,none,0⟩]
      |>.insert "parent" #[site testSite]
      |>.insert "child0" #[⟨testSite,none,some (e,true),none,0⟩]
      |>.insert "child1" #[⟨testSite,none,some (e,false),none,0⟩]
  let sections : Std.HashMap String String :=
    ({} : Std.HashMap String String).insert "parent" "test"
      |>.insert "child0" "test" |>.insert "child1" "test"
      |>.insert "opt0" "test" |>.insert "opt1" "test"
      |>.insert "other1" "test" |>.insert "other2" "test"
  let tests : Std.HashMap String (Array (Observation × Expr)) :=
    ({} : Std.HashMap String (Array (Observation × Expr))).insert "parent" #[⟨site testSite,e⟩]
  let build : Guide.Node → Catalog := fun c0 =>
    {chapters := ({} : Std.HashMap String Guide.Section).insert "test" (mkSection c0)
     nodes := ({} : Std.HashMap String Guide.Node).insert "parent" parent
       |>.insert "child0" c0 |>.insert "child1" child1
       |>.insert "other1" other1 |>.insert "other2" other2
       |>.insert "opt0" (bare "opt0" "option") |>.insert "opt1" (bare "opt1" "option")
     sectionsByNode := sections, goals := goals, conditionTests := tests}
  let certOf (moves : List Action) (names : NameMode := .steamDefault) : IO Certificate := do
    let some target := replay p {names} moves | throw (IO.userError "skip replay failed")
    return ⟨names,[],moves,target⟩
  let c0 := build child0
  let skipMoves := [.enter 1,.advance,.advance]
  let skipCert ← certOf skipMoves
  unless siblingSkipCheck p c0 (mkSection child0) child0 skipCert do
    throw (IO.userError "skip test: valid skipped witness rejected")
  if siblingSkipCheck p c0 (mkSection child0) child1 skipCert then
    throw (IO.userError "skip test: opposite declared guard accepted")
  let forged : Certificate := {skipCert with target := {names := .steamDefault, cursor := some ⟨40,1⟩}}
  if siblingSkipCheck p c0 (mkSection child0) child0 forged then
    throw (IO.userError "skip test: forged target accepted")
  let badProfile : Certificate := ⟨.custom 99,[],skipMoves,skipCert.target⟩
  if siblingSkipCheck p c0 (mkSection child0) child0 badProfile then
    throw (IO.userError "skip test: invalid profile accepted")
  let excludedCert ← certOf [.enter 2,.choose 1,.advance,.advance]
  let ce := build excludedChild0
  if siblingSkipCheck p ce (mkSection excludedChild0) excludedChild0 excludedCert then
    throw (IO.userError "skip test: excluded option accepted")
  -- Choice fork: an excluded option in the same run and a forged endpoint fail.
  let validChoice ← certOf [.enter 0,.choose 0,.advance]
  unless siblingChoiceCheck p ce (mkSection excludedChild0) excludedChild0 validChoice do
    throw (IO.userError "skip test: valid choice with exclusions rejected")
  let excludedChoice ← certOf [.enter 3,.choose 1,.advance,.choose 0,.advance]
  if siblingChoiceCheck p ce (mkSection excludedChild0) excludedChild0 excludedChoice then
    throw (IO.userError "skip test: excluded option in fork accepted")
  let forgedChoice : Certificate := {validChoice with target := {names := .steamDefault}}
  if siblingChoiceCheck p ce (mkSection excludedChild0) excludedChild0 forgedChoice then
    throw (IO.userError "skip test: forged fork endpoint accepted")
  -- conditionTests order differs from scriptPoints order; binding is by cursor.
  let reversedTests : Std.HashMap String (Array (Observation × Expr)) :=
    ({} : Std.HashMap String (Array (Observation × Expr)))
      |>.insert "parent" #[⟨site ⟨40,3⟩,e⟩,⟨site testSite,e⟩]
  let cr := {c0 with conditionTests := reversedTests}
  unless siblingChoiceCheck p cr (mkSection child0) child0 validChoice do
    throw (IO.userError "skip test: reordered conditionTests rejected")

/-- A write-only persistent point requires completion even when the card has no
quit-site mapping; a missing site must fail closed. -/
private def writeOnlyCompletionTest : IO Unit := do
  let flag := g 43
  let build (complete : Bool) : Program :=
    let scene := Scene.mk 6803 #[] (.flat #[
      ⟨1,.set flag (.lit 1)⟩,
      ⟨2,if complete then .go 2 else .ret⟩,
      ⟨3,.returnmenu⟩, ⟨4,.ret⟩])
    Program.mk [scene] #[⟨1,6803,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let chapter (complete : Bool) : Guide.Section :=
    let points := if complete then #[{scene := "seen6803.ss", line := 3}] else #[]
    let node : Guide.Node :=
      { id := "ending", kind := "quit", page := 1, scriptPoints := some points,
        persistentPoints := some #[{scene := "seen6803.ss", line := 1}],
        jumps := #[], anchors := #[], routeBadges := #[] }
    { sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[],
      subgraphs := #[], nodes := #[node], edges := #[] }
  let check := fun (complete : Bool) => do
    let p := build complete
    let c ← IO.ofExcept (catalog p #[chapter complete] #[])
    let writers := eventWriters p c ⟨"test","ending"⟩
    unless !writers.isEmpty do
      throw (IO.userError "write-only test: missing writer")
    let some w := writers[0]? | throw (IO.userError "write-only test: missing writer")
    let moves := if complete
      then [.enter 0,.advance,.advance,.advance]
      else [.enter 0,.advance,.advance]
    let some target := replay p {} moves | throw (IO.userError "write-only replay failed")
    let guard := if complete then advAt 6803 2 else advAt 6803 1
    return w.check p true guard ⟨.steamDefault,[],moves,target⟩
  unless (← check true) do throw (IO.userError "write-only test: completed ending rejected")
  if (← check false) then throw (IO.userError "write-only test: missing quit site accepted")

/-- Build a report fixture through the production `historyFindings` entry point.
Mode 0 is a valid two-option sibling pair, mode 1 moves only one child predicate
to another physical line, and mode 2 keeps a valid declaration but makes the two
named options agree while a third, unnamed option flips the guard. -/
private def siblingReportFixture (mode : Nat) :
    IO (Program × Catalog × Guide.Section × Corpus) := do
  let slot : Slot := ⟨.f,0⟩
  let menu : Cursor := ⟨40,0⟩
  let testSite : Cursor := ⟨40,1⟩
  let e : Expr := .bin .ne (.read slot) (.lit 1)
  let scene := Scene.mk 40 #[] (.flat #[
    ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩,⟨3,some 3⟩]⟩,
    ⟨2,.test e 4⟩, ⟨3,.ret⟩,
    ⟨4,.test e 5⟩, ⟨5,.ret⟩, ⟨6,.ret⟩])
  let p := Program.mk [scene] #[⟨1,40,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let point := fun line => ({scene := "seen40.ss",line} : Guide.ScriptPoint)
  let offGuard : Guide.ScriptGuard := {scene := "seen40.ss",line := 4,taken := true}
  let wrongPoint : Guide.ScriptPoint := {point 2 with predicate := some offGuard}
  let child1Ref := if mode == 2 then "opt2" else "opt1"
  let parent : Guide.Node := {bare "parent" "condition" with conditionRef := some ⟨"test","menu"⟩, scriptPoints := some #[point 2]}
  let child0Point := if mode == 1 || mode == 3 then wrongPoint else point 2
  let child0 : Guide.Node := {bare "child0" "selection" with choiceRef := some ⟨"test","opt0"⟩, includesSkipped := (if mode == 3 then some true else none), scriptPoints := some #[child0Point]}
  let child1 : Guide.Node := {bare "child1" "selection" with choiceRef := some ⟨"test",child1Ref⟩, scriptPoints := some #[point 2]}
  let option (id : String) : Guide.Node := bare id "option"
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node)
      |>.insert "parent" parent |>.insert "child0" child0 |>.insert "child1" child1
      |>.insert "menu" (bare "menu" "selection")
      |>.insert "opt0" (option "opt0") |>.insert "opt1" (option "opt1")
      |>.insert "opt2" (option "opt2")
  let sections : Std.HashMap String String :=
    (["parent","child0","child1","menu","opt0","opt1","opt2"].foldl
      (fun m id => m.insert id "test") ({} : Std.HashMap String String))
  let site : Cursor → Observation := fun cursor => ⟨cursor,none,none,none,0⟩
  let choose := fun i => (⟨menu,some (.choose i),none,none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "menu" #[site menu]
      |>.insert "opt0" #[choose 0] |>.insert "opt1" #[choose 1]
      |>.insert "opt2" #[choose 2]
      |>.insert "parent" #[site testSite]
      |>.insert "child0" #[⟨testSite,none,some (e,true),none,0⟩]
      |>.insert "child1" #[⟨testSite,none,some (e,false),none,0⟩]
  let ch : Guide.Section := {
    sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[]
    subgraphs := #[], nodes := #[parent,child0,child1],
    edges := #[⟨"e0","parent","child0",none⟩,⟨"e1","parent","child1",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes, sectionsByNode := sections, goals
    conditionTests := ({} : Std.HashMap String (Array (Observation × Expr)))
      |>.insert "parent" #[⟨site testSite,e⟩]
    menuPairs := #[("menu","opt0"),("menu","opt1"),("menu","opt2")] }
  let pathAt := fun (i : Nat) => do
    let some entered := ({} : Path).step p (.enter 0)
      | throw (IO.userError "sibling report fixture lost its title entry")
    let some chosen := entered.step p (.choose i)
      | throw (IO.userError "sibling report fixture lost its menu arm")
    return chosen
  let paths ← [0,1,2].mapM pathAt
  let points := (paths.map fun path =>
    ({path := path,memory := ({} : Choices),hit := default,origins := []} : Checkpoint)).toArray
  let db : Corpus := {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert testSite points}
  return (p,c,ch,db)

private def siblingReportTest : IO Unit := do
  let run := fun (mode : Nat) => do
    let (p,c,ch,db) ← siblingReportFixture mode
    return (← historyFindings p c #[ch] db {}).toList
  let row := fun (rows : List Finding) (id kind : String) =>
    rows.find? fun f => f.kind == kind && f.id == id
  let valid ← run 0
  for (kind,id) in [("choiceRef","child0"),("choiceRef","child1"),("conditionRef","parent")] do
    unless (row valid id kind).any (·.status == "PASS") do
      throw (IO.userError s!"valid sibling report row {kind} {id} was not PASS")
  let wrongLine ← run 1
  for (kind,id) in [("choiceRef","child0"),("choiceRef","child1"),("conditionRef","parent")] do
    unless (row wrongLine id kind).any (fun f => f.status == "ERROR") do
      throw (IO.userError s!"wrong-line sibling declaration left {kind} {id} without an ERROR")
  let threeOption ← run 2
  for (kind,id) in [("choiceRef","child0"),("choiceRef","child1"),("conditionRef","parent")] do
    unless (row threeOption id kind).any (fun f => f.status != "PASS") do
      throw (IO.userError s!"third-option substitution passed {kind} {id}")
  -- A malformed child that also declares a skipped bypass must keep that row.
  let skippedWrongLine ← run 3
  unless (row skippedWrongLine "child0" "choiceRef").any (fun f => f.status == "ERROR") &&
      (row skippedWrongLine "child0" "includesSkipped").any (fun f => f.status == "ERROR") do
    throw (IO.userError "a malformed sibling declaration hid its skipped-bypass claim")

/-- A unique post-menu writer and a skipped bypass can satisfy the generic
def-use fallback even when the named sibling arm exits before the guard. That
fallback is not tied to the declared sibling and must not clear a declared
choice row (or its parent) through `historyFindings`. -/
private def siblingDefUseFixture : IO (Program × Catalog × Guide.Section × Corpus) := do
  let menu : Cursor := ⟨40,0⟩
  let guard : Cursor := ⟨40,3⟩
  let slot : Slot := ⟨.f,0⟩
  let flag : Slot := ⟨.f,1⟩
  let e : Expr := .bin .eq (.read flag) (.lit 1)
  let scene := Scene.mk 40 #[] (.flat #[
    ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.test (.bin .eq (.read slot) (.lit 0)) 4⟩,
    ⟨3,.set flag (.lit 1)⟩,
    ⟨4,.test e 6⟩,
    ⟨5,.returnmenu⟩, ⟨6,.returnmenu⟩, ⟨7,.returnmenu⟩])
  let bypass := Scene.mk 41 #[] (.flat #[⟨1,.jump 40 3⟩])
  let p := Program.mk [scene,bypass] #[⟨1,40,.lit 1⟩,⟨2,41,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let guardPoint : Guide.ScriptPoint := {scene := "seen40.ss",line := 4}
  let parent : Guide.Node := {bare "parent" "condition" with conditionRef := some ⟨"test","menu"⟩, scriptPoints := some #[guardPoint]}
  let child0 : Guide.Node := {bare "child0" "selection" with choiceRef := some ⟨"test","opt0"⟩, scriptPoints := some #[guardPoint]}
  let child1 : Guide.Node := {bare "child1" "selection" with choiceRef := some ⟨"test","opt1"⟩, scriptPoints := some #[guardPoint]}
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node)
      |>.insert "parent" parent |>.insert "child0" child0 |>.insert "child1" child1
      |>.insert "menu" (bare "menu" "selection")
      |>.insert "opt0" (bare "opt0" "option") |>.insert "opt1" (bare "opt1" "option")
  let sections : Std.HashMap String String :=
    (["parent","child0","child1","menu","opt0","opt1"].foldl
      (fun m id => m.insert id "test") ({} : Std.HashMap String String))
  let site : Cursor → Observation := fun cursor => ⟨cursor,none,none,none,0⟩
  let choose := fun i => (⟨menu,some (.choose i),none,none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "menu" #[site menu]
      |>.insert "opt0" #[choose 0] |>.insert "opt1" #[choose 1]
      |>.insert "parent" #[site guard]
      |>.insert "child0" #[⟨guard,none,some (e,true),none,0⟩]
      |>.insert "child1" #[⟨guard,none,some (e,false),none,0⟩]
  let ch : Guide.Section := {
    sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[]
    subgraphs := #[], nodes := #[parent,child0,child1],
    edges := #[⟨"e0","parent","child0",none⟩,⟨"e1","parent","child1",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes, sectionsByNode := sections, goals
    conditionTests := ({} : Std.HashMap String (Array (Observation × Expr)))
      |>.insert "parent" #[⟨site guard,e⟩]
    menuPairs := #[("menu","opt0"),("menu","opt1")] }
  let pathOf := fun (actions : List Action) => do
    let some state := replay p {names := .steamDefault} actions
      | throw (IO.userError "sibling def-use fixture lost a replay path")
    return (⟨state,actions.foldl (fun ms a => push ms a) []⟩ : Path)
  let selected ← pathOf [.enter 0,.choose 0,.advance,.advance]
  let bypassPath ← pathOf [.enter 1,.advance]
  let points := #[selected,bypassPath].map fun path =>
    ({path := path,memory := ({} : Choices),hit := default,origins := []} : Checkpoint)
  let db : Corpus := {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert guard points}
  return (p,c,ch,db)

private def siblingDefUseReportTest : IO Unit := do
  let (p,c,ch,db) ← siblingDefUseFixture
  let rows := (← historyFindings p c #[ch] db {}).toList
  let row := fun (id kind : String) => rows.find? fun f => f.kind == kind && f.id == id
  unless (row "child0" "choiceRef").any (fun f => f.status != "PASS") do
    throw (IO.userError "generic def-use cleared a declared sibling whose named arm exits")
  unless (row "parent" "conditionRef").any (fun f => f.status != "PASS") do
    throw (IO.userError "parent accepted generic def-use instead of the named sibling")

/-- A guide card can reference alternate physical menus for the same logical
option. The named sibling belongs to one physical menu; a fork at the same
option indices on another menu must not supply its evidence. -/
private def siblingVariantFixture (validB : Bool) :
    IO (Program × Catalog × Guide.Section × Corpus) := do
  let slot : Slot := ⟨.f,0⟩
  let menuA : Cursor := ⟨50,0⟩
  let menuB : Cursor := ⟨51,0⟩
  let guard : Cursor := ⟨51,2⟩
  let e : Expr := .bin .eq (.read slot) (.lit 0)
  let sceneA := Scene.mk 50 #[] (.flat #[
    ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
    ⟨2,.jump 51 2⟩])
  let sceneB := Scene.mk 51 #[] (.flat <|
    if validB then #[
      ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
      ⟨2,.jump 51 2⟩,
      ⟨3,.test e 5⟩,
      ⟨4,.returnmenu⟩, ⟨5,.returnmenu⟩]
    else #[
      ⟨1,.menu slot #[⟨1,some 1⟩,⟨2,some 2⟩]⟩,
      ⟨2,.test e 4⟩,
      ⟨3,.test e 5⟩,
      ⟨4,.returnmenu⟩, ⟨5,.returnmenu⟩])
  let p := Program.mk [sceneA,sceneB] #[⟨1,50,.lit 1⟩,⟨2,51,.lit 1⟩] ⟨.g,0⟩ #[] #[]
  let bare : String → String → Guide.Node := fun id kind =>
    ({id,kind,page := 1,jumps := #[],anchors := #[],routeBadges := #[]} : Guide.Node)
  let guardPoint : Guide.ScriptPoint := {scene := "seen51.ss",line := 3}
  let parent : Guide.Node := {bare "parent" "condition" with conditionRef := some ⟨"test","menuB"⟩, scriptPoints := some #[guardPoint]}
  let child0 : Guide.Node := {bare "child0" "selection" with choiceRef := some ⟨"test","opt0"⟩, scriptPoints := some #[guardPoint]}
  let child1 : Guide.Node := {bare "child1" "selection" with choiceRef := some ⟨"test","opt1"⟩, scriptPoints := some #[guardPoint]}
  let nodes : Std.HashMap String Guide.Node :=
    ({} : Std.HashMap String Guide.Node)
      |>.insert "parent" parent |>.insert "child0" child0 |>.insert "child1" child1
      |>.insert "menuA" (bare "menuA" "selection")
      |>.insert "menuB" (bare "menuB" "selection")
      |>.insert "opt0" (bare "opt0" "option") |>.insert "opt1" (bare "opt1" "option")
  let sections : Std.HashMap String String :=
    (["parent","child0","child1","menuA","menuB","opt0","opt1"].foldl
      (fun m id => m.insert id "test") ({} : Std.HashMap String String))
  let site : Cursor → Observation := fun cursor => ⟨cursor,none,none,none,0⟩
  let choose := fun (menu : Cursor) i =>
    (⟨menu,some (.choose i),none,none,0⟩ : Observation)
  let goals : Std.HashMap String (Array Observation) :=
    ({} : Std.HashMap String (Array Observation))
      |>.insert "menuA" #[site menuA] |>.insert "menuB" #[site menuB]
      |>.insert "opt0" #[choose menuA 0,choose menuB 0]
      |>.insert "opt1" #[choose menuB 1]
      |>.insert "parent" #[site guard]
      |>.insert "child0" #[⟨guard,none,some (e,true),none,0⟩]
      |>.insert "child1" #[⟨guard,none,some (e,false),none,0⟩]
  let ch : Guide.Section := {
    sectionId := "test", route := "", sourcePages := #[], dateMilestones := #[]
    subgraphs := #[], nodes := #[parent,child0,child1],
    edges := #[⟨"e0","parent","child0",none⟩,⟨"e1","parent","child1",none⟩]}
  let c : Catalog := {
    chapters := ({} : Std.HashMap String Guide.Section).insert "test" ch
    nodes, sectionsByNode := sections, goals
    conditionTests := ({} : Std.HashMap String (Array (Observation × Expr)))
      |>.insert "parent" #[⟨site guard,e⟩]
    menuPairs := #[("menuB","opt0"),("menuB","opt1"),("menuA","opt0"),("menuA","opt1")] }
  let moves := if validB then [.enter 1,.choose 0,.advance]
    else [.enter 0,.choose 0,.advance]
  let some state := replay p {names := .steamDefault} moves
    | throw (IO.userError "sibling variant fixture lost its cross-menu path")
  let path : Path := ⟨state,moves.foldl (fun ms a => push ms a) []⟩
  let point : Checkpoint := {path := path,memory := ({} : Choices),hit := default,origins := []}
  let db : Corpus := {pool := ({} : Std.HashMap Cursor (Array Checkpoint)).insert guard #[point]}
  return (p,c,ch,db)

private def siblingVariantReportTest : IO Unit := do
  let rowsOf := fun (validB : Bool) => do
    let (p,c,ch,db) ← siblingVariantFixture validB
    return (← historyFindings p c #[ch] db {}).toList
  let row := fun (rows : List Finding) (id kind : String) =>
    rows.find? fun f => f.kind == kind && f.id == id
  -- The unpaired A menu comes first in the guide's option list, but the real
  -- shared sibling is on B. Validation must select B, not stop at A.
  let valid ← rowsOf true
  for (kind,id) in [("choiceRef","child0"),("conditionRef","parent")] do
    unless (row valid id kind).any (·.status == "PASS") do
      throw (IO.userError s!"shared physical B was rejected behind unpaired A for {kind} {id}")
  -- Evidence available only from A must still not clear the B claim.
  let adverse ← rowsOf false
  unless (row adverse "child0" "choiceRef").any (fun f => f.status != "PASS") do
    throw (IO.userError "a fork on another physical menu cleared the declared sibling")
  unless (row adverse "parent" "conditionRef").any (fun f => f.status != "PASS") do
    throw (IO.userError "parent accepted a fork from another physical menu")

private def realSiblingPolarityTest (sections : Array Guide.Section)
    (pages : Array Guide.Page) : IO Unit := do
  let c ← IO.ofExcept (catalog program sections pages)
  for (id,taken) in [("p40_box_12_3",true),("p40_box_12_2",false)] do
    let ch := c.chapters[c.sectionsByNode[id]!]!
    let some (_,actual,_,_) := siblingDebug program c ch c.nodes[id]!
      | throw (IO.userError s!"{id}: missing sibling fixture")
    unless actual == taken do
      throw (IO.userError s!"{id}: skipped badge changed the declared polarity")

def criteriaTests (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  d2PairTest 826 58
  d2PairTest 833 63
  optionFuelTest
  completionTest
  carryTest
  carryStrictTest
  siblingSwapTest
  siblingSkipTest
  siblingReportTest
  siblingDefUseReportTest
  siblingVariantReportTest
  writeOnlyCompletionTest
  realSiblingPolarityTest sections pages

end Clannad.Verify
