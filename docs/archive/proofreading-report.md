# CLANNAD guidebook proofreading report (Historical Archive)

> **Historical archive**: Read-only record of the 2008 manuscript proofreading pass (baseline `41fddaf`). Commands and paths mentioned below (such as `yarn dev`, `scripts/audit/prepare-bundles.mjs`, and `generated/validation-report.json`) belong to that historical snapshot and are not active repository workflows. For current Steam script evidence, see [../steam-script-audit.md](../steam-script-audit.md).

The audit covered the original directory, the legend and prologue, and every subsequent story page (P00–P68). The comparison baseline was commit `41fddaf`. Table A records changes to the conversion or interface. Table B retains the evidence for every manuscript conflict identified during the audit, including guidebook-specific icon conventions that independent game walkthroughs cannot settle.

## Method and Tier A results

The 27 high-risk pages covered all seven continuation pairs (14 ports on 12 pages), the eight previously adjudicated source pages, four multi-row event comments and the special layouts. The remaining 15 Tier B and 27 Tier C pages received the same five checks. Reviewers compared original browser objects and rendered fields, page JSON, section data, and the visible app. Original, comparison and section screenshots supplied visual context. Additional crops and live DOM queries resolved details too small to judge from an overview. Separate reviewers rechecked the reported implementation defects and investigated disputed story outcomes.

The original visible geometry yields 2,115 page edges. The page graph at the time of the audit had 2,118 page edges. P57 contributes two manuscript-only edges and two replacement edges. P21, P22 and P61 each add one restored exit. Four previously corrected edges at P46, P59 and P64 already agree with the visible drawing. The P67 entrance self-link contributes no visible edge. The 32 stitched edges are counted separately. See the [validation report](https://github.com/KagamiChan/clannad-visual-guidebook/blob/e77e6a657469445f8b8a3e8018171bbaa7261aed/generated/validation-report.json).

The source contains 126 numbered comment markers, including P01’s demonstration and two P53 references to shared notes. Reviewers checked the option rows, all eight event positions per event row, highlight boundaries, badges, and the 26 attached side notes on P48–P50. For manuscript ambiguities we consulted third-party walkthroughs and recorded the editions where known. No game executable was examined.

The pilot surfaced the P01 legend discrepancies and the P23 conditional ending. Extending the audit to Tiers B and C exposed the P00 credits loss and the two P53 blank drawers. All 34 Table B items now have a modern disposition: B02 lights 64HIT, Spell, Basketball, FakeGF, Master and Graduation (route-gated bits included), while Impression and Baseball stay off; B11 is corrected (both rows `01010000`); the rest are corrected. The original manuscript, labels and jumps remain in the audit trail.

To reproduce local evidence, start the development server with `yarn dev`, then run `node scripts/audit/prepare-bundles.mjs --server http://127.0.0.1:5173`. For a focused comparison, append `--pages 1,23,53`. Each page directory under `tmp/audit-bundles/` contains the original DOM dump, source references, page and section data, and viewport-sized image segments.

## Table A. Conversion and interface defects

| Affected pages | Baseline evidence | Resolution and verification |
| --- | --- | --- |
| Option paths · 53 comments | The original A and B option bitmaps point right and down. The old drawer, legend and browser assertion used a left arrow for B. | Render → and ↓ and verify the drawer, legend and preserved source signs. There are 57 minus tokens, including the P01 example. |
| P00 · credits | Original page0.js:326–361 uses distinct roles, paragraphs, entities and links. A single flattened string displayed literal entities and lost navigation. | Chromium matched 31 original text rows and nine link targets and labels, decoded © and Hæleth, and verified all three organization logos once each in source order. |
| P01 · example and event key | Page1.js:20–26 and 60–71 provide a fully populated sample and pairs of enabled/disabled icons. Filtering the manual to text-only rows hid the example and flattened the key. | Verify the sample number, title, colored instructions, both choices, event note and eight labeled image pairs in the public manual. |
| P01 · nested event note | The original comment includes a span around its first words. The option-group parser read an empty prefix while the original DOM displayed the full note. | Compare the option-group note with the original rendered text; inspect the four injected double groups separately. |
| P01 · comparison view | The original event-key top position depends on the rendered height of the preceding comment. A zero-height extraction stub produced a different static coordinate. | The development overlay uses the measured original position. At viewport widths of 1,440 and 390 pixels, both views placed the key at y = 441. The static VM rectangle retains its unmeasured y = 204. |
| P53 · shared comments | Page53.js:50,72,80,98 contains two numbered references without separate bodies. The baseline produced blank drawers. Other comments on the same page reuse those numbers. | Resolve each reference to its matching note by page, number and label. Verify both the condition and the event drawers and the independent later notes. |
| Chapter graph · legend | The public legend described purple dashed links for side notes. The chart uses dashed attachments for labels, while side notes appear inside their cards. | Verify the explanation against the actual rendered attachments and an inline side note. |

The independent browser pass also activated all 21 story Board destinations and 23 entrance references, and matched the Board labels on 288 member cards. Full conversion, failure-input tests, type checking, production build and the Chromium interaction suite passed.

The six obsolete output paths listed in the plan contained 261 tracked files. Active conversion, navigation, build and tests were checked for consumers. Historical archive material and the original guidebook were retained.

## Table B. Manuscript conflicts and decisions

Each entry identifies the historical source and the converted object. “Retained” means the published guide follows the manuscript for that field. A walkthrough that confirms a route or date does not by itself establish an exact eight-bit icon mask, a hidden affinity increment, or a different game edition’s behavior.

### B01 · P01 · `p1_header`

English header reads “Lenged”.

Original evidence — guidebook/Data/page1.js:5.

Conversion baseline — generated/pages/1.json legendHeader.dateE.

Decision — Corrected in the modern edition: “Lenged” → “Legend” in the P01 legend header.

### B02 · P02 · `p2_box_17_0`

The manuscript lights Spell, Basketball and Graduation (`01100001`). The modern guide also lights 64HIT, FakeGF and Fuko Master (`11111001`).

Original evidence — guidebook/Data/page2.js:156–157 and cvg.js:406–414.

Conversion baseline — generated/pages/2.json nodes[p2_box_17_0].comment.optionGroups[0] and .comment both originally preserve `01100001` and the event note “渚参与64HIT、有纪宁的咒语…”. The modern layer now uses `11111001` and the corrected note: “4月15日的相遇影响64HIT连击（该段由智代出招，并非渚攻击）…；该相遇也是进入渚线的前置…”, matching the section and accessibility data.

The April 15 curiosity option makes Nagisa selectable for the April 24 fake-girlfriend event; her eligibility can later be removed/regained. This corroborates the association with FakeGF absent in source mask 01100001, but does not establish all eight flags. [Nishinado, Sunohara siblings completion guide, Nagisa candidate section. Published 2007-09-24; revised 2011-08-11. The guide explicitly credits a PC Full Voice condition tester and distinguishes PS2/PSP dialogue differences.](https://clannad247.cloudfree.jp/guide/complete/sunoharasp.html)

Its Sunohara siblings chapter also lists April 15 在意 as a Nagisa candidate prerequisite. [Leyou bilingual PC-era walkthrough, published 2012-03-03. Exact tested build unspecified.](https://www.962.net/gl/30267_all.html)

Decision — Corrected the event mask: `01100001` → `11111001`. Bit 3 (FakeGF) must be lit because April 15 “在意” sets the Nagisa meeting flag (`seen0415.ss:2015`), read for the April 24 fake-girlfriend offer (`seen7400.ss:670–682`). Bit 0 (64HIT) must be lit because the same flag is read in the 64HIT scene (`seen2511.ss:983`) and triggers real combo/attack calls (`seen2511.ss:997–1016`); the option affects the combo, not the full 64-hit result, and the combatant is Tomoyo. Bit 1 (Spell) stays lit: the flag changes who appears in Yukine’s spell (`seen5423.ss:652,820`; `seen5424.ss:579`). Route prerequisites account for the two retained icons, Basketball and Graduation, and the newly lit Fuko Master icon. The non-late bread-promise path (`seen0416.ss:160–171,579,851`) and the late `#NAKANIWA` path (`seen0416.ss:1495,1797`) both require the April 15 meeting, and the drama-club promise has a single writer (`seen0416.ss:1231`). Fuuko Master has one story entry, `seen6444.ss:470` / `SEEN6444.org:1514`, reached from `seen6426.ss:38,554` or `seen6445.ss:409` (from `seen6430.ss:5247`); ordinary `seen0426.ss` never jumps to `seen1426.ss`. This is a route-entry effect only: After Story reads persistent attendance/clear state, so the April 15 meeting does not itself choose which characters attend graduation. Bits 5 (Impression) and 6 (Baseball) remain off: the flag only changes ordinary dialogue/recognition in those routes, not event entry, participants or a scripted event variant. The same-page cards support the taxonomy but are not the basis for clearing the route-gated bits: Nagisa meeting `p2_box_7_0` is `11010000`; Misae `p2_box_19_0` is `01100001`. The original files can be inspected in the [archived manuscript](https://github.com/KagamiChan/clannad-visual-guidebook/tree/e77e6a657469445f8b8a3e8018171bbaa7261aed/guidebook).

### B03 · P02 · `p2_box_11_0`

The hint quotes 我也对此颇感兴趣, while the choice and path read 我对此也颇感兴趣.

Original evidence — guidebook/Data/page2.js:101,103,125.

Conversion baseline — generated/pages/2.json nodes[p2_box_11_0].comment.selectTokens and optionGroups.

The Chinese Tomoyo candidate prerequisite is printed as 我对此也颇感兴趣, matching the source option card. [Leyou bilingual PC-era walkthrough, published 2012-03-03; exact localization build unspecified.](https://www.962.net/gl/30267_all.html)

Decision — Corrected in the modern edition: hint “我也对此颇感兴趣” → “我对此也颇感兴趣”, matching the choice and path.

### B04 · P03 · `p3_box_19_0`

The bento note awards Kotomi affinity but the baseball icon is lit.

Original evidence — guidebook/Data/page3.js:137–138; identical bento on page2.js:54–55 lights Impression.

Conversion baseline — generated/pages/3.json nodes[p3_box_19_0].comment.optionGroups[0].events = 00000010.

Both April 15 and alternate April 16 eating choices set Kotomi scenario text flag 1. This corroborates a Kotomi flag, not the baseball icon. Its description is a flag, not independent proof of a numeric +1 counter or absence of every other effect. [Nishinado detailed common route guide, published 2020-05-10. Multi-edition Japanese guide with explicit PSP differences; this choice is not marked edition-exclusive.](https://clannad247.cloudfree.jp/guide/common.html)

The first lunch is marked as a heart choice for additional Kotomi text and skipping class on April 16 is identified as the alternate encounter. [Nishinado Kotomi route guide, published 2007-09-24; revised 2008-04-06; includes PSP-specific notes.](https://clannad247.cloudfree.jp/guide/kotomi.html)

Decision — Corrected in the modern edition: event mask 00000010 → 00000100 (Impression/Kotomi); the original note and mask remain in the audit trail.

### B05 · P05 · `p5_box_7_0`

A character name changes from 春原 to 春园 in the fourth challenge and its comment title.

Original evidence — guidebook/Data/page5.js:12,24,36,49,55

Conversion baseline — generated/pages/5.json p5_box_7_0.text and .comment.title

Decision — Corrected in the modern edition: “春园” → “春原” in both the node text and comment title.

### B06 · P06 · `p6_box_14_1`

The comment’s option row swaps the last two steps relative to the prose and drawn branch order.

Original evidence — guidebook/Data/page6.js:136,138,147,159,171

Conversion baseline — generated/pages/6.json p6_box_14_1.comment.optionGroups[0].choices / .comment.selectTokens

April 17 lists staying inside the school, napping, then speaking to the girl. [Nishinado, read-completion walkthrough; published 2007-09-24, revised 2018-04-07; credits PC Full Voice verification and notes other platforms](https://clannad247.cloudfree.jp/guide/complete.html)

Both language tables give the same order on the branch reached without entering the Nagisa route. [962 Chinese/Japanese Sunohara-siblings route walkthrough, 2012-03-03; specific game build unstated](https://www.962.net/gl/30267_3.html)

Decision — Corrected in the modern edition: option row “+在校内闲逛 | +向她搭话 | -睡一觉” → “+在校内闲逛 | +睡一觉 | -向她搭话”. The arrows are positional (the final step points down).

### B07 · P06 · `p6_box_14_1`

The original explanatory prose repeats 进入.

Original evidence — guidebook/Data/page6.js:136

Conversion baseline — generated/pages/6.json p6_box_14_1.comment.selectTokens

Decision — Corrected in the modern edition: “进入进入” → “进入” in the explanatory prose.

### B08 · P07 · `p7_box_1_0`

The condition says April 14, while the fourth encounter is recorded on April 17 and the same event is identified as April 17 on P39.

Original evidence — guidebook/Data/page7.js:12; guidebook/Data/page5.js:2,50,55; guidebook/Data/page39.js:122

Conversion baseline — generated/pages/7.json p7_box_1_0.text

Dates the repeated follow-him encounters April 17, followed by the April 18 accept-and-kick sequence. The precise fourth encounter is identified by original P5 and P39. [Infinity World, Sakagami Tomoyo route; edition unstated](https://infinityworld.sakura.ne.jp/game/clannad/tomoyo.htm)

Dates the second repeated follow-him choice April 17. [962 bilingual walkthrough, 2012-03-03](https://www.962.net/gl/30267_3.html)

Decision — Corrected in the modern edition: condition date “14日” → “17日”.

### B09 · P11 · `p11_box_4_0`

The sentence 选择[去资料室]如果您要进入有纪宁线 has no separator.

Original evidence — guidebook/Data/page11.js:37.

Conversion baseline — generated/pages/11.json nodes[p11_box_4_0].comment.selectTokens.

Decision — Corrected in the modern edition: inserted the missing separator before “如果您要进入有纪宁线”.

### B10 · P13 · `p13_box_3_0`

The event row lights basketball but its note names the fake girlfriend event exclusively.

Original evidence — guidebook/Data/page13.js:34–35 and cvg.js:406–414. The detailed original FakeGF graph at page39.js:68,78–104 explicitly routes the cafeteria choice through the April 23 Nagisa spell encounter before permitting 考虑古河.

Conversion baseline — generated/pages/13.json nodes[p13_box_3_0].comment.optionGroups[0].events = 00100000.

The cafeteria choice affects Nagisa candidacy; the April 23 spell can restore it. This agrees with the detailed original graph on page 39 and qualifies the P13 word 仍然有条件. It does not establish all eight bitmap values or exclude other effects. [Nishinado Sunohara siblings completion guide, Nagisa candidate section. Published 2007-09-24; revised 2011-08-11; PC Full Voice verification credited, PS2/PSP differences identified elsewhere.](https://clannad247.cloudfree.jp/guide/complete/sunoharasp.html)

Decision — Corrected in the modern edition: event mask 00100000 → 00010000 (FakeGF); the original note and mask remain in the audit trail.

### B11 · P18 · `p18_box_14_0`

The first choice row states Kyou can participate in the warehouse event. Only icon 4 (fake girlfriend) is lit, while the legend maps the warehouse event to icon 2. The second row correctly lights both.

Original evidence — guidebook/Data/page18.js:107; guidebook/cvg.js:406–413 See page33.js:163–186 for the author’s warehouse A/B and page39.js:40–66 for Follow returning to girlfriend selection versus Escape reaching Ryou.

Conversion baseline — generated/pages/18.json p18_box_14_0.comment.optionGroups[0] = 00010000, beside the original warehouse note.

Save 19 shows both April 23 choices and two distinct Kyou warehouse spell variants. The page does not establish the intended bitmap in this guide or its A/B terminology. [Classified as PC game; exact PC build unspecified](https://w.atwiki.jp/erogem/pages/107.html)

Decision — Added the warehouse icon to “Follow her” (00010000 → 01010000). Both rows retain the fake-girlfriend icon. On “Follow her”, the choice affects eligibility indirectly. Accepting Kyou’s next-day offer leaves the route. Refusing it sets a flag that sends players who choose Ryou back to the candidate menu. On “Run”, Ryou remains available. See `seen3423.ss:403,747`, `seen0424.ss:904–908`, `seen3424.ss:1483,1559` and `seen7400.ss:358–363,654`.

### B12 · P18 · `p18_header`

The English header spells the ordinal April 23th across Parts 1–3.

Original evidence — guidebook/Data/page18.js:2

Conversion baseline — generated/pages/18.json header.dateE

Decision — Corrected in the modern edition: “April 23th” → “April 23rd” in the P18 header.

### B13 · P19 · `p19_box_15_0`

The condition repeats the earlier choice as 在看一会儿 while the original choice reads 再看一会儿.

Original evidence — guidebook/Data/page19.js:129 vs page7.js:181

Conversion baseline — generated/pages/19.json p19_box_15_0.text

Decision — Corrected in the modern edition: “在看一会儿” → “再看一会儿”.

### B14 · P19 · `p19_header`

The English header spells the ordinal April 23th across Parts 1–3.

Original evidence — guidebook/Data/page19.js:2

Conversion baseline — generated/pages/19.json header.dateE

Decision — Corrected in the modern edition: “April 23th” → “April 23rd” in the P19 header.

### B15 · P20 · `p20_box_5_1`

The referenced schoolyard choice reads 在继续谈话 on this page and 再继续谈话 on the original choice.

Original evidence — guidebook/Data/page20.js:49 vs page2.js:93

Conversion baseline — generated/pages/20.json p20_box_5_1.text

Decision — Corrected in the modern edition: “在继续谈话” → “再继续谈话”.

### B16 · P20 · `p20_header`

The English header spells the ordinal April 23th across Parts 1–3.

Original evidence — guidebook/Data/page20.js:2

Conversion baseline — generated/pages/20.json header.dateE

Decision — Corrected in the modern edition: “April 23th” → “April 23rd” in the P20 header.

### B17 · P23 · `p23_box_4_0`

The April 25 branch reads 在看一会儿, while the original April 18 choice and April 26 references read 再看一会儿.

Original evidence — guidebook/Data/page23.js:30,92,96; page7.js:181.

Conversion baseline — generated/pages/23.json nodes[p23_box_4_0].text.

Decision — Corrected in the modern edition: “在看一会儿” → “再看一会儿”; the separate P23 bad-ending override is preserved.

### B18 · P23 · `p23_box_17_3`

The April 26 comment promises a Nagisa bad ending for 不感兴趣; its drawn branch leads to full Nagisa route entry and opens P51.

Original evidence — guidebook/Data/page23.js:116,134,151–154.

Conversion baseline — generated/pages/23.json p23_box_16_3 → p23_box_17_3, jump to 51; p23_box_15_2.comment matches source.

Decision — Corrected in the modern edition: p23_box_17_3 “渚线完全进入”/P51 → “渚 BAD ENDING”/terminal. The original label, tooltip and P51 destination remain in generated/pages/23.json and validation-report.json, and the P23 route entry branch is unchanged. The correction presupposes that Tomoya did not embrace Nagisa on April 24 and watched Fuuko carving on April 18. The source also folds an untriggered April 24 scene into this condition; for that subcase the precise ending name on other editions has not been independently verified. [Nishinado bad-ending conditions](https://clannad247.cloudfree.jp/guide/badend.html) · [Editions tested](https://clannad247.cloudfree.jp/guide.html).

### B19 · P27 · `p27_header`

The English date header uses the ordinal 25st.

Original evidence — guidebook/Data/page27.js:2

Conversion baseline — generated/pages/27.json header.dateE

Decision — Corrected in the modern edition: “25st” → “25th” in the P27 header.

### B20 · P29 · `p29_box_3_0`

This condition attributes the previously chosen 希望和智代的快乐能持续下去 to day 6 although its choice belongs under the May 5 entry.

Original evidence — guidebook/Data/page29.js:30 vs page28.js:91,95

Conversion baseline — generated/pages/29.json p29_box_3_0.text

May 5 is the decision about maintaining the current relationship. May 6 begins with whether to interfere in an argument. [PS2 walkthrough explicitly labeled on page](https://120en.net/tomoyo.html)

May 5 contains “Think things can’t go on like this”; the next distinct decision sequence is May 6. [Steam English release walkthrough](https://steamcommunity.com/sharedfiles/filedetails/?id=561187369)

Decision — Corrected in the modern edition: “6日” → “5日”.

### B21 · P37 · `p37_box_10_0`

The name 野芳 reverses the 芳野 spelling on the referenced public-route node.

Original evidence — guidebook/Data/page37.js:66; guidebook/Data/page12.js:112

Conversion baseline — generated/pages/37.json p37_box_10_0.text

Decision — Corrected in the modern edition: “野芳” → “芳野”.

### B22 · P38 · `p38_box_4_0`

The helper condition and 芽衣 branch spell the name 野芳 instead of 芳野.

Original evidence — guidebook/Data/page38.js:34,46; guidebook/Data/page12.js:112

Conversion baseline — generated/pages/38.json p38_box_4_0.text and p38_box_6_0.text

Decision — Corrected in the modern edition: both “野芳” occurrences → “芳野”.

### B23 · P39 · `p39_box_13_1`

A repeated condition title omits the closing parenthesis printed in its peer.

Original evidence — guidebook/Data/page39.js:122,125

Conversion baseline — generated/pages/39.json p39_box_13_1.text

Decision — Corrected in the modern edition: added the missing closing parenthesis to “17日，春原挑战智代（四回目）”.

### B24 · P41 · `p41_box_11_1`

The original Kotomi ending labels use ENDDING.

Original evidence — guidebook/Data/page41.js:76,99,132

Conversion baseline — generated/pages/41.json p41_box_11_1.text and p41_box_15_1/p41_box_21_0.text

Decision — Corrected in the modern edition: all three “ENDDING” labels → “ENDING”.

### B25 · P42 · `p42_box_7_0`

The original Kotomi ending labels use ENDDING.

Original evidence — guidebook/Data/page42.js:60,153,160

Conversion baseline — generated/pages/42.json p42_box_7_0.text and p42_box_23_0/p42_box_24_0.text

Decision — Corrected in the modern edition: all three “ENDDING” labels → “ENDING”.

### B26 · P43 · `p43_box_9_0`

The original public ending label uses ENDDING.

Original evidence — guidebook/Data/page43.js:61

Conversion baseline — generated/pages/43.json p43_box_9_0.text

Decision — Corrected in the modern edition: “ENDDING” → “ENDING”.

### B27 · P44 · `p44_box_6_0`

The first April 28 branch ends at a date labelled April 27. The next entry is April 29.

Original evidence — guidebook/Data/page44.js:2,8,48,53

Conversion baseline — generated/pages/44.json p44_box_6_0.text, .dateRole; p44_box_7_0.text

The April 28 gift/discussion is followed by April 29 at the bakery and April 30 at school. [Infinity World, Ibuki Fuko route; edition unstated](https://infinityworld.sakura.ne.jp/game/clannad/fuko.htm)

Decision — Corrected in the modern edition: date “4月27日” → “4月29日”, matching the next entry’s top date as used elsewhere on this page and adjacent pages.

### B28 · P49 · `p49_box_9_1`

Two conditions date Fuuko daydream IV to April 23. The daydream is entered from April 24. P50 also calls it April 24.

Original evidence — guidebook/Data/page49.js:31,85,136; page21.js:2,207; page50.js:18

Conversion baseline — generated/pages/49.json p49_box_9_1.text and p49_box_16_1.text

The completion route explicitly labels the April 23 and April 24 pranks as the third and fourth, respectively. [Japanese multi-edition walkthrough, explicitly notes PS2/PSP differences; no tested build hash](https://clannad247.cloudfree.jp/guide/complete/fuukosp.html)

The chronology puts one prank on each day April 21–24; this summary corroborates the same author and is not a second independent witness. [Same guide, route summary (2007/08)](https://clannad247.cloudfree.jp/guide/fuuko.html)

Decision — Corrected in the modern edition: two “23日，风子陷入幻想（四）” labels → “24日，风子陷入幻想（四）”.

### B29 · P50 · `p50_header`

The third Fuuko Master source page repeats the Part 2 heading of P49, although its anchors continue with acts 7–9.

Original evidence — guidebook/Data/page49.js:2; page50.js:2,16,95,176

Conversion baseline — generated/pages/50.json header.dateC and header.dateE

Decision — Corrected in the modern edition: P50 header “风子大师（二）”/“Fuuko Master~Part 2” → “风子大师（三）”/“Fuuko Master~Part 3”, matching acts 7–9.

### B30 · P53 · `p53_header`

The page header repeats the May 1–10 range of P54, but the page starts on April 29, covers April 30, and exits to May 1.

Original evidence — guidebook/Data/page53.js:2,8,116,127,168 and page54.js:2

Conversion baseline — generated/pages/53.json header.dateC/dateE and date nodes; nagisa/53 title

The April 28 choices set a flag for April 29; the basketball resolution is on April 30, with the May 1 choices following it. [Nishinado, Nagisa route chart; original PC and PC Full Voice are among the author-tested editions](https://clannad247.cloudfree.jp/guide/nagisa.html)

Decision — Corrected in the modern edition: header “5月1日～5月10日”/“May 1st~May 10th” → “4月29日～4月30日”/“April 29th~April 30th”, matching the page’s April 29 start, April 30 coverage and May 1 exit.

### B31 · P53 · `p53_box_20_0`

The note dates the plans-for-tomorrow choice to April 29. The page’s own condition dates it to April 28, matching its original appearance on P52.

Original evidence — guidebook/Data/page53.js:24,174 and page52.js:2,62

Conversion baseline — generated/pages/53.json nodes p53_box_3_0 and p53_box_20_0.comment.selectTokens

The April 28 choices set a flag for April 29; the basketball resolution is on April 30, with the May 1 choices following it. [Nishinado, Nagisa route chart; original PC and PC Full Voice are among the author-tested editions](https://clannad247.cloudfree.jp/guide/nagisa.html)

Decision — Corrected in the modern edition: “在29日的分支” → “在28日的分支”; the April 29 bakery event date is unchanged.

### B32 · P57 · `p57_header`

P57 and P58 both call themselves basketball Part 3 in Chinese and English. P56 starts Part 1. The three source pages are consecutive; this concerns headers only.

Original evidence — guidebook/Data/page56.js:2; page57.js:2; page58.js:2

Conversion baseline — generated/pages/57.json header.dateC/dateE

Decision — Corrected in the modern edition: P57 header “3对3篮球赛(三)”/“Part3” → “3对3篮球赛(二)”/“Part2”; P58 keeps Part 3.

### B33 · P61 · `p61_box_13_0`

The retrospective label writes Sunohara as 春园 although the event itself on the same page is 春原.

Original evidence — guidebook/Data/page61.js:36 vs :86

Conversion baseline — generated/pages/61.json p61_box_13_0.text

Decision — Corrected in the modern edition: “春园” → “春原”.

### B34 · P66 · `p66_box_0_0`

The original cross-reference uses 反映 while the referenced choice uses 反应.

Original evidence — guidebook/Data/page66.js:8; guidebook/Data/page65.js:22

Conversion baseline — generated/pages/66.json p66_box_0_0.text

Decision — Corrected in the modern edition: “反映” → “反应”.

## Coverage matrix

Counts cover all source node objects retained for the manual or story. Edges are page-local. Clicks include both box and wire callbacks. T = topology, C = comments, B = badges, J = jumps and board closure, S = story or directory semantics. A dash marks an inapplicable check. PASS indicates either an exact match or a checked, explicitly documented correction. CLOSED identifies a page with a resolved finding or an adjudicated source erratum. Source errata retain their Table B identifiers.

| Page | Tier | Disposition | Nodes | Edges | Comments | Badge nodes / labels | Clicks | T | C | B | J | S | Source errata |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- | --- | --- |
| P00 | B | CLOSED | 26 | 0 | 0 | 0 / 0 | 24 | — | — | — | PASS | PASS | — |
| P01 | A | CLOSED | 25 | 13 | 3 | 2 / 3 | 1 | PASS | PASS | PASS | PASS | PASS | B01 |
| P02 | C | CLOSED | 33 | 42 | 9 | 15 / 33 | 1 | PASS | PASS | PASS | PASS | PASS | B02, B03 |
| P03 | A | CLOSED | 31 | 37 | 2 | 8 / 10 | 1 | PASS | PASS | PASS | PASS | PASS | B04 |
| P04 | A | CLOSED | 16 | 20 | 1 | 5 / 15 | 2 | PASS | PASS | PASS | PASS | PASS | — |
| P05 | A | CLOSED | 28 | 31 | 2 | 7 / 7 | 1 | PASS | PASS | PASS | PASS | PASS | B05 |
| P06 | A | CLOSED | 34 | 33 | 3 | 9 / 9 | 6 | PASS | PASS | PASS | PASS | PASS | B06, B07 |
| P07 | A | CLOSED | 37 | 47 | 6 | 6 / 9 | 3 | PASS | PASS | PASS | PASS | PASS | B08 |
| P08 | A | CLOSED | 26 | 34 | 3 | 7 / 7 | 2 | PASS | PASS | PASS | PASS | PASS | — |
| P09 | B | CLOSED | 30 | 29 | 3 | 10 / 18 | 2 | PASS | PASS | PASS | PASS | PASS | — |
| P10 | C | CLOSED | 30 | 38 | 5 | 3 / 3 | 2 | PASS | PASS | PASS | PASS | PASS | — |
| P11 | B | CLOSED | 21 | 20 | 1 | 4 / 6 | 1 | PASS | PASS | PASS | PASS | PASS | B09 |
| P12 | B | CLOSED | 39 | 42 | 8 | 12 / 19 | 5 | PASS | PASS | PASS | PASS | PASS | — |
| P13 | B | CLOSED | 33 | 41 | 3 | 6 / 16 | 4 | PASS | PASS | PASS | PASS | PASS | B10 |
| P14 | B | CLOSED | 32 | 29 | 2 | 13 / 25 | 4 | PASS | PASS | PASS | PASS | PASS | — |
| P15 | C | CLOSED | 30 | 37 | 2 | 10 / 22 | 5 | PASS | PASS | PASS | PASS | PASS | — |
| P16 | B | CLOSED | 26 | 31 | 2 | 2 / 2 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P17 | B | CLOSED | 28 | 26 | 4 | 6 / 6 | 3 | PASS | PASS | PASS | PASS | PASS | — |
| P18 | A | CLOSED | 27 | 33 | 1 | 8 / 10 | 2 | PASS | PASS | PASS | PASS | PASS | B11, B12 |
| P19 | A | CLOSED | 30 | 34 | 5 | 3 / 3 | 4 | PASS | PASS | PASS | PASS | PASS | B13, B14 |
| P20 | A | CLOSED | 15 | 19 | 1 | 7 / 7 | 2 | PASS | PASS | PASS | PASS | PASS | B15, B16 |
| P21 | A | CLOSED | 41 | 44 | 4 | 10 / 10 | 9 | PASS | PASS | PASS | PASS | PASS | — |
| P22 | A | CLOSED | 29 | 30 | 3 | 8 / 18 | 5 | PASS | PASS | PASS | PASS | PASS | — |
| P23 | A | CLOSED | 35 | 36 | 2 | 9 / 11 | 6 | PASS | PASS | PASS | PASS | PASS | B17, B18 |
| P24 | C | CLOSED | 43 | 42 | 0 | 0 / 0 | 12 | PASS | — | — | PASS | PASS | — |
| P25 | B | CLOSED | 39 | 29 | 0 | 2 / 2 | 9 | PASS | — | PASS | PASS | PASS | — |
| P26 | C | PASS | 17 | 19 | 1 | 9 / 9 | 0 | PASS | PASS | PASS | — | PASS | — |
| P27 | C | CLOSED | 18 | 19 | 1 | 0 / 0 | 1 | PASS | PASS | — | PASS | PASS | B19 |
| P28 | C | PASS | 24 | 27 | 0 | 2 / 2 | 1 | PASS | — | PASS | PASS | PASS | — |
| P29 | C | CLOSED | 29 | 33 | 4 | 3 / 3 | 1 | PASS | PASS | PASS | PASS | PASS | B20 |
| P30 | B | CLOSED | 32 | 37 | 0 | 5 / 5 | 1 | PASS | — | PASS | PASS | PASS | — |
| P31 | C | PASS | 19 | 20 | 1 | 6 / 6 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P32 | B | CLOSED | 21 | 21 | 0 | 5 / 5 | 1 | PASS | — | PASS | PASS | PASS | — |
| P33 | A | CLOSED | 44 | 48 | 1 | 4 / 4 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P34 | C | PASS | 30 | 32 | 0 | 6 / 12 | 0 | PASS | — | PASS | — | PASS | — |
| P35 | C | PASS | 26 | 29 | 0 | 6 / 10 | 0 | PASS | — | PASS | — | PASS | — |
| P36 | C | PASS | 19 | 22 | 1 | 2 / 2 | 0 | PASS | PASS | PASS | — | PASS | — |
| P37 | C | CLOSED | 19 | 20 | 0 | 4 / 4 | 1 | PASS | — | PASS | PASS | PASS | B21 |
| P38 | C | CLOSED | 12 | 12 | 1 | 0 / 0 | 1 | PASS | PASS | — | PASS | PASS | B22 |
| P39 | C | CLOSED | 50 | 56 | 3 | 7 / 7 | 7 | PASS | PASS | PASS | PASS | PASS | B23 |
| P40 | B | CLOSED | 34 | 41 | 2 | 1 / 1 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P41 | C | CLOSED | 31 | 29 | 1 | 6 / 6 | 1 | PASS | PASS | PASS | PASS | PASS | B24 |
| P42 | C | CLOSED | 33 | 36 | 2 | 8 / 8 | 0 | PASS | PASS | PASS | — | PASS | B25 |
| P43 | C | CLOSED | 27 | 31 | 0 | 3 / 3 | 2 | PASS | — | PASS | PASS | PASS | B26 |
| P44 | C | CLOSED | 26 | 30 | 0 | 0 / 0 | 4 | PASS | — | — | PASS | PASS | B27 |
| P45 | C | PASS | 16 | 16 | 1 | 2 / 2 | 2 | PASS | PASS | PASS | PASS | PASS | — |
| P46 | A | PASS | 54 | 57 | 1 | 9 / 9 | 0 | PASS | PASS | PASS | — | PASS | — |
| P47 | C | CLOSED | 58 | 56 | 0 | 0 / 0 | 20 | PASS | — | — | PASS | PASS | — |
| P48 | A | CLOSED | 28 | 17 | 3 | 0 / 0 | 3 | PASS | PASS | — | PASS | PASS | — |
| P49 | A | CLOSED | 42 | 24 | 1 | 2 / 2 | 3 | PASS | PASS | PASS | PASS | PASS | B28 |
| P50 | A | CLOSED | 41 | 26 | 3 | 2 / 2 | 3 | PASS | PASS | PASS | PASS | PASS | B29 |
| P51 | A | CLOSED | 29 | 35 | 4 | 2 / 2 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P52 | B | CLOSED | 24 | 30 | 4 | 1 / 1 | 2 | PASS | PASS | PASS | PASS | PASS | — |
| P53 | C | CLOSED | 40 | 46 | 6 | 5 / 7 | 1 | PASS | PASS | PASS | PASS | PASS | B30, B31 |
| P54 | C | PASS | 22 | 23 | 1 | 0 / 0 | 1 | PASS | PASS | — | PASS | PASS | — |
| P55 | C | PASS | 10 | 10 | 0 | 4 / 4 | 0 | PASS | — | PASS | — | PASS | — |
| P56 | A | CLOSED | 30 | 30 | 4 | 1 / 1 | 7 | PASS | PASS | PASS | PASS | PASS | — |
| P57 | A | CLOSED | 28 | 28 | 0 | 1 / 1 | 4 | PASS | — | PASS | PASS | PASS | B32 |
| P58 | B | CLOSED | 35 | 35 | 1 | 2 / 2 | 3 | PASS | PASS | PASS | PASS | PASS | — |
| P59 | A | PASS | 29 | 38 | 1 | 2 / 2 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P60 | C | PASS | 18 | 19 | 0 | 1 / 1 | 1 | PASS | — | PASS | PASS | PASS | — |
| P61 | A | CLOSED | 31 | 34 | 0 | 5 / 5 | 0 | PASS | — | PASS | — | PASS | B33 |
| P62 | C | PASS | 24 | 25 | 0 | 0 / 0 | 1 | PASS | — | — | PASS | PASS | — |
| P63 | B | CLOSED | 28 | 25 | 0 | 0 / 0 | 5 | PASS | — | — | PASS | PASS | — |
| P64 | A | CLOSED | 37 | 41 | 3 | 8 / 8 | 1 | PASS | PASS | PASS | PASS | PASS | — |
| P65 | A | PASS | 35 | 40 | 0 | 6 / 18 | 2 | PASS | — | PASS | PASS | PASS | — |
| P66 | A | CLOSED | 15 | 17 | 0 | 1 / 1 | 2 | PASS | — | PASS | PASS | PASS | B34 |
| P67 | A | PASS | 27 | 28 | 0 | 4 / 10 | 0 | PASS | — | PASS | — | PASS | — |
| P68 | C | PASS | 32 | 39 | 0 | 4 / 4 | 0 | PASS | — | PASS | — | PASS | — |

P00 has directory entries and six source boards. P01 has a separate legend and prologue; only the prologue contributes story edges. The legend’s sample comment and badges are included in the P01 counts.

## Script-audit corrections (Steam build 6751983)

These are modern-layer corrections established by the independent script audit, not 2008 proofreading errata. The original manuscript text and page scripts remain untouched; each change is recorded under `page.scriptCorrections` in `generated/pages/*.json` and `generated/validation-report.json`, with the script anchors below. The player-visible guide uses the corrected text and, where relevant, a trilingual `scriptNote`.

| ID | Page / node | Original | Corrected / visible result | Script anchor |
| --- | --- | --- | --- | --- |
| S01 | P11 `p11_box_11_2` | 去资料室 | 回家 (00034120) | seen0419.ss:399–407,498–516 |
| S02 | P49 `p49_box_21_1` | “找人来装扮自己”升级/达成 | “替换聊天对象”返回本菜单（未完成） | seen1006.ss:549–565; seen1426.ss:1942 |
| S04 | P49 `p49_box_22_1` | “偷换掉风子怀里的雕刻”升级/达成 | “替换怀中雕刻”返回本菜单（未完成） | seen1006.ss:568–583; seen1426.ss:1942 |
| S05 | P50 `p50_box_12_0` | 24日，风子陷入幻想（四） | 4月28日是否进入恶作剧选项菜单 | seen1428.ss:3217–3241; seen1008.ss:17; seen1009.ss:15–19 |
| S06 | P50 `p50_box_14_0` | 24日分支 / 不去管她 | 4月28日未进入恶作剧选项菜单，则直接进入面包剧情 | same |
| S07 | P50 `p50_box_20_1` | 4项常规恶作剧全部达成 → 风子大师 | 风子使；4/27鼻子 + 4/30揉鼻子后升格为风子大师 | seen1009.ss:570–579; seen1427.ss:484–515; seen1430.ss:1722–1819 |
| S20 | P50 `p50_box_14_0` | 4项全成则成为风子大师 | 4项全成获得风子使 | same |
| S21 | P50 `p50_box_20_1` | 成为风子召唤使 | 成为风子大师 | seen1430.ss:1722–1819 |
| S22 | P50 `p50_box_22_0` | “风子召唤使”达成 | “风子大师”达成 | seen1430.ss:1722–1819 |
| S08/S09 | P61 `p61_box_17_1` / `17_2` | 2分 / 1分败北 | 1分 / 2分败北 (swapped) | seen0428.ss:918,1362,1601–1639; seen0429.ss:924–1073,4257–4510,4780–4835 |
| S10 | P58 `p58_box_3_0` | 说明 | 拜托她 (18079750) | seen6428.ss:3670–3673 |
| S11 | P64 `p64_box_3_0` | “光”获得数大于11 | 大于等于11 | seen6800.ss:10667,10724–10728 |
| S12 | P65 `p65_box_1_1` | 不去管她 | 不对 (19040840) | seen6800.ss:11028–11031 |
| S13 | P65 `p65_box_19_0` | 6月5日 | 5月12日 | seen6800.ss:6470–6476,6560–6564 |
| S14 | P68 `p68_box_19_1` | 让渚一起去 | 让渚一个人去 (14010590) | seen7100.ss:2729–2732 |
| S15 | P25 `p25_box_9_1` | 24日，有智代的陪同 | 21日与智代共进午餐（24日判定） | seen0424.ss:205 |
| S16 | P25 `p25_box_10_0/1` | 24日有新实时菜单 | 确认 4/21 午餐菜单的历史回顾：seen2421.ss:346，05015470/05015480；4/24 只读 4/21 午餐标记 | seen2421.ss:346; seen0424.ss:205 |
| S17 | P29 `p29_box_13_0` | 16日，宿舍走廊遇见美佐枝 | 18日，美佐枝的猫事件入口 | seen0420.ss:142–145; seen0418.ss:636 |
| S18 | P29 `p29_box_14_0/1` | 16日/无唯一serial | 确认 4/18 走廊菜单的历史回顾：seen0418.ss:636，00031770/00031780；猫事件另需 4/20 宿舍访问 | seen0418.ss:636; seen0420.ss:142–145 |
| S19 | P46 `p46_box_10_0/16_0/16_3` | — | 三语注释 + 双见证：seen0423.ss:795 与 seen6423.ss:1113 | seen0423.ss:795–798; seen6423.ss:1113–1116 |
| S23 | P26 `p26_box_1_0` | 第二个理由（一） | 第二个理由（二） | page26.js:5 |
| S24 | P42 `p42_box_2_1/3_0` | — | 告白先+1再判>5；还是算了直接进入绅士嘱托 | seen4505.ss:184–186,300,753 |
| S25 | P42 edges | 2_0→3_0; 2_1→8_0 | 2_0→5_0; 2_1→3_0 (adjudicated edges) | seen4505.ss:184–186,300,753 |
| S26 | P12 `p12_box_7_0` | “跟他过去…再看一会儿、帮忙”可进入胜平线 | 4/20跟他过去→见芳野；4/21车祸后归还简历才继续胜平支线；帮助芳野是胜平GOOD ENDING前提，不是进线条件 | seen7600.ss:235–272,7563,7855–7857 |
| S27 | P19 `p19_box_7_0/13_0` | — | 三语注释：咒语须实际遇见渚，智代可能抢先 | seen5423.ss:596–652,752; seen7400.ss:670–682 |
| S28 | P39 `p39_box_6_2` | 只有不触发21日分支才会出现考虑古河 | 4/21食堂 + 4/23咒语遇渚可恢复渚候选 | seen6421.ss:238; seen5423.ss:694,752; seen7400.ss:670–682 |
| S29 | P43, zh/en/ja `scriptNote` on `p43_box_6_0`, `6_1`, `8_1` and `10_0` | The notes called this the fifth prank and omitted the event entrance. | Both options at :1434 and option 0 at :1248 enter Fuko Master (6). With a prank on April 24 or 25, the event shows the menu in the details. Otherwise it returns immediately. Both paths continue to April 27. The fourth key (`p43_box_10_0`) belongs to the author-only inventory for the same menu. | seen1426.ss:1248,1434,1942 and seen1006.ss:7,34,52 |
| S30 | P46 `p46_box_10_0` | 抱住后3次 / 不抱2次 | 抱住后2次（23–24日）/ 不抱3次（23–25日） | seen6424.ss:195; seen6425.ss:668–1424,1102 |
| S31 | P19 `p19_box_2_0` | 空教室替代线与戏剧部承诺并列 | 三语注释：该空教室分支与本路线互斥；禁断线要求已答应戏剧部 | seen0417.ss:1793–1932; seen0421.ss:405–484 |
| S32 | P19 `p19_box_7_0` | 21日初遇写成有分支 | 21日初遇无分支，22日才出现分支 | seen5421.ss:675; seen5422.ss:49 |
| S33 | P21 `p21_box_7_0` | 智代攻略 P27～P51 | P27～P29（P30为64HIT） | claims-audit P21 |
| S34 | P49 `p49_box_21_0` asideNotes | “找人来装扮自己”升级/达成 | “替换聊天对象”返回本菜单（未完成）；同步 section 显示 | seen1006.ss:549–565 |
| S35 | P49 `p49_box_22_0` asideNotes | “偷换掉风子怀里的雕刻”升级/达成 | “替换怀中雕刻”返回本菜单（未完成）；同步 section 显示 | seen1006.ss:568–583 |
| S36/S38 | P50 `p50_box_5_0/5_1` | 鼻子恶作剧无条件升级/达成 | 未达MAX时升级/达成；已达MAX时重新选择 | seen1008.ss:31–126 |
| S37/S39 | P50 `p50_box_8_0/8_1` | 换雕刻无条件升级/达成 | 未达MAX时升级/达成；已达MAX时重新选择 | seen1008.ss:206–225 |
| S40 | P42 `p42_box_3_0` | “告白不计点，只有6次” | 告白+1后判定>5；告白计入7次，无“不计点”例外 | seen4505.ss:300,753 |
| S41 | P13 `p13_box_7_0` comment.title | 风子大师 / 风子召唤使 | 风子大师 | seen1430.ss:1722–1819 |
| S42 | P19 `p19_box_2_0` | 空教室替代线与戏剧部承诺并列 | 句首明确“另有一条与本路线互斥的分支”；不再在句尾重复 | seen0417.ss:1793–1932 |
| S43/S44 | P49 `p49_box_19_0/19_1` | 无条件升级/达成 | 未达MAX时升级/达成；已达MAX时重新选择 | seen1006.ss:60–220 |
| S45/S46 | P49 `p49_box_20_0/20_1` | 无条件升级/达成 | 未满两次时升级/达成；已满两次时重新选择 | seen1006.ss:226–548 |
| S47/S48 | P50 `p50_box_15_0/15_1` | 无条件升级/达成 | 未达MAX时升级/达成；已达MAX时重新选择 | seen1009.ss:62–171 |
| S49/S50 | P50 `p50_box_18_0/18_1` | 无条件升级/达成 | 未达MAX时升级/达成；已达MAX时重新选择 | seen1009.ss:333–431 |
| S51/S52 | P50 `p50_box_16_0/16_1` | 升级/达成 | 前进/升级（4/29 带走为推进） | seen1009.ss:173–324 |
| S53 | P18 `p18_box_14_0` | The labels did not distinguish the two storeroom scenes. | In A, Kyou says she is afraid of the dark. In B, she brings up Ryou and hints at her own feelings. For B, follow Kyou on April 23, decline her bento on April 24 and continue the storeroom spell. | `seen3423.ss:403,747`, `seen3424.ss:1483–1559`, `seen5424.ss:1887–2459`, `page33.js:163–186` |

The guide also retains two separate witness sets that must not be collapsed:

- **P46**: the April 23 hallway choice text appears in both `seen0423.ss:795` (common) and `seen6423.ss:1113` (Nagisa) with different serials. Both are retained as witnesses; identical text is not an absent official translation.
- **P53**: the final-shot partner option has five official wording variants (智代, 芳野祐介, 美佐枝, 大叔/秋生, 杏). The guide draws 杏; all five are retained in the menu’s `variants` field.

**P49 parallel menu.** The Steam scene presents the prank options as one parallel menu. Failed options return to the menu; the extra fifth option `04013310 算了` leaves. The compact page exposes the menu under its own `parentId` with `extra: true` and per-choice `outcome`; the manuscript’s vertical cards are a record order, not a forced sequence.

**P50 titles.** Four regular pranks earn `风子使`; the hidden promotion to `风子大师` requires the April 27 nose prank, the actual April 30 “rub her nose” choice, and the `风子使` title. The final terminal label is `风子大师`, not `风子召唤使`.

**P43 conditional menu.** The three non-bad branches reach the April 26 Fuko prank menu only if an actual prank was performed on April 24 or 25; otherwise they go directly to April 27. The modern page keeps the direct 4/27 continuation and exposes the conditional menu as `referencedMenus` plus a trilingual note.
