# Repository Architecture

Overview of the active components in `clannad-visual-guidebook`. For coding conventions and editorial/proof policies, see [../AGENTS.md](../AGENTS.md).

## Top-Level Layout

| Path | Role |
| --- | --- |
| `web/` | Interactive React/Vite/Cloudflare Workers web application (ZH / EN / JA) and browser save importer. |
| `data/` | Canonical guidebook graph data (`sections/`, `menus.json`, locale strings, `manifest.json`) and read-only provenance records (`data/provenance/`). |
| `formal/` | Lean 4.16.0 compiler, game VM semantics, kernel proofs, and guidebook verifier. |
| `scripts/` | Data validation, Steam wording alignment, browser/HTTP/chart/save checks. |
| `tools/` | Offline Python exploration scripts (`quotient_explorer.py`, `symbolic_reachability.py`). |
| `guidebook/` | Read-only archive of the original 2008 static HTML guidebook. |
| `docs/` | Durable reference documentation (`architecture.md`, `save-reading.md`, `steam-script-audit.md`) and read-only historical archive (`docs/archive/`). |

## Web & Data Layer

- `data/` is the single runtime source of truth consumed by `web/` (provenance files under `data/provenance/` are documentation-only and never imported at runtime).
- `web/` includes an in-browser Siglus `.sav` parser (`docs/save-reading.md`) that updates verified orb counts and event marks locally without uploading files.
- The common route has 13 daily sections under `public/apr-14` through `public/apr-26`. Each of the 11 personal routes occupies one section named for the route. The section ID determines the JSON path, locale path, and guide URL.
- Node IDs use a section prefix and a four-digit number in increments of ten. Each edge ID joins its source and target IDs with `--`. A hidden node remains part of the verified graph. The chart connects its visible predecessors to its visible successors.
- A condition card declares either a historical dependency with `conditionRef` or an explicit `conditionBasis` when there is no separate historical proof. The basis describes the current scope: `counter`, `aggregate`, `routeState`, or `sourceGuard` (only the current guard is checked). Use `retired` for an intentional removal of a previously declared dependency. A basis does not add evidence or waive the graph checks for the card's branches.
- Legacy 2008 page numbers are retained only as historical display/provenance metadata—not as a design constraint to extend.

### Player path planner

The Guide loads the companion and planner chunk on demand when the player
opens the Companion drawer or when the Guide mounts with a persisted active
target. The Vite plugin derives the graph from the canonical sections and
menu bindings. Localized labels come from the
same node index as the Guide. The planner follows section transitions and
stops at endings. Retry jumps, menu references, and wires that reconnect
terminated April 20 side stories do not advance the active run.

A plan replays the guide's earlier choices, including skipped menus and
explicit exclusions. The analyzer distinguishes the current run from the
School Life history used by After Story. It applies the relevant persistent
entry and branch checks, then reports any counter, aggregate, route state, or
script guard that the guide leaves for the player to confirm. Choice
classification applies to the selected target and recorded history over this
guide graph. The offline reachability model stays with the formal tooling.

## Formal Verification Layers (`formal/`)

The Lean 4 codebase is organized into four layers:

### 1. Script Compiler (`formal/Compiler/`, `formal/Compile.lean`)
Compiles extracted Siglus script sources (`SceneZH.pck` from Steam build `6751983`) into `formal/Clannad/Generated/Program.lean`. Running `lake exe compile-source <extracted-dir> --check` verifies byte-for-byte reproducibility across all 212 scenes.

### 2. Core Game VM & Kernel Theorems (`formal/Clannad/`)
Independent of guidebook presentation layout:
- `Syntax.lean`, `Semantics.lean`: VM registers (`F`/`G`/`A`/`address`), instructions, `transition`, `titleUpdate`, and `Reachable`.
- `ReadFlow.lean`, `ArmExclusion.lean`, `ChoiceEffect.lean`: Interprocedural register-exposure analysis, arm exclusion, and counterfactual fork soundness.
- `EndingFlow.lean`, `EndingInvariant.lean`, `EndingCard.lean`, `Presentation.lean`, `Endings.lean`, `AfterStory.lean`: Ending classification, presentation coverage, and After Story safety/unlock theorems.
- `Generated/Program.lean` contains the compiled 212-scene program. `Segment.lean` checks scene-local execution. `Unlock.lean` composes the unlock segments from the fresh title, and `Generated/EndingSegments.lean` supplies checked ending paths.

### 3. Guidebook Verification Engine (`formal/Clannad/Verify/`, `Report.lean`)
Checks guidebook declarations in `data/` against the Lean VM:
- `Guide.lean`, `GuideLoader.lean`, `CardReplay.lean`, `SavedChoice.lean`, `GuideHistory.lean`, `Persistent.lean`, `Hidden.lean`: Guide catalog, card/history/persistent/hidden-menu checkers.
- `Verify/{Corpus,Explore,Worklist,Graph,History,Menus,Persistent,EntrySearch,Diagnose,Task}.lean`: Corpus indexing, witness search, domain finding generation, and `clannad-verify diagnose`.
- `initialCorpus` in `Verify/Explore.lean` replays certified segments. `EntrySearch` searches reachable entries for outstanding declarations. `GuardHistory` in `TrackedHistory.lean` retains the choice observed at a guard across a shared continuation.
- `Axioms.lean`: Audits all exported theorems against the strict three-axiom allowlist (`propext`, `Classical.choice`, `Quot.sound`).
- `TestEngine.lean`, `VerifyMain.lean`, `Checks/`: Unit and negative-regression test suites.

### 4. Offline Symbolic Reachability (`formal/ExportModel.lean`, `tools/`, `formal/results/steam-6751983/`)
Exports the default-name Lean program for external BDD fixpoint analysis (`tools/symbolic_reachability.py`) and explicit SQLite exploration (`tools/quotient_explorer.py`). Results and standalone query tooling live in [../formal/results/steam-6751983/README.md](../formal/results/steam-6751983/README.md). External reachability artifacts are advisory/analytical and do not enter Lean's trusted computing base.
