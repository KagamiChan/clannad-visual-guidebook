import Checks.Guide
import Checks.WorklistCoverage
import Checks.Persistent
import Clannad.GuideLoader

open Clannad Generated Verify

private def withGuide (run : Array Guide.Section → Array Guide.Page → IO Unit) : IO Unit := do
  let (sections, pages) ← loadGuide "../data"
  run sections pages

private def parseOptions (args : List String) : Except String VerifyOptions := do
  let rec parse (opts : VerifyOptions) (modeSet : Bool) : List String → Except String VerifyOptions
    | [] => pure opts
    | "--section" :: id :: rest => parse {opts with sectionId := some id} modeSet rest
    | "--only" :: value :: rest => do
      let domain ← match value with
        | "graph" => pure Domain.graph
        | "history" => pure Domain.history
        | "persistent" => pure Domain.persistent
        | "menus" => pure Domain.menus
        | "jumps" => pure Domain.jumps
        | _ => throw s!"unknown verification domain {value}"
      parse {opts with only := some domain} modeSet rest
    | "--strict-gaps" :: rest => parse {opts with strict := true} modeSet rest
    | "--json" :: file :: rest | "export-json" :: file :: rest =>
      parse {opts with output := some file} modeSet rest
    | flag :: file :: rest => do
      unless flag == "--corpus" || flag == "--update-corpus" do throw s!"unknown option {flag}"
      if modeSet then throw "select one corpus file and mode"
      let mode := if flag == "--update-corpus" then CorpusMode.update file else .read file
      parse {opts with mode} true rest
    | flag :: _ => throw s!"unknown or incomplete option {flag}"
  parse {} false args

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
  | ["diff",left,right] => diffReports left right
  | ["query","--from",n] => withGuide (query [n])
  | ["query","--from",n,"--to",m] => withGuide (query [n,m])
  | _ => do
    let opts ← IO.ofExcept (parseOptions args)
    withGuide (verifyAll opts)
