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

/-- The seven reviewed trilingual wording variants, each stored once. -/
structure ReviewedVariant where
  en : String
  ja : String
  zh : String
  kind : String
  deriving Repr, Inhabited

private def reviewedVariants : Array ReviewedVariant := #[
  ⟨"Advances / levels up unless already MAX; returns to this menu at MAX",
    "MAXでなければ進行／達成。MAXならこのメニューに戻る",
    "未达MAX则升级/达成；已达MAX则返回本菜单","conditional-retry"⟩,
  ⟨"Returns to this menu if “take her elsewhere” has already been done twice; otherwise advances / completes",
    "「風子をどこかへ連れて行く」が二回済みならこのメニューに戻る。それ以外は進行／達成",
    "“把风子带走”已执行两次则返回本菜单；否则前进/完成","conditional-retry"⟩,
  ⟨"Fails; returns to this menu","失敗。このメニューに戻る",
    "失败，返回本菜单","retry"⟩,
  ⟨"Returns to this menu after the scene (does not complete)",
    "場面の後このメニューに戻る（未達成）","返回本菜单（剧情后重选，不完成）","retry"⟩,
  ⟨"Leaves the menu (quit)","メニューを離れる（略去）","离开菜单（略去）","exit"⟩,
  ⟨"Advance / level up","進行／レベルアップ","前进/升级","advance"⟩,
  ⟨"Special prank (bread)","特殊な悪戯（パン）","特殊恶作剧（面包）","advance"⟩]

private def ReviewedVariant.rendered (row : ReviewedVariant) (lang : String) : String :=
  match lang with
  | "en" => row.en
  | "ja" => row.ja
  | "zh" => row.zh
  | _ => ""

/-- Current reviewed option mapping: the pair (stable option serial, declared
kind) uniquely selects one of the seven variants across all three menus. This is
data about the current reviewed set, not a page or cursor rule. -/
private def reviewedVariant (serial kind : String) : Option ReviewedVariant := do
  let index ← match serial, kind with
    | "17001020", "conditional-retry" => some 0
    | "17001030", "conditional-retry" => some 1
    | "17001030", "retry" => some 3
    | "17001030", "advance" => some 5
    | "17001040", "retry" => some 2
    | "17001050", "retry" => some 2
    | "17001050", "conditional-retry" => some 0
    | "04013310", "exit" => some 4
    | "04015080", "exit" => some 4
    | "04016300", "advance" => some 6
    | _, _ => none
  reviewedVariants[index]?

/-- Reviewed exact whole-string binding for the current option identity. A phrase
moved from another option is unrecognized even when its generic kind is the same. -/
def semanticOutcomeKind? (serial declaredKind lang rendered : String) :
    Option String := do
  let row ← reviewedVariant serial declaredKind
  guard (row.rendered lang == rendered)
  return row.kind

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
