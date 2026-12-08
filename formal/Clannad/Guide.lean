import Lean.Data.Json.FromToJson

namespace Clannad.Guide
open Lean

structure Ref where
  sectionId : String
  nodeId : String
  deriving FromJson, Repr, Inhabited

structure Jump where
  kind : String
  target : Ref
  toAnchor : Option String := none
  toPage : Option Nat := none
  internal : Option Bool := none
  deriving FromJson, Repr, Inhabited

structure GroupChoice where
  style : String
  choiceRef : Ref
  deriving FromJson, Repr, Inhabited

structure OptionGroup where
  choices : Array GroupChoice
  events : Array Bool
  deriving FromJson, Repr, Inhabited

structure SelectRef where
  kind : String
  sectionId : Option String := none
  nodeId : Option String := none
  color : Option String := none
  routeId : Option String := none
  effect : Option String := none
  deriving FromJson, Repr, Inhabited

structure Comment where
  selectRefs : Option (Array SelectRef) := none
  events : Option (Array Bool) := none
  optionGroups : Option (Array OptionGroup) := none
  deriving FromJson, Repr, Inhabited

structure Badge where
  side : String
  effect : String
  key : String
  deriving FromJson, Repr, Inhabited

structure Node where
  id : String
  kind : String
  page : Nat
  dateRole : Option String := none
  boardId : Option String := none
  includesSkipped : Option Bool := none
  conditionRef : Option Ref := none
  choiceRef : Option Ref := none
  attachedTo : Option String := none
  terminal : Option Bool := none
  jumps : Array Jump
  anchors : Array String
  routeBadges : Array Badge
  comment : Option Comment := none
  deriving FromJson, Repr, Inhabited

structure SourcePoint where
  asset : Option String := none
  scene : String
  line : Nat
  serial : Option String := none
  deriving FromJson, Repr, Inhabited

structure Edge where
  id : String
  fromId : String
  to : String
  source : String
  endingWitness : Option SourcePoint := none
  deriving Repr, Inhabited

instance : FromJson Edge where
  fromJson? j := do
    return ⟨← j.getObjValAs? String "id", ← j.getObjValAs? String "from",
      ← j.getObjValAs? String "to", ← j.getObjValAs? String "source",
      ← fromJson? ((j.getObjVal? "endingWitness").toOption.getD Json.null)⟩

structure Subgraph where
  boardId : String
  members : Array String
  entries : Array String
  deriving FromJson, Repr, Inhabited

structure Section where
  sectionId : String
  route : String
  sourcePages : Array Nat
  dateMilestones : Array String
  subgraphs : Array Subgraph
  nodes : Array Node
  edges : Array Edge
  deriving FromJson, Repr, Inhabited

structure Anchor where
  status : String
  scriptNoteId : Option String := none
  role : String
  scene : Option String := none
  line : Option Nat := none
  serial : Option String := none
  index : Option Nat := none
  parentId : Option String := none
  menuId : Option String := none
  menuRefs : Option (Array String) := none
  deriving FromJson, Repr, Inhabited

structure Outcome where
  kind : String
  deriving FromJson, Repr, Inhabited

structure Choice where
  nodeId : Option String := none
  serial : Option String := none
  index : Nat
  line : Option Nat := none
  extra : Option Bool := none
  outcome : Option Outcome := none
  deriving FromJson, Repr, Inhabited

structure Variant where
  id : String
  active : Bool
  choices : Array Choice
  deriving FromJson, Repr, Inhabited

structure Menu where
  id : String
  scriptMenuId : String
  parentId : String
  scene : String
  menuLine : Nat
  role : String
  choices : Array Choice
  noteId : Option String := none
  variantNoteId : Option String := none
  variants : Option (Array Variant) := none
  deriving FromJson, Repr, Inhabited

structure Page where
  page : Nat
  nodes : Array (String × Anchor)
  menus : Array Menu
  referencedMenus : Array Menu
  deriving Repr, Inhabited

end Clannad.Guide
