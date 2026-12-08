import Clannad.Hidden
import Clannad.Verify.Persistent

namespace Clannad.Verify
open Generated Solver Lean

def downstream (p : Program) (c : Catalog) (book : Array Guide.Section)
    (menuPages : Array Guide.Page) (idx : Tags) (initial : Corpus) : IO (Corpus × Array Finding) := do
  let mut db := initial
  let mut seen : Std.HashSet (Cursor × Nat) := {}
  let mut rows := #[]
  let mut groups : Array ((Nat × Nat) × (Path → R (Array Arm))) := #[
    ((7500,1243),misaeArmsAt p),((555,283),bookArmsAt p)]
  for join in localJoins do
    groups := groups.push (join.position,fun path => do
      let next ← atLine p join.nextMenu.1 join.nextMenu.2
      let arms ← walkArms p path (·.cursor == some next)
      localAgreement p c join arms
      return arms)
  for ((sc,line),check) in groups do
    let pos ← IO.ofExcept (atLine p sc line)
    for path in db.atSite pos do
      let .ok arms := check path | continue
      for arm in arms do
        for opt in arm.decisions do seen := seen.insert opt
        db ← IO.ofExcept (db.add p idx arm.path)
      break
  let strategy ← IO.ofExcept (atLine p 6428 4542)
  let mut checkedStrategy := true
  for empty in [true,false] do
    let mut results := #[]
    for path in db.atSite strategy do
      let regs := path.state.regs
      unless regs.read ⟨.g,2⟩ == 1 && regs.read ⟨.g,32⟩ == 0 &&
          (regs.read ⟨.g,0⟩ == 0) == empty do continue
      let .ok arms := lightArmsAt p path | continue
      for (i,arm) in arms.toList.enum do
        let f := outcomeFinding p c book arm 6429 (!empty && i == 1) (i == 1)
        results := results.push {f with id := f.id ++ (if empty then "/empty" else "")}
        db ← IO.ofExcept (db.add p idx arm)
      break
    if results.isEmpty then
      checkedStrategy := false
      for i in [false,true] do
        results := results.push ⟨"hiddenOutcome",s!"6429/light/{!empty && i}/meeting/{i}" ++
          (if empty then "/empty" else ""),"EVIDENCE_GAP","no checked strategy fork with the required inventory",none⟩
    rows := rows ++ results
  if checkedStrategy then seen := (seen.insert (strategy,0)).insert (strategy,1)
  rows := rows.push (secondLightFinding p c book db)
  let menus := gameMenus p
  for page in menuPages do
    for m in page.hiddenMenus do
      let pos ← IO.ofExcept (atLine p (← IO.ofExcept (sceneId m.scene)) m.menuLine)
      for opt in m.choices do
        let key := s!"{m.scriptMenuId}/{opt.index}"
        rows := rows.push (if seen.contains (pos,opt.index) then
          ⟨"hiddenMenu",key,"PASS","checked the downstream branches from a shared legal prefix",none⟩
          else ⟨"hiddenMenu",key,"EVIDENCE_GAP","no checked downstream comparison for this menu arm",none⟩)
    for m in page.menus do
      for v in m.variants.getD #[] do
        let sc ← IO.ofExcept (sceneId m.scene)
        let mut proved := #[]
        if let #[site] := menus.filter (fun x => x.cursor.scene == sc && exactOptions x.choices v.choices) then
          for path in db.atSite site.cursor do
            let .ok arms := partnerArmsAt p site v path | continue
            for arm in arms do
              db ← IO.ofExcept (db.add p idx arm.path)
              proved := proved.push arm.decisions.head!.2
            break
        for opt in v.choices do
          let key := s!"{v.id}/{opt.index}"
          rows := rows.push (if proved.contains opt.index then
            ⟨"partner",key,"PASS","checked the final shot and route dispatch",none⟩
            else ⟨"partner",key,"EVIDENCE_GAP","no checked dispatch from this roster",none⟩)
  return (db,rows)

end Clannad.Verify
