# PuffBuddy — Data Phase Status

The running record of the data phase: what was decided, what was built, what is verified, what is next.
Kept with the app so the information travels with the code. No secrets in this file.

**Phase goal:** PuffBuddy's data lives in a real database — master catalog safe with backups, each store's
data separate — and the app reads stock from Clover (sandbox first).

**Done when:** (1) Clover sandbox stock shows as a real POS number on the card with live variance;
(2) catalog, counts, and barcodes save to Supabase instead of the phone; (3) two stores' data provably
don't mix; (4) a backup is restored once, successfully.

**Criteria status (2026-12-09):** (2) ✅ met in Round 3 · (3) ✅ met — second store "Test Shop" created and
counts saved under it only, Z Smoke Shop untouched · (4) ✅ met in the backup drill · (1) ❌ still open —
blocked on Clover rejecting the server token (see Round 4).

## Decisions (2026-12-09)

- Backend: **Supabase** for PuffBuddy's own data + **Clover as a feed** (POS stock and barcodes), sandbox first.
- Barcodes are **master data**: a learned code graduates into the master catalog with the owner's approval,
  so every store has it. A barcode identifies the variant, not the individual unit.
- Product lifecycle is a state, never a deletion: `pending → approved`, `rejected` (set aside, restorable),
  `archived` (was approved, has history). Nothing is ever deleted.
- Prices come from the dated supplier snapshot (AWS, Xpress, FS, Ludicrous). A price a user types is display-only
  and never enters Wholesale math.
- Tokens live server-side only. The repo is public; no token, key, or password is ever committed.

## Rounds

| Round | What | State |
|---|---|---|
| 1 | Clover sandbox read proof (dashboard, seeded items, 2FA, token, verified server pull — barcode matched the catalog, untracked item returned no stock) | ✅ Done 2026-12-09 |
| 2 | Supabase: project resumed and cleaned, schema (10 tables, RLS on all), catalog migrated (699 products), Dec 3 + Dec 6 supplier prices (1,148 rows) | ✅ Done 2026-12-09 |
| 3 | App runs on the database: Stage A sign-in + store + counts (commit `05d9cba`), Stage B learning/approvals/activity on the DB (commit `b21b3f8`) | ✅ Done 2026-12-09 — phone test passed, verified in the DB |
| 3.5 | Fix build: Settings as a proper tab in the bottom nav; Set-aside list with Restore | ✅ Done 2026-12-09 (commit `e0439ec`) |
| 4 | Clover feed via Edge Function (POS number + variance on the card) + backup export/restore drill (`RESTORE.md`) | ✅ **Done 2026-12-10** — phone proof PASSED: scan of Baja Splash on Z Smoke Shop shows **POS 7 · Variance 7** (04:51 CST). Resolution took three fixes, in order: (1) the server token had been created on **clover.com** (production door) and Clover rejected it with 401 against the sandbox host — a token created inside the **sandbox** merchant dashboard (`sandbox.dev.clover.com`, Inventory Read) is the one the secret must hold; developer-account verification was never the blocker (Clover's docs: not needed for sandbox). (2) A real code bug hiding behind the 401: the function filtered items with `code='...'` — Clover answers HTTP 400 "'code' is not a supported field for this filter"; the correct filter is `itemCode=<code>`, proven live with the working token (400 vs 200 + quantity 7). Fixed in commit `040787e` (also User-Agent header, token trim, quantity preferred over stockCount) and redeployed as function v8. (3) One evening of failures was Clover's sandbox itself dropping connections (reproduced from two networks), not our code. The clean (non-tracer) build is what is deployed. |
| 5 | Authorization hardening: catalog-admin role, gated policies, atomic assignment decisions | ✅ Done 2026-12-09 — see "Authorization" below |

## Current data state (verified 2026-12-09)

- Products: **701** — all approved, 0 pending, 0 rejected. The 88 flavours that waited since Dec 6 were
  decided by the owner in the Round 3 phone test (86 approved, 2 set aside); the owner restored and approved
  the 2 set-aside flavours on 2026-12-09, and a 701st product (an Aveeno moisturizer) was added and approved
  during the Round 5 phone test the same day.
- Supplier prices: 1,148 rows (1,060 @ 2026-12-03 + 88 @ 2026-12-06).
- Stores: 2 — "Z Smoke Shop" (linked to the Clover sandbox merchant) and "Test Shop" (created 2026-12-09,
  no Clover merchant). Members: the owner of both. **Separation proven 2026-12-09:** counts saved in the app
  under Test Shop (Baja Splash 1 in hand / 1 to order; B-Gum Cotton Carnival 4 to order) landed only in
  Test Shop's rows; Z Smoke Shop's counts were unchanged.
- First barcodes in master data: the Round 1 verified Baja Splash match (`6971824068733`, Foger Switch Pro Pod)
  and the owner's scanned book from the phone test — both written through approved assignments.
- Activity log is live and written by the app (approvals, counts, edits, restores). Since Round 5,
  scan-origin entries carry the active store's id; catalog decisions are recorded globally (no store).

## Authorization (Round 5, executed 2026-12-09)

- **Catalog admin:** table `catalog_admins` (RLS on, no user-facing policies) seeded with the owner.
  Helper `is_catalog_admin()` is SECURITY DEFINER with an empty search_path; it answers from the caller's
  own JWT and fails closed when there is no caller identity.
- **Products:** UPDATE is admin-only. SELECT (any signed-in user) and INSERT (pending only) unchanged.
- **Barcode assignments:** INSERT is bound to the caller's JWT email, source must be `scan` or `edit`,
  caller must be a catalog admin or a store member, and only two shapes are allowed (pending with a
  product, or rejected with no product). UPDATE is admin-only. A unique index on the normalized barcode
  (trim, strip whitespace, strip leading zeros, lowercase) guarantees one live claim per code across
  pending proposals and Ignore markers; empty normalized codes are rejected by CHECK constraints on
  both `barcode_assignments` and `products`. Products also carry a unique index on the normalized barcode.
- **Decisions are atomic:** assignment approve/reject runs through the `decide_assignment(assignment, approve)`
  function — it rejects non-admins explicitly (error 42501, never a silent success), locks the assignment
  row, moves the code off any previous product, marks the decision, and writes the product barcode in one
  transaction, verifying each write landed. The app calls this function; it no longer patches assignments
  or barcodes directly.
- **Activity log:** reads and writes are fenced to global rows plus the caller's own stores (admins see
  all); the writer's `actor` must equal the caller's JWT email. There is deliberately no UPDATE policy.
- **Diagnostics:** `clover_debug` reads are admin-only (writes unchanged). **All rows written before this
  round are untrusted evidence** — the table previously accepted inserts from any signed-in caller and
  records no caller identity.
- **Untouched by design:** the store-membership policies on `inventory_counts`, `orders`, `order_lines`.
- **Verified:** a second, non-admin account with no store memberships was created and exercised against
  the live API (2026-12-09): every forbidden write was refused or landed nothing (proven by read-backs),
  store-scoped activity and counts were invisible to it, and the decision function rejected it explicitly.
  The owner's phone test the same day proved the allowed paths end to end (scan-add recorded under the
  active store; approval decided by the function with the barcode written).
- **Backup drill passed 2026-12-09:** the full database was exported to JSON files outside Supabase
  (`pb-data-phase/backup-2026-12-09/`), restored into a scratch schema, and compared — all 10 tables
  matched on row counts, the supplier-price total matched to the cent ($55,280.38), and every product
  and count row matched field-for-field. Steps written up in `RESTORE.md` (with this file in the repo).

## Known limits and upcoming roadblocks

- The Supabase management token ("puffbuddy-setup-2", project-scoped, Database + Edge Functions read/write)
  **expires ~2026-12-16**. After that, database admin from outside needs a fresh token from the owner.
  The app itself is unaffected.
- The Clover developer account verification is **pending Clover's review** (submitted 2026-12-09).
  Nothing on our side can hurry it; the token retest waits on it.
- Supabase free tier: pauses after ~a week idle, no automatic backups. Budget **Pro (~$25/mo)** before this holds
  real shop data; the Round 4 restore drill proves the manual backup path meanwhile.
- Clover sandbox API can be slow (~20 s worst case). The feed function must time out and fail soft.
- Production Clover (real merchants) is a later phase: OAuth app + per-merchant install. Not started.
- The phone's old local test data (pre-database builds) was **not** migrated, by the owner's call.
- The app still lives on the preview branch; moving it to main needs the owner's explicit approval.
