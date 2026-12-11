// clover-stock — PuffBuddy's server-side Clover stock lookup (Round 4).
//
// The browser page NEVER holds the Clover token and NEVER calls Clover
// hosts (merchant tokens have no CORS support, and the repo is public).
// The page calls this function with the signed-in user's Supabase JWT;
// the function identifies the caller, resolves THEIR store's Clover
// merchant from the database, and asks Clover for one item's stock.
//
// Secrets (set in the Supabase dashboard — Edge Functions → Secrets —
// never in code, never in git):
//   CLOVER_API_TOKEN   the sandbox merchant token (Inventory Read only).
//                      A dedicated token named "puffbuddy-server".
// SUPABASE_URL and SUPABASE_ANON_KEY are injected by the platform.
//
// Matching rule (proven in Round 1): a Clover item's barcode lives in
// its `code` field — NEVER match on `sku`. Stock rule: an item whose
// quantity tracking is off returns NO itemStock at all; that means
// "the POS does not track this item" and is reported as posQty null
// (the app renders "—"), never as 0.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
// The sandbox host has answered in ~20 s from a cold start; allow
// headroom but fail soft rather than hang the tile.
const CLOVER_TIMEOUT_MS = 25000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const cloverApiToken = (Deno.env.get("CLOVER_API_TOKEN") ?? "")
    .trim()
    .replace(/^Bearer\s+/i, "");
  // Sandbox first, per the data-phase plan. Production is a later,
  // separate decision (it needs OAuth, not a merchant token).
  const cloverApiBase = (
    Deno.env.get("CLOVER_API_BASE") ?? "https://apisandbox.dev.clover.com"
  )
    .trim()
    .replace(/\/+$/, "");
  if (!cloverApiToken) return json(500, { error: "clover_not_configured" });

  // --- Who is calling? The platform's verify_jwt gate already checked
  // the signature; this confirms the caller and yields their user id.
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt) return json(401, { error: "missing_jwt" });
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!userRes.ok) return json(401, { error: "invalid_jwt" });
  const user = await userRes.json();
  const userId = String(user?.id ?? "");
  if (!userId) return json(401, { error: "invalid_jwt" });

  // --- Input: one barcode, optionally the caller's active store.
  let payload: Record<string, unknown> = {};
  try {
    payload = await req.json();
  } catch {
    /* empty body falls through to bad_code */
  }
  const code = String(payload.code ?? "").trim();
  if (!code || code.length > 64) return json(400, { error: "bad_code" });
  const storeId = payload.storeId ? String(payload.storeId) : null;

  // --- Which merchant? Resolved from the caller's own memberships,
  // read through PostgREST under the CALLER's JWT, so row-level
  // security is the wall: this function never uses a service key and
  // can only ever see stores the caller belongs to.
  const memUrl =
    `${SUPABASE_URL}/rest/v1/store_members?select=store_id,stores(clover_merchant_id)` +
    `&user_id=eq.${encodeURIComponent(userId)}`;
  const memRes = await fetch(memUrl, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!memRes.ok) return json(502, { error: "store_lookup_failed" });
  const memberships = await memRes.json();
  const rows = (Array.isArray(memberships) ? memberships : []).filter(
    (m) => m && m.stores && m.stores.clover_merchant_id,
  );
  let merchantId: string | null = null;
  if (storeId) {
    const hit = rows.find((m) => m.store_id === storeId);
    if (hit) merchantId = String(hit.stores.clover_merchant_id);
  } else if (rows.length === 1) {
    merchantId = String(rows[0].stores.clover_merchant_id);
  }
  if (!merchantId) return json(404, { error: "no_clover_store" });

  // --- Ask Clover for the item carrying this code (the barcode field).
  // Clover's items filter field is `itemCode`, NOT `code` — filtering
  // on `code` returns HTTP 400 ("'code' is not a supported field for
  // this filter"), proven live 2026-12-10 with the working merchant
  // token: itemCode returned the item, code returned the 400.
  const filter = encodeURIComponent(`itemCode=${code.replace(/[^0-9A-Za-z-]/g, "")}`);
  const url =
    `${cloverApiBase}/v3/merchants/${merchantId}/items?filter=${filter}&expand=itemStock`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CLOVER_TIMEOUT_MS);
  let cloverRes: Response;
  try {
    cloverRes = await fetch(url, {
      headers: {
        Authorization: `Bearer ${cloverApiToken}`,
        Accept: "application/json",
        "User-Agent": "PuffBuddy/1.0",
      },
      signal: ctrl.signal,
    });
  } catch {
    clearTimeout(timer);
    return json(502, { error: "clover_unreachable" });
  }
  clearTimeout(timer);
  // Clover answers 401 both for a bad token and for a token missing
  // the Inventory Read permission — either way it is a server-side
  // configuration problem, reported as such, never leaked to the page
  // as data.
  if (cloverRes.status === 401) {
    const detail = (await cloverRes.text().catch(() => "")).slice(0, 200);
    console.error("clover_auth", {
      base: cloverApiBase,
      merchantId,
      tokenLen: cloverApiToken.length,
      detail,
    });
    return json(502, { error: "clover_auth" });
  }
  if (!cloverRes.ok) {
    const detail = (await cloverRes.text().catch(() => "")).slice(0, 200);
    console.error("clover_error", {
      base: cloverApiBase,
      merchantId,
      status: cloverRes.status,
      detail,
    });
    return json(502, { error: "clover_error", status: cloverRes.status });
  }
  const data = await cloverRes.json();
  const elements = Array.isArray(data?.elements) ? data.elements : [];
  // Exact string match on `code` — the filter narrows, this decides.
  const item = elements.find((el) => String(el?.code ?? "") === code);
  if (!item) return json(200, { code, found: false, posQty: null });
  const stock = item.itemStock;
  let posQty: number | null = null;
  if (stock && typeof stock.quantity === "number") posQty = stock.quantity;
  else if (stock && typeof stock.stockCount === "number") posQty = stock.stockCount;
  return json(200, { code, found: true, posQty });
});
