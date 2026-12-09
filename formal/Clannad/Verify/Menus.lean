import Clannad.Hidden
import Clannad.Verify.Persistent

namespace Clannad.Verify
open Generated Solver Lean

private structure BranchVisit where
  prefixMoves : List Action
  action : Action
  arity : Nat

/-- Consume only the suffix actually recorded after this reachable prefix. -/
private def savedArm (p : Program) (root : Path) (moves : Moves) (stop : ArmStop)
    (marker : Option Cursor) (throughStop : Bool) : Option (Arm × List BranchVisit) := Id.run do
  let mut arm : Arm := ⟨root,[],none⟩
  let mut visits := []
  let mut decisions := []
  for (a,n) in moves do
    let mut left := n
    while left > 0 do
      let reached := stop.matches arm.path.state
      if reached && !throughStop then return some (arm,visits)
      let some pos := arm.path.state.cursor | return none
      if a == .advance then
        let boundary := if reached then 1 else stop.room pos left
        let skip := min boundary (p.narrationRoom pos)
        if skip > 0 then
          arm := arm.afterNarrations pos skip marker
          if reached then return some (arm,visits)
          left := left-skip
          continue
      let some ins := p.fetch pos | return none
      let arity := match ins.op with
        | .menu _ opts => opts.size
        | .dialog _ | .skillInput _ => 2
        | _ => 0
      if a == .interrupt || (a matches .enter _) then return none
      if arity > 0 then
        visits := ⟨decisions,a,arity⟩ :: visits
        decisions := a :: decisions
      let some path := arm.path.step p a | return none
      let choices := match a with | .choose i => (pos,i)::arm.decisions | _ => arm.decisions
      let suffix := if marker == some pos then some [pos] else arm.suffix.map (pos :: ·)
      arm := ⟨path,choices,suffix⟩
      left := left-1
      if reached then return some (arm,visits)
  if !throughStop && stop.matches arm.path.state then return some (arm,visits)
  return none

def savedArms (p : Program) (corpus : Corpus) (root : Path) (stop : ArmStop)
    (marker : Option Cursor) (exhaustive := true) (throughStop := false) : R (Array Arm) := do
  let mut arms := #[]
  let mut unique : Std.HashSet (List Action) := {}
  let mut branches : Std.HashMap (List Action) (Std.HashSet Action × Nat) := {}
  for trace in corpus.traces do
    let some suffix := trace.afterPrefix root | continue
    let some (arm,visits) := savedArm p root suffix stop marker throughStop | continue
    let key := visits.map (·.action)
    if unique.contains key then continue
    unique := unique.insert key
    arms := arms.push arm
    for visit in visits do
      let (seen,_) := branches[visit.prefixMoves]?.getD ({},0)
      branches := branches.insert visit.prefixMoves (seen.insert visit.action,visit.arity)
  if arms.isEmpty || (exhaustive && branches.toList.any (fun (_,seen,arity) => seen.size != arity)) then
    throw "saved corpus is missing a completed arm from the shared checkpoint"
  return arms

/-- A missing strategy inventory becomes explicit gaps. Any real ERROR row is
kept as-is: it closes the gate so the shared 6428 checkpoint cannot turn an
unchecked hidden menu into a PASS. -/
def strategyGate (results : Array Finding) (empty : Bool) : Array Finding × Bool :=
  let results := if results.isEmpty then
    #[false,true].map fun i => finding "hiddenOutcome"
      (s!"6429/light/{!empty && i}/meeting/{i}" ++ (if empty then "/empty" else ""))
      "EVIDENCE_GAP" "no checked strategy fork with the required inventory" none
    else results
  (results,results.all (·.status == "PASS"))

private def savedLightArms (p : Program) (db : Corpus) (root : Path) : R (Array Path) := do
  let joinPoint ← atLine p 6429 569
  let arms ← savedArms p db root (.cursors [joinPoint]) none false true
  [0,1].toArray.mapM fun i => do
    let some arm := arms.find? (fun a => a.decisions.getLast?.map Prod.snd == some i &&
      (checkLightArm root a.path i).isOk) | throw "missing strategy arm in saved corpus"
    return arm.path

structure Downstream where
  groups : Std.HashSet (Nat × Nat) := {}
  seen : Std.HashSet (Cursor × Nat) := {}
  strategies : Std.HashMap Bool (Array Finding) := {}
  second : Option Finding := none
  partners : Std.HashMap String (Array Nat) := {}
  deriving Inhabited

def downstream (p : Program) (graph : Graph) (c : Catalog) (book : Array Guide.Section)
    (menuPages : Array Guide.Page) (idx : Tags) (initial : Corpus) (discoverArms : Bool)
    (needMenus needLights : Bool) (previous : Downstream := {}) : IO (Corpus × Downstream × Array Finding) := do
  let mut db := initial
  let mut cache := previous
  let hidden := if needMenus then menuPages.flatMap (·.hiddenMenus) else #[]
  let requiresScene := fun sc => hidden.any fun m => (sceneId m.scene).toOption == some sc
  let mut rows := #[]
  let replayArms : ArmReplay := if discoverArms then fun start stop marker => walkArms p start stop marker else fun root stop marker =>
    savedArms p initial root stop marker
  let mut groups : Array ((Nat × Nat) × (Path → R (Array Arm))) := #[
    ((7500,1243),fun root => misaeArmsAt p root replayArms),((555,283),fun root => bookArmsAt p root replayArms)]
  for join in localJoins do
    groups := groups.push (join.position,fun path => do
      let next ← atLine p join.nextMenu.1 join.nextMenu.2
      let arms ← replayArms path (.cursors [next]) none
      localAgreement p graph c join arms
      return arms)
  for ((sc,line),check) in groups do
    if cache.groups.contains (sc,line) || !requiresScene sc then continue
    let pos ← IO.ofExcept (atLine p sc line)
    for path in db.atSite pos do
      let .ok arms := check path | continue
      for arm in arms do
        if discoverArms then db ← IO.ofExcept (db.add p idx arm.path)
      -- The complete same-root arm group supports every menu in it, including
      -- an arm which is not itself a displayed guide option.
      for arm in arms do
        for opt in arm.decisions do
          cache := {cache with seen := cache.seen.insert opt}
      cache := {cache with groups := cache.groups.insert (sc,line)}
      break
  let strategy ← IO.ofExcept (atLine p 6428 4542)
  let mut checkedStrategy := true
  for empty in [true,false] do
    unless needLights || requiresScene 6428 do break
    if let some previous := cache.strategies[empty]? then
      rows := rows ++ previous
      continue
    let mut results := #[]
    for path in db.atSite strategy do
      let regs := path.state.regs
      unless regs.read ⟨.g,2⟩ == 1 && regs.read ⟨.g,32⟩ == 0 &&
          (regs.read ⟨.g,0⟩ == 0) == empty do continue
      let .ok arms := (if discoverArms then lightArmsAt p path
        else savedLightArms p initial path) | continue
      for arm in arms do
        if discoverArms then db ← IO.ofExcept (db.add p idx arm)
      for (i,arm) in arms.toList.enum do
        let f := outcomeFinding p c book arm 6429 (!empty && i == 1) (i == 1)
        results := results.push {f with id := f.id ++ (if empty then "/empty" else "")}
      break
    let (groupRows,checked) := strategyGate results empty
    if checked then
      cache := {cache with strategies := cache.strategies.insert empty results}
    else checkedStrategy := false
    rows := rows ++ groupRows
  if checkedStrategy && requiresScene 6428 then
    -- Both inventory groups share this checkpoint. A fully checked pair is
    -- enough to gate its hidden menus; no trace provenance is retained.
    cache := {cache with seen := (cache.seen.insert (strategy,0)).insert (strategy,1)}
  if needLights then
    let second := match cache.second with
      | some row => row
      | none => secondLightFinding p c book db
    rows := rows.push second
    if second.status == "PASS" then cache := {cache with second := some second}
  let menus := gameMenus p
  for page in menuPages do
    unless needMenus do break
    for m in page.hiddenMenus do
      let pos ← IO.ofExcept (atLine p (← IO.ofExcept (sceneId m.scene)) m.menuLine)
      for opt in m.choices do
        let key := s!"{m.scriptMenuId}/{opt.index}"
        rows := rows.push (if cache.seen.contains (pos,opt.index) then
          finding "hiddenMenu" key "PASS"
            "checked the downstream branches from a shared legal prefix" none
          else finding "hiddenMenu" key "EVIDENCE_GAP"
            "no checked downstream comparison for this menu arm" none)
    for m in page.menus do
      for v in m.variants.getD #[] do
        let sc ← IO.ofExcept (sceneId m.scene)
        let key := m.scriptMenuId ++ "/" ++ v.id
        let mut proved := cache.partners[key]?.getD #[]
        if proved.isEmpty then
          if let #[site] := menus.filter (fun x => x.cursor.scene == sc && exactOptions x.choices v.choices) then
            for path in db.atSite site.cursor do
              let .ok arms := partnerArmsAt p site v path replayArms | continue
              for arm in arms do
                if discoverArms then db ← IO.ofExcept (db.add p idx arm.path)
              for arm in arms do proved := proved.push arm.decisions.head!.2
              cache := {cache with partners := cache.partners.insert key proved}
              break
        for opt in v.choices do
          let key := s!"{v.id}/{opt.index}"
          rows := rows.push (if proved.contains opt.index then
            finding "partner" key "PASS"
              "checked the final shot and route dispatch" none
          else finding "partner" key "EVIDENCE_GAP"
            "no checked dispatch from this roster" none)
  return (db,cache,rows)

def menuFindings (menus : Array GameMenu) (corpus : Corpus) : Array Finding := Id.run do
  let mut rows := #[]
  for m in menus do
    for i in [:m.choices.size] do
      let id := s!"{scriptKey m.cursor.scene m.line}/{i}"
      rows := rows.push (if corpus.seenChoices.contains (m.cursor,i) then
        finding "menuOption" id "PASS"
          "executed the physical option from a reachable prefix" none
      else finding "menuOption" id "EVIDENCE_GAP"
        "mapped physical option not observed in legal replays" none)
  return rows

end Clannad.Verify
