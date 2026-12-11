import Lean.Data.Json.FromToJson

namespace Clannad.Guide
open Lean

structure Ref where
  sectionId : String
  nodeId : String
  deriving FromJson, Repr, Inhabited

inductive JumpKind where
  | transition | retry | menuReturn
  deriving FromJson, Repr, Inhabited, DecidableEq

structure Jump where
  kind : JumpKind
  target : Ref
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
  sharedFrom : Option String := none
  selectRefs : Option (Array SelectRef) := none
  events : Option (Array Bool) := none
  optionGroups : Option (Array OptionGroup) := none
  deriving FromJson, Repr, Inhabited

structure Badge where
  side : String
  effect : String
  key : String
  deriving FromJson, Repr, Inhabited

structure ScriptGuard where
  conjunct : Option Nat := none
  disjunct : Option Nat := none
  scene : String
  line : Nat
  taken : Bool
  deriving FromJson, Repr, Inhabited

structure ScriptPoint where
  additionalScope : Option (Array ScriptGuard) := none
  predicate : Option ScriptGuard := none
  stage : Option Nat := none
  conjunct : Option Nat := none
  ifConjuncts : Option (Array Nat) := none
  scope : Option ScriptGuard := none
  scene : String
  line : Nat
  branch : Option Bool := none
  deriving FromJson, Repr, Inhabited

/-- Each reference excludes one physical option independently. The compact
    single-reference form is used by existing chapters. -/
structure ChoiceExclusions where
  refs : Array Ref
  deriving Repr, Inhabited

instance : FromJson ChoiceExclusions where
  fromJson? j := do
    if let .arr _ := j then
      let refs : Array Ref ← fromJson? j
      if refs.isEmpty then throw "expected at least one excluded option"
      return ⟨refs⟩
    return ⟨#[← fromJson? j]⟩

inductive Visibility where
  | visible | hidden
  deriving FromJson, Repr, Inhabited, DecidableEq

/-- Why the condition is shown without a separate historical-dependency proof.
These labels record the scope of the guide declaration, not extra VM evidence. -/
inductive ConditionBasis where
  | counter | aggregate | routeState | sourceGuard | retired
  deriving FromJson, Repr, Inhabited, DecidableEq

structure Node where
  visibility : Option Visibility := none
  scriptScopes : Option (Array (Array ScriptGuard)) := none
  unlessChoice : Option ChoiceExclusions := none
  presentation : Option String := none
  scriptPoints : Option (Array ScriptPoint) := none
  /-- Write-only persistent outcomes. They are read by the persistent checker
  and never become ordinary guide observations, so the graph timing is kept. -/
  persistentPoints : Option (Array ScriptPoint) := none
  id : String
  kind : String
  dateRole : Option String := none
  includesSkipped : Option Bool := none
  conditionRef : Option Ref := none
  conditionBasis : Option ConditionBasis := none
  choiceRef : Option Ref := none
  terminal : Option Bool := none
  jumps : Array Jump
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
  endingWitness : Option SourcePoint := none
  deriving Repr, Inhabited

instance : FromJson Edge where
  fromJson? j := do
    return ⟨← j.getObjValAs? String "id", ← j.getObjValAs? String "from",
      ← j.getObjValAs? String "to",
      ← fromJson? ((j.getObjVal? "endingWitness").toOption.getD Json.null)⟩

structure Subgraph where
  boardId : String
  members : Array String
  entries : Array String
  deriving FromJson, Repr, Inhabited

/-- The persistent clear flag and the existing light card in its first-clear award. -/
structure ClearAward where
  scene : String
  line : Nat
  flag : Nat
  cardId : String
  deriving FromJson, Repr, Inhabited

structure LightOutcome where
  scene : Nat
  armId : String
  cardId : String
  deriving FromJson, Repr, Inhabited

structure Section where
  lightOutcomes : Option (Array LightOutcome) := none
  clearAwards : Option (Array ClearAward) := none
  scope : Option ScriptGuard := none
  sectionId : String
  route : String
  subgraphs : Array Subgraph
  nodes : Array Node
  edges : Array Edge
  deriving FromJson, Repr, Inhabited

structure Outcome where
  kind : String
  /-- Locale binding rendered by the guide. It is independent evidence for the
  obligation and must survive edits to the declaration. -/
  textId : Option String := none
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

structure Round where
  resetLine : Nat
  count : Nat
  deriving FromJson, Repr, Inhabited

structure SourceLine where
  scene : String
  line : Nat
  deriving FromJson, Repr, Inhabited

structure Menu where
  additionalScope : Option (Array ScriptGuard) := none
  dateWrites : Option (Array SourceLine) := none
  scope : Option ScriptGuard := none
  round : Option Round := none
  scriptMenuId : String
  parentId : String
  scene : String
  menuLine : Nat
  role : String
  choices : Array Choice
  variants : Option (Array Variant) := none
  deriving FromJson, Repr, Inhabited

structure HiddenMenu where
  sectionId : Option String := none
  parentId : Option String := none
  scriptMenuId : String
  scene : String
  menuLine : Nat
  choices : Array Choice
  deriving FromJson, Repr, Inhabited

structure Menus where
  bindings : Array Menu := #[]
  hidden : Array HiddenMenu := #[]
  refs : Std.HashMap String (Array String) := {}
  deriving Inhabited

end Clannad.Guide
