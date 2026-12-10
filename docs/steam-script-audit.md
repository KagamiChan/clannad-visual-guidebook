# CLANNAD Steam Script Audit

Reference record of Steam build `6751983` provenance, bilingual menu alignment, and script-verified mechanics for the CLANNAD Visual Guidebook. Choice wording follows the official game resources in Simplified Chinese, English, and Japanese; scene summaries, route advice, diagram labels, and interface text are guidebook copy.

## Editions & Provenance

| Reference | Edition and source |
| --- | --- |
| Simplified Chinese | Steam app `324160`, public build `6751983`, depot `324163`, manifest `2303305424667285014`. The Siglus pack (`SceneZH.pck`) contains the script sources; its text databases map message serials to Simplified Chinese and Japanese. |
| Japanese | Column `0` of the Chinese depot's text databases (establishes the wording shipped in this build; separately released Japanese editions may differ). |
| English | Steam depot `324161`, manifest `6844585286245687145`, same public build (RealLive `Seen.txt`, checked independently for scene and choice alignment). |

- **Resource digests (SHA-256)**:
  - Chinese `SceneZH.pck`: `65fe798ef89a8b019556b2cf87301355a97bb68aa9e1d9cfda42a8dd09b55e3a`
  - English `Seen.txt`: `cd5cfc47d3010076f0ca4dbcc78f3b7ef5c7176758564b1bb428fbc0445fb59a`
- **Menu alignment**: All `652` options across `302` literal menus matched in meaning and order between the bilingual Siglus message tables and English `Seen.txt`. Seven dynamically assembled Fuko menus were checked separately by shared labels and scene-specific choices.
- **No game executable disassembly or copyrighted text**: Evidence comes strictly from script coordinates, register operations, message serials, and resource digests.
- **Historical manuscript audit**: Pre-Steam proofreading records from the 2008 guidebook are archived in [archive/proofreading-report.md](archive/proofreading-report.md).

## Script-Verified Mechanics by Story Area

### Common Route (April 15–25)

- **April 15 meeting Nagisa (`seen0415.ss:2015`)**: Paying attention sets the flag read directly by Tomoyo's 64-hit combo (`seen2511.ss:983–1016`), Yukine's spell (`seen5423.ss:652,820`; `seen5424.ss:579`), and the fake-girlfriend candidacy (`seen7400.ss:670–682`). Basketball, Fuko Master, and After Story graduation are route-gated (`seen0416.ss:160–171,579,851,1231,1495,1797`; `seen6444.ss:470`). Eating with Kotomi adds one affection point, including the alternate April 16 encounter (`seen4415.ss:243–298`).
- **April 18–22 successors & skipped menus**:
  - `seen2418.ss:697` arm 1 returns at `:757` before the drama-club test (`:900`); callers at `seen0418.ss:559` and `:586` continue to `seen6418.ss:368` and `seen0418.ss:604`.
  - April 19 Yukine departure third destination is "Go home" (`seen0419.ss:399–407`, `SEEN0419.org:988`).
  - April 21 lunch (`seen6421.ss:104`, serials `18026430`/`18026440`): cafeteria writes the cold flag (`seen6421.ss:238`) and continues via `seen0421.ss:196,243`; skipping reaches `seen0421.ss:276`; window enters the bread scene (`seen6421.ss:356–357,375`, serials `18027520`/`18027530`/`18027630`) and writes the bread flag (`seen6421.ss:379`), which diverts April 24 at `seen0424.ss:32–43`.
  - April 22 (`seen2422.ss:1395` arm 1) returns at `:1595`; `seen0422.ss:343–345` jumps to TV at `:407` and branches at `:628,905`.
  - Sunohara meeting Yukine on April 22 (`seen0422.ss:301` → `seen5421.ss:675`) skips `seen5422.ss:49` and is read at `seen5423.ss:8` and `seen0424.ss:1101`.
- **April 23–24 public / Kotomi / Nagisa / forbidden-route boundaries**:
  - Public April 23 requires the Kotomi route flag clear (`seen0423.ss:126,849`); an active Kotomi flag transfers at `:214,217,856,921` (including broadcast `seen4423.ss:481`).
  - Forbidden route acceptance at `seen0423.ss:621` reaches narration serial `06001960` (`seen0666.ss:553`) and returns to title at `:568`.
  - Drama-club knowledge from April 15 courtyard (`seen0415.ss:1341,1500,1598`) gates the three-excuse menu at `seen2423.ss:1927` (read at `:1774`). Skipping `seen2423.ss:1927` and two explicit answers share the false arm at `seen2424.ss:748`.
  - April 21 lunch choice (`seen2421.ss:346–353,1120`, serials `05015470`/`05015480`) is recalled on April 24 (`seen0424.ss:205–206`).
  - Shared alternate menu occurrences: `seen0423.ss:353` (`00046100`–`00046120`) and `seen0424.ss:249` (`00052150`–`00052170`) return at `seen0423.ss:422` / `seen0424.ss:318`.
- **April 25 Fuko encounter**: Common branch tests the April 23 juice flag (`seen0423.ss:777`, `seen6423.ss:1101`) at `seen0425.ss:206` and presents `seen0425.ss:219` (`00057800`/`00057810`, prank call at `:227`, Kappei branch at `:252,326`). Nagisa's separate occurrence is at `seen6425.ss:1102` (`18052120`/`18052130`, prank call at `:1110`).

### Fuko & Fuko Master

- **April 23–29 prank menus & retries**:
  - April 23 guard tests both waiting and throwing the starfish (`seen2422.ss:1256`, `seen1003.ss:63–69`).
  - April 24 callers (`seen6424.ss:85` vs `seen0424.ss:1158`, split by `seen0424.ss:32`) share `seen1004.ss:1493`. April 25 returns at `seen1005.ss:107,1184`.
  - April 26 (`seen1006.ss:7–52`) requires an April 24 or 25 prank (dating Nagisa bypasses April 25 at `seen6425.ss:668–1424`). Partner and carving retry; option 4 exits at `seen1006.ss:620`; nose and relocation retry at level 2 (`seen1006.ss:539–586`).
  - April 28 (`seen1008.ss:21–41`, gated by `seen1428.ss:3217–3225`): relocation and partner always retry (`seen1008.ss:183,203`); nose and carving retry at level 2 and otherwise advance (`seen1008.ss:130–225,311–318,382`).
  - April 29 (`seen1009.ss:54–72`): skipping April 28 shortcuts via `:15–19` to `#SANAEPAN` (`:439`, feeding at `:519`, ending at `:569` without changing mastery count); relocation advances even at level 2; partner always retries (`:173–175,309–339,420–431,584`).
- **Fuko User & Fuko Master**: Four mastered skills grant **Fuko User** (`seen1009.ss:571–579`). Combined with pinching Fuko's nose on April 27 (`seen1427.ss:484–515`) and massaging it on April 30 (`seen1430.ss:1722,1802–1819`), this awards **Fuko Master** (`G[22]` / `G[117]`).
- **Fuko route endings**:
  - April 26 entry from Nagisa's scene requires Fuko acquaintance and no dating relationship (`seen6426.ss:31–38`, `seen6444.ss:321–475,773–791`).
  - May 11 (`seen1511.ss:99,315`) and May 16 dorm menus (`seen1516.ss:858–860,1019,1031–1033,1190`, gated by April 24 embrace) feed the May 17 test (`seen1517.ss:200`, counting calls at `seen6423.ss:1119`, `seen6424.ss:83`, `seen6425.ss:1108`).
  - Endings: Bad (`seen1517.ss:227`, serial `04105720`, title `:261`), True (`seen1518.ss:849–852`, serial `04110040`, title `:1106`), Good 1 (`seen1518.ss:1007`, serial `04110580`), Good 2 (`seen1518.ss:1004`, serial `04110560`). True and both Good endings set the clear flag at `:1081` and call credits at `:1091`.

### Kotomi

- **Affection threshold on confession**: Confessing adds one affection point *before* checking the threshold (`seen4505.ss:300,753`). Declining always enters the gentleman scene; confessing enters it only if the updated total is ≤ 5 (a prior total of 5 becomes 6 and clears).
- **Six bad endings** (all return to title at `seen4999.ss:75`; first four share `seen4904.ss:676`):
  1. Watching on April 30 (`seen4430.ss:1020`, arm 0 `03053370`, write `:1094`) takes priority at `seen4504.ss:40–41` → `seen4904.ss:59–62` (`03115160`).
  2. Gentleman's question on May 3 (`seen4503.ss:239`, arm 0 `03065280`, write `:355`) checked at `seen4504.ss:43–44` → `seen4904.ss:173–176` (`03115560`).
  3. Forcing a date on May 4 (`seen4504.ss:708–711`, `03068720`) → `seen4904.ss:391` (`03116440`).
  4. Repeating the request on May 5 (`seen4505.ss:824,836`, `03077450`) → `seen4904.ss:426` (`03116520`).
  5. Quitting on May 10 (`seen4510.ss:260,268`, `03099020`).
  6. May 11 forced branch / quit (`seen4511.ss:849,852,893,899`, `03102730`).

### Misae & Tomoyo

- **Misae**: Finding the cat (`seen0418.ss:604–728`, `seen0420.ss:142–147`) unlocks the May 11 offer (`seen7500.ss:786`). Skipping `seen0418.ss:636` takes the false arm at `seen2511.ss:1445`. Prior Misae clear affects the subsequent CG and light orb (`seen2511.ss:1445–1478,1647–1775`).
- **Tomoyo**: 64-hit combo checks the completed Koumura ending (`G[15]` at `seen2511.ss:1026`) and April 15 Nagisa flag (`seen2511.ss:983–1016`).

### Fujibayashi & Fake Girlfriend

- **Kyou / Ryou eligibility & storeroom variants**: Following Kyou on April 23 sets "Kyou's resolve" (`seen3423.ss:403,747` → `seen5424.ss:1887`, storeroom B when refusing her bento next day and continuing the spell; Escape yields storeroom A). Refusing Kyou's later offer sets the flag returning Ryou candidates to the candidate menu (`seen0424.ss:904–908`, `seen3424.ss:1483,1559`, `seen7400.ss:358–363,654,670–682`).
- **Fake girlfriend retries (`seen7400.ss`)**: Availability tests are at `:661,673,1068,1401`; both prank choices at `:1712` (`SEEN7400.org:5529`) return via `:1801,1811` to `:183` (retries at `:363,1817` visit `:173` first).
- **Fujibayashi common bad endings (`seen0444.ss`)**:
  - Ending 1: `seen3513.ss:1506` (flags clear, day background `seen0444.ss:14` `c9e0e1de`, no monologue).
  - Ending 2: `seen3426.ss:1712` (Kyou flag set, monologue `seen0444.ss:78`, serial `90740`).
  - Ending 3: `seen3425.ss:695` (evening flag set, evening background `seen0444.ss:20` `374f1a55` + same monologue).

### Yukine & Koumura

- **Yukine common bad endings (`seen0444.ss`)**:
  - Ending 1: `seen5430.ss:3810–3812` → two-line homecoming `seen0444.ss:27–29` (`90470`–`90480`).
  - Ending 2: `seen5430.ss:4169–4171` → one-line homecoming `seen0444.ss:27,31–33` (`90500`).
  - Both share the Yukine monologue (`:70–71`, `90700`–`90710`) and post line (`:99`, `90850`).
- **First-clear lights**:
  - Yukine (`seen5430.ss:6230–6232`): first clear sets `G[30]` and increments `G[0]`; repeat clears bypass to `:6686`.
  - Koumura (`seen7300.ss:648–654,666`): first clear sets `G[15]` and increments `G[0]`; repeat clears bypass the award.

### Kappei

- **Route prerequisites**: Helping Yoshino on April 20 and the April 21 résumé choice govern Kappei's continuation and good ending (`seen7600.ss:235–272,7563–7857`).
- **Common bad endings (`seen0444.ss`)**:
  - Ending 1: `seen7600.ss:7855–7857` (`F[321]`) → Kappei monologue `seen0444.ss:82–85` (`90780`–`90800`).
  - Ending 2: `seen7600.ss:3323–3325` (`F[314]`) → evening background `seen0444.ss:18–20` (`374f1a55`), no monologue.
- **Centered epilogue displays**: `seen7600.ss:8861` (`11030050`) and `:9656` (`11032270`) invoke `$disp_centering_mojiobj` (`_system_adv.ss:800`), emitted in the Lean model as `.event (.centered serial)` (see `formal/results/steam-6751983/centered-display.json`).

### Sunohara Siblings

- **First vs. repeat clears (`seen7400.ss:15123–15146`)**: First clear passes `:15128`, sets the clear flag (`:15129`), adds a light (`:15134`), and displays it (`:15136`). Repeat clears take the false arm at `:15128` and bypass the award. Both return to title at `:15146`.

### Nagisa, Basketball, Gunfight & Baseball

- **Basketball**: Asking Koumura to join (`seen6426.ss:1286`, `SEEN6426.org:4152`) plus Nagisa on the team and prior Yoshino meeting lets Yoshino replace Nagisa (`seen6430.ss:959`, `SEEN6430.org:3218`). Practice promise has alternate occurrences at `seen6428.ss:4457` (`18081970`/`18081980`) and `:4542` (`18082250`/`18082260`), writing at `:4505`/`:4590` and joining at `:4604`. Final pass menu has five teammate variants (`seen6430.ss:1549,2150,2809,3681,4376`; `SEEN6430.org:5055,6956,9082,11828,14027`). Recruiting Yukine checks `seen6428.ss:3670–3673`.
- **April 29 wish**: Requires a light and spends one at most once (`seen6429.ss:335,400,412–414`), gating Fuko's recovery and Kouko's wedding in After Story (`seen6802.ss:4372–4376,4468–4470,4523–4525,5622–5624,5696–5703,5755–5760`; `SEEN6802.org:14828,15115,15270,19207–19231`).
- **May 11 title-menu terminations (`seen6511.ss`)**: Flag write at `:223`, check at `:675`, return at `:764`; alternate menu at `:837` returns on "Watch silently" (`:946`) and continues on "Yell" (`:997`).
- **Gunfight & common bad ending split (`seen0426.ss:876` → `seen0444.ss`)**: Refusing Kyou's bento sets `F[307]` (`seen3424.ss:1559`, returns `:1671`), showing Kyou's monologue (`seen0444.ss:77–80`, `90740`–`90760`). Accepting the bento (`seen3424.ss:1483`) jumps via `seen0424.ss:908` to `seen3425.ss` and never reaches `seen0426.ss:876`. Skipping the bento event (`F[306]==0` bypassing `seen0424.ss:195`) reaches `seen0426.ss:876` with `F[307]==0`, showing day background `seen0444.ss:14` (`c9e0e1de`).
- **Amateur baseball (`seen0425.ss:558`, `seen0426.ss:515,845–876`, `seen0428.ss:10–16`, `seen0429.ss`)**:
  - Draw with Tomoyo absent bypasses her attack and fails the baseball invitation.
  - Without Fuko or Yoshino, Nagisa plays right field (`seen0429.ss:988`), Akio's injury (`:2004–2048`) ends the game, and the April 15 courtyard flag (`seen0415.ss:1498`, tested at `seen0429.ss:2050`) splits Ending 1 (`:2051`, `79710`) and Ending 2 (`:2054`, `79730`, title `:2066`).
  - Fuko alone loses by 1 run (`:4504`), Yoshino alone loses by 2 runs (`:4510`, title `:4835`); recruiting both wins and enters credits (`:5142`, title `seen9999.ss:1012`).

### After Story

- **Light thresholds & key branches (`seen6800.ss`, `seen6801.ss`, `seen7100.ss`)**:
  - Akio-route threshold: `G[0] >= 11` (`seen6800.ss:10667`).
  - True Ending threshold: `G[0] == 13` (`seen6801.ss:5055`, `SEEN6801.org:16650`).
  - Running-of-the-bulls option 1 (`seen6800.ss:6911`, `SEEN6800.org:22443`) jumps at `seen6800.ss:6974` to `seen6800.ss:7011` (`SEEN6800.org:22696`).
  - May 12 television/cupboard & Nagisa disagreement/outing choices: `seen6800.ss:6476,6560–6564,10724–10728,11028–11043`; `SEEN6800.org:34059,34251`; `seen7100.ss:2729–2732`.
  - Father-visit bad ending: declining to visit or hitting something (`seen6800.ss:11170,11862`; `SEEN6800.org:35661,37974`) both trigger the title return at `seen6800.ss:14591,14725` (`SEEN6800.org:46706`).
