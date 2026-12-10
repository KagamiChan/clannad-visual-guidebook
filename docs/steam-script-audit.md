# CLANNAD Steam script audit

The guide covers the original 69 manuscript pages. The language selector provides Simplified Chinese, English and Japanese. Player choices use the wording of the corresponding game resources. Scene summaries, route advice, diagram labels and interface text are guidebook translations.

## Editions and evidence

| Reference | Edition and location |
| --- | --- |
| Simplified Chinese | Steam app 324160, public build 6751983, depot 324163, manifest 2303305424667285014. The Siglus pack contains the script sources. Its text databases associate message serials with Simplified Chinese and Japanese. |
| Japanese | Column 0 of the same Chinese depot’s text databases. This establishes the wording shipped in this build. A separately released Japanese edition may differ. |
| English | Steam depot 324161, manifest 6844585286245687145, same public build. The English game uses RealLive. Its scene and choice positions were checked separately from the Siglus build. |

The SHA-256 digests are `65fe798ef89a8b019556b2cf87301355a97bb68aa9e1d9cfda42a8dd09b55e3a` for the Chinese `SceneZH.pck` and `cd5cfc47d3010076f0ca4dbcc78f3b7ef5c7176758564b1bb428fbc0445fb59a` for the English `Seen.txt`. The evidence came from the game resources. It did not require examining either executable.

Reviewers compared 652 bilingual message-table entries with the 652 English options in 302 literal menus. All matched in meaning and order within their scenes. Seven dynamically assembled Fuko menus required a separate check of the shared labels and scene-specific choices. The guide uses a subset of those menus, sometimes showing one menu in multiple places or referring back to it on a later date. Each guide occurrence retains its own location. The records include the game scene, source line or message serial and available alternatives. [Guide bindings](https://github.com/KagamiChan/clannad-visual-guidebook/blob/e77e6a657469445f8b8a3e8018171bbaa7261aed/generated/steam/bindings.json) · [Coverage and findings](https://github.com/KagamiChan/clannad-visual-guidebook/blob/e77e6a657469445f8b8a3e8018171bbaa7261aed/generated/steam/coverage.json)

## Decisions that affect play

| Guide page | What the Steam script establishes | Evidence |
| --- | --- | --- |
| P02–P03 | Choosing to pay attention on April 15 sets the flag for meeting Nagisa after school. The flag has direct event roles in the 64HIT combo (read at `seen2511.ss:983`, with real combo/attack calls at 997–1016; Tomoyo attacks), Yukine’s spell (`seen5423.ss:652,820`; `seen5424.ss:579`) and the fake-girlfriend candidacy (`seen7400.ss:670–682`). Basketball, Fuuko Master and After Story graduation are route-gated: the non-late bread promise (`seen0416.ss:160–171,579,851`) and late `#NAKANIWA` path (`seen0416.ss:1495,1797`) both require the April 15 meeting; Fuuko Master has one story entry (`seen6444.ss:470` / `SEEN6444.org:1514`) reached from `seen6426.ss:38,554` or `seen6445.ss:409`, while ordinary `seen0426.ss` never jumps to `seen1426.ss`. After Story reads persistent attendance/clear state, so this is route entry, not attendance selection. Eating with Kotomi adds exactly one affection point, including the alternate April 16 encounter. | `seen0415.ss:2015`, `seen2511.ss:983–1016`, `seen5423.ss:652,820`, `seen5424.ss:579`, `seen7400.ss:670`, `seen0416.ss:160–171,579,851,1231,1495,1797`, `seen6444.ss:470`, `SEEN6444.org:1514`, `seen4415.ss:243–298` |
| P11–P12 | After meeting Yukine and leaving without speaking to her, the third destination is “Go home”. On April 20, helping Yoshino matters for Kappei’s good ending. The separate résumé decision after the April 21 accident determines whether his story continues. | `seen0419.ss:399–407`, `SEEN0419.org:988`, `seen7600.ss:235–272,7563–7857` |
| P18–P19, P39 | Following Kyou affects Ryou’s eligibility indirectly. Accepting Kyou’s later offer diverts the route. Refusing it sets a flag that sends players who choose Ryou back to the candidate menu. Escaping on April 23 avoids that obstacle. In the gym-storeroom variants, Escape takes the ordinary A version; Follow sets “Kyou’s resolve” and takes the special B version (`seen3423.ss:403,747` → `seen5424.ss:1887`), matching the P18/P33 graph. A has Kyou afraid of the dark and wanting to stay close; B has her discuss Ryou and test “what if the one you liked was me?”. B requires refusing her bento the next day and continuing the storeroom spell; Escape, or reaching Kyou without that talk, gives A. Separately, Nagisa can regain eligibility after the cafeteria choice if the spell encounter actually brings her into the scene. Trying the spell alone is insufficient. | `seen3423.ss:403,747`, `seen0424.ss:904–908`, `seen3424.ss:1483,1559`, `seen7400.ss:358–363,654,670–682`, `seen5423.ss:596–752`, `seen5424.ss:1887` |
| P23 | Within Nagisa’s scene, the scripted skip on April 24 and explicitly choosing to watch lead to the same label. With the Fuko-acquaintance flag and no dating relationship, the April 26 question can enter Fuko’s route. Declining it continues to the bad ending. An unrelated route that never visits Nagisa’s scene is a different case. | `seen6424.ss:643–657,761`, `seen6426.ss:31–38`, `seen6444.ss:321,374,391–475,773–791`, `SEEN6444.org:1297` |
| P25–P29 | P25 recalls an April 21 lunch choice when checking the outcome on April 24. The two historical answers have serials 05015470 and 05015480. On Misae’s path, finding the cat unlocks the May 11 offer to help. Previously clearing her route affects the subsequent CG and light orb. | `seen2421.ss:346–353,1120`, `seen0424.ss:205–206`, `seen0418.ss:604–728`, `seen0420.ss:142–147`, `seen7500.ss:786`, `seen2511.ss:1445–1478,1647–1775` |
| P42 | Confessing adds one affection point **before** the threshold check. Declining the confession always enters the gentleman scene. Confessing also enters it when the updated total is at most five. A prior total of five becomes six on confession and clears this check. | `seen4505.ss:300,753` |
| P43, P46 | Three surviving April 26 paths share a prank check. The menu requires having performed a prank on April 24 or 25. For the separate hallway encounters, dating Nagisa removes the April 25 opportunity. | `seen1426.ss:1396,1697,1942`, `seen1006.ss:7–52`, `seen6425.ss:668–1424` |
| P49–P50 | On April 26 the partner and carving choices reopen the menu. The fifth choice exits. The nose and relocation choices reopen it at level 2. On April 28 the relocation and partner choices always retry, including on repeat visits. The nose and carving choices retry at level 2 and otherwise advance. On April 29 relocation advances even at level 2. The partner choice always retries. | `seen1006.ss:52–66,539–586,620`, `seen1008.ss:21–41,130–225,311–318,382`, `seen1009.ss:54–72,173–175,309–339,420–431,584` |
| P50 | The April 29 title **Fuko User** requires four mastered skills. With that title, pinching Fuko’s nose on April 27 and choosing to massage it on April 30 earns **Fuko Master**. Both source flag writes occur on one checked playthrough. Changing only the April 27 choice preserves Fuko User and misses the promotion. | `seen1009.ss:571–579`, `seen1427.ss:484–515`, `seen1430.ss:1722,1802–1819` |
| P53, P58, P61 | The final basketball pass names the player’s actual teammate. Five variants exist. Recruiting Yukine means asking her for help. In baseball, Fuko alone produces a one-run loss and Yoshino alone a two-run loss. | `seen6430.ss:1549,2150,2809,3681,4376`, `seen6428.ss:3670–3673`, `seen0428.ss:918,1362,1601–1639`, `seen0429.ss:924–1073,4257–4436,4495–4510` |
| P64–P68 | At least 11 lights satisfy the Akio-route threshold. The television/cupboard decision is on May 12. A response to Nagisa explicitly disagrees with her. On the later outing the choice sends Nagisa alone. | `seen6800.ss:6476,6560–6564,10667,10724–10728,11028–11043`, `SEEN6800.org:34059,34251`, `seen7100.ss:2729–2732` |

The conversion records individual corrections, affected nodes and their script locations. The earlier proofreading report preserves the manuscript evidence and the decisions made before the Steam scripts were available. [Correction records](https://github.com/KagamiChan/clannad-visual-guidebook/blob/e77e6a657469445f8b8a3e8018171bbaa7261aed/generated/validation-report.json) · [Manuscript proofreading report](proofreading-report.md)

## Confirmed script corrections

- **P39 prank retry.** Both choices now return to the candidate menu. The game jumps from the menu at `seen7400.ss:1712` through lines 1801 and 1811 to line 183. The English script goes from `SEEN7400.org:5529` through lines 5745 and 5758 to line 593. The intervening entries 31 and 42 of `SEEN9050.org` and `SEEN9820.org` return without a menu or choice-index write.
- **P52 April 30 last shot.** The basketball note now explains which teammates trigger the choice shown in the chart. The menus for Tomoyo, Yoshino, Misae, Akio and Kyou appear at `seen6430.ss:1549,2150,2809,3681,4376` and `SEEN6430.org:5055,6956,9082,11828,14027`.
- **P53 April 29 wish.** The player needs a light and can spend one on the wish only once. The event checks the spend flag at `seen6429.ss:335,400` and writes it at lines 412–414. The wish is required both to recover Fuko’s light and to reach Kouko’s wedding and award. The later park choice in After Story is “Go look” (`seen6802.ss:4469` and `SEEN6802.org:15115`). Skipping the wish (`seen6802.ss:4372–4376`) or choosing “Wait here” in that park scene (lines 4468–4470, 4523–4525) sets the same skip flag. That flag skips Fuko’s recovery at lines 5622–5624 and bypasses Kouko’s award at lines 5755–5760 via the jump at lines 5696–5703. The English script sets the flag at `SEEN6802.org:14828,15270` and skips the wedding at lines 19207–19231. The True Ending requires exactly 13 lights (`seen6801.ss:5055`, `SEEN6801.org:16650`).
- **P51 Yoshino’s eligibility.** Looking around opens the option to ask Koumura to join. Asking sets a flag at `seen6426.ss:1286` and `SEEN6426.org:4152`. Yoshino replaces Nagisa if she is already on the team and Tomoya has met Yoshino. All three flags are checked at `seen6430.ss:959` and `SEEN6430.org:3218`.
- **P66 After Story bad ending.** Declining to visit Tomoya’s father now leads to the same bad ending as hitting something during the visit. The game records the two choices at `seen6800.ss:11170,11862` and returns to title at line 14725 if either flag is set (line 14591). The English script writes the flags at `SEEN6800.org:35661,37974` and checks them at line 46706.
- **P55 May 11 title-menu termination.** The script writes the flag at `seen6511.ss:223`, reads it at line 675 and returns to title at line 764. The other arm reaches the menu at line 837: “Watch silently” returns at line 946, while “Yell” continues at line 997. The guide keeps these as Nagisa Bad Ending 2 (`p55_box_6_0`) and Nagisa Bad Ending 3 (`p55_box_6_1`).
- **P34/P36 common bad ending split.** The three fujibayashi entries into `seen0444.ss` keep distinct presentations. Common Bad Ending 1 (`p36_box_12_0`) comes from `seen3513.ss:1506` with both route flags clear, the day background `seen0444.ss:14` (`c9e0e1de`) and no inserted monologue. All five guide edges into that quit carry the same day-background witness; four start from condition cards rather than live menus, so the verifier reports them as evidence gaps while retaining the coordinate. Common Bad Ending 2 (`p34_box_9_1`) comes from `seen3426.ss:1712`, which sets the Kyou flag and reaches the monologue at `seen0444.ss:78` (serial `90740`). Common Bad Ending 3 (`p34_box_3_1`) comes from `seen3425.ss:695`, which sets the evening flag and shows `seen0444.ss:20` (`374f1a55`) with the same monologue.
- **P31 Yukine common bad ending split.** The two yukine entries into `seen0444.ss` keep distinct homecoming openings. Common Bad Ending 1 (`p31_box_13_0`) comes from `seen5430.ss:3812`, which sets the first Yukine bad flag at line 3810; `seen0444.ss:27–29` then shows the two-line homecoming, serials `90470`–`90480`. Common Bad Ending 2 (`p31_box_13_1`) comes from `seen5430.ss:4171`, which sets the second flag at line 4169; `seen0444.ss:27,31–33` shows the one-line homecoming, serial `90500`. Both continue through the shared Yukine monologue at `seen0444.ss:70–71` (serials `90700`–`90710`) and the shared post line at `:99` (serial `90850`). The guide keeps `p31_box_7_1` and `p31_box_9_1` on the first node and repoints `p31_box_11_1` to the new second node.
- **P37 Kappei common bad ending split.** The two kappei entries into `seen0444.ss` keep distinct terminal presentations. Common Bad Ending 1 (`p37_box_13_0`) comes from `seen7600.ss:7857`, which sets the Kappei bad flag (`F321`) at line 7855; `seen0444.ss:82–85` then shows the three-line Kappei monologue, serials `90780`–`90800`. Common Bad Ending 2 (`p37_box_13_1`) comes from `seen7600.ss:3325`, which sets the evening flag (`F314`) at line 3323; `seen0444.ss:18–20` shows the evening background `374f1a55` with no inserted monologue. The guide keeps `p37_box_11_1` on the first node and repoints `p37_box_9_1` to the new second node.
- **P37 centered Kappei epilogue displays.** `seen7600.ss:8861` and `:9656` call `$disp_centering_mojiobj` with serials `11030050` and `11032270`; `_system_adv.ss:800` creates and centers the string object. `text11.dbs` has non-empty Japanese and Simplified Chinese entries for both serials. The compiled model records each call as an advance-only `.event (.centered serial)`. The checked `state119`→`blocks120`→`state120` path reaches them in source order with the system menu disabled, and the two observations add no choice or interrupt. The compact serial-only record is in `formal/results/steam-6751983/centered-display.json`.
- **P60 common bad ending split.** The two gunfight entries into `seen0444.ss` share `seen0426.ss:876` but differ by the April 24 bento refusal. Refusing Kyou’s bento writes `F307` at `seen3424.ss:1559`; the `F307==1` return at `:1671` keeps the flag, and `seen0444.ss:77–80` then shows the Kyou monologue, serials `90740`–`90760`. Without that refusal the same jump reaches `seen0444.ss:14` with the day background `c9e0e1de` and no inserted monologue. The guide adds a condition card (`p60_box_10_2`) linked to the live April 24 refusal (`public/21` `p22_box_3_1`). Its yes branch (`p60_box_10_3`, linked to the live refusal option) is Common Bad Ending 2; its no branch (`p60_box_10_4`) is Common Bad Ending 1. Accepting the bento cannot reach the gunfight: choice 0 at `seen3424.ss:1483` leaves `F307` clear, returns at `:1749`, and `seen0424.ss:908` then jumps to `seen3425.ss`, which continues to `seen3426.ss`/`seen3428.ss` and never returns to `seen0426.ss`. Only skipping the event — `F306==0` bypasses the farcall at `seen0424.ss:195`, leaving `F307` clear — continues through `seen0424.ss:1750`, `seen0425.ss:2314` and `seen0426.ss:876`. The no branch therefore stays the generic “否” rather than quoting the unreachable accept option, and no `includesSkipped` badge is claimed. Its edge keeps the `seen0444.ss:14` day-background witness (`c9e0e1de`); because the source is a condition branch rather than a live menu, the verifier reports an evidence gap rather than a match.
- **P59–P61 gunfight and amateur baseball.** A draw with Tomoyo absent bypasses her attack menu at `seen0425.ss:558` and fails the baseball invitation at `seen0426.ss:515`. The game returns through `seen0426.ss:876` to the common bad ending. On the baseball branch, `seen0426.ss:845` calls the next day a holiday. Line 862 jumps to `seen0428.ss:10`, which calls Illusionary World (7) before the April 28 date write at line 16. The guide's April 27 milestone marks the skipped Sunday at the jump on line 862.
- **P61 interrupted-game endings.** Even without Fuko or Yoshino, nine players take the field. Nagisa plays right field (`seen0429.ss:988`), and the team has no substitute after Akio is injured (`:2004–2048`). The April 15 courtyard conversation sets the flag at `seen0415.ss:1498`. The epilogue tests it at `seen0429.ss:2050`. Ending 1 shows serial 79710 at line 2051 when the flag is clear. Ending 2 shows serial 79730 at line 2054 when it is set. Both reach the title at line 2066. Fuko alone produces the one-run score at line 4504, and Yoshino alone produces the two-run score at line 4510. Both losses return at line 4835. With both recruits the win enters the baseball credits at `seen0429.ss:5142` and returns at `seen9999.ss:1012`.
- **P63 After Story menu edge.** The running-of-the-bulls option now leads to the next conversation menu. Option index 1 at `seen6800.ss:6911` jumps at line 6974 to the menu at line 7011. The corresponding English choice goes from `SEEN6800.org:22443` to line 22696.

An independent Japanese walkthrough lists the prank outcomes by date and skill level. It agrees that taking Fuko elsewhere at Master is unavailable on April 26 and still works on April 29. It also records that the Master-level nose prank is unavailable on both dates. The return destination comes from the Steam scripts. For B02, the same walkthrough records an April 17 dialogue change tied to the April 15 choice, but does not explain the manuscript author’s eight icons. The guide now lights 64HIT, Spell, Basketball, FakeGF, Master and Graduation, with Impression and Baseball off; the corrected note distinguishes direct combo/candidacy effects from route-gated links. [Nishinado’s Fuko walkthrough](https://clannad247.cloudfree.jp/guide/complete/fuukosp.html)

## Scope of verification

P00 and the legend portion of P01 contain navigation or instructions. The audit covered the prologue on P01 and the remaining 67 story pages. It compared choice groups, dated references, branch destinations and route-level prerequisites across the book. Disputed paths received additional tracing of flag writes, later reads, competing branches and outcomes. Selected cases were also checked against the English runtime scripts. This was a source audit rather than a playthrough of every possible save state.

Repeated official wording can describe separate decisions. For example, the common-route and Nagisa-route April 26 scenes both offer the same two answers. Conditional variants, recap nodes and the guide author’s eight-icon convention are therefore distinguished from a live game menu. Matching text alone does not establish a branch outcome.

For the data contract and commands used to reproduce this audit, see the [archived Steam data guide](https://github.com/KagamiChan/clannad-visual-guidebook/blob/e77e6a657469445f8b8a3e8018171bbaa7261aed/scripts/steam/README.md).

## Fuko Master event returns and annotations

The April 23 guard checks both waiting and throwing the starfish. A checked 8,606-action history reaches its leave branch after bypassing the April 22 menu and throwing the starfish. It uses the existing branch `p48_box_9_1`. On April 26 the script tests both the April 24 and April 25 prank flags. On April 28 it reads the April 26 flag. The mapped conditions retain those tests. (`seen2422.ss:1256`, `seen1003.ss:63–69`, `seen1006.ss:7–52`, `seen1428.ss:3217–3225`)

On April 24 both callers execute the same subroutine and return at `seen1004.ss:1493`. The bread flag at `seen0424.ss:32` distinguishes the page 21 caller at `seen6424.ss:85` from the page 22 caller at `seen0424.ss:1158`. On April 25 the early and ordinary returns are `seen1005.ss:107,1184`. The page 23 activity covers `seen6425.ss:1110` and the ordinary caller at `seen0425.ss:227`. When the Kappei appearance counter is four, that second caller belongs to page 37. Its next story branch is `seen0425.ss:252,326`.

At the April 28 menu, the checker accepted the direct retries from arms 1 and 2 after the jumps at `seen1008.ss:183,203`. Both replays later reached the activity exit. The direct-edge checker rejected the longer intervals from those choices to the exit because they passed through the mapped menu again. Separate level-2 and lower-level histories checked both outcomes for arms 0 and 3.

| Locale key in English, Japanese and Simplified Chinese | Original script |
| --- | --- |
| `node.p50_box_14_1.text` | Skipping the April 28 prank menu takes the April 29 shortcut at `seen1009.ss:15–19` to `#SANAEPAN` at line 439. Tomoya feeds Fuko at line 519. |
| `node.p50_box_19_0.aside.0` | The physical bread choice at `seen1009.ss:54–60` enters the same episode at lines 433–439. The episode ends at line 569 with the mastery count unchanged. Lines 571–579 test the four regular skills for Fuko User. |

## April 23 and 24 public chapters

On April 23 the Kappei counter at `seen0423.ss:24` can send the morning directly to the Fuko check at line 96. On the Nagisa path, both answers about her feelings lead to the afternoon Fuko check at `seen6423.ss:1063`. The Nagisa caller of the prank at line 1121 returns to the main script at line 1190. Back at `seen0423.ss:35–47`, the TV and Mei paths both reach the phone choice at line 1344. The ordinary caller at line 803 instead rejoins the afternoon at line 837 and tests Tomoyo at line 849. The same distinction applies when the player sleeps, leaves Fuko alone, or has never met her.

The teacher scene depends on what Nagisa said on April 15. Taking the courtyard choice at `seen0415.ss:1341` and continuing the conversation at line 1500 writes the drama-club knowledge flag at line 1598. The teacher scene reads it at `seen2423.ss:1774`. Leaving the conversation or missing the courtyard menu leads to the teacher flag at line 1916 and the return at line 1920. The three excuses appear at line 1927 only on the history with drama-club knowledge. Without an excuse choice, the test at `seen2424.ss:748` leads past the Tomoyo menu to Red Photon Zillion.

When Sunohara first meets Yukine on April 22, `seen0422.ss:301` calls the introduction and `seen5421.ss:675` records their meeting. This skips the April 22 invitation at `seen5422.ss:49`. The default visit is observable both at `seen5423.ss:8` and in the second part of the route test at `seen0424.ss:1101`. On the forbidden route, accepting at `seen0423.ss:621` reaches narration serial `06001960` at `seen0666.ss:553` and returns to the title at line 568. Declining continues the public chapter.

Both April 24 Fuko activities return from `seen1004.ss:1493`. The Nagisa caller at `seen6424.ss:85` reaches her feelings check at line 643. The public caller at `seen0424.ss:1158` leads to the Red Photon Zillion choice at line 1422.

The two return labels name their destination pages in English, Japanese and Simplified Chinese. `node.p49_return_4.text` returns to page 21 and focuses `p21_box_24_0` for the caller at `seen6424.ss:85`. `node.p49_return_4_p22.text` returns to page 22 and focuses `p22_box_19_0` for the caller at `seen0424.ss:1158`. Both callers resume from `seen1004.ss:1493`.

## Fuko route endings on page 46

Both May 11 choices at `seen1511.ss:99` reach the May 16 chapter boundary at `seen1516.ss:11`. Leaving Fuko to Akio sets the flag at `seen1511.ss:315`. The April 24 embrace determines which dorm menu appears at `seen1516.ss:858–860,1031–1033`. Asking to kiss Fuko writes the promise at line 1019. Pushing her away writes the rejection at line 1190.

The May 17 test at `seen1517.ss:200` sends the player to the bad ending if Tomoya left Fuko to Akio, pushed her away, or never called out to her in the hall. The guide expands the last test into dated choices. The three increments on this route are at `seen6423.ss:1119`, `seen6424.ss:83` and `seen6425.ss:1108`. Calling on any one day suffices for the counter. A prior call closes the later questions even when the player also calls on a later day. Sleeping on April 23 bypasses both the April 23 and April 24 menus. Dating Nagisa also bypasses the April 25 encounter at `seen6425.ss:668,1424`.

| Guide ending | Checked presentation | Title return |
| --- | --- | --- |
| Bad Ending | Tomoya’s closing narration appears at `seen1517.ss:227`, serial `04105720`. | `seen1517.ss:261` |
| True Ending | The promise branch at `seen1518.ss:849` opens with serial `04110040` at line 852. | `seen1518.ss:1106` |
| Good Ending 1 | The epilogue labels the speaker Furukawa at `seen1518.ss:1007`, serial `04110580`. | `seen1518.ss:1106` |
| Good Ending 2 | After the April 24 embrace, the epilogue labels the speaker Nagisa at `seen1518.ss:1004`, serial `04110560`. | `seen1518.ss:1106` |

The two Good Ending labels are `node.p46_box_23_1.text` and `node.p46_box_23_2.text` in all three locales. Both Good presentations and the True Ending set the same Fuko clear flag at `seen1518.ss:1081` and call the credits at line 1091.

## Fake girlfriend event on page 39

The April 21 lunch menu is at `seen6421.ss:104`. The cafeteria choice writes the cold flag at line 238. The window choice writes the bread flag at line 379 and diverts the April 24 run at `seen0424.ss:32–43`, before the invitation at line 989. At `seen7400.ss:673`, the reachable history with the cold flag clear skipped the lunch menu. The English, Japanese and Simplified Chinese labels for `node.p39_box_7_1.text` describe that history. The historical menu retains both physical labels, including the window option (serial `18026440`) on its original page 13 card.

The page 39 alternatives `p39_box_14_2/3` and `p39_box_19_2/3` use the canonical option labels from `seen0417.ss:925` and `seen1418.ss:288`. The availability tests are at `seen7400.ss:661,1068,1401`. Both retry choices at line 1712 jump back to the menu through lines 1801 and 1811. The retries at lines 363 and 1817 visit the named entry badge at line 173 before the menu at line 183.

## Alternate occurrences of the same guide menu

| Visible menu | Physical occurrences and option serials in script order | Checked continuation |
| --- | --- | --- |
| Page 25, `p25_box_14_1` | `seen0423.ss:353` (00046100, 00046110, 00046120) and `seen0424.ss:249` (00052150, 00052160, 00052170) | The true guards at `0423:313` and `0424:209` each lead to their own menu. All three choices reach the return card at `0423:422` or `0424:318` on the same day. |
| Page 52, `p52_box_13_0` | `seen6428.ss:4457` (18081970, 18081980) and `:4542` (18082250, 18082260) | The previous day's decision selects the occurrence at `:4431` or `:4519`. Only option 1 performs the practice-promise write at `:4505` or `:4590`. Both options reach `:4604` and April 29. |

## Public route successors on April 18, 21 and 22

| Guide card | Checked script continuation |
| --- | --- |
| April 18, `p8_box_3_1` | Arm 1 at `seen2418.ss:697` returns at line 757, before the drama-club test at line 900. The caller at `seen0418.ss:559` continues through line 563 to the menu at `seen6418.ss:368`. The caller at `seen0418.ss:586` continues to the Misae test at line 604. |
| April 21, `p13_box_9_0/1` | Both cards use the canonical labels of `seen6421.ss:104` (cafeteria 18026430, window 18026440). The cafeteria card's original “not triggered” badge includes skipping the lunch menu. A checked skipped history reaches `seen0421.ss:276`; explicit cafeteria histories take the basketball-history branch at line 196 and jump at line 243. |
| April 21, `p13_box_9_1/15_1/17_0/17_1` | Each has checked continuations to the Misae test at `seen0421.ss:495` and to April 22 at `seen0422.ss:12`. On the latter histories, the Yoshino sequence is reached through `seen0421.ss:405–407` or line 590. Line 725 advances the day. |
| April 22, `p15_box_17_1` | Arm 1 at `seen2422.ss:1395` returns at line 1595. The caller at `seen0422.ss:343` takes the test at line 345 and jumps to the TV sequence at line 407. The route decision at lines 628 and 905 precedes the April 23 date card. |

## Sunohara siblings’ first and repeat clears on page 38

The three histories from `p38_box_5_1`, `p38_box_7_0` and `p38_box_7_1` each reach the credits at `seen7400.ss:15123`. On a first clear, the test at line 15128 enters the award sequence. Line 15129 records the clear, line 15134 adds one light, and line 15136 presents the light. On a repeat clear, the same inputs reach the false arm at line 15128 and bypass the award. Both presentations return to the title at line 15146.

The English, Japanese and Simplified Chinese labels `node.p38_box_9_0.text` and `node.p38_box_9_1.text` identify Good Ending 1 (first clear) and Good Ending 2 (repeat clear). The cards use the presentation at line 15136 and the false arm at line 15128 respectively. The clear flag already has the same value on both histories at the title return.

## Skipped historical menus on pages 21 and 29

Page 21 assigns the skipped-menu badge to the red bean bread answer (`page21.js:54`). Two explicit answers take the false arm at `seen2424.ss:748`. A run that skips the three-answer menu at `seen2423.ss:1927` takes that same arm and reaches `p21_box_11_0` through the bread card. The other two explicit answers retain their own cards.

On page 29, the original badge belongs to `p29_box_14_1` (`page29.js:108`). Skipping the April 18 menu at `seen0418.ss:636` reaches the false arm at `seen2511.ss:1445` and continues to `p29_box_20_0`. The explicit April 18 answers remain linked to their original page 8 options.

## Kotomi bad endings on pages 41–42

The six numbered labels use `node.p42_box_23_0.text` through `node.p42_box_23_5.text` in all three locales. Every path reaches the common epilogue and returns to the title at `seen4999.ss:75`.

| Ending | Choice history and presentation |
| --- | --- |
| 1 | Watching on April 30 leads through both the May 3 and May 4 date cards. The April 30 flag takes priority at `seen4504.ss:40–41`. The failed date starts at `seen4904.ss:59`, with serial 03115160 at line 62. |
| 2 | The May 3 answer at `seen4503.ss:239` leads through the May 4 date card. The test at `seen4504.ss:43–44` selects the second opening at `seen4904.ss:173`, with serial 03115560 at line 176. |
| 3 | Forcing a date on May 4 reaches serial 03068720 at `seen4504.ss:708`. Line 711 enters the sandwich scene at `seen4904.ss:391`, serial 03116440. |
| 4 | Repeating the gentleman’s request on May 5 reaches serial 03077450 at `seen4505.ss:824`. Line 836 enters the reading scene at `seen4904.ss:426`, serial 03116520. |
| 5 | Quitting on May 10 reaches serial 03099020 at `seen4510.ss:260` and enters the common epilogue at line 268. |
| 6 | The forced May 11 branch at `seen4511.ss:849` and the quit option at line 852 both reach the same night scene. It ends with serial 03102730 at line 893 and jumps at line 899. |

The May 4 fork follows the two tests in script order. The condition labels and all four historical options link directly to their April 30 or May 3 originals on page 41.

| May 4 card (zh/en/ja) | Original menu and source witness |
| --- | --- |
| `node.p41_box_16_1.text` | The April 30 crisis is `p41_box_9_0` at `seen4430.ss:1020`. Watching (arm 0, serial 03053370) sets the flag at line 1094. This history bypasses the question at `seen4503.ss:164,239` and takes the first ending at `seen4504.ss:40–41`. Helping (arm 1, serial 03053380) reaches the May 3 question and the second May 4 test. |
| `node.p41_box_16_4.text` | The gentleman’s question is `p41_box_13_0` at `seen4503.ss:239`. Arm 0 (serial 03065280) sets the flag at line 355 and takes the second ending at `seen4504.ss:43–44`. Arm 1 (serial 03065290) continues to the date menu at `seen4504.ss:418`. |

The first four presentations share the transfer at `seen4904.ss:676`. The later two entries into that scene start in passages that earlier presentations can also visit. Their guide cards identify the incoming jumps and their preceding narration.

## April 23 public and Kotomi chapter boundary

The April 20 choice hands the reader to page 40 in the original guide (`page12.js:59,86–89`). The public April 23 chapter therefore requires the Kotomi route flag to be clear. Both histories take the false arms of `seen0423.ss:126,849`. The route checks at lines 214 and 856 send an active Kotomi run through the calls at lines 217 and 921, including the school broadcast menu at `seen4423.ss:481`. The public history keeps the two ordinary successors. The April 23 Kotomi milestone and broadcast remain on page 40.

## April 25 Fuko encounter on page 23

The two April 25 questions identify the April 21 bread scene in all three locales. On Nagisa’s branch (`node.p23_box_1_0.aside.route`), Tomoya eats the piece of bread soaked with Nagisa’s tears at `seen6421.ss:356–357,375` (serials 18027520, 18027530 and 18027630). The window choice at `seen6421.ss:104` (`public/13:p13_box_4_1`) reaches that scene and the flag write at line 379. On the common branch (`node.p23_box_1_1.aside.route`), the scene is absent. The cafeteria choice (`public/13:p13_box_4_0`) returns at line 240, and skipping the lunch menu also leaves the flag clear. The April 24 test at `seen0424.ss:32` distinguishes the two histories even when the April 23 juice answer is the same.

The ordinary April 25 history checks the April 23 juice flag at `seen0425.ss:206`. The two writers are `seen0423.ss:777` and `seen6423.ss:1101`. The added condition label `node.p23_box_1_1.text` uses the existing April 23 description in all three locales. Its two branches link to the original options on page 19. Sleeping or missing the April 23 choice bypasses the April 25 menu.

The positive branch presents `seen0425.ss:219` (serials 00057800 and 00057810). Arm 0 calls Fuko Master at line 227 and arm 1 continues without the call. Outside Kappei’s route both continue to the interlude at `seen0426.ss:10`. The true branch at `seen0425.ss:252` places the same physical menu on page 37. Nagisa’s separate occurrence on page 23 uses `seen6425.ss:1102` (serials 18052120 and 18052130).

The ordinary encounter has its own menu label and two option keys, `node.p23_box_5_1.text`, `node.p23_box_6_2.text` and `node.p23_box_6_3.text`. The Simplified Chinese resources use different wording for declining at `seen0425.ss:221` and `seen6425.ss:1104`. Each occurrence uses its own source serial in all three locales.


## Yukine and Koumura’s first-clear lights

| Light card | First clear | Repeat ending |
| --- | --- | --- |
| Yukine, `p31_box_12_0` | Inside the first-clear scene, `seen5430.ss:6230` tests whether Yukine’s light has been obtained. Lines 6231–6232 set G30 and add one to G0. The unlock replay increased G0 from 4 to 5 in 93,417 actions. | Choosing to let her sleep again led directly from `p31_box_11_0` to the good ending at `seen5430.ss:6686`, with G0 still at 5. |
| Koumura, `p53_box_22_0` | After the credits, `seen7300.ss:648–649` tests and sets G15. Line 654 increases G0 from 6 to 7 in 123,640 actions. The light precedes the good ending’s return to title at line 666. | With G15 already set, line 648 bypasses the award. The same choices reached line 666 with G0 still at 7. The 64-hit condition refers to the completed Koumura ending and reads G15 at `seen2511.ss:1026`. |
