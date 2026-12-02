# Foger — Shelf Count & Reorder (Master Copy)

Master copy of the Z Smoke Shop Foger inventory tool, built 2026-12-01.

- 217 flavors verified live from https://fogervapes.com/flavor-finder/
  - Switch Pro Kit: 91
  - Switch Pro Pod: 96
  - Bit 35K: 30
  - Plus Switch Pro Battery (charging device, not a flavor) under its own filter
- Employee Count page is minimal: flavor name, line, On Shelf / To Order steppers, search, line filters, progress, Copy Order / CSV export. Counts save as you tap.
- Verify Data tab (separate): flavor profile, specs, photo, per-product source link to fogervapes.com, last sync time, Re-sync (does not touch saved counts).

## What this repo is

This is a Muse TypeScript space (React client in `client/`, server actions in `server/src/actions.ts`, schema in `server/src/schema.ts`, Drizzle migrations in `drizzle/`).
It runs in Muse — see `space.json`. It is not a plain static site on its own.

The standalone deployable version lives in `docs/` once built (static HTML, GitHub Pages), with the same 217-flavor catalog.

## Catalog source

Live feed: fogervapes.com GraphQL storefront, cross-checked against the verified name lists in `catalog/foger-flavor-finder-verified-2026-12-01.md`.
Photos are downloaded at import time by the server action; this repo does not include the 40 MB blob store or the live counts database (`app.db` — intentionally excluded, it holds live shop counts).

## Run in Muse

Open the "Foger — Shelf Count & Reorder" space. Catalog imports itself on first open, then Re-sync on the Verify tab re-pulls the feed without touching saved counts.
