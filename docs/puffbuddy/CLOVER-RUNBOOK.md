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
- `puffbuddy-sandbox` — Inventory **Read** only. Stored only in Muse's secure connection (`custom.clover`). Used for server-side reads from a controlled environment. **This token works** (verified repeatedly against the sandbox API).
- `puffbuddy-server` / `Puffbuddy-server-2` — tokens for the Edge Function, created on **clover.com** (the developer dashboard) in 2026-12-09. Their values were pasted by the owner into the Supabase function secret — and **Clover rejects them with 401 on every call** (proven by the function's tracer log: the call reaches Clover with a token present; the merchant's own data reads fine with `puffbuddy-sandbox`). See "Developer account verification" below for the leading explanation.
- A token's value is shown **once**, at creation. Paste it directly into its secure home; there is no "view it again later."
  (On clover.com the token card does keep the value behind an eye icon — but its **Copy button stays disabled** until the value is revealed, and the permissions panel there is **read-only**: permissions are fixed at creation and cannot be edited afterwards. A token created with the wrong permissions must be recreated, not edited.)
- Clover returns **401 for permission errors too** — if a call fails, check the token's permissions before blaming the token.
- Hopping between the two doors (developer ↔ merchant) **logs you out** — the developer side also has a short idle timeout. Do a whole token job in one sitting, in one tab, in one door.

## Developer account verification (learned 2026-12-09)

- Developer account: **"Backedby.you"**, Developer ID **6TJQDHJV9KS8A**, Individual Developer.
  It sat at **ACCOUNT UNVERIFIED** the whole time we built the sandbox. Identity verification was submitted
  2026-12-09; status afterwards: **"Verifying Account"** (pending Clover's review).
- **Working hypothesis for the server-token 401s:** Clover does not honour tokens issued from the developer
  dashboard while the developer account is unverified — while tokens created inside the merchant dashboard
  (door 2) work regardless. This fits every observation; the proof test is to call the API with
  `Puffbuddy-server-2` again once the account shows Verified. If it still 401s, create the server token
  inside the merchant dashboard instead — the route that produced the working token.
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
