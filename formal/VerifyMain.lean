import Checks.Guide
import Checks.Persistent
import Checks.SeedSearch
import Checks.WorklistHistory
import Clannad.GuideLoader

open Clannad Generated Verify

private def withGuide (run : Array Guide.Section → Array Guide.Page → IO Unit) : IO Unit := do
  let (sections, pages) ← loadGuide "../data"
  run sections pages

set_option compiler.extract_closed false in
def main (args : List String) : IO Unit :=
  match args with
  | ["--test"] => withGuide fun sections pages => do
    worklistHistoryTest sections pages
    conditionRetirementTest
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
  | ["query","--from",n] => withGuide (query [n])
  | ["query","--from",n,"--to",m] => withGuide (query [n,m])
  | _ => do
    let opts ← IO.ofExcept (parseOptions args)
    withGuide (verifyAll opts)
