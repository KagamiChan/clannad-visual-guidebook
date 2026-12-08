import Checks.Guide
import Checks.WorklistCoverage
import Checks.Persistent
import Clannad.GuideLoader

open Clannad Generated Verify

private def withGuide (run : Array Guide.Section → Array Guide.Page → IO Unit) : IO Unit := do
  let (sections, pages) ← loadGuide "../data"
  run sections pages

set_option compiler.extract_closed false in
def main (args : List String) : IO Unit :=
  match args with
  | ["--ending-test"] => discard (commonEndings program)
  | ["--persistent-test"] => persistentTest
  | ["--partner-test"] => withGuide fun _ pages => partnerTest pages
  | ["--reference-test"] => withGuide referenceTests
  | ["--ending-card-test"] => withGuide fun sections pages => do
    endingCardTests sections pages
    kappeiSkippedTest sections pages
  | ["--hidden-test"] => withGuide testHidden
  | ["--light-test"] => IO.ofExcept (hiddenLightTest program)
  | ["--worklist-coverage-test"] => withGuide worklistCoverageTest
  | ["--worklist-test"] => withGuide worklistHistoryTest
  | ["--basketball-test"] => withGuide basketballTest
  | ["--successor-test"] => withGuide fun sections pages => do
    successorTest sections pages (← unlockAfterStory program)
  | ["--school-test"] => withGuide fun sections pages => do
    savedSchoolTest sections pages (← unlockAfterStory program)
  | ["--after-test"] => discard (unlockAfterStory program)
  | ["--test"] => withGuide fun sections pages => do
    persistentTest
    worklistHistoryTest sections pages
    basketballTest sections pages
    historyTest sections pages
    referenceTests sections pages
    endingCardTests sections pages
    kappeiSkippedTest sections pages
    testHidden sections pages
    let entered ← unlockAfterStory program
    savedSchoolTest sections pages entered
    successorTest sections pages entered
  | [] => withGuide (verifyAll false none)
  | ["--strict-gaps"] => withGuide (verifyAll true none)
  | ["--json",file] | ["export-json",file] => withGuide (verifyAll false (some file))
  | ["--strict-gaps","--json",file] | ["--json",file,"--strict-gaps"] => withGuide (verifyAll true (some file))
  | ["diff",left,right] => diffReports left right
  | ["query","--from",n] => withGuide (query [n])
  | ["query","--from",n,"--to",m] => withGuide (query [n,m])
  | _ => throw (IO.userError "clannad-verify query --from NODE [--to NODE]")
