# RegisterBook reliability and security audit — 6 Dec 2026

The app was checked against a list of about 100 backend, reliability and security terms. The method follows *Release It!* (stability patterns, failure modes) and a security review. Findings come from real tests, not from reading code alone:

- **Local copy of the production database:** all migrations were replayed into a local Postgres 17 database, then tested for attacks, retries, clock skew, bad data, 16 phones uploading at once, and a 50,000-entry shop.
- **Production comparison:** every function and row-security rule in production was compared against a clean replay of the migrations.
- **Browser:** the app on localhost was tested with a script hidden in an entry note.

**Legend**

| Mark | Meaning |
|---|---|
| ✅ | Already strong |
| 🔧 | Problem found and fixed in this audit |
| ⚠️ | Gap still open |
| — | Not relevant for this app (handled by Supabase or the host, or would be overbuilding) |

## Headline findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | **Critical (live in production)** | `sync_push` in production has no per-register permission checks. The old migration `20261205010000_streamline_txns_schema.sql` was run again after `register_access`, which put back the old function. Any member can therefore add, change or delete entries in registers they may only view, or cannot see at all, and can rename or create registers. This was reproduced on a copy: a Viewer renamed a register to "HACKED" and changed an entry from 200 to 999. | 🔧 Fixed: `supabase/migrations/20261208000000_restore_sync_push_access_checks.sql`, **applied to production on 6 Dec 2026**. Re-tested live inside a rolled-back transaction: a temporary Viewer could not rename the register, add a register or add an entry, but could still add to the register they edit. |
| 2 | High | **Stored XSS through the Recycle Bin printout.** A note such as `<img onerror=…>` ran as code when anyone printed the bin. The print window shares the app's origin, so it could read the login session. Reproduced in the browser on the old code (the script ran). | 🔧 All printouts now escape text; re-tested, nothing runs. |
| 3 | High | **Migrations had no record of what already ran.** Nothing stopped finding #1 from happening again. | 🔧 `npm run db:migrate` now keeps a ledger (`ops.applied_migrations`). It refuses to run a file twice or to run a file older than the newest applied one (`--force` overrides). Each file runs in one transaction. Tested. |
| 4 | Medium | **Deadlocks** when two phones upload the same rows in a different order: 10 of 16 concurrent uploads failed, and the batch took 11 seconds. | 🔧 Rows are written in id order: 0 deadlocks, 0.09 seconds. |
| 5 | Medium | **Clock skew.** A phone whose clock was a year fast "won" every later edit for a year. | 🔧 The server caps device times at now + 5 minutes. Tested: a correct phone can edit again. |
| 6 | Medium | **Unbounded first download.** A new phone downloaded the whole shop in one response (25 MB for 50,000 entries). On 2G or 3G this never finishes within the 45-second limit, so the phone could never restore. | 🔧 Paged pull of about 1 MB per page. Each page is saved, so a dropped connection resumes. Older app versions still work, and the new app falls back if the server is not updated yet. Tested with 50,000 entries: 28 pages. |
| 7 | Medium | **No dead-letter handling.** One row the server rejects (bad number, bad date) failed its whole batch every time, so nothing after it ever uploaded. | 🔧 A rejected batch is retried row by row. Rows that still fail are set aside and shown as "N changes could not be uploaded". Editing such a row tries it again. |
| 8 | Low | **CSV formula injection.** A note starting with `=` would run as a formula when opened in Excel. | 🔧 Such cells are prefixed with `'`; plain numbers such as -500 are unchanged. |
| 9 | Low | **No security headers** (clickjacking, MIME sniffing, HSTS). | 🔧 Added in `next.config.mjs` and confirmed in the browser. |
| 10 | Low | Known-vulnerable `react-router` package. | 🔧 `npm audit fix` applied. What remains (react-router v6, i18next) needs a major upgrade. react-router is used only in the old Vite entry files (`src/App.tsx`, `src/main.tsx`), which the Next build does not ship; remove them. |

## Release It! quick diagnostic — 4 / 8

| Check | Result |
|---|---|
| Every outbound call has a timeout | ✅ 45-second cloud timeout; the service worker falls back after 3.5 seconds |
| Circuit breaker on critical dependencies | ✅ Sync backs off from 30 seconds to 10 minutes after failures. The app keeps working offline throughout, so a server outage never blocks the shop. |
| Pools / blast radius isolated | ✅ Offline-first: the phone's own database acts as the bulkhead |
| Zero-downtime deploys | ⚠️ Not set up or documented; it depends on the host. Today's changes are backward compatible (expand-contract). |
| Deep health checks | ⚠️ None |
| Correlated logs, metrics and traces | ⚠️ Errors only reach the browser console; there is no crash or error reporting |
| Load-tested past peak | ✅ Partly, today: 50,000 entries and 16 concurrent writers on the server functions |
| Failure injection practised | ⚠️ None, apart from offline use |

## Every term on the list

### Networking and protocols

| Term | Status | Note |
|---|---|---|
| DNS, TCP vs UDP, HTTP/2 and HTTP/3, load balancing, reverse proxies, API gateway, CDN | — | Handled by the host and Supabase's gateway |
| gRPC, WebSockets, long polling, server-sent events | — | Not used. Sync runs every 30 seconds and whenever the app is opened or comes back online, which is enough for a ledger. Supabase Realtime could add live updates later. |
| Webhooks | — | None |
| Network partitions | ✅ | Core design: every write lands on the phone first, goes into an outbox, and uploads when online. A full offline day loses nothing. |
| Clock skew | 🔧 | Finding #5 |

### Databases and storage

| Term | Status | Note |
|---|---|---|
| Database migrations, schema versioning | 🔧 ⚠️ | Findings #1 and #3. All migrations replay cleanly from scratch (tested). Still open: two files share the timestamp `20261207000000`. |
| Database indexing | ✅ | `(business_id, server_version)` on every synced table, plus `(business_id, date)` and a GIN index on `txns.extra` |
| Query optimization, N+1 | ✅ ⚠️ | A small incremental pull takes 0.5 ms. A member's full pull is about twice the owner's (3.0 s vs 1.5 s for 50,000 rows) because of a per-row permission check. That is fine now and worth batching later. |
| Connection pooling, read replicas, replication | — | Supabase manages these; not needed at this size |
| Eventual consistency | ✅ | Phones converge within about 30 seconds. Unsent local edits are never overwritten by a pull. |
| Optimistic locking | ✅ ⚠️ | Last-write-wins on `updated_at`. Re-sending the same change and late stale edits are both handled (tested). Trade-off: if two people edit the same entry at the same moment, one edit quietly loses. Keeping history per entry would cover this. |
| Pessimistic locking, distributed locks | ✅ | Row locks during upserts. Two browser tabs syncing at once is safe because uploads are idempotent and no longer deadlock. |
| Foreign keys | ⚠️ | `txns.category_id`, `party_id` and `account_id` have no foreign keys, so an entry can point at a register that does not exist (tested). |

### Distributed systems and architecture

| Term | Status | Note |
|---|---|---|
| CAP theorem | ✅ | Chooses availability: the app works through partitions and resolves conflicts afterwards |
| Leader election, service discovery | — | Single backend |
| Circuit breakers, timeouts, retries, exponential backoff | ✅ | See the diagnostic. Backoff has no jitter; fine at this user count. |
| Idempotency | ✅ | The same upload sent 3 times stores 1 row (tested). Creating a shop is retry-safe. A double tap on Save is blocked. |
| Message queues | ✅ | The outbox pattern, one queued item per row, so repeated edits merge |
| Dead-letter queues | 🔧 | Finding #7 |
| Pub/sub, event-driven architecture | — | In-app browser events only |
| Distributed transactions, saga pattern | ✅ | Each upload batch is all-or-nothing on the server. The outbox is cleared only for rows that did not change during the upload. |
| Cron jobs | — | None on the server |

### Performance and scaling

| Term | Status | Note |
|---|---|---|
| Throughput, P99 and tail latency | ✅ | Measured on a laptop Postgres: 16 concurrent uploads of 50 rows in 0.09 s; incremental pull 0.5 ms |
| Caching, edge caching, cache invalidation | ✅ | Service worker: app files cache-first (hashed names), pages network-first with a 3.5-second fallback. All data is cached on the phone. |
| Autoscaling, horizontal and vertical scaling, cold starts | — | Host and Supabase. The app opens from the phone's cache even when the server is cold. |
| Backpressure | 🔧 | Uploads go in batches of 100; downloads now come in pages (finding #6) |
| Memory leaks, garbage collection | ⚠️ | Not soak-tested. The sync loop is started once and guarded. |
| Thread safety, race conditions | ✅ | The outbox clears only rows unchanged since sending. Save is guarded against double taps. |
| Deadlocks | 🔧 | Finding #4 |

### Security and authentication

| Term | Status | Note |
|---|---|---|
| Authorization (who may change what) | 🔧 | Finding #1. Other checks passed: an outsider cannot read or write a shop, and one shop cannot overwrite another shop's row ids (tested). Row-level security is on for every table in production. |
| OAuth, JWT rotation | ✅ | Supabase Auth with automatic token refresh. Google Drive backup uses Google OAuth. Signing-key rotation is set in the Supabase dashboard. |
| TLS, encryption in transit | ✅ 🔧 | The app only talks to `https://` cloud URLs; HSTS was added. Still open: the migration script connects with `rejectUnauthorized: false`, so it does not verify the database's certificate. |
| Encryption at rest | ✅ ⚠️ | Supabase encrypts its disks. Data on the phone is protected only by the phone's lock. |
| SQL injection | ✅ | A party named `Robert'); drop table txns;--` was stored as plain text (tested). Every server call uses typed parameters. |
| XSS | 🔧 | Finding #2. React screens already escaped text (checked). |
| CSRF | ✅ | Login travels in a header token, not a cookie |
| CORS, WAF, DDoS protection | — | Supabase and the host |
| SSRF | ✅ | The server never fetches user-supplied URLs |
| Rate limiting | ⚠️ | Supabase limits logins. The upload and download functions have no per-user limit. |

### DevOps, deployment and operations

| Term | Status | Note |
|---|---|---|
| CI/CD | ⚠️ | No CI. Run type check, lint and build on every push (GitHub Actions). |
| Docker, Kubernetes, Terraform, Helm, build caching | — | Managed hosting; these would be overbuilding |
| Infrastructure as code | ✅ | The database lives in migration files in git and rebuilds from scratch |
| API versioning | ✅ | The paged download is backward compatible both ways |
| Semantic versioning, feature flags | — | Not needed yet |
| Dependency hell | 🔧 ⚠️ | Finding #10 |
| Backups, disaster recovery | ✅ ⚠️ | Google Drive backup, full JSON export, and every phone holds a full copy. Check whether the Supabase plan includes daily backups or point-in-time recovery. |
| Failover, multi-region | — | Not needed: when the server is down, shops keep working offline |
| Chaos engineering | — | Not yet |
| Cost optimization | — | Tiny today |
| Production incidents, on-call, postmortems | ⚠️ | Finding #1 is an incident; postmortem below. There is no error reporting (such as Sentry), so failures on users' phones go unseen. |

## Postmortem: permission checks lost in production (finding #1)

- **What happened:** `20261205010000_streamline_txns_schema.sql` (5 Dec) was run on production again after `20261206000000_register_access.sql` (6 Dec). Both define `sync_push`, so the older one replaced the newer.
- **Impact:** server-side enforcement of Viewer, Editor and no-access was off for uploads. Reading was still filtered correctly, and the app's screens still hid what members may not do, so it took a modified or old app (or a direct API call) to exploit. Production currently holds 2 shops and 16 entries.
- **Detected by:** comparing production's functions with a clean replay of the migrations. Only `sync_push` differed.
- **Fix:** `20261208000000_restore_sync_push_access_checks.sql`, plus the migration ledger so an old file cannot run again by accident.
- **Exposure:** production has no members at all, only the two shop owners, so nobody could have used the hole. No data review is needed.
- **Applied:** 6 Dec 2026. The live function has the checks, anonymous callers are refused, and both old and new app versions reach the download function.

## Still open, in priority order

1. Add error reporting (Sentry or similar) so failures on phones are visible.
2. Add CI: type check, lint, build, and replay of all migrations into a fresh Postgres on every push.
3. Add foreign keys on `txns.category_id`, `party_id` and `account_id` (after cleaning up any orphans).
4. Rename one of the two `20261207000000_*` migrations, and record the already-applied files in `ops.applied_migrations`.
5. Remove `src/App.tsx`, `src/main.tsx` and `react-router-dom`; plan the i18next upgrade.
6. Keep history per entry so simultaneous edits never quietly lose data.
