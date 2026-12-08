import Checks.WorklistCoverage
import Checks.Persistent

set_option compiler.extract_closed false in
def main (args : List String) : IO Unit :=
  match args with
  | ["--ending-test"] => discard (Clannad.Verify.commonEndings Clannad.Generated.program)
  | ["--persistent-test"] => Clannad.Verify.persistentTest
  | ["--partner-test"] => Clannad.Verify.partnerTest
  | ["--reference-test"] => Clannad.Verify.referenceTests
  | ["--ending-card-test"] => do
    Clannad.Verify.endingCardTests
    Clannad.Verify.kappeiSkippedTest
  | ["--hidden-test"] => Clannad.Verify.testHidden
  | ["--light-test"] => IO.ofExcept (Clannad.Verify.hiddenLightTest Clannad.Generated.program)
  | ["--worklist-coverage-test"] => Clannad.Verify.worklistCoverageTest
  | ["--worklist-test"] => Clannad.Verify.worklistHistoryTest
  | ["--basketball-test"] => Clannad.Verify.basketballTest
  | ["--successor-test"] => do Clannad.Verify.successorTest (← Clannad.Verify.unlockAfterStory Clannad.Generated.program)
  | ["--school-test"] => do Clannad.Verify.savedSchoolTest (← Clannad.Verify.unlockAfterStory Clannad.Generated.program)
  | ["--after-test"] => discard (Clannad.Verify.unlockAfterStory Clannad.Generated.program)
  | ["--test"] => do
    Clannad.Verify.persistentTest
    Clannad.Verify.worklistHistoryTest
    Clannad.Verify.basketballTest
    Clannad.Verify.historyTest
    Clannad.Verify.referenceTests
    Clannad.Verify.endingCardTests
    Clannad.Verify.kappeiSkippedTest
    Clannad.Verify.testHidden
    let entered ← Clannad.Verify.unlockAfterStory Clannad.Generated.program
    Clannad.Verify.savedSchoolTest entered
    Clannad.Verify.successorTest entered
  | [] => Clannad.Verify.verifyAll false none
  | ["--strict-gaps"] => Clannad.Verify.verifyAll true none
  | ["--json",file] | ["export-json",file] => Clannad.Verify.verifyAll false (some file)
  | ["--strict-gaps","--json",file] | ["--json",file,"--strict-gaps"] => Clannad.Verify.verifyAll true (some file)
  | ["diff",left,right] => Clannad.Verify.diffReports left right
  | ["query","--from",n] => Clannad.Verify.query [n]
  | ["query","--from",n,"--to",m] => Clannad.Verify.query [n,m]
  | _ => throw (IO.userError "clannad-verify query --from NODE [--to NODE]")
