# CLANNAD Steam script audit

The guide covers the original 69 manuscript pages. The language selector provides Simplified Chinese, English and Japanese. Player choices use the wording of the corresponding game resources. Scene summaries, route advice, diagram labels and interface text are guidebook translations.

## Editions and evidence

| Reference | Edition and location |
| --- | --- |
| Simplified Chinese | Steam app 324160, public build 6751983, depot 324163, manifest 2303305424667285014. The Siglus pack contains the script sources. Its text databases associate message serials with Simplified Chinese and Japanese. |
| Japanese | Column 0 of the same Chinese depot’s text databases. This establishes the wording shipped in this build. A separately released Japanese edition may differ. |
| English | Steam depot 324161, manifest 6844585286245687145, same public build. The English game uses RealLive. Its scene and choice positions were checked separately from the Siglus build. |

The SHA-256 digests are `65fe798ef89a8b019556b2cf87301355a97bb68aa9e1d9cfda42a8dd09b55e3a` for the Chinese `SceneZH.pck` and `cd5cfc47d3010076f0ca4dbcc78f3b7ef5c7176758564b1bb428fbc0445fb59a` for the English `Seen.txt`. The evidence came from the game resources. It did not require examining either executable.

Reviewers compared 652 bilingual message-table entries with the 652 English options in 302 literal menus. All matched in meaning and order within their scenes. Seven dynamically assembled Fuko menus required a separate check of the shared labels and scene-specific choices. The guide uses a subset of those menus, sometimes showing one menu in multiple places or referring back to it on a later date. Each guide occurrence retains its own location. The records include the game scene, source line or message serial and available alternatives. [Guide bindings](../generated/steam/bindings.json) · [Coverage and findings](../generated/steam/coverage.json)

## Decisions that affect play

| Guide page | What the Steam script establishes | Evidence |
| --- | --- | --- |
| P02–P03 | Choosing to pay attention on April 15 sets the flag for meeting Nagisa after school. Subsequent scenes use it, including fake-girlfriend candidate selection. The complete set of icons intended by the guide author is still uncertain. Eating with Kotomi adds exactly one affection point, including the alternate April 16 encounter. | `seen0415.ss:2015`, `seen7400.ss:670`, `seen4415.ss:243–298` |
| P11–P12 | After meeting Yukine and leaving without speaking to her, the third destination is “Go home”. On April 20, helping Yoshino matters for Kappei’s good ending. The separate résumé decision after the April 21 accident determines whether his story continues. | `seen0419.ss:399–407`, `SEEN0419.org:988`, `seen7600.ss:235–272,7563–7857` |
| P18–P19, P39 | Following Kyou affects Ryou’s eligibility indirectly. Accepting Kyou’s later offer diverts the route. Refusing it sets a flag that sends players who choose Ryou back to the candidate menu. Escaping on April 23 avoids that obstacle. Separately, Nagisa can regain eligibility after the cafeteria choice if the spell encounter actually brings her into the scene. Trying the spell alone is insufficient. | `seen3423.ss:403,747`, `seen0424.ss:904–908`, `seen3424.ss:1483,1559`, `seen7400.ss:358–363,654,670–682`, `seen5423.ss:596–752` |
| P23 | Within Nagisa’s scene, the scripted skip on April 24 and explicitly choosing to watch lead to the same label. With the Fuko-acquaintance flag and no dating relationship, the April 26 question can enter Fuko’s route. Declining it continues to the bad ending. An unrelated route that never visits Nagisa’s scene is a different case. | `seen6424.ss:643–657,761`, `seen6426.ss:31–38`, `seen6444.ss:321,374,391–475,773–791`, `SEEN6444.org:1297` |
| P25–P29 | P25 recalls an April 21 lunch choice when checking the outcome on April 24. The two historical answers have serials 05015470 and 05015480. On Misae’s path, finding the cat unlocks the May 11 offer to help. Previously clearing her route affects the subsequent CG and light orb. | `seen2421.ss:346–353,1120`, `seen0424.ss:205–206`, `seen0418.ss:604–728`, `seen0420.ss:142–147`, `seen7500.ss:786`, `seen2511.ss:1445–1478,1647–1775` |
| P42 | Confessing adds one affection point **before** the threshold check. Declining the confession always enters the gentleman scene. Confessing also enters it when the updated total is at most five. A prior total of five becomes six on confession and clears this check. | `seen4505.ss:300,753` |
| P43, P46 | Three surviving April 26 paths share a prank check. The menu requires having performed a prank on April 24 or 25. For the separate hallway encounters, dating Nagisa removes the April 25 opportunity. | `seen1426.ss:1396,1697,1942`, `seen1006.ss:7–52`, `seen6425.ss:668–1424` |
| P49–P50 | The April 26 prank menu is a parallel menu. “Find someone / swap the carving” and the fifth “leave it” return/exit; the nose prank retries at MAX; “take her elsewhere” retries after it has been done twice. On April 29 the menu note is April 29 (not 30). The nose prank and carving swap retry at MAX, while “take her elsewhere” advances. The April 29 bread shortcut checks entry into the April 28 prank menu. The four-prank title is **Fuko User**. The later **Fuko Master** promotion also requires the nose prank on April 27 and the relevant April 29 choice. | `seen1006.ss:7–57,60–220,226–548,549–586`, `seen1008.ss:17–225`, `seen1009.ss:15–19,62–171,333–431,574`, `seen1427.ss:484–515`, `seen1430.ss:1722,1802–1819` |
| P53, P58, P61 | The final basketball pass names the player’s actual teammate. Five variants exist. Recruiting Yukine means asking her for help. In baseball, Fuko alone produces a one-run loss and Yoshino alone a two-run loss. | `seen6430.ss:1549,2150,2809,3681,4376`, `seen6428.ss:3670–3673`, `seen0428.ss:918,1362,1601–1639`, `seen0429.ss:924–1073,4257–4436,4495–4510` |
| P64–P68 | Exactly 11 lights satisfy the Akio-route threshold. The television/cupboard decision is on May 12. A response to Nagisa explicitly disagrees with her. On the later outing the choice sends Nagisa alone. | `seen6800.ss:6476,6560–6564,10667,10724–10728,11028–11043`, `seen7100.ss:2729–2732` |

The conversion records individual corrections, affected nodes and their script locations. The earlier proofreading report preserves the manuscript evidence and the decisions made before the Steam scripts were available. [Correction records](../generated/validation-report.json) · [Manuscript proofreading report](proofreading-report.md)

An independent Japanese walkthrough lists the prank outcomes by date and skill level. It agrees that taking Fuko elsewhere at Master is unavailable on April 26 and still works on April 29. It also records that the Master-level nose prank is unavailable on both dates. The return destination comes from the Steam scripts. For B02, the same walkthrough records an April 17 dialogue change tied to the April 15 choice, but does not explain the manuscript author’s eight icons. The guide retains the manuscript’s icon pattern. [Nishinado’s Fuko walkthrough](https://clannad247.cloudfree.jp/guide/complete/fuukosp.html)

## Scope of verification

P00 and the legend portion of P01 contain navigation or instructions. The audit covered the prologue on P01 and the remaining 67 story pages. It compared choice groups, dated references, branch destinations and route-level prerequisites across the book. Disputed paths received additional tracing of flag writes, later reads, competing branches and outcomes. Selected cases were also checked against the English runtime scripts. This was a source audit rather than a playthrough of every possible save state.

Repeated official wording can describe separate decisions. For example, the common-route and Nagisa-route April 26 scenes both offer the same two answers. Conditional variants, recap nodes and the guide author’s eight-icon convention are therefore distinguished from a live game menu. Matching text alone does not establish a branch outcome.

For the data contract, browser-facing files and reproducible build commands, see the [Steam data guide](../scripts/steam/README.md).
