import Checks.Guide
import Checks.Persistent
import Checks.WorklistHistory
import Checks.Criteria
import Checks.Audit
import Checks.Diagnostics
import Checks.TomoyoCat
import Clannad.GuideLoader
import Clannad.Verify.Diagnose

open Clannad Generated Verify

private def withGuide (run : Array Guide.Section → Guide.Menus → IO Unit) : IO Unit := do
  let (sections, table) ← loadGuide "../data"
  run sections table

private def runTests (corpus : Option System.FilePath) : IO Unit :=
  withGuide fun sections table => do
    criteriaTests sections table
    auditTests sections table
    conditionRetirementTest
    diagnosticsTest
    historyTest sections table
    tomoyoCatTest Generated.program (← IO.ofExcept (catalog Generated.program sections table))
    let db ← guideRegressionCorpus sections table corpus
    worklistHistoryTest sections table db
    basketballTest sections table db
    referenceTests sections table db
    endingCardTests sections table db
    kappeiSkippedTest sections table db
    testHidden sections table db
    savedSchoolTest sections table db
    successorTest sections table db

set_option compiler.extract_closed false in
def main (args : List String) : IO Unit :=
  match args with
  | ["--test"] => runTests none
  | ["--test","--corpus",file] => runTests (some (System.FilePath.mk file))
  | ["diff",left,right] => diffReports left right
  | ["diagnose",kind,id] => withGuide fun sections table => diagnose kind id {} sections table
  | ["diagnose",kind,id,"--corpus",file] => withGuide fun sections table =>
    diagnose kind id {corpus := some file} sections table
  | ["query","--from",n] => withGuide (query [n])
  | ["query","--from",n,"--to",m] => withGuide (query [n,m])
  | _ => do
    let opts ← IO.ofExcept (parseOptions args)
    withGuide (verifyAll opts)
