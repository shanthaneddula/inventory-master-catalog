// Actions for the Foger shelf-count artifact.
//
// Catalog source of truth: the fogervapes.com storefront GraphQL feed —
// the same feed the site's own flavor-finder page calls. The page HTML
// carries a short-lived storefront token; each sync re-reads it, pages
// through every product, keeps the Foger lines (Switch Pro Kit, Switch
// Pro Pod, Bit 35K, plus the Switch Pro Battery), and downloads each
// product photo into blob storage so the artifact owns the bytes it
// renders. Employee counts live in their own table and are never
// touched by a catalog sync.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

const SITE = "https://fogervapes.com";
const SERIES_ORDER: Record<string, number> = { kit: 0, pod: 1, bit: 2, battery: 3 };
// Verified against the live flavor-finder on 2026-12-01 (user-confirmed
// counts). Used only to flag drift on the Verify tab after a re-sync.
const EXPECTED_COUNTS: Record<string, number> = { kit: 91, pod: 96, bit: 30, battery: 1 };

type Series = "kit" | "pod" | "bit" | "battery";

interface FeedProduct {
  entityId: number;
  name: string;
  path: string;
  imageUrl: string;
  fields: Record<string, string>;
  series: Series;
  seriesLabel: string;
  flavorName: string;
}

function classify(name: string, path: string, fields: Record<string, string>): { series: Series; label: string } | null {
  const seriesField = fields["Series"] ?? "";
  if (/battery/i.test(name) || /battery/i.test(path)) {
    return { series: "battery", label: "Switch Pro Battery" };
  }
  if (seriesField === "Foger Switch Pro Kit") return { series: "kit", label: "Switch Pro Kit" };
  if (seriesField === "Foger Switch Pro Pod") return { series: "pod", label: "Switch Pro Pod" };
  if (/bit/i.test(seriesField)) return { series: "bit", label: "Bit 35K" };
  if (/switch pro kit/i.test(name)) return { series: "kit", label: "Switch Pro Kit" };
  if (/switch pro pod/i.test(name)) return { series: "pod", label: "Switch Pro Pod" };
  if (/bit 35k/i.test(name)) return { series: "bit", label: "Bit 35K" };
  return null;
}

function flavorNameOf(productName: string, series: Series): string {
  if (series === "battery") return "Switch Pro Battery";
  const parts = productName.split(" – ");
  const first = parts[0];
  return (first && parts.length > 1 ? first : productName).trim();
}

async function fetchStorefrontToken(): Promise<string> {
  const res = await fetch(`${SITE}/flavor-finder/`, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Could not load fogervapes.com (HTTP ${res.status}). Try Re-sync again.`);
  const html = await res.text();
  const matches = html.match(/eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9\.[A-Za-z0-9._-]+/g) ?? [];
  let best = "";
  for (const m of matches) if (m.length > best.length) best = m;
  if (!best) throw new Error("Could not read the fogervapes.com catalog token. Try Re-sync again.");
  return best;
}

const GQL = `query($first: Int!, $after: String) {
  site {
    products(first: $first, after: $after) {
      pageInfo { hasNextPage endCursor }
      edges { node {
        entityId name path
        defaultImage { url(width: 500) }
        customFields(first: 25) { edges { node { name value } } }
      } }
    }
  }
}`;

async function fetchFeed(): Promise<FeedProduct[]> {
  const token = await fetchStorefrontToken();
  const out: FeedProduct[] = [];
  let after: string | null = null;
  for (let page = 0; page < 12; page++) {
    const res: Response = await fetch(`${SITE}/graphql`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query: GQL, variables: { first: 50, after } }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error(`fogervapes.com catalog feed failed (HTTP ${res.status}). Try Re-sync again.`);
    const json = (await res.json()) as {
      data?: {
        site?: {
          products?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string };
            edges?: Array<{
              node: {
                entityId: number;
                name: string;
                path: string;
                defaultImage?: { url?: string } | null;
                customFields?: { edges?: Array<{ node: { name: string; value: string } }> } | null;
              };
            }>;
          };
        };
      };
    };
    const products = json.data?.site?.products;
    if (!products?.edges) throw new Error("fogervapes.com catalog feed returned no products. Try Re-sync again.");
    for (const edge of products.edges) {
      const node = edge.node;
      const fields: Record<string, string> = {};
      for (const cf of node.customFields?.edges ?? []) fields[cf.node.name] = cf.node.value;
      const cls = classify(node.name, node.path, fields);
      if (!cls) continue; // chargers, cables, gift cards, etc. are not shelf flavors
      out.push({
        entityId: node.entityId,
        name: node.name,
        path: node.path,
        imageUrl: node.defaultImage?.url ?? "",
        fields,
        series: cls.series,
        seriesLabel: cls.label,
        flavorName: flavorNameOf(node.name, cls.series),
      });
    }
    if (!products.pageInfo?.hasNextPage || !products.pageInfo.endCursor) break;
    after = products.pageInfo.endCursor;
  }
  return out;
}

async function getMeta(db: ReturnType<Ctx["db"]>, key: string): Promise<string | null> {
  const rows = await db.select().from(schema.meta).where(eq(schema.meta.key, key)).limit(1);
  return rows[0]?.value ?? null;
}

async function setMeta(db: ReturnType<Ctx["db"]>, key: string, value: string) {
  await db
    .insert(schema.meta)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.meta.key, set: { value } });
}

async function syncCatalog(ctx: Ctx): Promise<{ imported: number; withImages: number; syncedAt: string }> {
  const db = ctx.db<typeof schema>();
  const feed = await fetchFeed();
  if (feed.length === 0) {
    throw new Error("fogervapes.com returned no Foger products. Nothing was changed — try Re-sync again.");
  }
  const now = new Date();

  // Upsert product rows keyed by source path; counts are keyed by product
  // id and are left untouched.
  const existing = await db
    .select({ id: schema.products.id, sourcePath: schema.products.sourcePath, sourceImageUrl: schema.products.sourceImageUrl, imageBlobKey: schema.products.imageBlobKey })
    .from(schema.products);
  const byPath = new Map(existing.map((r) => [r.sourcePath, r]));

  const statements: BatchItem<"sqlite">[] = [];
  for (const p of feed) {
    const values = {
      sourcePath: p.path,
      series: p.series,
      seriesLabel: p.seriesLabel,
      flavorName: p.flavorName,
      flavorProfile: p.fields["Flavor Profile"] ?? "",
      puffCount: p.fields["Puff Count"] ?? "",
      nicotineLevel: p.fields["Nicotine Level"] ?? "",
      batteryCapacity: p.fields["Battery Capacity"] ?? "",
      eliquidFlavor: p.fields["E-Liquid Flavor"] ?? "",
      sourceImageUrl: p.imageUrl,
      sortName: p.flavorName.toLowerCase(),
      updatedAt: now,
    };
    const prior = byPath.get(p.path);
    if (prior) {
      statements.push(db.update(schema.products).set(values).where(eq(schema.products.id, prior.id)));
    } else {
      statements.push(db.insert(schema.products).values(values));
    }
  }
  const [firstStmt, ...restStmts] = statements;
  if (firstStmt) await db.batch([firstStmt, ...restStmts]);

  // Download photos we don't own yet (or whose source URL changed).
  const rowsAfter = await db
    .select({ id: schema.products.id, sourcePath: schema.products.sourcePath, sourceImageUrl: schema.products.sourceImageUrl, imageBlobKey: schema.products.imageBlobKey })
    .from(schema.products);
  const priorByPath = new Map(existing.map((r) => [r.sourcePath, r]));
  const needImage = rowsAfter.filter((r) => {
    if (!r.sourceImageUrl) return false;
    const prior = priorByPath.get(r.sourcePath);
    return !r.imageBlobKey || (prior != null && prior.sourceImageUrl !== r.sourceImageUrl);
  });

  let downloaded = 0;
  const imageUpdates: BatchItem<"sqlite">[] = [];
  const CHUNK = 6;
  for (let i = 0; i < needImage.length; i += CHUNK) {
    const chunk = needImage.slice(i, i + CHUNK);
    const results = await Promise.allSettled(
      chunk.map(async (row) => {
        const res = await fetch(row.sourceImageUrl, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`image HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength === 0) throw new Error("empty image");
        const contentType = res.headers.get("content-type") ?? "image/png";
        const key = `product-img/${row.id}`;
        await ctx.blobs.put(key, buf, { contentType });
        return { id: row.id, key };
      }),
    );
    for (const r of results) {
      if (r.status === "fulfilled") {
        downloaded++;
        imageUpdates.push(
          db.update(schema.products).set({ imageBlobKey: r.value.key }).where(eq(schema.products.id, r.value.id)),
        );
      }
    }
  }
  const [firstImg, ...restImg] = imageUpdates;
  if (firstImg) await db.batch([firstImg, ...restImg]);

  const seriesCounts: Record<string, number> = { kit: 0, pod: 0, bit: 0, battery: 0 };
  for (const p of feed) seriesCounts[p.series] = (seriesCounts[p.series] ?? 0) + 1;
  const drift: string[] = [];
  for (const s of Object.keys(EXPECTED_COUNTS)) {
    if (seriesCounts[s] !== EXPECTED_COUNTS[s]) {
      drift.push(`${s === "bit" ? "Bit 35K" : s === "kit" ? "Kit" : s === "pod" ? "Pod" : "Battery"} now ${seriesCounts[s] ?? 0} (was ${EXPECTED_COUNTS[s]})`);
    }
  }
  const syncedAt = now.toISOString();
  await setMeta(db, "last_synced_at", syncedAt);
  await setMeta(db, "series_counts", JSON.stringify(seriesCounts));
  await setMeta(db, "sync_note", drift.length > 0 ? `Catalog changed since the Dec 1 check: ${drift.join(" · ")}` : "");
  ctx.invalidateQueries();
  const withImages = rowsAfter.filter((r) => r.imageBlobKey).length + downloaded;
  return { imported: feed.length, withImages: Math.min(withImages, feed.length), syncedAt };
}

const productOut = z.object({
  id: z.number(),
  series: z.enum(["kit", "pod", "bit", "battery"]),
  seriesLabel: z.string(),
  flavorName: z.string(),
  flavorProfile: z.string(),
  puffCount: z.string(),
  nicotineLevel: z.string(),
  batteryCapacity: z.string(),
  eliquidFlavor: z.string(),
  sourceUrl: z.string(),
  imageUrl: z.string().nullable(),
  onShelf: z.number(),
  toOrder: z.number(),
});

export const Actions = {
  getCatalog: defineAction({
    description: "Returns every Foger catalog product with its flavor profile, specs, photo, source URL, and the saved shelf/order counts, plus catalog sync state.",
    request: z.object({}),
    response: z.object({
      products: z.array(productOut),
      syncedAt: z.string().nullable(),
      syncNote: z.string().nullable(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.products);
      const countRows = await db.select().from(schema.counts);
      const countById = new Map(countRows.map((c) => [c.productId, c]));
      const sorted = [...rows].sort((a, b) => {
        const bySeries = (SERIES_ORDER[a.series] ?? 9) - (SERIES_ORDER[b.series] ?? 9);
        return bySeries !== 0 ? bySeries : a.sortName.localeCompare(b.sortName);
      });
      const products = await Promise.all(
        sorted.map(async (r) => ({
          id: r.id,
          series: r.series,
          seriesLabel: r.seriesLabel,
          flavorName: r.flavorName,
          flavorProfile: r.flavorProfile,
          puffCount: r.puffCount,
          nicotineLevel: r.nicotineLevel,
          batteryCapacity: r.batteryCapacity,
          eliquidFlavor: r.eliquidFlavor,
          sourceUrl: `${SITE}${r.sourcePath}`,
          imageUrl: r.imageBlobKey ? await ctx.blobs.getUrl(r.imageBlobKey) : null,
          onShelf: countById.get(r.id)?.onShelf ?? 0,
          toOrder: countById.get(r.id)?.toOrder ?? 0,
        })),
      );
      const syncedAt = await getMeta(db, "last_synced_at");
      const syncNoteRaw = await getMeta(db, "sync_note");
      return { products, syncedAt, syncNote: syncNoteRaw ? syncNoteRaw : null };
    },
  }),

  setCount: defineAction({
    description: "Saves one product's On Shelf or To Order count from the counting page.",
    request: z.object({
      productId: z.number().int().positive(),
      field: z.enum(["onShelf", "toOrder"]),
      value: z.number().int().min(0).max(999),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const base = { productId: args.productId, onShelf: 0, toOrder: 0, updatedAt: now };
      if (args.field === "onShelf") base.onShelf = args.value;
      else base.toOrder = args.value;
      await db
        .insert(schema.counts)
        .values(base)
        .onConflictDoUpdate({
          target: schema.counts.productId,
          set: args.field === "onShelf" ? { onShelf: args.value, updatedAt: now } : { toOrder: args.value, updatedAt: now },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetCounts: defineAction({
    description: "Clears every On Shelf and To Order count back to zero for a fresh count.",
    request: z.object({}),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.counts);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  populateCatalog: defineAction({
    description: "First-load import: pulls the full Foger catalog (flavors, profiles, specs, photos) from fogervapes.com once; a no-op if the catalog is already imported.",
    request: z.object({}),
    response: z.object({
      imported: z.number(),
      withImages: z.number(),
      alreadyPopulated: z.boolean(),
    }),
    async handler(ctx): Promise<{ imported: number; withImages: number; alreadyPopulated: boolean }> {
      const db = ctx.db<typeof schema>();
      const existing = await db.select({ id: schema.products.id }).from(schema.products).limit(1);
      if (existing.length > 0) {
        const all = await db.select({ imageBlobKey: schema.products.imageBlobKey }).from(schema.products);
        return {
          imported: all.length,
          withImages: all.filter((r) => r.imageBlobKey).length,
          alreadyPopulated: true,
        };
      }
      const result = await syncCatalog(ctx);
      return { ...result, alreadyPopulated: false };
    },
  }),

  refreshCatalog: defineAction({
    description: "Re-syncs the Foger catalog from fogervapes.com (new flavors, updated profiles and photos) without touching saved counts.",
    request: z.object({}),
    response: z.object({
      imported: z.number(),
      withImages: z.number(),
      syncedAt: z.string(),
    }),
    async handler(ctx) {
      return await syncCatalog(ctx);
    },
  }),
} satisfies ActionsModule;
