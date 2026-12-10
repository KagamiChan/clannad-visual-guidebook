import Std.Data.HashMap.Lemmas

namespace Clannad

inductive Reg where
  | f | g | a | address
  deriving DecidableEq, Repr, Inhabited, Hashable

structure Slot where
  bank : Reg
  index : Nat
  deriving DecidableEq, Repr, Inhabited, Hashable

inductive Bin where
  | add | sub | mul | eq | ne | lt | le | gt | ge | and | or
  deriving Repr, Inhabited, DecidableEq

inductive Expr where
  | lit (n : Int)
  | read (slot : Slot)
  | bin (op : Bin) (lhs rhs : Expr)
  deriving Repr, Inhabited, DecidableEq

inductive Cue where
  | credits | movie | epilogue | creditArt (asset : Nat) | background (asset : Nat)
  /-- A centered text object keyed by its message serial. -/
  | centered (serial : Nat)
  deriving Repr, Inhabited, DecidableEq

structure Choice where
  line : Nat
  serial : Option Nat
  deriving Repr, Inhabited, DecidableEq

inductive Op where
  | set (dst : Slot) (value : Expr)
  | test (cond : Expr) (onFalse : Nat)
  | go (pc : Nat)
  | jump (scene pc : Nat)
  | call (scene pc : Nat)
  | ret | returnmenu
  | nar (serial : Option Nat)
  | menu (dst : Slot) (choices : Array Choice)
  | syscom (enabled : Bool)
  | event (cue : Cue)
  | dialog (dst : Slot)
  | nameCheck (dst : Slot) (predicateId : Nat) (defaultValue : Bool)
  deriving Repr, Inhabited, DecidableEq

def Op.destination : Op → Option Slot
  | .set r _ | .menu r _ | .dialog r | .nameCheck r .. => some r
  | _ => none

structure Instr where
  line : Nat
  op : Op
  deriving Repr, Inhabited, DecidableEq

structure SceneEntry where
  number : Nat
  line : Nat
  pc : Nat
  deriving Inhabited, Repr

/-- Indexed scene code. Consecutive numbered narration is packed into 32-bit
source-line and serial lanes. Branch offsets are relative to their subtree. -/
inductive Code where
  | flat (rows : Array Instr)
  | narration (count lines serials : Nat)
  | branch (split : Nat) (left right : Code)
  deriving Inhabited

def Code.fetch : Code → Nat → Option Instr
  | .flat rows, pc => rows[pc]?
  | .narration count lines serials, pc =>
    if pc < count then
      some ⟨(lines >>> (32*pc)) % 2^32, .nar (some ((serials >>> (32*pc)) % 2^32))⟩
    else none
  | .branch split l r, pc => if pc < split then l.fetch pc else r.fetch (pc-split)

def Code.collect (acc : Array Instr) : Code → Array Instr
  | .flat rows => acc ++ rows
  | block@(.narration count ..) => (Array.range count).foldl (fun a i => a.push (block.fetch i).get!) acc
  | .branch _ l r => r.collect (l.collect acc)

structure Scene where
  id : Nat
  entries : Array SceneEntry
  stream : Code
  deriving Inhabited

def Scene.code (s : Scene) := s.stream.collect #[]

structure Cursor where
  scene : Nat
  pc : Nat
  deriving DecidableEq, Repr, Inhabited, Hashable

/-- `atLine` uses the position in the source listing, which concatenates both
children. Preserve the earliest occurrence across flat and packed leaves. -/
private def Code.indexLines (pc : Nat) (lines : Std.HashMap Nat Nat) : Code → Nat × Std.HashMap Nat Nat
  | .flat rows => Id.run do
    let mut index := lines
    for h : i in [:rows.size] do index := index.insertIfNew rows[i].line (pc+i)
    return (pc+rows.size,index)
  | .narration count packed _ => Id.run do
    let mut index := lines
    for i in [:count] do index := index.insertIfNew ((packed >>> (32*i)) % 2^32) (pc+i)
    return (pc+count,index)
  | .branch _ left right =>
    let (next,index) := left.indexLines pc lines
    right.indexLines next index

structure SlotWriters where
  sites : Array Cursor
  /-- Present when every occurrence writes literal one at this cursor. -/
  uniqueSetOne : Option Cursor
  deriving Inhabited

private def SlotWriters.record (pos : Cursor) (op : Op) : Option SlotWriters → SlotWriters
  | none => ⟨#[pos],if op matches .set _ (.lit 1) then some pos else none⟩
  | some writers => ⟨writers.sites.push pos,
      writers.uniqueSetOne.filter fun first => first == pos && (op matches .set _ (.lit 1))⟩

/-- Writer positions follow fetch offsets. A left subtree can only be fetched
below its parent's split, even in hand-built trees with uneven offsets. -/
private def Code.indexWriters (scene base : Nat) (width : Option Nat)
    (writers : Std.HashMap Slot SlotWriters) : Code → Std.HashMap Slot SlotWriters
  | .narration .. => writers
  | .flat rows => Id.run do
    let mut index := writers
    for i in [:min (width.getD rows.size) rows.size] do
      let op := rows[i]!.op
      if let some slot := op.destination then
        index := index.alter slot fun found => some (SlotWriters.record ⟨scene,base+i⟩ op found)
    return index
  | .branch split left right =>
    let index := left.indexWriters scene base (some (min (width.getD split) split)) writers
    right.indexWriters scene (base+split) (width.map (·-split)) index

structure SourceIndex where
  lines : Std.HashMap Nat (Std.HashMap Nat Nat) := {}
  writers : Std.HashMap Slot SlotWriters := {}
  deriving Inhabited

def SourceIndex.ofScenes (scenes : List Scene) : SourceIndex := Id.run do
  let mut lines := {}
  let mut writers := {}
  for scene in scenes do
    unless lines.contains scene.id do
      lines := lines.insert scene.id (scene.stream.indexLines 0 {}).2
    writers := scene.stream.indexWriters scene.id 0 none writers
  return ⟨lines,writers⟩

structure Entry where
  line : Nat
  scene : Nat
  guard : Expr
  deriving Inhabited

structure Promotion where
  line : Nat
  guard : Expr
  mode : Int
  deriving Inhabited

private def indexScenes (scenes : List Scene) : Std.HashMap Nat Scene :=
  scenes.foldr (fun scene index => index.insert scene.id scene) ∅

private theorem indexScenes_lookup (scenes : List Scene) (id : Nat) :
    (indexScenes scenes)[id]? = scenes.find? (·.id == id) := by
  induction scenes with
  | nil => simp [indexScenes]
  | cons scene rest ih =>
    change ((indexScenes rest).insert scene.id scene)[id]? = _
    rw [Std.HashMap.getElem?_insert, ih]
    cases h : scene.id == id <;> simp [List.find?, h]

/-- Build the scene index when constructing the program. The source list determines
the result even for repeated scene IDs, where the first occurrence wins. -/
structure SceneTable where
  toList : List Scene
  index : Std.HashMap Nat Scene
  lookup_eq_find : ∀ id, index[id]? = toList.find? (·.id == id)
  sourceIndex : SourceIndex
  sourceIndex_eq : sourceIndex = SourceIndex.ofScenes toList

def SceneTable.ofList (scenes : List Scene) : SceneTable :=
  ⟨scenes, indexScenes scenes, indexScenes_lookup scenes, SourceIndex.ofScenes scenes, rfl⟩

instance : Inhabited SceneTable := ⟨SceneTable.ofList []⟩
instance : Coe (List Scene) SceneTable := ⟨SceneTable.ofList⟩

structure Program where
  sceneTable : SceneTable
  entries : Array Entry
  mode : Slot
  promotions : Array Promotion
  nameProfiles : Array Nat
  deriving Inhabited

def Program.sceneList (p : Program) := p.sceneTable.toList

def Program.findScene? (p : Program) (id : Nat) : Option Scene := p.sceneTable.index[id]?

def Program.scenes (p : Program) := p.sceneList.toArray

end Clannad
