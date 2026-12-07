# Script Consistency Static Verifier — Development Plan

## 1. Goal and Scope

Build a **read-only, deterministic, zero-LLM local verifier** (`scripts/verify-script-consistency.mjs`) that checks structural consistency between the canonical guidebook data (`data/sections/**/*.json`, `data/menus/pages/*.json`) and the extracted Siglus `.ss` scripts from **Steam Build `6751983` (Depot `324163`)**.

### Core Principles
- **Read-only & local-only**: Reads extracted `.ss` files from a local path supplied via `CLANNAD_SS_DIR` (or `--ss-dir`). Never writes to `data/`, never commits extracted game text, and does not modify existing CI or `scripts/validate.mjs`.
- **Soundness over guesswork**: A hard `ERROR` is emitted **only** when the parser and CFG traversal fully understood every relevant construct along the checked paths. Unparsed instructions, unresolved calls/returns, unmapped intervening menus, or traversal budget exhaustion are reported explicitly as `EVIDENCE_GAP`, never as false `ERROR`s.
- **Evidence-first**: Leverage the existing menu witnesses already in `data/menus/pages/*.json` rather than heuristic title matching.
- **Smallest useful first pass**: Defer CI fingerprint snapshots, global Def-Use analysis, and allowlist machinery until Phase 1 findings against Build `6751983` demonstrate a concrete need.

### Explicit Non-Goals (Phase 1)
- No full Siglus VM or path-sensitive symbolic execution.
- No automatic mutation of `data/sections/**/*.json`.
- No `script-fingerprint.json`, no CI integration, and no `script-consistency-allowlist.json` in Phase 1.
- No hard `ERROR`s for `conditionRef`, `routeBadges`, or orb (`＠光`) writes until specific reaching assignments and expressions are explicitly mapped.

---

## 2. Inputs and Existing Witnesses

### Guidebook Inventory (Phase 1 Baseline)
- **Sections**: 35 canonical sections (`data/sections/**/*.json`), 1,838 nodes, 2,275 edges.
- **Steam Menu Witnesses** (`data/menus/pages/*.json`):
  - **393** guide menus total:
    - **301** `live-choice` menus
    - **47** `historical-reference` menus
    - **45** `historical-choice` menus
  - **846** choice occurrences across **606** unique message serials.
  - Witness fields available per menu: `id`, `scriptMenuId`, `page`, `parentId`, `scene`, `menuLine`, `role`, `variants`, and per choice: `nodeId`, `serial`, `index`, `extra`, `outcome`.

### Scope Rules for Menu Roles
- **Live direct-edge and menu-bijection checks apply strictly to the 301 `live-choice` menus**, with each live occurrence and each entry in `variants` evaluated independently.
- **47 `historical-reference`** and **45 `historical-choice`** menus are **excluded** from the live direct-edge rule (they do not represent live in-game menu prompts at those guide nodes).
- Every run reports **actual witness coverage** (matched vs. unmatched counts across `live-choice` menus and occurrences) with an explicit reason for each unmatched instance (e.g., missing `menuLine`, dynamic `SELBTN` syntax, multi-occurrence ambiguity).

---

## 3. Architecture

```mermaid
flowchart LR
  SS["CLANNAD_SS_DIR/*.ss\n(Build 6751983, Depot 324163)"] --> Parser["1. Focused Siglus .ss Parser\n(proven menu & CF subset)"]
  Parser --> CFG["2. Scene & Cross-Scene CFG\n(explicit unknown-node markers)"]
  Data["data/sections/**/*.json\n+ data/menus/pages/*.json"] --> Checks["3. Verification Rules\n(Bijection / Reachability / Missing Edge / Endings)"]
  CFG --> Checks
  Checks --> Report["4. Structured Report\n(ERROR / WARN / EVIDENCE_GAP / INFO)"]
```

### Planned Modules (Phase 1)
- `scripts/siglus/parse-ss.mjs`: Line-preserving parser for the proven Siglus `.ss` control-flow and menu subset.
- `scripts/siglus/build-cfg.mjs`: Intra-scene and cross-scene CFG builder that explicitly tags unsupported instructions and unresolved jumps/calls instead of silently dropping them.
- `scripts/verify-script-consistency.mjs`: Minimal read-only CLI that loads `data/` + `.ss`, runs the checks, and emits a terminal summary plus optional JSON report.

---

## 4. Supported `.ss` Subset & Soundness Semantics

### 4.1 Parser Subset (Proven Syntax Only)
Support only the constructs required to witness menus, branch dispatch, scene transitions, and distinguishing outcome writes:
- **Menus**:
  - `SELMSG(...)` / `SEL(...)` with `@mes_sel(serial, ..., text)` entries (including multi-line calls and conditional choice guards). Plain `SEL(...)` is treated as a menu boundary when its arguments parse as top-level choices; unresolved syntax is reported as `EVIDENCE_GAP`. Build `6751983` contains seven plain `SEL(...)` occurrences and all seven are inside comments, so none are live boundaries.
  - `SELBTN(...)` with dynamic choice entries (e.g., `events/48` `seen1002.ss`–`seen1009.ss` skill menus) and retry loops (e.g., `seen0555.ss` `#START`/`#END` retry).
- **Control Flow**:
  - `IF(expr) { ... } ELSEIF(expr) { ... } ELSE { ... }`
  - `SWITCH(expr) { CASE ... }`
  - `#LABEL`, `GOTO #LABEL`, `GOSUB #LABEL`, `RETURN`
  - `JUMP(seenXXXX)` / `FARCALL(seenXXXX[, NN])`, where `NN` is the numeric label index (for example `00` → `#Z00`). The reviewed Build `6751983` corpus contains 93 numeric `FARCALL` calls and no `FARCALL(seenXXXX, #Zxx)` form.
- **Explicit Outcome Effects**:
  - Direct variable assignments (`＠var = const`, `＠var = ＠var ± const`, `＠var += const`, `＠var -= const`) when needed as distinguishing outcome witnesses. Build `6751983` uses direct writes for the teacher roles in `seen1503.ss` and compound increments for Kotomi’s affection in `seen4505.ss:300`.
- **Verified vs. Illustrative References**:
  - Verified Build `6751983` witnesses cited in this plan: `seen6801.ss:5055` (`IF(＠光==13) { JUMP(seen6803) }`), `seen0555.ss` (`#START`/`#END` retry), `seen1002.ss`–`seen1009.ss` (`SELBTN` skill menus), and `seen1503.ss` (teacher role flags at line 1475).
  - Any other scene, label, or branch reference mentioned in rule descriptions is illustrative unless verified against Build `6751983` during execution.
- **Unknowns**:
  - Any unrecognized jump/call/macro/branching construct that could affect control flow is recorded as an `UnknownControlFlow` node at `(scene, line)` so downstream checks know the path is incomplete.

### 4.2 Four-Tier Diagnostic Taxonomy
| Level | Meaning | Exit Code Impact |
|---|---|---|
| `ERROR` | Proven contradiction where all relevant script paths were parsed and traversed completely. | Non-zero (`1`) |
| `WARN` | Advisory finding requiring manual review (e.g., identical destination suggesting a possible duplicate ending, or advisory condition/badge observation). | `0` |
| `EVIDENCE_GAP` | Traversal or matching could not conclude due to unmapped intervening menu, unresolved call/return, unsupported instruction, or step/depth budget exhaustion. | `0` (reported explicitly in summary) |
| `INFO` | Coverage statistics and witness accounting. | `0` |

---

## 5. Verification Rules

### Rule 1: Live Menu Structure & Parallelism (`live-choice` only)
For each of the 301 `live-choice` menus (and each variant independently), anchored by `(scriptMenuId, scene, menuLine)` and `(serial, index)`:
1. **Choice Count & Mapping**: Verify that mapped guide choice nodes align with the parsed script menu options (accounting for `extra` / dynamic / retry choices explicitly marked in the menu witness).
2. **Parallel Fan-Out (No Serial Chaining)**: All mapped choice nodes of the same `live-choice` menu must be direct outgoing children of `parentId` (`parentId → choice_i`). An edge `choice_i → choice_j` between sibling options of the same menu is a proven `ERROR` (catches `events/48`-style broken serial chains).
3. **Coverage Accounting**: Every unmatched `live-choice` menu or occurrence is logged with its exact reason (`EVIDENCE_GAP`).

### Rule 2: Structural Reachability & Missing Script Successors
Checking reachability must work in **both directions** and respect soundness boundaries:

1. **Guide-to-Script Edge Check (Soundness of Guide Edges)**:
   - Given a guide edge from an anchored option `optA` to a downstream anchored node `targetB` (next `live-choice` menu or anchored condition/ending):
   - Traverse the `.ss` CFG forward from `optA`'s branch entry, OR-branching across `IF`/`SWITCH` arms and following resolved `GOTO`/`JUMP`/`FARCALL`.
   - Each `FARCALL` entered during that traversal records its caller continuation. Only an explicit `RETURN` resumes it. A menu reached inside a call is a boundary, and a return to title terminates the path. Cross-scene jumps within a call, calls that fall through without returning, and returns reached without a caller context still need evidence.
   - **Important semantic note**: OR-traversing `IF` branches proves *possible structural reachability* at most (not flag-feasible reachability).
   - **Strict error gate**: Emit `ERROR: UNREACHABLE_EDGE` **only if** traversal terminated cleanly without hitting any `UnknownControlFlow`, unmapped intervening menu, unresolved `GOSUB`/`RETURN`/`FARCALL`, or step/depth budget limit. Otherwise emit `EVIDENCE_GAP` with the exact blocking `(scene, line, reason)`.
2. **Script-to-Guide Successor Check (Completeness / Missing Guide Edges)**:
   - Starting from a proven script branch point (an anchored `live-choice` option, or an explicitly anchored `IF` condition such as the verified Build `6751983` witness `p67_box_1_0` ↔ `seen6801.ss:5055` `IF(＠光==13) { JUMP(seen6803) }`):
   - When a script branch deterministically reaches a known anchored successor, verify that a corresponding outgoing path exists in the guidebook graph. For P67, the verified true branch enters `seen6803` at `seen6801.ss:5057` and is represented by `p67_box_2_0`.
   - If the script proves a direct branch successor exists and the guidebook omits the edge, emit `ERROR: MISSING_GUIDE_EDGE`. (This ensures the `p67_box_1_0 → p67_box_2_0` deletion fixture is actually caught.)

### Rule 3: Ending Merge Verification & Duplicate Suggestions
Because a shared destination `seenXXXX` or `#LABEL` can still branch on different flags inside the destination — and conversely, different entry scenes/labels can still converge downstream to the same terminal outcome:
1. **Terminal Outcome Witness**: Represent each ending path by an explicit terminal outcome witness combining `(terminalScene, terminalLabel, distinguishingEffects[])`, where `terminalScene`/`terminalLabel` is traced to a proven terminal outcome and `distinguishingEffects` captures known distinguishing flag assignments on the path (e.g., verified `seen1503.ss` flags `＠渚が先生役=1`, `＠朋也が先生役=1`, `＠春原が先生役=1`).
2. **Merged Endings (`quit` nodes with `inDegree > 1`)**:
   - Marked **verified** only when all incoming paths share a matching explicit terminal outcome witness.
   - Emit `ERROR: INCOMPATIBLE_ENDING_MERGE` **only** when two incoming paths are proven to reach **distinct terminal outcomes with explicit witnesses**, or have **proven contradictory distinguishing outcome effects**.
   - A different entry scene/label alone (whose terminal outcome has not been traced to completion) is reported as `EVIDENCE_GAP`, never as an `ERROR`. Likewise, if destination matches but distinguishing flags are unknown/unmapped, report `EVIDENCE_GAP`.
3. **Separate Endings (`quit` nodes in the same section)**:
   - When two separate `quit` nodes share an identical destination `(targetScene, targetLabel)`, emit `WARN: POTENTIAL_DUPLICATE_ENDING` for manual review (never auto-assert equivalence from destination alone).

### Rule 4: Advisory Checks (Deferred to Post-Phase 1 Hardening)
- **`conditionRef`**, **`routeBadges`**, and **`＠光` orb writes** remain strictly **advisory (`WARN` / `INFO`)** in Phase 1.
- Promoting any of these to `ERROR` requires explicit per-node expression and reaching-assignment witnesses; global variable-name matching or title wording is explicitly out of scope as an error proof.

---

## 6. CLI Interface (Minimal First Pass)

```bash
# Run against local extracted Build 6751983 scripts
node scripts/verify-script-consistency.mjs --ss-dir "C:/path/to/extracted"

# Filter to a single section while iterating
node scripts/verify-script-consistency.mjs --ss-dir "C:/path/to/extracted" --section fuuko/43

# Write machine-readable report to tmp/ (untracked)
node scripts/verify-script-consistency.mjs --ss-dir "C:/path/to/extracted" --json tmp/script-consistency.json

# Run self-contained synthetic fixture suite (no game files required)
node scripts/verify-script-consistency.mjs --test
```

Exit codes:
- `0`: Zero `ERROR`s (may include `WARN` and `EVIDENCE_GAP`).
- `1`: One or more proven `ERROR`s (or fixture test failure).
- `2`: Invalid CLI arguments or missing/unreadable `CLANNAD_SS_DIR` (when not in `--test` mode).

---

## 7. Fixture Strategy and Acceptance Criteria

### 7.1 Synthetic Fixture Matrix (Zero Copyrighted Game Text)
All automated verifier tests use small synthetic `.ss` scripts and synthetic mini-sections (placed under a dedicated test fixture helper or `tmp/` during runs, containing **no** extracted CLANNAD text):
1. **Normal `SELMSG` menu**: Verifies clean 1-to-1 choice bijection and forward reachability (`0 ERROR`, `0 EVIDENCE_GAP`).
2. **Dynamic `SELBTN` / retry menu (`events/48` & `seen0555` shape)**:
   - Parallel fan-out passes;
   - Mutated serial chain (`choice_0 → choice_1`) fails with `ERROR` (Rule 1).
3. **Missing branch edge (`p67_box_1_0 → p67_box_2_0` shape)**:
   - Complete graph passes;
   - Deleting the `IF == true` branch edge fails with `ERROR: MISSING_GUIDE_EDGE` (Rule 2).
4. **Evidence gap soundness**:
   - Inserting an unmapped intervening `SELMSG`, unresolved `FARCALL`, or budget cutoff produces `EVIDENCE_GAP` and **never** a false `ERROR`.
5. **Ending merge / split**:
   - Compatible terminal outcome witness merge passes;
   - Merging two paths proven to reach distinct terminal outcomes with explicit witnesses, or proven contradictory distinguishing flags, fails with `ERROR: INCOMPATIBLE_ENDING_MERGE`;
   - Merging two paths entering different intermediate scenes/labels whose terminal outcome is untraced produces `EVIDENCE_GAP` (never a false `ERROR`);
   - Two separate `quit` nodes pointing to the same destination emit `WARN: POTENTIAL_DUPLICATE_ENDING`.

### 7.2 Phase 1 Acceptance Criteria
1. All 5 synthetic fixture scenarios pass deterministically via `node scripts/verify-script-consistency.mjs --test` with zero dependency on `CLANNAD_SS_DIR`.
2. Running against local Build `6751983` (`CLANNAD_SS_DIR`) completes cleanly without crashing, reports exact witness coverage across all 301 `live-choice` menus (and their variants) with explicit reasons for every unmatched instance, and keeps all 47 `historical-reference` and 45 `historical-choice` menus out of the live direct-edge rule.
3. Zero extracted game text is written into tracked repository files; `data/`, `guidebook/`, `scripts/validate.mjs`, and CI remain untouched by the verifier itself.
4. Any follow-up expansion (CI fingerprint snapshots, global Def-Use, allowlist file) is decided only after reviewing the real Phase 1 baseline report.

## Phase 1 Baseline

The verifier processed 228 scripts and 35 guide sections. All 301 live menu occurrences, five variants and 657 mapped direct choice edges matched. Both P67 branches and the three P47 teacher-role outcomes were verified. Other ending equivalence checks still require explicit witnesses.

- P63 has one missing edge. The second choice at `seen6800.ss:6911` jumps at line 6974 to the menu at line 7011. The guide sends `p63_box_10_1` straight to May 16.
- P39 has two retry warnings. Both choices at `seen7400.ss:1712` return to the earlier menu at line 183, while the guide advances to the event.
- The report records 300 evidence gaps, including unresolved continuations and ambiguous successors.

---

## 8. Game-side structural snapshot and refresh

A local exporter will reuse `parse-ss` and `build-cfg` to produce a deterministic snapshot from the Steam scripts. Store the structural fields the verifier uses, identified by game scene, line and choice serial. Record the Steam build and the SHA-256 of each source resource represented. Keep dialogue and choice text in the local game resources. Guide bindings stay in `data/menus/`, so the snapshot can be reused across guide ID changes.

CI will run `verify-script-consistency.mjs` against the committed snapshot and the current guide. The three-language choice comparison will continue to read the local Steam resources. The 18 route replays are evidence for this audit revision. Keep them at that revision when changing guide IDs.

If a reader reports a discrepancy after a game update, export that build and compare the affected path and fingerprints with the audited baseline. A difference on that path establishes a change in the game data. If the snapshots agree, inspect the guide and the player's relevant state. The parser currently identifies variables within each scene, so cross-scene state and unsupported control flow can still require direct script evidence.

Before adopting the snapshot in CI, confirm it reproduces the direct script verifier’s menu inventory, check counts and diagnostics. Deliberately change one real guide choice or relation in a temporary copy and confirm the verifier detects it.
