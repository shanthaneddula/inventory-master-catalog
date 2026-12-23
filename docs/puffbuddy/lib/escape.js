/**
 * PuffBuddy Security & Canonical Image-URL Module (WP-03 / F-09)
 *
 * Zero-dependency ES module shared by the browser app (`docs/puffbuddy/app.js`)
 * and Node 22 regression tests (`tests/wp03-xss-image-csp.test.mjs`).
 *
 * IMPORTANT SECURITY BOUNDARY:
 * URL validation enforces strict scheme/origin/path/encoding syntax identically
 * in JavaScript and PostgreSQL 17. It does NOT verify remote HTTP Content-Type
 * MIME headers, does NOT prevent an approved third-party CDN from issuing an
 * HTTP redirect, and does NOT guarantee zero theoretical parser discrepancies.
 */

const APPROVED_HTTPS_ORIGINS = new Set([
  "https://cdn11.bigcommerce.com",
  "https://oss.geekbar.com",
  "https://wnznfynyfqagmyynjvcp.supabase.co",
]);

const SUPABASE_STORAGE_ORIGIN = "https://wnznfynyfqagmyynjvcp.supabase.co";
const SUPABASE_STORAGE_PREFIX = "/storage/v1/object/public/puffbuddy-product-images/";

const FORBIDDEN_CHARS_RE = /[^\x21-\x7E]|["'<>`\\#^{}|\[\]]/;
const LOCAL_ASSET_RE = /^\.\.\/assets\/img\/[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.(webp|png|jpg|jpeg)$/;
const LEGACY_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const LEGACY_DATA_URL_MAX_LEN = 450000;

const APPROVED_CDN_HTTPS_RE =
  /^https:\/\/(?:cdn11\.bigcommerce\.com|oss\.geekbar\.com)\/[^?]+(?:\?[^?]+)?$/;
const APPROVED_SUPABASE_HTTPS_RE =
  /^https:\/\/wnznfynyfqagmyynjvcp\.supabase\.co\/storage\/v1\/object\/public\/puffbuddy-product-images\/[^?]+(?:\?[^?]+)?$/;

const DOT_SEGMENT_RE = /\/\.{1,2}(?:\/|$)/;
const MALFORMED_PERCENT_RE = /%(?![0-9A-Fa-f]{2})/;
const HIGH_BYTE_PERCENT_RE = /%[89A-Fa-f][0-9A-Fa-f]/;
const FORBIDDEN_SINGLE_PERCENT_RE =
  /%(?:0[0-9A-Fa-f]|1[0-9A-Fa-f]|22|23|27|2[Ee]|2[Ff]|3[Cc]|3[Ee]|5[Cc]|60|7[Ff])/;
// Rejects all double/multi-encoding (%252e, %252f, %255c, %2500, %2525*, %25%32e, etc.)
// while retaining narrow compatibility with the 2 live BigCommerce `%2526` (`&`) filenames.
const FORBIDDEN_DOUBLE_PERCENT_RE = /%25(?!26)/i;
const SVG_SEGMENT_OR_EXT_RE = /\.(s|%53|%73)(v|%56|%76)(g|%47|%67)(z|%5[aA]|%7[aA])?([;\/]|%3[bB]|$)/i;

/**
 * Locale-independent ASCII-only lowercase (maps A-Z -> a-z only; never alters
 * non-ASCII characters such as Turkish U+0130 / U+0131).
 */
function asciiLower(str) {
  let out = "";
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0x41 && code <= 0x5a) {
      out += String.fromCharCode(code + 0x20);
    } else {
      out += str[i];
    }
  }
  return out;
}

/**
 * Hardened HTML entity escaper (retained for non-DOM serialization & tests;
 * DOM rendering in app.js uses textContent / createElement directly).
 */
export function escHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"'`]/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
    "`": "&#96;",
  }[c]));
}

/**
 * Stage 1 — Pre-validation normalizer matching PG17 `public.normalize_product_photo_url(text)`.
 * For HTTPS URLs, lowercases ONLY ASCII scheme and hostname while preserving
 * case-sensitive paths and query strings. Does not trim whitespace, resolve
 * dot-segments, or alter local asset / data URLs.
 */
export function normalizeImageUrl(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return null;
  const m = /^[Hh][Tt][Tt][Pp][Ss]:\/\/([^/?#]+)([\s\S]*)$/.exec(raw);
  if (!m) return raw;
  return `https://${asciiLower(m[1])}${m[2]}`;
}

/**
 * Stage 2 — Canonical validator matching PG17 `public.is_valid_product_photo_url(text)` 1:1.
 * Accepts `null` (representing SQL NULL / no image); rejects empty strings and
 * unnormalized uppercase HTTPS schemes/hosts unless run through Stage 1 first.
 */
export function isValidCanonicalImageUrl(url) {
  if (url === null || url === undefined) return true;
  if (typeof url !== "string" || url.length === 0) return false;
  if (FORBIDDEN_CHARS_RE.test(url)) return false;

  if (LOCAL_ASSET_RE.test(url)) return true;

  if (LEGACY_DATA_URL_RE.test(url) && url.length <= LEGACY_DATA_URL_MAX_LEN) {
    return true;
  }

  if (APPROVED_CDN_HTTPS_RE.test(url) || APPROVED_SUPABASE_HTTPS_RE.test(url)) {
    const qIdx = url.indexOf("?");
    const pathPart = qIdx === -1 ? url : url.slice(0, qIdx);

    if (DOT_SEGMENT_RE.test(pathPart)) return false;
    if (MALFORMED_PERCENT_RE.test(url)) return false;
    if (HIGH_BYTE_PERCENT_RE.test(url)) return false;
    if (FORBIDDEN_SINGLE_PERCENT_RE.test(url)) return false;
    if (FORBIDDEN_DOUBLE_PERCENT_RE.test(url)) return false;
    // Only the legacy BigCommerce path may use %2526; never query strings or other origins.
    if (/%2526/i.test(url) && (!pathPart.startsWith("https://cdn11.bigcommerce.com/") || /%2526/i.test(qIdx === -1 ? "" : url.slice(qIdx)))) return false;
    if (SVG_SEGMENT_OR_EXT_RE.test(pathPart)) return false;

    return true;
  }

  return false;
}

/**
 * End-to-end client image URL gate: Stage 1 normalizer -> Stage 2 canonical
 * validator -> WHATWG `new URL()` defense-in-depth verification.
 * Returns the canonical URL string or `null` if invalid / absent.
 */
export function safeImageUrl(raw) {
  if (raw === null || raw === undefined) return null;
  const normalized = normalizeImageUrl(raw);
  if (normalized === null || normalized === "") return null;
  if (!isValidCanonicalImageUrl(normalized)) return null;

  if (normalized.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(normalized);
    } catch {
      return null;
    }
    if (parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    if (parsed.port !== "" || parsed.hash !== "") return null;
    if (!APPROVED_HTTPS_ORIGINS.has(parsed.origin)) return null;

    const rawAfterOrigin = normalized.slice(parsed.origin.length);
    const qIdx = rawAfterOrigin.indexOf("?");
    const expectedPathname = qIdx === -1 ? rawAfterOrigin : rawAfterOrigin.slice(0, qIdx);
    const expectedSearch = qIdx === -1 ? "" : rawAfterOrigin.slice(qIdx);

    if (parsed.pathname !== expectedPathname) return null;
    if (parsed.search !== expectedSearch) return null;

    if (parsed.origin === SUPABASE_STORAGE_ORIGIN) {
      if (!parsed.pathname.startsWith(SUPABASE_STORAGE_PREFIX)) return null;
      if (parsed.pathname.length <= SUPABASE_STORAGE_PREFIX.length) return null;
    }
    return normalized;
  }

  if (normalized.startsWith("../assets/img/")) {
    let parsed;
    try {
      parsed = new URL(normalized, "https://app.local/puffbuddy/");
    } catch {
      return null;
    }
    if (parsed.origin !== "https://app.local") return null;
    if (parsed.search !== "" || parsed.hash !== "") return null;
    if (!parsed.pathname.startsWith("/assets/img/")) return null;
    const segment = parsed.pathname.slice("/assets/img/".length);
    if (!segment || segment.includes("/")) return null;
    return normalized;
  }

  // Capped legacy raster data:image/(jpeg|png|webp);base64,... URL
  return normalized;
}

/**
 * Builds a safe `.flavor-thumb` DOM element using DOM APIs only (no raw HTML injection or inline error attributes).
 * Invalid or absent URLs render the `"No photo"` placeholder only.
 */
export function buildThumbElement(rawUrl, doc = document) {
  const wrap = doc.createElement("div");
  wrap.className = "flavor-thumb";

  const fallback = doc.createElement("span");
  fallback.className = "no-photo";
  fallback.textContent = "No photo";
  wrap.appendChild(fallback);

  const safeUrl = safeImageUrl(rawUrl);
  if (safeUrl) {
    const img = doc.createElement("img");
    img.src = safeUrl;
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => img.remove());
    wrap.appendChild(img);
  }

  return wrap;
}
