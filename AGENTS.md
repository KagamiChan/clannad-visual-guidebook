# Contributor & Agent Guidelines

This document defines the active conventions and architectural priorities for this repository. Follow it over any older discussions or historical artifacts.

## Language & Documentation Hygiene

- Write all repository documentation, code comments, commit messages, PR descriptions, and issues in **English** (retain original Japanese/Chinese only for game-script identifiers, macro names, or quoted source tokens).
- Do **not** commit one-off PR worklogs, temporary plans, investigation diaries, or milestone notes to `docs/`. Record per-PR verification details in the PR description or linked issue.
- Keep `docs/` strictly for durable reference documents (`architecture.md`, `glossary.md`, `save-reading.md`, `steam-script-audit.md`) and read-only archives under `docs/archive/`.
- Follow `docs/glossary.md` for all user-facing terminology across Chinese, English, and Japanese (routes vs. choice/condition branches, character spellings, Light Orbs, endings, special events, and condition card phrasing). Automated checks in `scripts/regressions.test.ts` enforce the banned-variant rules.
- Never commit bulk game scripts, multi-line dialogue transcripts, or dumps of `SceneZH.pck`, `Seen.txt`, or decoded `.dbs` files. The only permitted game-text excerpts are functional walkthrough anchors for matching a menu in game — exact choice labels and one short, substantive prompt line immediately before the menu. Use digests, scene/line coordinates, and message serials for other evidence.

## Architecture & Pagination Policy

- **Do not preserve or extend the 2008 printed-book pagination model.** Page-split sections, cross-page `toPage`/return badges, duplicated `referencedMenus` across page files, and layout-split box cards are legacy artifacts—treat original page numbers as passive display/provenance metadata only, not as verification boundaries or reasons to add new special-case checkers.
- **Keep game semantics decoupled from guidebook bindings.** Core VM semantics, reachability, and ending/read-flow theorems (`formal/Clannad/Syntax.lean`, `Semantics.lean`, `Endings.lean`, `ReadFlow.lean`, `Generated/Program.lean`) should stay independent of guidebook presentation layout.

## Proof & Code Discipline

- **Prefer simplification, unification, and deletion** over adding per-page special cases or new wrapper layers. When fixing a family of bugs, generalize the checker rather than hardcoding a single page or node.
- **No dead wrapper modules.** Do not land new files in `formal/Clannad/` with zero production callers; new proof abstractions must either replace existing code or directly discharge an active verification obligation.
- **Keep the axiom boundary intact.** `formal/Axioms.lean` enforces the three-axiom allowlist (`propext`, `Classical.choice`, `Quot.sound`). Never add `axiom`, `sorry`, or bypass checks.
- **Never weaken a checker or drop an obligation silently** to make CI pass. Every soundness fix must include a negative regression test proving the invalid case is rejected.
- **Check all PR reviews and CI jobs** before declaring a change ready.

## Verification Gates

Run the relevant checks from `.github/workflows/check.yml` and `.github/workflows/verify-lean.yml` before opening or merging a PR:

- **Web & data** (repo root):
  `pnpm check`, `pnpm build`, `pnpm check:http`, `pnpm check:browser`, `pnpm check:save`, `pnpm check:save:browser`, `pnpm check:chart`
- **Lean formal verification** (`formal/`):
  `lake build`, `lake env lean Axioms.lean`, `lake exe test-engine`, `lake exe clannad-verify --test`, `lake exe clannad-verify --strict-gaps --json verification.json`
