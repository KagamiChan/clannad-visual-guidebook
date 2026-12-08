import Clannad.Guide
import Lean.Data.Json.Parser

namespace Clannad
open Lean Guide

private def decodePage (doc : Json) : Except String Page := do
  let obj ← (← doc.getObjVal? "nodes").getObj?
  let nodes ← (obj.fold (fun a k v => a.push (k,v)) #[]).mapM fun (k,v) => return (k, ← fromJson? v)
  let hidden ← fromJson? ((doc.getObjVal? "hiddenMenus").toOption.getD (.arr #[]))
  return ⟨← doc.getObjValAs? Nat "page", nodes,
    ← doc.getObjValAs? (Array Menu) "menus", ← doc.getObjValAs? (Array Menu) "referencedMenus", hidden⟩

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

def loadGuide (dataDir : System.FilePath) : IO (Array Guide.Section × Array Guide.Page) := do
  return (← loadFiles (dataDir / "sections") fromJson?, ← loadFiles (dataDir / "menus") decodePage)

end Clannad
