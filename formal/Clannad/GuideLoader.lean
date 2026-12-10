import Clannad.Guide
import Lean.Data.Json.Parser

namespace Clannad
open Lean Guide

private structure Physical where
  scene : String
  menuLine : Nat
  choices : Array Choice
  variants : Option (Array Variant) := none
  visibility : Option String := none
  sectionId : Option String := none
  deriving FromJson

private structure Binding where
  scriptMenuId : String
  role : String
  parentId : String
  choiceNodes : Array (Option String)
  alternateScriptMenuIds : Option (Array String) := none
  scope : Option ScriptGuard := none
  additionalScope : Option (Array ScriptGuard) := none
  dateWrites : Option (Array SourceLine) := none
  round : Option Round := none
  deriving FromJson

private def bindChoices (key : String) (choices : Array Choice) (b : Binding) :
    Except String (Array Choice) := do
  unless choices.size == b.choiceNodes.size do throw s!"{key}: choice binding count mismatch"
  choices.mapM fun c => do
    let some node := b.choiceNodes[c.index]? | throw s!"{key}: invalid choice index {c.index}"
    return {c with nodeId := node}

private def decodeMenus (doc : Json) : Except String Menus := do
  unless (← doc.getObjValAs? Nat "schemaVersion") == 2 do throw "unsupported menu schema"
  let table ← doc.getObjValAs? (RBMap String Physical compare) "menus"
  let bindings ← doc.getObjValAs? (Array Binding) "bindings"
  let mut result : Menus := {}
  let mut alternates : Std.HashMap String Binding := {}
  let mut visible : Std.HashSet String := {}
  for b in bindings do
    let key := b.scriptMenuId
    let some m := table.find? key | throw s!"missing physical menu {key}"
    unless m.visibility.isNone do throw s!"{key}: expected visible menu"
    visible := visible.insert key
    let menu : Menu := {
      scriptMenuId := key, parentId := b.parentId, role := b.role,
      scene := m.scene, menuLine := m.menuLine, choices := ← bindChoices key m.choices b,
      variants := m.variants, scope := b.scope, additionalScope := b.additionalScope,
      dateWrites := b.dateWrites, round := b.round }
    result := {result with bindings := result.bindings.push menu}
    for alt in b.alternateScriptMenuIds.getD #[] do
      unless b.role == "live-choice" && table.contains alt && !alternates.contains alt do
        throw s!"{alt}: invalid alternate for {key}"
      alternates := alternates.insert alt b
  for (key,m) in table.toList do
    if visible.contains key then
      if alternates.contains key then throw s!"{key}: alternate has its own visible binding"
      continue
    unless m.visibility == some "hidden" do throw s!"{key}: missing visible binding"
    let b := alternates[key]?
    unless b.isSome != m.sectionId.isSome do throw s!"{key}: expected alternate binding or owning section"
    let choices ← match b with
      | some binding => bindChoices key m.choices binding
      | none => pure m.choices
    result := {result with hidden := result.hidden.push {
      sectionId := m.sectionId, parentId := b.map (·.parentId), scriptMenuId := key,
      scene := m.scene, menuLine := m.menuLine, choices }}
  let nodes ← doc.getObjValAs? (RBMap String Json compare) "nodes"
  for (node,value) in nodes.toList do
    if let .ok refs := value.getObjVal? "menuRefs" then
      let refs : Array String ← fromJson? refs
      unless refs.all visible.contains do throw s!"{node}: missing referenced menu"
      result := {result with refs := result.refs.insert node refs}
  return result

private def loadFiles (dir : System.FilePath) (decode : Json → Except String α) : IO (Array α) := do
  let files ← dir.walkDir
  let paths := (files.filter (·.extension == some "json")).qsort (·.toString < ·.toString)
  paths.mapM fun path => do
    let input ← IO.FS.readFile path
    let result := do
      let doc ← Json.parse input
      unless (← doc.getObjValAs? Nat "schemaVersion") == 2 do throw "unsupported schema"
      decode doc
    IO.ofExcept (result.mapError fun e => s!"{path}: {e}")

def loadGuide (dataDir : System.FilePath) : IO (Array Guide.Section × Guide.Menus) := do
  let file := dataDir / "menus.json"
  let doc ← IO.ofExcept (Json.parse (← IO.FS.readFile file))
  return (← loadFiles (dataDir / "sections") fromJson?, ← IO.ofExcept (decodeMenus doc))

end Clannad
