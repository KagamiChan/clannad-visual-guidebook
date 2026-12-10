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

/-- Reviewed semantic vocabulary for every rendered menu-outcome variant currently
in the three locale trees. These are exact whole-string bindings, not keyword
guesses: new prose must be reviewed and added deliberately. -/
def semanticOutcomeKind? (lang rendered : String) : Option String :=
  match lang, rendered with
  | "en", "Leaves the menu (quit)" => some "exit"
  | "en", "Fails; returns to this menu" => some "retry"
  | "en", "Returns to this menu after the scene (does not complete)" => some "retry"
  | "en", "Advance / level up" => some "advance"
  | "en", "Special prank (bread)" => some "advance"
  | "en", "Advances / levels up unless already MAX; returns to this menu at MAX" =>
    some "conditional-retry"
  | "en", "Returns to this menu if “take her elsewhere” has already been done twice; otherwise advances / completes" =>
    some "conditional-retry"
  | "ja", "メニューを離れる（略去）" => some "exit"
  | "ja", "失敗。このメニューに戻る" => some "retry"
  | "ja", "場面の後このメニューに戻る（未達成）" => some "retry"
  | "ja", "進行／レベルアップ" => some "advance"
  | "ja", "特殊な悪戯（パン）" => some "advance"
  | "ja", "MAXでなければ進行／達成。MAXならこのメニューに戻る" =>
    some "conditional-retry"
  | "ja", "「風子をどこかへ連れて行く」が二回済みならこのメニューに戻る。それ以外は進行／達成" =>
    some "conditional-retry"
  | "zh", "离开菜单（略去）" => some "exit"
  | "zh", "失败，返回本菜单" => some "retry"
  | "zh", "返回本菜单（剧情后重选，不完成）" => some "retry"
  | "zh", "前进/升级" => some "advance"
  | "zh", "特殊恶作剧（面包）" => some "advance"
  | "zh", "未达MAX则升级/达成；已达MAX则返回本菜单" =>
    some "conditional-retry"
  | "zh", "“把风子带走”已执行两次则返回本菜单；否则前进/完成" =>
    some "conditional-retry"
  | _, _ => none

private def localePageFiles (root : System.FilePath) : IO (Array System.FilePath) := do
  if !(← root.pathExists) then return #[]
  let files ← root.walkDir
  return (files.filter (fun p => p.extension == some "json" && isMenuPageFile p))
    |>.qsort (·.toString < ·.toString)

/-- Reader-language inventory from the locale page tree itself, independent of
whether any outcome key or rendered text survives in that language. -/
def loadLocaleLanguages (root : System.FilePath) : IO (Array String) := do
  let mut found : Std.HashSet String := {}
  for path in (← localePageFiles root) do
    found := found.insert (languageOf path)
  return found.toList.toArray.qsort (· < ·)

/-- Read every locale menu page. Locale files are independent evidence: their
outcome keys and rendered text survive deletion or renaming of a declaration.
Section locale files are not menu pages and may have no page number. -/
def loadLocaleOutcomes (root : System.FilePath) : IO (Array LocaleOutcome) := do
  let mut rows := #[]
  for path in (← localePageFiles root) do
    let lang := languageOf path
    let doc ← IO.ofExcept (Json.parse (← IO.FS.readFile path))
    rows := rows ++ (← IO.ofExcept (decodeLocalePage lang doc))
  return rows

end Clannad
