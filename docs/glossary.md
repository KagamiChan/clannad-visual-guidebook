# Guide glossary

## 1. Purpose and scope

Use these terms in `data/locales/{zh,en,ja}/`, `web/messages/{zh-CN,en,ja}.json`, `web/src/ending-meta.ts` and `web/src/content/*.mdx`. The columns give Simplified Chinese, English and Japanese in that order.

When quoting a Steam choice or its single-line prompt, preserve the exact wording in `data/locales/*/menus.json`. Reviewed outcome phrases in `formal/Clannad/Locale.lean` also take precedence over editorial conventions. Keep published titles in their official case, including the TV anime *CLANNAD ~After Story~*.

## 2. Story structure and arcs

| zh | en | ja |
| --- | --- | --- |
| 学园篇 | School Life | 学園編 |
| AFTER STORY | AFTER STORY | AFTER STORY |
| 同栖篇 | Living Together | 同棲編 |
| 幻想世界 | Illusionary World | 幻想世界 |
| 禁断路线 | Forbidden Route | 禁断ルート |
| 后半篇 | Part 2 | 後半 |

The last row groups routes in the sidebar only. Name the game arcs directly on cards and in prose. Always capitalize AFTER STORY. Avoid `After Story`, `后日谈` and `アフターストーリー` for the game arc.

## 3. Routes and local branches

A route spans a storyline. A branch splits the flow at a particular choice or automatic check.

| zh | en | ja |
| --- | --- | --- |
| 公共路线 | Common Route | 共通ルート |
| {角色}线 / {角色}路线 | {Character}’s route | {キャラ}ルート |
| 选择分支 / 选项 | choice / choice menu | 選択肢 / 分岐 |
| 条件分支 / 条件判断 | condition / conditional branch | 条件分岐 |

Use the short Chinese form on cards and the longer form where it helps in prose. Reserve `分支`, `branch` and `分岐` for local forks, including short distinctions within an ending’s spoiler-safe tag. Avoid `渚分支`, `普通分支`, `公共分支`, `线路`, `正在走`, `Nagisa branch`, `common branch`, `渚の分岐`, `共通の分岐` and `通常の分岐` as route names.

### Route titles

Use the twelve `route.*.label` values from each locale’s `core.json` for navigation.

| zh | en | ja |
| --- | --- | --- |
| 公共路线 | Common Route | 共通ルート |
| 相乐美佐枝 | Misae Sagara | 相楽美佐枝 |
| 坂上智代 | Tomoyo Sakagami | 坂上智代 |
| 宫泽有纪宁 | Yukine Miyazawa | 宮沢有紀寧 |
| 藤林杏 / 藤林椋 | Kyou Fujibayashi / Ryou Fujibayashi | 藤林杏／藤林椋 |
| 柊胜平 | Kappei Hiiragi | 柊勝平 |
| 春原阳平 / 春原芽衣 | Youhei Sunohara / Mei Sunohara | 春原陽平／春原芽衣 |
| 一之濑琴美 | Kotomi Ichinose | 一ノ瀬ことみ |
| 伊吹风子 | Fuko Ibuki | 伊吹風子 |
| 古河渚 / 幸村俊夫 | Nagisa Furukawa / Toshio Koumura | 古河渚／幸村俊夫 |
| 枪战游戏 / 业余棒球 | Gunfight / Amateur Baseball | 銃撃戦ゲーム／草野球 |
| AFTER STORY | AFTER STORY | AFTER STORY |

## 4. Character names and romanization

| zh | en | ja |
| --- | --- | --- |
| 古河渚 | Nagisa Furukawa | 古河渚 |
| 藤林杏 | Kyou Fujibayashi | 藤林杏 |
| 藤林椋 | Ryou Fujibayashi | 藤林椋 |
| 一之濑琴美 | Kotomi Ichinose | 一ノ瀬ことみ |
| 坂上智代 | Tomoyo Sakagami | 坂上智代 |
| 伊吹风子 | Fuko Ibuki | 伊吹風子 |
| 相乐美佐枝 | Misae Sagara | 相楽美佐枝 |
| 宫泽有纪宁 | Yukine Miyazawa | 宮沢有紀寧 |
| 柊胜平 | Kappei Hiiragi | 柊勝平 |
| 春原阳平 | Youhei Sunohara | 春原陽平 |
| 春原芽衣 | Mei Sunohara | 春原芽衣 |
| 幸村俊夫 | Toshio Koumura | 幸村俊夫 |
| 古河秋生 | Akio Furukawa | 古河秋生 |
| 古河早苗 | Sanae Furukawa | 古河早苗 |
| 芳野祐介 | Yusuke Yoshino | 芳野祐介 |
| 伊吹公子 | Kouko Ibuki | 伊吹公子 |
| 冈崎直幸 | Naoyuki Okazaki | 岡崎直幸 |
| 冈崎汐 | Ushio Okazaki | 岡崎汐 |
| 冈崎朋也 | Tomoya Okazaki | 岡崎朋也 |
| 牡丹 | Botan | ボタン |

Write `ことみ` in Japanese. Reserve `琴美` for Chinese. Use `Kyou`, `Fuko` and `Koumura` in English. The spellings `Kyo`, `Fuuko` and `Yukimura` are invalid in guide copy.

## 5. Light Orbs and endings

| zh | en | ja |
| --- | --- | --- |
| 光玉 / N 颗光玉 | Light Orb / N Light Orbs | 光の玉 / 光の玉 N個 |
| 渚 Good Ending | Nagisa’s Good Ending | 渚グッドエンド |
| 渚 Bad Ending 1 | Nagisa’s Bad Ending 1 | 渚バッドエンド 1 |
| 渚 True Ending | Nagisa’s True Ending | 渚トゥルーエンド |
| 公共 Bad Ending | Common Bad Ending | 共通バッドエンド |
| AFTER STORY Bad Ending | AFTER STORY Bad Ending | AFTER STORY バッドエンド |

All 14 award cards name the Light Orb itself. Use `美佐枝的光玉` / `Misae’s Light Orb` / `美佐枝の光の玉` for a single character and `春原兄妹的光玉` / `Sunohara siblings’ Light Orb` / `春原兄妹の光の玉` for the siblings. Omit acquisition verbs such as `获得`, `Obtain`, `collected`, `を入手` and `を獲得`. Condition cards still describe collection status as specified in section 7.

Capitalize the collectible name. Avoid Chinese `光之玉` and `光的玉` and Japanese `光玉` and `「光」`. Substitute the character name in the samples above and separate a numeric suffix with one space. Spell out the ending class in prose. Avoid all-caps classes, standalone `TRUE` or `GOOD`, shortened `Good End`, `Bad End` or `True End`, and English `Ending` in Japanese.

## 6. Special events

The eight icon categories describe effects. One icon can apply to several choices.

| zh | en | ja |
| --- | --- | --- |
| 智代 64 连击 | Tomoyo’s 64-hit combo | 智代の64ヒットコンボ |
| 有纪宁的咒语 / 体育仓库 | Yukine’s spells / gym storage room | 有紀寧のおまじない／体育倉庫 |
| 3对3篮球赛 | 3-on-3 basketball | 3対3バスケ |
| 伪女友事件 | Fake Girlfriend | 偽彼女イベント |
| 风子大师 | Fuko Master | 風子マスター |
| 琴美好感度 | Kotomi’s Affection | ことみ好感度 |
| 枪战游戏 / 业余棒球 | Gunfight / Amateur Baseball | 銃撃戦ゲーム／草野球 |
| 毕业典礼 | Graduation | 卒業式 |

The planner offers fourteen individual event targets. Use the corresponding localized card title for each target.

| zh | en | ja |
| --- | --- | --- |
| 心跳☆高中 | Heartbeat ☆ High School | ときめき☆ハイスクール |
| 有纪宁的咒语 | Yukine’s Spell | 有紀寧のおまじない |
| 智代 64 连击 | Tomoyo’s 64-hit combo | 智代の64ヒットコンボ |
| 体育仓库事件 | Gym storage room event | 体育倉庫イベント |
| 杏伪女友剧情 | Kyou’s fake girlfriend scene | 杏の偽彼女イベント |
| 椋伪女友剧情 | Ryou as the fake girlfriend | 椋の偽彼女イベント |
| 渚伪女友剧情 | Nagisa’s fake girlfriend scene | 渚の偽彼女イベント |
| 智代伪女友剧情 | Tomoyo’s fake girlfriend scene | 智代の偽彼女イベント |
| 风子伪女友剧情 | Fuko’s fake girlfriend scene | 風子の偽彼女イベント |
| “风子大师”达成 | “Fuko Master” achieved | 「風子マスター」達成 |
| 为风子许愿消耗光玉 | Spending a Light Orb for Fuko | 風子のために光の玉を使う |
| 为风子许愿消耗光玉 | Spending a Light Orb for Fuko | 風子のために光の玉を使う |
| 最后一球的配合 | Who takes the last shot? | 最後の一球を誰に託すか |
| 毕业典礼 | Graduation | 卒業式 |

## 7. Condition cards and flowchart labels

Use verb-first Chinese for route state and transitions. Avoid `是否`, `正在走` and reversed forms such as `琴美线完全进入`. English checks are declarative and use curly apostrophes. A question mark belongs only to a verbatim prompt. End Japanese Yes/No checks in `か` without punctuation and route commitments in `確定`. A card that names an earlier menu may simply repeat its title.

| Meaning | zh | en | ja |
| --- | --- | --- | --- |
| Active | 已进入{路线} | On {Route} | {ルート}に入っているか |
| Alternatives | 已进入渚线或风子线 | On Nagisa’s or Fuko’s route | 渚または風子ルートに入っているか |
| Three routes | 已进入胜平线、渚线或风子线 | On Kappei’s, Nagisa’s, or Fuko’s route | 勝平・渚・風子ルートに入っているか |
| Alternative fact | 已进入琴美线，或 17 日和风子说过话 | On Kotomi’s route, or spoke to Fuko on April 17 | ことみルートに入っているか、または17日に風子と話したか |
| Requirements | 满足{路线}条件 / 满足{路线}进入条件 | {Route} requirements met | {ルート}の条件を満たしたか |
| Commitment | 完全进入{路线} | Committed to {Route} | {ルート}確定 |
| Shared route | 完全进入春原兄妹线 | Committed to the Sunohara siblings’ route | 春原兄妹ルート確定 |
| Continue | 继续{路线} | Continue on {Route} | {ルート}を続行 |
| Common Route | 继续公共路线 | Continue on the Common Route | 共通ルートを続行 |
| Aside prefix | {路线}：… | {Route} — … | {ルート}：… |
| Uncollected | 尚未获得{角色}的光玉 | {Character}’s Light Orb not yet collected | {キャラ}の光の玉が未取得か |
| Masked (A, B or C) | 尚未获得后段光玉 A | Late Orb A not yet collected | 後半の光の玉 A が未取得か |
| Prior clear | 完成过{路线} | Cleared {Route} | {ルート}をクリア済みか |
| First clear | 首次通关春原兄妹线 | First clear of the Sunohara siblings’ route | 春原兄妹ルート初回クリアか |
| Past fact | 4月20日，找到了美佐枝的猫 | April 20: found Misae’s cat | 4月20日に美佐枝の猫を見つけたか |
| Past choice | 4月20日，没有帮芳野的忙 | Did not help Yoshino on April 20 | 20日に芳野を手伝わなかったか |

## 8. Guide UI

| zh | en | ja |
| --- | --- | --- |
| 攻略手册 | Guide | 攻略ガイド |
| 我的攻略 | My Guide | 攻略ナビ |
| 防剧透 | Spoiler Shield | ネタバレ防止 |
| 未触发 | Not triggered | 未発生 |
| 来源 | Source | 参照元 |
| 选项路径 | Choice path | 選択の流れ |
| 关联特殊事件 | Affected special events | 関連する特殊イベント |
| 注 | Note | 注 |
| 卡片详情 | Card details | カード詳細 |
| 阅读本章文本 | Read the chapter as text | 章をテキストで読む |

## 9. Automated enforcement

`pnpm test` runs the glossary checks in `scripts/regressions.test.ts`. They scan locale values, UI messages, localized MDX, ending tags and notes, and spoiler-masked titles. Steam menus are excluded. A separate search regression compares the generated card labels with each node index.

- Chinese checks reject `正在走`, route names followed by `分支` (ordinary, common, 渚, 风子, 胜平, 智代, 美佐枝, 有纪宁, 琴美, 春原, 幸村, 杏 or 椋), `线路`, `光玉获得`, the orb variants above, quoted `光`, `春园`, `学院篇`, `草野球`, `后日谈` and uppercase ending classes. Conditions also reject `是否`, `线进入` and `线完全进入` at the end of a label.
- English checks reject the three misspellings, character or common branches (including possessives), short ending classes, `Kotomi's Affection`, `sandlot baseball`, `orb of light` and incorrectly capitalized Light Orbs. Route possessives and condition titles reject straight apostrophes.
- Japanese checks reject `琴美`, `「光」`, `光玉`, `渚の分岐`, `共通の分岐`, `通常の分岐`, `Ending` and `アフターストーリー`.
- All three reject mixed-case `After Story` outside the published title and TBS credit, standalone uppercase `TRUE` and `GOOD` in prose and trailing question marks on conditions. The English prompt “What sort of girl do you like?” may include the April 28 date prefix. Negative fixtures exercise the prohibited forms.
