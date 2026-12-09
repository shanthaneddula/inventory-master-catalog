# PuffBuddy × Clover — Runbook

How Clover access works for PuffBuddy, and the mistakes not to repeat.
No secrets live in this file. Token *values* are never written here, in chat, or anywhere in git.

## The shape of it

- Clover is a **feed**, never the database. PuffBuddy's own data (catalog, counts, approvals, orders, activity) lives in Supabase.
- The browser page **never** holds a Clover token and never calls Clover directly.
  Clover's own docs: merchant tokens do not support CORS, so a browser call cannot work anyway.
- A small server function (Supabase Edge Function `clover-stock`) sits between the app and Clover.
  It holds the token as a server-side secret, looks up the store's merchant ID, and returns the stock quantity.

## The two doors (the expensive lesson)

Clover has **two separate logins**, and they do not share a session:

1. **Developer account** — clover.com, the Global Developer Dashboard. This is where test merchants live.
2. **Merchant dashboard** — e.g. sandbox.dev.clover.com. A separate, standalone login.

**Always enter the test merchant through door 1:** Developer Dashboard → Test Merchants → **Launch Dashboard**.
The developer session carries you in. Do not use the standalone merchant login page.

> ⚠️ 2026-12-09: the standalone merchant login rejected our saved password once and warned
> **"3 more login attempts before we restrict your access."** Do not retry that login blindly.
> If it ever must be used, stop after ONE failed attempt and rethink.

## Sandbox facts (verified 2026-12-09)

- Test merchant: **"Test Merchant"**, Merchant ID (mId) **PWYZD6CC4EW31**, region US.
  The mId is an identifier, not a secret — safe to share and to write down.
- Sandbox API host: `https://apisandbox.dev.clover.com` · Production host: `https://api.clover.com`
- Merchant dashboard (via Launch Dashboard): `https://sandbox.dev.clover.com/dashboard/m/PWYZD6CC4EW31`
- Seeded test items: "Foger Switch Pro Pod - Baja Splash" (code `6971824068733`, stock 7, tracking ON)
  and "PuffBuddy Test - No Code" (no code, tracking OFF — the untracked test case).
- Merchant-level stock tracking had to be turned ON (Settings → Inventory setup) before item-level tracking could be enabled.

## Two-factor authentication

- The merchant requires **2FA before API tokens can be created** (authenticator app). Enabled 2026-12-09.
- **Save the recovery codes.** If they weren't saved during setup, download a fresh set from the merchant Profile page.

## API tokens

- Tokens are created inside the merchant: Settings → API tokens → Create new token. **Permissions live on the token.**
- `puffbuddy-sandbox` — Inventory **Read** only. Stored only in Muse's secure connection (`custom.clover`). Used for server-side reads from a controlled environment.
- `puffbuddy-server` — the token for the Edge Function (Inventory Read), created when Round 4 deploys.
  Its value is pasted by the owner straight into the Supabase function secret. It never passes through chat or any file.
- A token's value is shown **once**, at creation. Paste it directly into its secure home; there is no "view it again later."
- Clover returns **401 for permission errors too** — if a call fails, check the token's permissions before blaming the token.

## API rules that cost us research time (all verified live)

- Match items on the **`code`** field (UPC/EAN). **`sku` is a different field — never match on it.**
- `price` is integer **cents**.
- An untracked item returns **no `itemStock` at all**. Missing means "POS doesn't track this item" → the app shows **"—", never 0**.
- Pagination: default 100, hard max 1000 (`limit` / `offset`).
- The sandbox host can be slow (an unauthenticated call took ~18 s from one network). Design calls with a timeout and fail soft.

## Production (future phase — not started)

Real shop merchants are a separate phase: a Clover app, OAuth install per merchant, per-merchant tokens.
Nothing in the sandbox work carries over automatically except the code and these lessons.
