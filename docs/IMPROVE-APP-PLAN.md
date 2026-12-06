# Improve App Plan

## Context
Started 2026-12-06. App: RegisterBook (formerly Hisaab), a bilingual Hindi/English, offline-first
ledger PWA (Next.js + Dexie + Supabase) for micro businesses in Chhattisgarh: kirana, mandi and
farm-produce traders, SHG units. Product plan: `RegisterBook_Product_Plan.md`.

Intake answers:
- **Job (from the product plan):** record money in / money out in under 10 seconds per entry and see
  "am I making money?" without learning accounting. Promise: "Paisa aaya, paisa gaya — sab ek jagah,
  apni bhasha mein." Design target: Sunita (SHG leader, Hindi only, reads slowly) records a sale and
  reads her monthly total alone after a 5-minute demo.
- **Roughest:** all four areas: confusing screens/flows, look & polish, Hindi/English copy, speed.
- **Evidence:** no recordings or analytics yet; some complaints/feedback from users. Audit relies on
  heuristics + that feedback, so findings are hypotheses until checked with users (continuous-discovery
  optional phase recommended).
- **Platform:** web PWA (mobile-first, also desktop). No native iOS app → ios-hig-design not needed.
- **Upsell surfaces:** none in the UI today (`plan`/`trialEndsAt` exist only in data).
- **Focus flow:** Add Money In / Money Out (the core daily action).
- **User complaints (owner, 2026-12-06):** too many steps to add an entry; can't find registers /
  entries / totals; Hindi feels wrong (odd words, English mixed in); worries about data missing or not syncing.
- **Existing docs:** product plan, backend plan. No CUSTOMER / DESIGN / POSITIONING / PRODUCT docs yet.
- **Depth:** full 9-phase journey, a decision from the owner at each phase.

## Phase Status
| Phase | Skill | Status | Artifact | Date |
|---|---|---|---|---|
| 1 | jobs-to-be-done | done | CUSTOMER.md | 2026-12-06 |
| 2 | ux-heuristics | done | DESIGN.md, EXPERIMENTS.md | 2026-12-06 |
| 3 | design-everyday-things | pending | DESIGN.md, EXPERIMENTS.md | |
| 4 | refactoring-ui | pending | DESIGN.md, EXPERIMENTS.md | |
| 5 | microinteractions | pending | DESIGN.md, EXPERIMENTS.md | |
| 6 | made-to-stick | pending | POSITIONING.md, EXPERIMENTS.md | |
| 7 | influence-psychology | skipped: no paywall, upgrade or trial surfaces in the app yet (revisit when plans launch) | POSITIONING.md, EXPERIMENTS.md | 2026-12-06 |
| 8 | high-perf-browser | pending | DESIGN.md, EXPERIMENTS.md | |
| 9 | steve-jobs-design-review | pending | PRODUCT.md, DESIGN.md, EXPERIMENTS.md | |
Statuses: pending · in-progress · awaiting-evidence · done · deferred: <reason> · skipped: <reason>

## Key Decisions
| Date | Phase | Decision | Rationale |
|---|---|---|---|
| 2026-12-06 | Intake | Full 9-phase journey; focus flow = Add Money In/Out | Owner's choice; core daily action carries the product promise |
| 2026-12-06 | Intake | Plan confirmed, Phase 1 started | Owner approved |
| 2026-12-06 | 1 | Keep two jobs: main money-in/out job + produce-trader deal job | Trader registers (e.g. गन्ना खरीदी) show the second job is real |
| 2026-12-06 | 1 | Worst dimension = functional; leak = Little Hire (daily use) | All complaints are daily-use (steps, finding, trust); owner said continue with recommendations |
| 2026-12-06 | 2 | Fix now: severity 4-3 findings #1-#5 (sync status, trader formula columns, short form, udhaar link, Hindi pass); backlog the rest | Ordered by severity × frequency, not ease; recommended default, owner may reorder |
| 2026-12-06 | Intake | Skip Phase 7 (influence-psychology) | No in-app upsell surfaces exist yet |

## Next Actions
- [ ] Phase 3: design-everyday-things on core flows (Claude)
- [ ] Fix sev-4 #1: honest sync status (owner to approve, Claude to build)
- [ ] Run 5 timeline interviews to evidence emotional/social dimensions (owner)
- [ ] Collect the user complaints/feedback in one place so later phases can cite them (owner)
