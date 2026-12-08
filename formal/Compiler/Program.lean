import Compiler.Scene

namespace Compiler
open Clannad

def atLine (rows : Array Line) (n : Nat) : Result String := do
  let some l := rows.find? (·.no == n) | throw s!"missing source line {n}"
  return l.src

/-- Bind the two button cases and the redraw guards to the audited title source. -/
def titleData (d : Defs) (rows : Array Line) : Result (Array Entry × Slot × Array Promotion) := do
  let mut entries := #[]
  for (button,n) in [("newgame",552),("afterstory",580)] do
    let prior := (rows.filter (fun l => l.no < n && l.src.startsWith "case(")).back?
    unless prior.map (compact ·.src) == some ("case(@btn_" ++ button ++ ")") do throw "title case mismatch"
    let call := (← atLine rows n).toLower
    unless call.startsWith "farcall(\"seen" do throw "bad title target"
    let some id := ((inside call).dropRight 1 |>.drop 5).toNat? | throw "bad title scene"
    let cond ← if button == "newgame" then pure (.lit 1) else do
      let x ← predicate ⟨d,0,#[],"",{}⟩ ((← atLine rows 764).dropRight 1)
      let y ← predicate ⟨d,0,#[],"",{}⟩ ((← atLine rows 974).dropRight 1)
      unless x == y do throw "after story display/select guards disagree"
      pure x
    entries := entries.push ⟨n,id,cond⟩
  let mode ← slot d "＠タイトル＿モード"
  let mut promotions := #[]
  for (outer,first,last,writeLine) in [(828,830,839,841),(844,846,857,859),(862,864,864,865)] do
    let ctx := Context.mk d 0 #[] "" {}
    let gate ← predicate ctx ((← atLine rows outer).dropRight 1)
    let inner ← if first == last then predicate ctx ((← atLine rows first).dropRight 1)
      else expr d (String.join ((rows.filter (fun l => first ≤ l.no && l.no ≤ last)).map (·.src)).toList)
    let cond ← if outer == 862 then do pure (Expr.bin .and (← predicate ctx ((← atLine rows 863).dropRight 1)) inner) else pure inner
    let some (.set dest (.lit level)) ← assign d (← atLine rows writeLine) | throw "bad title assignment"
    unless dest == mode do throw "title promotion targets another register"
    promotions := promotions.push ⟨writeLine,.bin .and gate cond,level⟩
  return (entries,mode,promotions)

abbrev Labels := Std.HashMap (Nat × String) Nat

def link (chunks : Array (Nat × Chunk)) : Result (Array Scene) := do
  let mut labels : Labels := {}
  for (id,code) in chunks do
    let mut pc := 0
    for (_,a) in code do
      match a with
      | .mark tag =>
        if labels.contains (id,tag) then throw s!"seen{id}: duplicate label {tag}"
        labels := labels.insert (id,tag) pc
      | _ => pc := pc + 1
  let find := fun id tag => (labels[(id,tag)]?).elim (.error s!"unresolved seen{id} {tag}") .ok
  chunks.mapM fun (id,chunk) => do
    let mut code := #[]
    let mut entryPoints := #[]
    for (line,a) in chunk do
      let op ← match a with
        | .ins op => pure op
        | .mark tag => do
          if tag.startsWith "#z" then
            if let some n := (tag.drop 2).toNat? then entryPoints := entryPoints.push ⟨n,line,code.size⟩
          continue
        | .branch cond tag => pure (.test cond (← find id tag))
        | .transfer call dest tag => do
          let pc ← find dest tag
          pure (if call then .call dest pc else if id == dest then .go pc else .jump dest pc)
      code := code.push (Instr.mk line op)
    return ⟨id,entryPoints,.flat code⟩

def checked {α} (context : String) : Result α → IO α
  | .ok x => pure x
  | .error msg => throw (IO.userError (context ++ ": " ++ msg))

def compile (dir : System.FilePath) : IO Program := do
  let includes ← source (dir / "_CL_forCLANNAD.inc")
  let mut vocabulary : Std.HashSet String := {}
  for file in (← dir.readDir).filter (fun f => f.fileName.toLower.endsWith ".inc") do
    for l in (← source file.path) do
      let parts := pieces l.src
      if ["#define","#macro","#command"].contains parts.head!.toLower && parts.length ≥ 2 then
        vocabulary := vocabulary.insert (commandName parts[1]!)
  let defs := definitions (includes ++ (← source (dir / "_CL_sys01.inc")))
  let defs := {defs with vocabulary}
  let (entries,mode,promotions) ← checked "_system_title" (titleData defs (← source (dir / "_system_title.ss")))
  let files := (← dir.readDir).filter fun f => f.fileName.startsWith "seen" && f.fileName.endsWith ".ss"
  let mut scenes := #[]
  let mut keys := #[]
  let mut buttons : Std.HashMap String Nat := {}
  for f in files.qsort (·.fileName < ·.fileName) do
    let some id := ((f.fileName.drop 4).dropRight 3).toNat? | throw (IO.userError f.fileName)
    let rows ← source f.path
    for l in rows do
      if nameMacro l.src then
        let k := nameKey l.src
        unless keys.contains k do keys := keys.push k
      if id == 9070 && l.src.startsWith "CASE(0)" && has l.src "@mes_str(" then
        let key := (before (after l.src ")") "+=").trim
        let some n := (before (after l.src "@mes_str(") ",").toNat? | throw (IO.userError "button serial")
        buttons := buttons.insert key n
    scenes := scenes.push (id,rows)
  let some special := defs.macros["@名前比較＿苗字名前とコスモ斉藤＆大宇宙太郎が一文字すら合っていない"]?
    | throw (IO.userError "missing name intersection macro")
  let chars := fun (field : String) => String.join <| (special.body.filterMap fun b =>
    if has b (field ++ ".search(\"") then some (before (after b ".search(\"") "\"") else none).toList
  let letters := chars "S[0000]"
  unless !letters.isEmpty && letters == chars "S[0001]" do throw (IO.userError "name intersection sets differ")
  let mut chunks := #[]
  for (id,rows) in scenes do
    let code ← checked s!"seen{id}" (do lower ⟨defs,id,keys,letters,buttons⟩ (← tree rows).toList)
    chunks := chunks.push (id,code)
  return ⟨(← checked "link" (link chunks)).toList,entries,mode,promotions,nameProfiles keys letters⟩

end Compiler
