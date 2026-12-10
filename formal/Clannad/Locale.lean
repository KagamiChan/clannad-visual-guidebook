import Lean.Data.Json
import Clannad.Guide

namespace Clannad
open Lean

/-- One rendered menu-outcome binding. The key is kept verbatim so a report can
compare it with the declaration's `textId`; `scriptMenuId` and `serial` connect
it to a physical option without trusting the declaration that may have been
deleted or renamed. -/
structure LocaleOutcome where
  lang : String
  /-- Outer guide page whose locale file carries this binding. This is not the
  embedded page number in the key: page 43 references the page-49 menu. -/
  page : Nat
  embeddedPage : Nat
  menuKey : String
  scriptMenuId : String
  serial : String
  textId : String
  rendered : String
  deriving Repr, Inhabited

private def parseMenuOutcomeKey (key : String) :
    Option (Nat × String × String × String) := do
  guard (key.startsWith "menu.")
  let rest := key.drop 5
  let some pair := (match rest.splitOn "." with
    | [menuKey,"choice",serial,"outcome"] => some (menuKey,serial)
    | _ => none) | none
  let menuParts := pair.1.splitOn ":"
  let some embedded := menuParts[0]?.bind String.toNat? | none
  let some parent := menuParts[1]? | none
  let some scene := menuParts[2]?.bind String.toNat? | none
  let some line := menuParts[3]?.bind String.toNat? | none
  let digits := toString scene
  let scriptMenuId := String.mk (List.replicate (4-digits.length) '0') ++ digits ++ ":" ++ toString line
  return (embedded,parent,scriptMenuId,pair.2)

private def decodeLocalePage (lang : String) (doc : Json) :
    Except String (Array LocaleOutcome) := do
  let page ← doc.getObjValAs? Nat "page"
  let values ← doc.getObjVal? "values"
  let object ← values.getObj? 
  return object.fold (init := #[]) fun rows key value =>
    match parseMenuOutcomeKey key, value.getStr?.toOption with
    | some (embedded,_parent,scriptMenuId,serial), some rendered =>
      rows.push ⟨lang,page,embedded,key,scriptMenuId,serial,key,rendered⟩
    | _, _ => rows

private def languageOf (path : System.FilePath) : String :=
  match (path.parent.bind (·.parent)).bind (·.parent) with
  | some dir => dir.fileName.getD "unknown"
  | none => "unknown"

private def isMenuPageFile (path : System.FilePath) : Bool :=
  match path.parent with
  | some pages =>
    pages.fileName == some "pages" &&
      (match pages.parent.bind (·.fileName) with
       | some dir => dir == "menus"
       | none => false)
  | none => false

/-- Read every locale menu page. Locale files are independent evidence: their
outcome keys and rendered text survive deletion or renaming of a declaration.
Section locale files are not menu pages and may have no page number. -/
def loadLocaleOutcomes (root : System.FilePath) : IO (Array LocaleOutcome) := do
  if !(← root.pathExists) then return #[]
  let files ← root.walkDir
  let paths := (files.filter (fun p => p.extension == some "json" && isMenuPageFile p))
    |>.qsort (·.toString < ·.toString)
  let mut rows := #[]
  for path in paths do
    let lang := languageOf path
    let doc ← IO.ofExcept (Json.parse (← IO.FS.readFile path))
    rows := rows ++ (← IO.ofExcept (decodeLocalePage lang doc))
  return rows

end Clannad
