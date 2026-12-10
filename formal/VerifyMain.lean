import Checks.Guide
import Checks.HistoryReuse
import Checks.Persistent
import Checks.SeedSearch
import Checks.WorklistHistory
import Checks.Criteria
import Checks.Audit
import Checks.Diagnostics
import Clannad.GuideLoader
import Clannad.Verify.Diagnose

open Clannad Generated Verify

private def withGuide (run : Array Guide.Section → Array Guide.Page → IO Unit) : IO Unit := do
  let (sections, pages) ← loadGuide "../data"
  run sections pages

set_option compiler.extract_closed false in
def main (args : List String) : IO Unit :=
  match args with
  | ["--test"] => withGuide fun sections pages => do
    worklistHistoryTest sections pages
    page21HistoryTest sections pages
    criteriaTests sections pages
    auditTests sections pages
    conditionRetirementTest
    diagnosticsTest
    basketballTest sections pages
    historyTest sections pages
    referenceTests sections pages
    endingCardTests sections pages
    kappeiSkippedTest sections pages
    testHidden sections pages
    let entered ← unlockAfterStory program
    savedSchoolTest sections pages entered
    successorTest sections pages entered
  | ["diff",left,right] => diffReports left right
  | ["diagnose",kind,id] => withGuide fun sections pages => diagnose kind id {} sections pages
  | ["diagnose",kind,id,"--corpus",file] => withGuide fun sections pages =>
    diagnose kind id {corpus := some file} sections pages
  | ["query","--from",n] => withGuide (query [n])
  | ["query","--from",n,"--to",m] => withGuide (query [n,m])
  | _ => do
    let opts ← IO.ofExcept (parseOptions args)
    withGuide (verifyAll opts)
