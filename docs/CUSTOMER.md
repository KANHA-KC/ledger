# Customer

Created 2026-12-06 by the improve-app journey, Phase 1 (jobs-to-be-done). Personas live in
`RegisterBook_Product_Plan.md` §1 (Ramesh, Sunita, Arjun, accountant).

## Job Statement

**Main job.** When money changes hands during a busy day at my shop or in the mandi, I want to note it
down in a few seconds in my own language, so I know at the end of the day and the month what came in,
what went out, who owes me, and whether I'm actually making money, without keeping it in my head.

**Produce-trader job.** When I buy produce from a farmer, I want to record the whole deal on the spot
(weight, rate, advance, what's left), so I can settle the balance correctly later and show proof if
there's a dispute.

Leak type: **Little Hire (daily use)**. Every reported complaint is about adding, finding and trusting
entries day to day, not about signing up.

## Job Dimensions

| Dimension | What users want | Where the app underdelivers (2026-12-06) | Evidence |
|---|---|---|---|
| **Functional** (worst) | Write it down fast, find it later, trust the totals | Add form always shows Date + Person + Note + every custom column; a trader register becomes a ~10-field form vs the plan's "three fields max to save". No voice entry (plan principle #6). Registers, entries, reports and udhaar live on separate screens, so users "can't find things". | Owner-reported complaints; code review of `AddEntry.tsx` |
| **Emotional** | Feel in control; be sure records are safe | Users can't tell if an entry is saved on the phone vs backed up, so they worry about missing data. Hindi with English mixed in feels "not made for me". | Owner-reported complaints (sync worries, "Hindi feels wrong") |
| **Social** | Be seen as an honest, organised trader by farmers, customers, family, bank; settle disputes with proof | Mixed-language screens are awkward to show a farmer; sharing a clean record of one deal or one person isn't clearly a first-class action (verify in Phase 2). | Hypothesis, not yet evidenced |

Forces of progress:
- **Push (away from paper):** hand-totalling mistakes, disputes, lost notebooks.
- **Pull (to the app):** automatic totals, Hindi, works offline.
- **Anxiety:** losing data, typing it wrong, not understanding the app.
- **Habit:** the notebook is already in the pocket and fast.
- **Implication:** the highest-leverage fixes reduce anxiety (visible sync, undo) and beat the notebook on
  speed, rather than adding features.

## Competing Alternatives

| Alternative | Why hired | Weakness |
|---|---|---|
| Paper khata / register | Nothing to learn, always works, can be shown to a farmer | Hand totals, mistakes, gets lost, no search |
| Memory, or a calculator and a diary | Instant, no effort | Forgotten entries, disputes, no month view |
| WhatsApp photos of slips | Already on the phone, easy proof | Can't total or search |
| Khatabook | Popular, udhaar reminders | No trade-specific columns (weight, rate); udhaar-first |
| Vyapar / Tally | Full accounting | Built for accountants, GST clutter, intimidating |
| Excel / Google Sheets | Flexible columns (Arjun) | Painful on a phone, no Hindi typing help |
| Munim / accountant | Someone else does it | Costs money; owner still can't see numbers |
| **Non-consumption** (not recording) | Zero effort | Small cash leaks unseen; the biggest competitor |

## JTBD Score
5/10 (2026-12-06). Missing: emotional/social dimensions are not evidenced by interviews; no metrics
separating first use from daily use; features not yet mapped to the job. Fix: five timeline interviews
with real users (what happened the last time you recorded money), and a weekly-active-recorders metric.
