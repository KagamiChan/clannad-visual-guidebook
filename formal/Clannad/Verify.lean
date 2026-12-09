import Clannad.CardReplay
import Clannad.ChoiceEffect
import Clannad.EndingCard
import Clannad.Generated.Program
import Clannad.Guide

namespace Clannad.Verify
open Generated Solver
abbrev R := Except String

def atLine (p : Program) (scene line : Nat) : R Cursor := do
  let some lines := p.sceneTable.sourceIndex.lines[scene]? | throw s!"unknown scene {scene}"
  let some pc := lines[line]? | throw s!"no instruction at seen{scene}:{line}"
  return ⟨scene,pc⟩

def sceneId (s : String) : R Nat := do
  unless s.startsWith "seen" && s.endsWith ".ss" do throw s!"invalid scene {s}"
  ((s.drop 4 |>.dropRight 3).toNat?).elim (.error s!"invalid scene {s}") pure

structure CardSources where
  goals : Std.HashMap String (Array Observation) := {}
  sectionsByNode : Std.HashMap String String := {}
  historyChoices : Std.HashMap String (Array (Cursor × Nat)) := {}
  deriving Inhabited

structure SectionCards where
  standard : CardIndex := {}
  attachments : Std.HashMap (String × String) CardIndex := {}
  missing : Array String := #[]
  observations : List Observation := []
  deriving Inhabited

structure Catalog extends CardSources where
  chapters : Std.HashMap String Guide.Section := {}
  conditionTests : Std.HashMap String (Array (Observation × Expr)) := {}
  nodes : Std.HashMap String Guide.Node := {}
  menuPairs : Array (String × String) := #[]
  cachedCards : CardSources → Guide.Section → Option SectionCards := fun _ _ => none
  deriving Inhabited

def Catalog.add (c : Catalog) (id : String) (o : Observation) : Catalog :=
  let existing := (c.goals[id]?).getD #[]
  if existing.contains o then c else {c with goals := c.goals.insert id (existing.push o)}

structure GameMenu where
  cursor : Cursor
  line : Nat
  choices : Array Choice
  deriving Inhabited

def gameMenus (p : Program) : Array GameMenu := Id.run do
  let mut result := #[]
  for sc in p.scenes do
    let code := sc.code
    for pc in [:code.size] do
      if let .menu _ opts := code[pc]!.op then
        result := result.push ⟨⟨sc.id,pc⟩,code[pc]!.line,opts⟩
  return result

def exactOptions (opts : Array Choice) (declared : Array Guide.Choice) : Bool :=
  opts.size == declared.size && (Array.range opts.size).all fun i =>
    let d := declared[i]!
    let o := opts[i]!
    d.index == i && d.line == some o.line &&
    (d.serial.bind String.toNat?).isSome && d.serial.bind String.toNat? == o.serial

def scriptKey (scene line : Nat) : String :=
  let digits := toString scene
  String.mk (List.replicate (4-digits.length) '0') ++ digits ++ ":" ++ toString line

def conjuncts : Expr → List Expr
  | .bin .and a b => conjuncts a ++ conjuncts b
  | e => [e]

def disjuncts : Expr → List Expr
  | .bin .or a b => disjuncts a ++ disjuncts b
  | e => [e]

def sourceGuard (p : Program) (g : Guide.ScriptGuard) : R (Expr × Bool) := do
  let loc ← atLine p (← sceneId g.scene) g.line
  let some (.test e _) := (p.fetch loc).map Instr.op | throw s!"{g.scene}:{g.line}: expected context guard"
  let e ← match g.conjunct with
    | none => pure e
    | some i => (conjuncts e)[i]?.elim (.error s!"{g.scene}:{g.line}: missing conjunct {i}") pure
  let term ← match g.disjunct with
    | none => pure e
    | some i => (disjuncts e)[i]?.elim (.error s!"{g.scene}:{g.line}: missing disjunct {i}") pure
  return (term,g.taken)

def requireGuard (scope : Option (Expr × Bool)) (required : Expr × Bool) : Option (Expr × Bool) :=
  match scope with
  | none => some required
  | some (e,b) =>
    let test := fun (x : Expr) (value : Bool) => Expr.bin (if value then .ne else .eq) x (.lit 0)
    some (.bin .and (test e b) (test required.1 required.2),true)

def usesSchoolSave (c : Catalog) (n : Guide.Node) : Bool :=
  (c.sectionsByNode[n.id]?).any (·.startsWith "after-story/") &&
    n.choiceRef.any (fun r => !r.sectionId.startsWith "after-story/")

/-- Historical records cite physical options. A skipped logical menu requires
absence at every live site, including variants omitted by those citations. -/
def referencedOptions (c : Catalog) (n : Guide.Node) : Option (Array Observation) :=
  n.choiceRef.map fun ref => Id.run do
    unless c.sectionsByNode[ref.nodeId]? == some ref.sectionId do return #[]
    let options := (c.goals[ref.nodeId]?.getD #[]).filter fun o => o.action matches some (.choose _)
    let cited := c.historyChoices[n.id]?.getD #[]
    unless cited.all (fun (pc,i) => options.any (fun o => o.cursor == pc && o.action == some (.choose i))) do
      return #[]
    return options

def excludedOptions (c : Catalog) (n : Guide.Node) : Array (Array Observation) :=
  ((n.unlessChoice.map (·.refs)).getD #[]).map fun ref =>
    if c.sectionsByNode[ref.nodeId]? == some ref.sectionId then
      (c.goals[ref.nodeId]?.getD #[]).filter (fun o => o.action matches some (.choose _))
    else #[]

def mappedSite (c : Catalog) (n : Guide.Node) (o : Observation) : CardSite :=
  ⟨n.id,o,referencedOptions c n,n.includesSkipped == some true,usesSchoolSave c n,excludedOptions c n⟩

private def prepareCards (c : Catalog) (ch : Guide.Section) : SectionCards := Id.run do
  let mut result : SectionCards := {}
  let mut allSites : Std.HashMap Cursor (Array (CardSite × Option (String × String))) := {}
  let mut badges : Std.HashMap (String × String) (Array Cursor) := {}
  let mut observations := #[]
  for n in ch.nodes do
    let badge := n.kind == "title_badge"
    let goals := c.goals[n.id]?.getD #[]
    if !badge && !c.goals.contains n.id then result := {result with missing := result.missing.push n.id}
    let attachment := if badge then n.attachedTo.map (n.id,·) else none
    if let some key := attachment then
      badges := badges.insert key ((badges[key]?.getD #[]) ++ goals.map (·.cursor))
    for o in goals do
      let site := mappedSite c n o
      observations := observations.push o
      if !badge || attachment.isSome then
        allSites := allSites.insert o.cursor ((allSites[o.cursor]?.getD #[]).push (site,attachment))
      unless badge do
        let row := (result.standard[o.cursor]?.getD #[]).push site
        result := {result with standard := result.standard.insert o.cursor row}
  -- Share ordinary rows. Restore only rows bearing the attached badge.
  for (key,pcs) in badges do
    let mut idx := result.standard
    for pos in pcs do
      let row := (allSites[pos]?.getD #[]).filter fun (_,attached) => attached.all (· == key)
      idx := idx.insert pos (row.map Prod.fst)
    result := {result with attachments := result.attachments.insert key idx}
  return {result with observations := observations.toList.eraseDups}

private def sameView {α β : Type} [DecidableEq β] (view : α → β) (a b : α) : Bool :=
  withPtrEq a b (fun _ => decide (view a = view b)) (by rintro rfl; simp)

deriving instance DecidableEq for Guide.Ref, Guide.Jump, Guide.GroupChoice, Guide.OptionGroup,
  Guide.SelectRef, Guide.Comment, Guide.Badge, Guide.ScriptGuard, Guide.ScriptPoint,
  Guide.ChoiceExclusions, Guide.Node

/-- A caller can submit modified goals or chapter nodes. The canonical
catalog shares all four inputs, making each comparison a pointer check. -/
private def cacheCards (c : Catalog) (book : Array Guide.Section) : Catalog :=
  let sections := book.foldl (init := ({} : Std.HashMap String (Array Guide.Node × SectionCards)))
    fun acc ch => acc.insert ch.sectionId (ch.nodes, prepareCards c ch)
  let sources := c.toCardSources
  {c with cachedCards := fun current ch => do
    let (nodes,data) ← sections[ch.sectionId]?
    guard (sameView id nodes ch.nodes &&
      sameView Std.HashMap.toList sources.goals current.goals &&
      sameView Std.HashMap.toList sources.sectionsByNode current.sectionsByNode &&
      sameView Std.HashMap.toList sources.historyChoices current.historyChoices)
    return data}

private def cardsFor (c : Catalog) (ch : Guide.Section) : SectionCards :=
  match c.cachedCards c.toCardSources ch with
  | some data => data
  | none => prepareCards c ch

def catalog (p : Program) (book : Array Guide.Section) (menuPages : Array Guide.Page) : R Catalog := do
  let mut c : Catalog := {}
  let actual := gameMenus p
  let mut covered : Std.HashSet Cursor := {}
  let mut hidden : Std.HashSet Cursor := {}
  for chapter in book do
    c := {c with chapters := c.chapters.insert chapter.sectionId chapter}
    for n in chapter.nodes do
      if c.nodes.contains n.id then throw s!"duplicate node {n.id}"
      c := {c with nodes := c.nodes.insert n.id n, sectionsByNode := c.sectionsByNode.insert n.id chapter.sectionId}
      if let some key := n.presentation then
        let some xs := Ending.templateFor key | throw s!"{n.id}: unknown ending presentation {key}"
        let terminal ← atLine p 444 164
        unless (p.fetch terminal).map Instr.op == some .returnmenu do throw "expected common ending return"
        c := c.add n.id ⟨terminal,some .advance,none,some (Ending.entryGuard xs,true),0⟩
      for point in n.scriptPoints.getD #[] do
        let cursor ← atLine p (← sceneId point.scene) point.line
        let expr ← match point.predicate with
          | some g => do
            let (e,b) ← sourceGuard p g
            pure (some (if b then e else .bin .eq e (.lit 0)))
          | none => pure <| (p.fetch cursor).bind fun ins => match ins.op with
            | .test e _ => some e
            | _ => none
        let term ← match point.conjunct with
          | none => pure expr
          | some i => do
            let some e := expr | throw s!"{n.id}: expected a compound condition"
            let t ← (conjuncts e)[i]?.elim (.error s!"{n.id}: missing conjunct {i}") pure
            pure (some t)
        let cond ← point.branch.mapM fun b => do
          let e ← term.elim (.error s!"{n.id}: expected condition") pure
          return (e,b)
        let mut scope ← point.scope.mapM (sourceGuard p)
        for required in point.additionalScope.getD #[] do
          scope := requireGuard scope (← sourceGuard p required)
        for i in point.ifConjuncts.getD #[] do
          let some (.test e _) := (p.fetch cursor).map Instr.op | throw s!"{n.id}: expected compound test"
          let some term := (conjuncts e)[i]? | throw s!"{n.id}: nonexistent required conjunct {i}"
          scope := requireGuard scope (term,true)
        let site : Observation := ⟨cursor,none,cond,scope,point.stage.getD 0⟩
        c := c.add n.id site
        if n.kind == "condition" then
          if let some e := term then
            let tests := c.conditionTests[n.id]?.getD #[]
            c := {c with conditionTests := c.conditionTests.insert n.id (tests.push (site,e))}
  for page in menuPages do
    for m in page.menus ++ page.referencedMenus do
      let pos ← atLine p (← sceneId m.scene) m.menuLine
      let some (.menu _ opts) := (p.fetch pos).map Instr.op | throw s!"{m.id}: expected menu"
      let mut context ← m.scope.mapM (sourceGuard p)
      let mut required ← (m.additionalScope.getD #[]).mapM (sourceGuard p)
      for write in m.dateWrites.getD #[] do
        let source ← atLine p (← sceneId write.scene) write.line
        let some (.set k (.lit value)) := (p.fetch source).map Instr.op
          | throw s!"{m.id}: expected a calendar assignment at {write.scene}:{write.line}"
        required := required.push (.bin .eq (.read k) (.lit value),true)
      for g in required do context := requireGuard context g
      let round ← m.round.mapM fun r => do
        let reset ← atLine p pos.scene r.resetLine
        let some (.set k (.lit 0)) := (p.fetch reset).map Instr.op | throw s!"{m.id}: missing round-counter reset"
        return (Expr.bin .eq (.read k) (.lit r.count),true)
      if let some counter := round then
        context := requireGuard context counter
      if m.role == "live-choice" then
        unless m.scriptMenuId == scriptKey pos.scene m.menuLine do throw s!"{m.id}: invalid game menu key"
        covered := covered.insert pos
        if let some variants := m.variants then
          unless (variants.filter (·.active)).size == 1 do throw s!"{m.id}: expected one active variant"
          for v in variants do
            match actual.filter (fun site => site.cursor.scene == pos.scene && exactOptions site.choices v.choices) with
            | #[site] =>
              unless v.active == (site.cursor == pos) do throw s!"{m.id}: variant {v.id} position changed"
              covered := covered.insert site.cursor
              if !v.active then c := c.add m.parentId ⟨site.cursor,none,none,context,0⟩
            | _ => throw s!"{m.id}: no unique game menu for variant {v.id}"
        c := c.add m.parentId ⟨pos,none,none,context,0⟩
        for index in [:opts.size] do
          match m.choices.filter (·.index == index) with
          | #[choice] =>
            if let some n := choice.nodeId then
              c := {c with menuPairs := c.menuPairs.push (m.parentId,n)}
            else unless choice.extra == some true && choice.outcome.isSome do
              throw s!"{m.id}: unmapped game option {index}"
          | #[] => throw s!"{m.id}: missing game option {index}"
          | _ => throw s!"{m.id}: duplicate game option {index}"
      for ch in m.choices do
        let some opt := opts[ch.index]? | throw s!"{m.id}: absent option {ch.index}"
        if let some expected := ch.serial then
          let some sn := expected.toNat? | throw s!"{m.id}: malformed serial"
          unless opt.serial == some sn do throw s!"{m.id}: option serial changed"
        else
          unless ch.line == some opt.line do throw s!"{m.id}: missing choice source"
        let some n := ch.nodeId | continue
        if m.role == "live-choice" then
          c := c.add n ⟨pos,some (.choose ch.index),none,context,0⟩
        else
          let old := c.historyChoices[n]?.getD #[]
          c := {c with historyChoices := c.historyChoices.insert n (old.push (pos,ch.index))}
    for m in page.hiddenMenus do
      let sc ← sceneId m.scene
      let some site := actual.find? (fun x => x.cursor.scene == sc && x.line == m.menuLine)
        | throw s!"{m.scriptMenuId}: missing hidden game menu"
      unless m.scriptMenuId == scriptKey sc site.line && exactOptions site.choices m.choices do
        throw s!"{m.scriptMenuId}: hidden choices differ from source"
      if hidden.contains site.cursor then throw s!"duplicate hidden menu {m.scriptMenuId}"
      hidden := hidden.insert site.cursor
      if let some parent := m.parentId then
        let #[live] := page.menus.filter (·.parentId == parent) | throw s!"{parent}: missing logical menu"
        unless live.choices.map (·.nodeId) == m.choices.map (·.nodeId) do
          throw s!"{m.scriptMenuId}: choices do not match the linked menu"
        c := c.add parent ⟨site.cursor,none,none,none,0⟩
        for choice in m.choices do
          let some id := choice.nodeId | throw s!"{m.scriptMenuId}: missing logical option"
          c := c.add id ⟨site.cursor,some (.choose choice.index),none,none,0⟩
  for site in actual do
    if hidden.contains site.cursor == covered.contains site.cursor then
      throw s!"{scriptKey site.cursor.scene site.line}: expected one visible or hidden menu mapping"
  -- Physical menus can appear in more than one chapter. Apply the route
  -- requirement to every observation, including dates and historical tests.
  for chapter in book do
    let some guard := chapter.scope | continue
    let context ← sourceGuard p guard
    for n in chapter.nodes do
      let qualify := fun (o : Observation) => {o with scope := requireGuard o.scope context}
      if let some tests := c.conditionTests[n.id]? then
        c := {c with conditionTests := c.conditionTests.insert n.id (tests.map fun (o,e) => (qualify o,e))}
      if let some sites := c.goals[n.id]? then
        let qualifiedSites := sites.map qualify
        c := {c with goals := c.goals.insert n.id qualifiedSites}
  return cacheCards c book

def objectives (c : Catalog) (ids : List String) : R (List (List Observation)) := do
  let mut paths := [[]]
  for id in ids do
    let some atNode := c.goals[id]? | throw s!"missing source anchor for {id}"
    paths := paths.flatMap fun path => atNode.toList.flatMap fun o => Id.run do
      let prev :: rest := path | return [[o]]
      let separate := o :: path
      if prev.cursor != o.cursor || prev.order > o.order ||
          (prev.action.isSome && o.action.isSome && prev.action != o.action) then return [separate]
      if prev == o then return [path,separate]
      if prev.order == o.order && (prev.branch.isSome || o.branch.isSome) then return [separate]
      let prerequisites := prev.scope.toList ++ prev.branch.toList ++ o.scope.toList
      let guardExpr := prerequisites.foldl (fun acc (e,b) =>
        Expr.bin .and acc (.bin (if b then .ne else .eq) e (.lit 0))) (.lit 1)
      let combined := {o with
        action := o.action.orElse (fun _ => prev.action)
        scope := if prerequisites.isEmpty then none else some (guardExpr,true)}
      return [combined :: rest,separate]
  return paths.map List.reverse

deriving instance DecidableEq for Code, SceneEntry, Scene

private def baseGraph := buildGraph program #[]

def search (p : Program) (goals : List Observation) (start : Path := {}) (budget := 500000) :
    R (Certificate × Path) := do
  let shared := sameView id p.sceneList program.sceneList && goals.all fun o =>
    (baseGraph.nodes[baseGraph.vertex o.cursor]?).any (·.pos == o.cursor)
  let graph := if shared then baseGraph else buildGraph p goals.toArray
  match findPath p graph start goals.toArray budget with
  | .found path cut =>
    let actions := expand path.moves
    let cert := Certificate.mk start.state.names (actions.take cut) (actions.drop cut) path.state
    unless checkCertificate p goals cert do throw "candidate failed replay from the title"
    return (cert,path)
  | .limit n stage => throw s!"search budget reached at {n} states, before observation {stage+1}/{goals.length}"
  | .exhausted => throw "no candidate from this checkpoint"

def returnToTitle (p : Program) (initial : Path) : R Path := do
  let mut path := initial
  let mut steps := 0
  while path.state.cursor.isSome do
    let some c := path.state.cursor | break
    let some ins := p.fetch c | throw "unexpected EOF before title"
    -- An enabled system menu returns at the first legal interrupt. Without it,
    -- one jump still crosses the whole narration leaf and is charged its steps.
    let (next,cost) ← match ins.op with
      | .nar _ =>
        if path.state.syscomEnabled then
          let some next := path.step p .interrupt | throw "invalid return to title"
          pure (next,1)
        else
          let room := p.narrationRoom c
          if room > 0 then pure (path.afterNarrations c room,room) else
            let some next := path.step p .advance | throw "invalid return to title"
            pure (next,1)
      | .menu .. =>
        let some next := path.step p (if path.state.syscomEnabled then .interrupt else .choose 0)
          | throw "invalid return to title"
        pure (next,1)
      | .dialog _ | .skillInput _ =>
        let some next := path.step p (.answer true) | throw "invalid return to title"
        pure (next,1)
      | _ =>
        let some next := path.step p .advance | throw "invalid return to title"
        pure (next,1)
    path := next
    steps := steps+cost
    if steps > 100000 then throw "no title return in the selected continuation"
  return path

def writeSites (p : Program) (slot : Slot) : List Observation := Id.run do
  let mut sites := #[]
  for sc in p.scenes do
    let code := sc.code
    for pc in [:code.size] do
      if let .set r _ := code[pc]!.op then
        if r == slot then sites := sites.push ⟨⟨sc.id,pc⟩,some .advance,none,none,0⟩
  return sites.toList

def gain (p : Program) (start : Path) (flag : Nat) : R Path := do
  let slot := Slot.mk .g flag
  if start.state.regs.read slot == 1 then return start
  let coordinates : List (Nat × Nat) := match flag with
    | 1 => [(6421,379),(424,43),(6425,2109),(6426,2232),(6430,6006)]
    | 2 => [(1418,498),(6421,379),(424,43),(6425,2109),(6426,36),(6444,470),(1426,2626)]
    | 31 => [(7500,786),(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583),(2511,1478)]
    | 3 => [(2421,1120),(2422,447),(2422,1835),(424,160),(2428,252),(2510,583)]
    | 4 => [(3422,1149),(3423,747),(424,908),(3426,1509),(3430,1020)]
    | 5 => [(4415,382),(4417,907),(4418,1180),(4420,1060),(424,187),(4513,1810)]
    | 6 | 30 => [(5421,675),(424,1105),(5428,874)]
    | 9 => [(424,1040)]
    | 12 => [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326)]
    | 15 => [(6421,379),(424,43),(6425,2109),(6426,2232),(6429,543),(6444,775)]
    | _ => []
  let waypoints ← coordinates.mapM fun (sc,line) => do
    return Observation.mk (← atLine p sc line) none none none 0
  let mut attempts := #[]
  for site in writeSites p slot do
    match search p (waypoints ++ [site]) start with
    | .ok (_,path) =>
      let mut last := path
      -- These lights occur before the associated route clear in the same run.
      if flag == 31 || flag == 30 then
        let clear := if flag == 31 then 3 else 6
        for ending in writeSites p ⟨.g,clear⟩ do
          if let .ok (_,done) := search p [ending] path then
            last := done
            break
      let t ← returnToTitle p last
      if t.state.regs.read slot == 1 then return t
      attempts := attempts.push s!"{repr site.cursor}: title value {t.state.regs.read slot}"
    | .error why => attempts := attempts.push s!"{repr site.cursor}: {why}"
  throw s!"no verified title checkpoint for G{flag} ({String.intercalate ", " attempts.toList})"

def unlockAfterStory (p : Program) : IO Path := do
  let mut seed := ({} : Path)
  for i in [1,2,13,31,3,4,5,30,6,9,12,15] do
    seed ← IO.ofExcept (gain p seed i)
    IO.println s!"Reached title with G{i}, mode {seed.state.regs.read ⟨.g,1007⟩}"
  let (_,entered) ← IO.ofExcept (search p [⟨⟨6800,0⟩,some .advance,none,none,0⟩] seed)
  return entered

def commonEndings (p : Program) : IO (Array Path) := do
  let prompts : List (List (Nat × Nat)) := [
    [(426,876)], [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326),(7600,3325)],
    [(3422,1149),(3423,747),(424,908),(3426,1712)], [(3422,1149),(3423,747),(424,908),(3425,695)],
    [(7600,272),(7600,785),(7600,1130),(7600,1380),(425,326),(7600,7857)],
    [(5421,675),(424,1105),(5428,874),(5430,3812)], [(5421,675),(424,1105),(5428,874),(5430,4171)]]
  let mut found := #[]
  for route in prompts do
    let goals ← IO.ofExcept <| route.mapM fun (sc,line) => do
      return Observation.mk (← atLine p sc line) (some .advance) none none 0
    let (_,path) ← IO.ofExcept (search p goals)
    unless path.state.cursor == some ⟨444,0⟩ do throw (IO.userError "expected the common ending entry")
    found := found.push path
  return found

def sectionCards (c : Catalog) (chapter : Guide.Section) : List Observation :=
  (cardsFor c chapter).observations

def sitesFor (c : Catalog) (id : String) : Array CardSite :=
  match c.nodes[id]? with
  | none => #[]
  | some n => (c.goals[id]?.getD #[]).map (mappedSite c n)

/-- The untrusted search can combine two simultaneous goals. Re-identify both
endpoints with their real choice histories on the checked interval. -/
def checkEndpoints (p : Program) (c : Catalog) (src dst : String) (cert : Certificate) := Id.run do
  unless checkCertificate p [] cert do return false
  let some (s,m) := withHistory p {names := cert.names} {} cert.history | return false
  let a :: _ := cert.actions | return false
  let first := (sitesFor c src).filter (fun o => o.matches s a m)
  if first.isEmpty then return false
  let some (t,n) := withHistory p s m cert.actions.dropLast | return false
  let some last := cert.actions.getLast? | return false
  let final := (sitesFor c dst).filter (fun o => o.matches t last n)
  if cert.actions.length == 1 && src != dst && c.sectionsByNode[src]? == c.sectionsByNode[dst]? then
    return first.any fun x => final.any fun y => x.site.order < y.site.order
  return !final.isEmpty

/-- A badge labels its attached entry. Only a query for the attachment itself
uses the badge as an endpoint. Gameplay successors go through the entry. -/
def sectionIndex (c : Catalog) (ch : Guide.Section) (attachment : Option (String × String) := none) :
    CardIndex :=
  let data := cardsFor c ch
  (attachment.bind (data.attachments[·]?)).getD data.standard

def missingCards (c : Catalog) (chapter : Guide.Section) : Array String :=
  (cardsFor c chapter).missing

def directCoverage (c : Catalog) (chapter : Guide.Section) (a b : Observation) (singleStep := true) : Bool :=
  (singleStep && a.cursor == b.cursor && a.order == 0 && b.order == 1) || (missingCards c chapter).isEmpty

/-- Validate an interval from an already replayed history. The mapped segment
returns its actual endpoint. In a partially mapped chapter only the original
single-step direct-coverage exception can establish the edge. -/
def edgeTarget (p : Program) (c : Catalog) (ch : Guide.Section) (src dst : String)
    (idx : CardIndex) (names : NameMode) (start : State) (mem : Choices)
    (actions : List Action) : Option State :=
  if validProfile p names && Epoch.sameRun.permits actions then
    (mappedSegment p idx src dst start mem actions).filter fun target =>
      let data := cardsFor c ch
      data.missing.isEmpty || ((c.goals[src]?.getD #[]).any fun a =>
        (c.goals[dst]?.getD #[]).any fun b =>
          (actions.length == 1 && a.cursor == b.cursor && a.order == 0 && b.order == 1) &&
          directRun p data.observations a b start actions == some target)
  else none

def acceptsEdge (p : Program) (c : Catalog) (ch : Guide.Section) (src dst : String)
    (idx : CardIndex) (cert : Certificate) : Bool :=
  ((withHistory p {names := cert.names} {} cert.history).bind fun (s,m) =>
    edgeTarget p c ch src dst idx cert.names s m cert.actions) == some cert.target

/-- The shared-start checker makes exactly the mapped and direct decisions
of the individual certificate checkers, including incomplete chapters. -/
theorem acceptsEdge_eq_checks (p : Program) (c : Catalog) (ch : Guide.Section) (src dst : String)
    (idx : CardIndex) (cert : Certificate) :
    acceptsEdge p c ch src dst idx cert = (checkMapped p idx src dst cert &&
      ((missingCards c ch).isEmpty || (c.goals[src]?.getD #[]).any fun a =>
        (c.goals[dst]?.getD #[]).any fun b =>
          directCoverage c ch a b (cert.actions.length == 1) &&
          checkDirect p (sectionCards c ch) a b cert)) := by
  have mapped : checkMapped p idx src dst cert =
      (validProfile p cert.names && Epoch.sameRun.permits cert.actions &&
       ((withHistory p {names := cert.names} {} cert.history).bind fun (s,m) =>
         mappedSegment p idx src dst s m cert.actions) == some cert.target) := by
    rw [checkMapped_eq_once]; rfl
  cases hist : withHistory p {names := cert.names} {} cert.history with
  | none => simp [acceptsEdge,mapped,hist]
  | some pair =>
    obtain ⟨s,m⟩ := pair
    cases policy : validProfile p cert.names && Epoch.sameRun.permits cert.actions <;>
      simp [acceptsEdge,edgeTarget,mapped,hist,policy]
    cases run : mappedSegment p idx src dst s m cert.actions with
    | none => simp [run]
    | some t =>
      by_cases endpoint : t = cert.target
      · subst t
        have ok : checkMapped p idx src dst cert = true := by simp [mapped,policy,hist,run]
        have valid : checkCertificate p [] cert = true := by
          simp only [checkMapped,Bool.and_eq_true] at ok
          exact ok.1
        cases complete : (cardsFor c ch).missing.isEmpty <;>
          simp [run,Option.filter,missingCards,directCoverage,complete,checkDirect,valid,
            withHistory_replay hist,sectionCards]
        apply Bool.eq_iff_iff.mpr
        split <;> simp_all
      · simp [run,Option.filter,endpoint]
        split <;> simp_all

def directEdge (p : Program) (c : Catalog) (chapter : Guide.Section) (src dst : String)
    (seed : Path := {}) (budget := 500000) : R Certificate := do
  let candidates ← objectives c [src,dst]
  let idx := sectionIndex c chapter (some (src,dst))
  let sources := c.goals[src]?.getD #[]
  let targets := c.goals[dst]?.getD #[]
  unless sources.any (fun a => targets.any (fun b => directCoverage c chapter a b)) do
    throw s!"incomplete intermediate card coverage in {chapter.sectionId}"
  if let some pos := seed.state.cursor then
    for b in targets do
      let action := b.action.getD .advance
      if b.cursor == pos && b.matches seed.state action && sources.any (·.matches seed.state action) then
        if let some t := transition p seed.state action then
          let cert := Certificate.mk seed.state.names (expand seed.moves) [action] t
          if acceptsEdge p c chapter src dst idx cert then return cert
  for goals in candidates do
    if let .ok (cert,_) := search p goals seed budget then
      if acceptsEdge p c chapter src dst idx cert then return cert
  throw s!"no direct successor witness for {src} → {dst}"

def missingMenuEdges (c : Catalog) (book : Array Guide.Section) : Array (String × String) :=
  let edges := Std.HashSet.ofList <| book.toList.flatMap fun chapter =>
    chapter.edges.toList.map fun e => (e.fromId,e.to)
  c.menuPairs.filter (!edges.contains ·)

def checkLightArm (shared joined : Path) (index : Nat) : R Unit := do
  let endRegs := joined.state.regs
  let orbs := shared.state.regs.read ⟨.g,0⟩
  let debit := if orbs > 0 then (index : Int) else 0
  unless endRegs.read ⟨.f,26⟩ == index && endRegs.read ⟨.f,29⟩ == index &&
      endRegs.read ⟨.g,32⟩ == debit && endRegs.read ⟨.g,0⟩ == orbs - debit do
    throw s!"6428:4542 option {index} lost its event or light outcome at the next-day join"

def lightArmsAt (p : Program) (shared : Path) : R (Array Path) := do
  let joinPoint ← atLine p 6429 569
  let mut results := #[]
  for index in [0,1] do
    let some chosen := shared.step p (.choose index) | throw "illegal hidden choice"
    let (_,joined) ← search p [⟨joinPoint,none,none,none,0⟩] chosen
    checkLightArm shared joined index
    results := results.push joined
  return results

/-- Both arms are replayed from the very same legal state before the hidden
strategy menu. Compare the event and inventory after reaching #GROUND. -/
def hiddenLightPathsFrom (p : Program) (setup : Path) : R (Array Path) := do
  let flags := setup.state.regs
  unless flags.read ⟨.g,2⟩ == 1 && flags.read ⟨.g,32⟩ == 0 do
    throw "light comparison requires the Fuko clear before the first spend"
  let waypoints ← [(6421,379),(423,1912),(424,43),(6425,2109),(6426,2232),(6428,4542)].mapM
    fun (sc,line) => do return Observation.mk (← atLine p sc line) none none none 0
  let (_,sample) ← search p waypoints setup
  let moves := expand sample.moves
  let before := moves.dropLast
  let some start := replay p {} before | throw "invalid hidden-menu checkpoint"
  let shared := Path.mk start (before.foldl (fun ms a => push ms a) [])
  lightArmsAt p shared

def hiddenLightPaths (p : Program) : R (Array Path) := do
  hiddenLightPathsFrom p (← gain p (← gain p {} 2) 4)

def hiddenLightTest (p : Program) : R Unit := do discard (hiddenLightPaths p)

set_option compiler.extract_closed false in
def historyTest (sections : Array Guide.Section) (pages : Array Guide.Page) : IO Unit := do
  let p := program
  let c ← IO.ofExcept (catalog p sections pages)
  let opts ← IO.ofExcept (objectives c ["p1_box_8_0","p1_box_12_1"])
  let first := opts.head!
  let start ← IO.ofExcept (gain p {} 20)
  let (cert,_) ← IO.ofExcept (search p first start)
  let crossed := {cert with history := [], actions := cert.history ++ cert.actions}
  unless !checkCertificate p first crossed do throw (IO.userError "same-run checker accepted a restart")
  let (choiceA,_) ← IO.ofExcept (search p [first[0]!])
  let aEnd : Path := ⟨choiceA.target, (choiceA.history ++ choiceA.actions).foldl (fun ms a => push ms a) []⟩
  let again ← IO.ofExcept (returnToTitle p aEnd)
  let alternative := { first[0]! with action := some (.choose 1) }
  let (_,bEnd) ← IO.ofExcept (search p [alternative] again)
  let ab := expand bEnd.moves
  let spanning := Certificate.mk .steamDefault choiceA.history (ab.drop choiceA.history.length) bEnd.state
  unless checkCertificate p [first[0]!,alternative] spanning .acrossRuns &&
      !checkCertificate p [first[0]!,alternative] spanning .sameRun do
    throw (IO.userError "mutually exclusive choices spliced by a title return")
  let chapter ← IO.ofExcept <| (sections.find? (·.sectionId == "public/1")).elim (.error "missing section") pure
  let cards := sectionCards c chapter
  if checkDirect p cards first[0]! first[1]! cert then
    throw (IO.userError "intervening condition accepted as a direct successor")
  for (src,dst) in [("p1_box_6_0","p1_box_7_0"),("p1_box_7_0","p1_box_8_0"),
      ("p1_box_9_0","p1_box_10_1")] do
    discard <| IO.ofExcept (directEdge p c chapter src dst)
  for (src,dst) in [("p1_box_6_0","p1_box_8_0"),("p1_box_8_0","p1_box_10_1")] do
    if (directEdge p c chapter src dst).isOk then throw (IO.userError s!"skipped parent between {src} and {dst}")
  let unbound := {chapter with nodes := chapter.nodes.map fun n =>
    if ["p1_box_9_0","p1_box_10_1"].contains n.id then {n with scriptPoints := none} else n}
  let incomplete ← IO.ofExcept (catalog p (sections.map fun ch =>
    if ch.sectionId == chapter.sectionId then unbound else ch) pages)
  if (directEdge p incomplete unbound "p1_box_8_0" "p1_box_13_0").isOk then
    throw (IO.userError "unbound intermediate cards permitted a fictitious direct edge")
  let removed := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p1_box_7_0" && e.to == "p1_box_8_0")}
  unless missingMenuEdges c sections == #[] &&
      missingMenuEdges c removed == #[("p1_box_7_0","p1_box_8_0")] do
    throw (IO.userError "missing menu successor was not detected")
  let deleted := sections.map fun ch => {ch with edges := ch.edges.filter fun e =>
    !(e.fromId == "p1_box_7_0" && e.to == "p1_box_8_1")}
  let truncated := pages.map fun page => {page with menus := page.menus.map fun m =>
    if m.id == "1:p1_box_7_0:0414:697" then {m with choices := m.choices.filter (·.index != 1)} else m}
  if (catalog p deleted truncated).isOk then
    throw (IO.userError "removing both the game option mapping and its guide edge passed")
  IO.println s!"Rap path: {cert.history.length} setup steps, {cert.actions.length} in one run."

end Clannad.Verify
