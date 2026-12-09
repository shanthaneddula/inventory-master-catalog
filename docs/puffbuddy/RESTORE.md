# PuffBuddy — Backup & Restore

How the database is backed up by hand, and how a restore is done and proven.
Written from a restore that was actually performed on 2026-12-09 — not a theory.

## Why this exists

The Supabase free tier has **no automatic backups** and pauses after ~a week idle.
Until the project moves to Pro (which adds daily backups), this manual export is the backup.
Run it after any big change (catalog load, price snapshot, schema change) and keep the folder.

## The backup (export)

For every table in the public schema, export all rows as JSON through the Management API:

```sql
select coalesce(json_agg(t), '[]'::json) from (select * from <table>) t;
```

Tables: `suppliers, stores, store_members, products, supplier_prices, inventory_counts,
barcode_assignments, orders, order_lines, activity_log`.

Save one file per table (`<table>.json`) into a dated folder, e.g.
`pb-data-phase/backup-2026-12-09/`. The files live outside Supabase — that is the point.

Access route: the `custom.supabase` connector helper
(`~/workspace/custom-connectors/custom.supabase/bin/supabase_query.py <sql-file>`),
using the owner's fine-grained token (project puffbuddy, Database Read+write).

## The restore (as performed 2026-12-09)

The drill restored the export into a scratch schema **in the same project** and compared —
this proves the export files are complete and sufficient to rebuild the data.
(A cross-project restore follows the same steps against the new project's database,
plus the auth note at the bottom.)

1. Create the scratch space and mirror tables (structure only, no data):

```sql
create schema restore_test;
create table restore_test.<table> as table public.<table> with no data;   -- ×10 tables
```

2. Load each export file back, in chunks of 200 rows:

```sql
insert into restore_test.<table>
select * from json_populate_recordset(null::restore_test.<table>, '<rows as json>'::json);
```

3. Compare, table by table, then drop the scratch schema:

```sql
select count(*) from public.<table>;        -- vs
select count(*) from restore_test.<table>;
drop schema restore_test cascade;
```

## Drill result — 2026-12-09

| Table | Live | Restored |
|---|---|---|
| products | 700 | 700 |
| supplier_prices | 1,148 | 1,148 |
| suppliers | 4 | 4 |
| stores | 1 | 1 |
| store_members | 1 | 1 |
| inventory_counts | 3 | 3 |
| barcode_assignments | 2 | 2 |
| orders | 0 | 0 |
| order_lines | 0 | 0 |
| activity_log | 94 | 94 |

Content checks, not just counts: the supplier-price total matched exactly ($55,280.38 both sides);
all 700 products matched on id + flavour + barcode + lifecycle state; all 3 count rows matched
store, product, in-hand and order quantities exactly. **Drill passed.**

## Notes and limits

- The mirror tables are created without keys or foreign-key constraints — the drill verifies the
  *data*. A full rebuild also re-runs `schema.sql` first for the real structure, policies and
  constraints, then loads the same JSON files into the real tables.
- `store_members.user_id` points at an auth user. In a cross-project restore, create the user in
  the new project's Authentication first, then map the membership row to the new user id.
- Storage (product photos in the `puffbuddy-product-images` bucket) is **not** covered by this
  export. Today the bucket is empty and product photos are remote URLs in the data; revisit this
  the day photos move into the bucket.
- Free-tier pause: if the project has paused, resume it from the dashboard before exporting.
