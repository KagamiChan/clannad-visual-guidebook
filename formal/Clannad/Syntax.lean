import Std.Data.HashMap.Lemmas

namespace Clannad

inductive Reg where
  | f | g | a | address
  deriving DecidableEq, Repr, Inhabited

structure Slot where
  bank : Reg
  index : Nat
  deriving DecidableEq, Repr, Inhabited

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
  | skillInput (dst : Slot)
  deriving Repr, Inhabited, DecidableEq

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

def SceneTable.ofList (scenes : List Scene) : SceneTable :=
  ⟨scenes, indexScenes scenes, indexScenes_lookup scenes⟩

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
