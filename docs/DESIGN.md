# Design System

## Design Direction
Apple-style light UI (iOS grouped cards, SF system font, blue #007AFF accent, green/red for money
in/out). Product rules live in `RegisterBook_Product_Plan.md` §2 (two big buttons, no accounting
words, picture first, three fields max to save, forgive everything, speak don't type, cheap phones).

## Typography
System font stack (SF Pro / system-ui). Scale in `app/src/app/globals.css` (`apple-*` classes).

## Tokens
Spacing scale · color palette (shades, tinted grays) · shadows. To be filled in Phase 4 (refactoring-ui).

## Components
| Component | Decision | Status |
|---|---|---|

## UX Audit Findings

Phase 2 (ux-heuristics), 2026-12-06. Method: walkthrough of the production build at 375×812 (phone)
in Hindi mode with a seeded kirana + produce-trader shop, plus code reading. Focus flow: Add Money
In/Out. Ordered by severity × how often users hit it. Score: **4/10**.

| # | Issue | Heuristic | Severity (0-4) | Fix | Status |
|---|---|---|---|---|---|
| 1 | No honest sync state. The green dot on the avatar is always on, even when Settings says "Not signed in, data is only on this phone". The offline badge explains itself only in a hover tooltip (invisible on phones). Matches the "data/sync worries" complaint. | 1 Visibility of system status | 4 | Replace the fake dot with a real status: "फ़ोन में सेव" / "बैकअप हो गया" / "बैकअप बाकी (3)", tap to explain; never show green when not backed up. | open |
| 2 | Produce-trader form: nothing says which number is the entry's amount ("कितने पैसे?") vs Advance paid, Remaining Amount, Value/Qtl. Weight × rate and remaining are worked out by hand. | 5 Error prevention · 2 Real world | 3 | Formula columns (Value = Wajan × Rate, Remaining = Value − Advance) and a per-register choice of which column is the entry amount, filled automatically. | open |
| 3 | Every entry form always shows Date + Person + Note + every custom column; a trader register is ~10 inputs and two screens tall (page 1686px vs 812px viewport). Plan says "three fields max to save". Matches "too many steps". | 8 Minimalist design | 3 | Show amount + register + required columns; move optional ones under "और जानकारी"; per register, choose which columns appear on the form. | open |
| 4 | "Who owes me" (udhaar) has no way in on phones: the Udhaar screen is only linked from the desktop breadcrumb. Core job, unreachable. Matches "can't find things". | Trunk test · 6 Recognition | 3 | Add a "लेना है / देना है" card on Home linking to Udhaar; consider an Udhaar tab. | open |
| 5 | English mixed into Hindi mode: + sheet ("New Transaction", "Cancel"), register chips show English under Hindi ("Sales", "Udhaar received"), most of Settings ("Team & Access", "Log out", "Set app PIN", "Sign in to sync", "Data & Backup"…), "Excel"/"PDF", amounts as "₹4.1K". Matches "Hindi feels wrong". | 2 Real world · 4 Consistency | 3 | Full Hindi string pass (Phase 6); hide the second-language subtitle on chips; Indian short amounts (₹4.1 हज़ार / ₹1.2 लाख). | open |
| 6 | Home opens on "आज तक" (all time), right next to "आज" (today), and shows "बचा −₹15,060": an alarming lifetime number with an unclear label. Plan wants "आज की कमाई". | 2 Real world | 2 | Default to "आज"; rename "आज तक" → "शुरू से"; label the card "आज की कमाई" / "आज का घाटा". | open |
| 7 | After each save the app returns Home, so five sales in a row = five times (+ → आवक → amount → register → save). | 7 Efficiency | 2 | Stay on the form after save with the register kept ("एक और जोड़ें"), or a "सेव करके नई" button; pre-select the last register. | open |
| 8 | Every register has the same blue tag icon on Home, the add screen and lists; nothing to recognise at a glance (plan principle 3, "picture first"). | 6 Recognition | 2 | Give each new register a distinct icon and colour automatically; let the owner change it. | open |
| 9 | On the add screen the tab bar and a second + button stay visible under the save bar; bottom chrome covers ~25% of the screen and + while already adding is confusing. | 8 Minimalist | 2 | Hide the tab bar and + on the add screen (save bar only). | open |
| 10 | Save failure says only "सेव नहीं हुआ, फिर कोशिश करें" with no reason; retrying can't help when the cause is data (e.g. missing wallet). | 9 Error recovery | 2 | Say what failed and what to do; log the cause; never lose the typed entry (draft is kept, good). | open |
| 11 | Entries list has no day headers or daily totals; the summary "−₹15,060" has no label. | 6 Recognition | 2 | Group by day with a day total; label the summary ("कुल बचा"). | open |
| 12 | Unlabelled icon buttons: "अ" next to search (Hindi typing toggle), globe (language). | Mystery-meat icons | 1 | Add short labels or a tooltip on first use. | open |
| 13 | No voice entry, though the plan makes it principle 6 ("speak, don't type"). | 7 Efficiency | 2 | Voice entry on the amount ("500 ka saaman") as a later feature; validate with users first. | open |

What works (keep): the amount field is focused on open; the save button explains what is missing
("रकम लिखें" → "सेव करें · ₹500"); a typed entry survives a reload; save shows a toast with undo
("वापस लें"); the Hindi names of custom columns now appear ~2s after opening.

### Trunk test (phone, Hindi)
| Screen | Result | Gap |
|---|---|---|
| Home | Pass | No screen title, but the Home tab is highlighted |
| Add entry | Fail | No tab highlighted; title "नई एंट्री" sits mid-page, not at the top |
| Entries | Pass | Title + highlighted tab + search |
| Settings (और) | Partial | Title shown; nothing highlighted in the nav |
| Udhaar | Fail | Not reachable on phones |

## Microinteraction Inventory
| Interaction | Trigger/Rules/Feedback/Loops | Fix | Status |
|---|---|---|---|
