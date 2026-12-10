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
  scriptMenuId : String
  serial : String
  textId : String
  rendered : String
  deriving Repr, Inhabited

private def decodeLocaleMenus (lang : String) (doc : Json) : Except String (Array LocaleOutcome) := do
  let values ← doc.getObjValAs? (RBMap String String compare) "values"
  let mut rows := #[]
  for (key,value) in values.toList do
    if let ["menu",menu,"choice",serial,"outcome"] := key.splitOn "." then
      rows := rows.push ⟨lang,menu,serial,key,value⟩
  return rows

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

def loadLocaleLanguages (root : System.FilePath) : IO (Array String) := do
  let mut langs := #[]
  for entry in ← root.readDir do
    if ← entry.path.isDir then langs := langs.push entry.fileName
  return langs.qsort (· < ·)

def loadLocaleOutcomes (root : System.FilePath) : IO (Array LocaleOutcome) := do
  let mut rows := #[]
  for lang in ← loadLocaleLanguages root do
    let doc ← IO.ofExcept (Json.parse (← IO.FS.readFile (root / lang / "menus.json")))
    rows := rows ++ (← IO.ofExcept (decodeLocaleMenus lang doc))
  return rows

end Clannad
