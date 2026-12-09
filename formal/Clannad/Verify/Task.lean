import Clannad.Verify.Corpus

namespace Clannad.Verify

/-- Search tasks use source mappings from the catalog. Missing mappings never
become goals, and every candidate must pass the checker for its claim. -/
structure Task where
  key : String × String
  /-- The report row this task supports. Derived witness and choice tasks point
  at their parent `conditionRef`; every other task reports under its own key. -/
  reportKey : String × String := key
  plans : List (List Observation)
  covered : Corpus → Bool
  accepts : Certificate → Bool
  extend : Bool := false
  historySites : Std.HashSet Cursor := {}
  indexed : Option (Corpus → Array Hit) := none
  /-- An entry clears all pre-title evidence read by this checker. -/
  titleStateOnly : Bool := false

/-- A derived witness/choice task reports under its parent `conditionRef` row. -/
def Task.parentCondition (task : Task) : Option String :=
  if task.reportKey != task.key && task.reportKey.1 == "conditionRef" then some task.reportKey.2
  else none

end Clannad.Verify
