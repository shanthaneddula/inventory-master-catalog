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
- **Clover Global Developer Platform known bug (hit & solved 2026-12-10):** once 2FA is enabled on a test merchant's *owner* account, clicking **API tokens** after entering via **Launch Dashboard** kicks you back to the login screen. **Official workaround (proven 2026-12-10):**
  1. Launch `PWYZD6CC4EW31` from the Global Developer Dashboard → **Employees → Add Employee** with role **Admin** and a separate email.
  2. Set that Admin employee's password via the invite email.
  3. Sign in directly at `https://sandbox.dev.clover.com` in a private/incognito tab as that **Admin employee** (never retry the owner password on the standalone login page), complete 2FA, and manage API tokens cleanly there.

## API tokens

- Tokens are created inside the sandbox merchant: Settings → View all settings → Business Operations → **API tokens** → Create new token (`https://sandbox.dev.clover.com/setupapp/m/PWYZD6CC4EW31/api-tokens`). **Permissions live on the token.**
- `puffbuddy-sandbox` — Inventory **Read** only, created on **`sandbox.dev.clover.com`**. **This token works** (verified repeatedly against `apisandbox.dev.clover.com` and proven end-to-end in PuffBuddy on 2026-12-10, returning **`POS 7 · Variance 7`** for Baja Splash).
- `puffbuddy-server` / `Puffbuddy-server-2` (2026-12-09) — **resolved 2026-12-10:** these tokens had been created on **`clover.com`** instead of `sandbox.dev.clover.com/dashboard/m/PWYZD6CC4EW31` (confirmed when opening `sandbox.dev.clover.com` → API tokens: only `puffbuddy-sandbox` existed there). Clover strictly isolates environments, so `clover.com` tokens always return **401** on `apisandbox.dev.clover.com`.
- A token's value is shown **once**, at creation on some flows (or behind an eye icon on `sandbox.dev.clover.com` / `clover.com`, where **Copy stays disabled** until revealed and permissions cannot be edited after creation — recreate a token if permissions need to change).
- Clover returns **401 for permission errors too** — if a call fails, check both the environment (`sandbox.dev.clover.com` vs `clover.com`) and the token's permissions (`Inventory Read`).
- Hopping between the two doors (developer ↔ merchant) **logs you out** — the developer side also has a short idle timeout. Do a whole token job in one sitting, in one tab, in one door.

## Developer account verification (learned 2026-12-09, resolved 2026-12-10)

- Developer account: **"Backedby.you"**, Developer ID **6TJQDHJV9KS8A**, Individual Developer.
  Identity verification was submitted 2026-12-09 (status: "Verifying Account").
- **2026-12-10 finding:** Developer account verification was **not** what caused the sandbox 401s. Sandbox test-merchant tokens created on `sandbox.dev.clover.com` work regardless of developer verification status; verification is only needed for publishing production apps on the Clover App Market.
- The verification form's traps: identity + home address are **one combined dialog** (first/middle/last
  name, date of birth as YYYY-MM-DD, country, ZIP, street, city, state, phone, email). **Emergency Contact
  is an email field only** — there is no field for an emergency contact's name or phone anywhere.
  The name fields **strip spaces** (a two-word last name is saved joined). The "Verify Your Account" button
  stays disabled until every required section is filled.

## API rules that cost us research time (all verified live)

- Match items on the **`code`** field (UPC/EAN) in the JSON response — **but filter on `itemCode` in the query string** (`?filter=itemCode=6971824068733`, no single quotes). Filtering on `code` returns HTTP 400 (`"'code' is not a supported field for this filter"`), verified live 2026-12-10. **`sku` is a different field — never match on it.**
- Read **`itemStock.quantity`** first (Clover's recommended field; `stockCount` is deprecated and rounds decimals).
- Sandbox tokens **must** be created while the browser URL visibly starts with `https://sandbox.dev.clover.com/dashboard/m/PWYZD6CC4EW31` (not `clover.com`). Tokens created on `clover.com` return 401 on `apisandbox.dev.clover.com`.
- `price` is integer **cents**.
- An untracked item returns **no `itemStock` at all**. Missing means "POS doesn't track this item" → the app shows **"—", never 0**.
- Pagination: default 100, hard max 1000 (`limit` / `offset`).
- The sandbox host can be slow (an unauthenticated call took ~18 s from one network). Design calls with a timeout and fail soft.

## The diagnostics table (`clover_debug`) — read with suspicion

The tracer build of `clover-stock` writes step-by-step rows into `clover_debug`. Two cautions:

- **Rows written before 2026-12-09 are untrusted evidence.** Until the Round 5 authorization changes,
  the table accepted inserts from any signed-in caller and records no caller identity — anyone with an
  account could have planted a row. Treat old rows as hints, never as proof.
- Since 2026-12-09, **reads are restricted to the catalog admin**; inserts are unchanged (the function
  still writes its trace). When the clean function is redeployed, decide whether the table is retired.

## Production (future phase — not started)

Real shop merchants are a separate phase: a Clover app, OAuth install per merchant, per-merchant tokens.
Nothing in the sandbox work carries over automatically except the code and these lessons.
