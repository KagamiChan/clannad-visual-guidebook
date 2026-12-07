# Read-only provenance

Documentation only. **Never imported by `web/` or `data/manifest.json`.**

- `manuscript-audit.json` — 2008 manuscript edge audit, adjudicated edges, errata,
  script corrections, node overrides, shared comments, ports and jump audit from
  baseline `e77e6a6`.
- `steam-build-6751983.json` — Steam app `324160`, build `6751983`, English audit
  coverage and the 606 unique Steam choice serials (846 occurrences).
- `game-logic-ir.json` — compact, text-free structural game logic IR compiled from
  build `6751983` (`schemaVersion` 1). The closed tuple schema is
  `game-logic-ir.schema.json`; the offline verifier reads this snapshot and needs
  no local Steam files. Baseline report:
  [`docs/formal-ir-verifier-baseline.md`](../../docs/formal-ir-verifier-baseline.md).

V2 bakes all verified corrections into canonical `data/`; there is no runtime
errata or manuscript-diff logic.
