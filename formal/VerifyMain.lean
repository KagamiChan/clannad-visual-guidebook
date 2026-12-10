import Checks.Guide
import Checks.Persistent
import Checks.SeedSearch
import Checks.WorklistHistory
import Checks.Criteria
import Checks.Audit
import Checks.Diagnostics
import Clannad.GuideLoader
import Clannad.Verify.Diagnose

open Clannad Generated Verify

private def withGuide (run : Array Guide.Section → Guide.Menus → IO Unit) : IO Unit := do
  let (sections, table) ← loadGuide "../data"
  run sections table

set_option compiler.extract_closed false in
def main (args : List String) : IO Unit :=
  match args with
  | ["--test"] => withGuide fun sections table => do
    worklistHistoryTest sections table
    criteriaTests sections table
    auditTests sections table
    conditionRetirementTest
    diagnosticsTest
    basketballTest sections table
    historyTest sections table
    referenceTests sections table
    endingCardTests sections table
    kappeiSkippedTest sections table
    testHidden sections table
    let entered ← unlockAfterStory program
    savedSchoolTest sections table entered
    successorTest sections table entered
  | ["diff",left,right] => diffReports left right
  | ["diagnose",kind,id] => withGuide fun sections table => diagnose kind id {} sections table
  | ["diagnose",kind,id,"--corpus",file] => withGuide fun sections table =>
    diagnose kind id {corpus := some file} sections table
  | ["query","--from",n] => withGuide (query [n])
  | ["query","--from",n,"--to",m] => withGuide (query [n,m])
  | _ => do
    let opts ← IO.ofExcept (parseOptions args)
    withGuide (verifyAll opts)
