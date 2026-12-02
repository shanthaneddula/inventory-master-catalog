import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";

type Product = ApiResponse<typeof api, "getCatalog">["products"][number];
type SeriesFilter = "all" | Product["series"];

const SERIES_TABS: Array<{ key: SeriesFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "kit", label: "Kit" },
  { key: "pod", label: "Pod" },
  { key: "bit", label: "Bit 35K" },
  { key: "battery", label: "Battery" },
];

function initials(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const a = words[0]?.[0] ?? "F";
  const b = words[1]?.[0] ?? "";
  return (a + b).toUpperCase();
}

function ProductImage({ product, className }: { product: Product; className: string }) {
  const [broken, setBroken] = useState(false);
  if (!product.imageUrl || broken) {
    return (
      <div
        aria-hidden="true"
        className={`flex items-center justify-center bg-[#f3f4f6] font-bold text-[#9ca3af] ${className}`}
      >
        {initials(product.flavorName)}
      </div>
    );
  }
  return (
    <img
      src={product.imageUrl}
      alt={product.flavorName}
      loading="lazy"
      onError={() => setBroken(true)}
      className={`object-contain ${className}`}
    />
  );
}

function Stepper({
  label,
  value,
  color,
  onChange,
  productName,
}: {
  label: "Shelf" | "Order";
  value: number;
  color: string;
  onChange: (next: number) => void;
  productName: string;
}) {
  const btn =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-white text-lg leading-none text-[var(--text)] active:bg-[#f3f4f6] disabled:opacity-30";
  return (
    <div>
      <div className="mb-0.5 text-center text-[10px] font-semibold tracking-wide text-[var(--dim)] uppercase">
        {label}
      </div>
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          aria-label={`Decrease ${label === "Shelf" ? "On Shelf" : "To Order"} for ${productName}`}
          className={btn}
          disabled={value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
        >
          −
        </button>
        <span
          className="min-w-6 text-center text-base font-bold tabular-nums"
          style={{ color: value > 0 ? color : "var(--dim)" }}
        >
          {value}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label === "Shelf" ? "On Shelf" : "To Order"} for ${productName}`}
          className={btn}
          onClick={() => onChange(Math.min(999, value + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

function FilterChips({
  value,
  onChange,
  counts,
}: {
  value: SeriesFilter;
  onChange: (v: SeriesFilter) => void;
  counts: Record<string, number>;
}) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Product line filter">
      {SERIES_TABS.map((t) => {
        const active = value === t.key;
        const n =
          t.key === "all"
            ? Object.entries(counts).reduce((a, [k, v]) => a + (k === "battery" ? 0 : v), 0)
            : (counts[t.key] ?? 0);
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap ${
              active
                ? "border-[#111827] bg-[#111827] text-white"
                : "border-[var(--border)] bg-white text-[var(--text)]"
            }`}
          >
            {t.label} · {n}
          </button>
        );
      })}
    </div>
  );
}

function matches(p: Product, filter: SeriesFilter, query: string): boolean {
  // "All" is the flavor catalog (217). The Switch Pro Battery is a device,
  // not a flavor — it lives only under its own Battery filter.
  if (filter === "all" && p.series === "battery") return false;
  if (filter !== "all" && p.series !== filter) return false;
  if (query && !p.flavorName.toLowerCase().includes(query)) return false;
  return true;
}

function CountTile({
  product,
  onSet,
}: {
  product: Product;
  onSet: (productId: number, field: "onShelf" | "toOrder", value: number) => void;
}) {
  const counted = product.onShelf > 0 || product.toOrder > 0;
  return (
    <div
      className={`flex flex-col rounded-xl border bg-white p-2 ${
        counted ? "border-[#111827]" : "border-[var(--border)]"
      }`}
    >
      <ProductImage product={product} className="mx-auto h-20 w-full text-xl" />
      <div className="mt-1 line-clamp-2 min-h-8 text-center text-[13px] leading-4 font-semibold text-[var(--text)]">
        {product.flavorName}
      </div>
      <div className="mt-0.5 text-center text-[10px] font-medium text-[var(--dim)]">{product.seriesLabel}</div>
      <div className="mt-2 flex flex-col gap-2">
        <Stepper
          label="Shelf"
          value={product.onShelf}
          color="var(--shelf)"
          productName={product.flavorName}
          onChange={(v) => onSet(product.id, "onShelf", v)}
        />
        <Stepper
          label="Order"
          value={product.toOrder}
          color="var(--order)"
          productName={product.flavorName}
          onChange={(v) => onSet(product.id, "toOrder", v)}
        />
      </div>
    </div>
  );
}

function VerifyRow({ product }: { product: Product }) {
  const specs = [
    product.puffCount ? `${product.puffCount} puffs` : "",
    product.nicotineLevel ? `${product.nicotineLevel} nicotine` : "",
    product.batteryCapacity ? `${product.batteryCapacity} battery` : "",
  ].filter(Boolean);
  return (
    <div className="flex gap-3 border-b border-[var(--border)] py-3">
      <ProductImage product={product} className="h-24 w-20 shrink-0 rounded-lg text-2xl" />
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold text-[var(--text)]">{product.flavorName}</div>
        <div className="text-xs font-medium text-[var(--dim)]">{product.seriesLabel}</div>
        {product.flavorProfile ? (
          <p className="mt-1 text-sm leading-5 text-[var(--text)]">{product.flavorProfile}</p>
        ) : (
          <p className="mt-1 text-sm text-[var(--dim)]">No flavor profile published for this item.</p>
        )}
        {specs.length > 0 && <p className="mt-1 text-xs text-[var(--dim)]">{specs.join(" · ")}</p>}
        <a
          href={product.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block py-1 text-[13px] font-semibold text-[#1d4ed8] underline"
        >
          View on fogervapes.com
        </a>
      </div>
    </div>
  );
}

function csvEscape(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"count" | "verify">("count");
  const [filter, setFilter] = useState<SeriesFilter>("all");
  const [search, setSearch] = useState("");
  const [onlyOrder, setOnlyOrder] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [copied, setCopied] = useState(false);

  const catalog = useQuery({ queryKey: ["catalog"], queryFn: () => api.getCatalog({}) });
  const products = useMemo(() => catalog.data?.products ?? [], [catalog.data]);

  const setCount = useMutation({
    mutationFn: async (args: { productId: number; field: "onShelf" | "toOrder"; value: number }) =>
      await api.setCount(args),
    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: ["catalog"] });
      const prev = queryClient.getQueryData<ApiResponse<typeof api, "getCatalog">>(["catalog"]);
      if (prev) {
        queryClient.setQueryData(["catalog"], {
          ...prev,
          products: prev.products.map((p) => (p.id === args.productId ? { ...p, [args.field]: args.value } : p)),
        });
      }
      return { prev };
    },
    onError: (_err, _args, context) => {
      if (context?.prev) queryClient.setQueryData(["catalog"], context.prev);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["catalog"] }),
  });

  const resetCounts = useMutation({
    mutationFn: async () => await api.resetCounts({}),
    onSuccess: () => {
      setConfirmReset(false);
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: () => {},
  });

  const refresh = useMutation({
    mutationFn: async () => await api.refreshCatalog({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["catalog"] }),
    onError: () => {},
  });

  const seriesCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of products) c[p.series] = (c[p.series] ?? 0) + 1;
    return c;
  }, [products]);

  const q = search.trim().toLowerCase();
  const visible = useMemo(
    () => products.filter((p) => matches(p, filter, q) && (!onlyOrder || p.toOrder > 0)),
    [products, filter, q, onlyOrder],
  );

  const countedCount = products.filter((p) => p.onShelf > 0 || p.toOrder > 0).length;
  const flavorProducts = useMemo(() => products.filter((p) => p.series !== "battery"), [products]);
  const countedFlavors = flavorProducts.filter((p) => p.onShelf > 0 || p.toOrder > 0).length;
  const orderItems = useMemo(() => products.filter((p) => p.toOrder > 0), [products]);
  const orderUnits = orderItems.reduce((a, p) => a + p.toOrder, 0);
  const progress = flavorProducts.length > 0 ? Math.round((countedFlavors / flavorProducts.length) * 100) : 0;

  const buildOrderText = () => {
    const lines: string[] = [`FOGER ORDER — ${new Date().toLocaleDateString()}`];
    for (const t of SERIES_TABS.slice(1)) {
      const items = orderItems.filter((p) => p.series === t.key);
      if (items.length === 0) continue;
      lines.push("", t.key === "bit" ? "Bit 35K" : items[0]?.seriesLabel ?? t.label);
      for (const p of items) lines.push(`• ${p.flavorName} × ${p.toOrder}`);
    }
    lines.push("", `Total: ${orderItems.length} flavors · ${orderUnits} units`);
    return lines.join("\n");
  };

  const exportCsv = () => {
    const rows = products.filter((p) => p.onShelf > 0 || p.toOrder > 0);
    const csv = [
      "Series,Flavor,On Shelf,To Order",
      ...rows.map((p) => [p.seriesLabel, p.flavorName, p.onShelf, p.toOrder].map(csvEscape).join(",")),
    ].join("\n");
    downloadFile("foger-count.csv", csv, "text/csv");
  };

  const onCopyOrder = async () => {
    const ok = await copyText(buildOrderText());
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const syncedLabel = catalog.data?.syncedAt
    ? new Date(catalog.data.syncedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-white pt-safe">
        <div className="px-3 pt-2">
          <div className="flex gap-2" role="tablist" aria-label="Page">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "count"}
              onClick={() => setTab("count")}
              className={`flex-1 rounded-full py-2 text-sm font-bold ${
                tab === "count" ? "bg-[#111827] text-white" : "border border-[var(--border)] bg-white text-[var(--text)]"
              }`}
            >
              Count
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "verify"}
              onClick={() => setTab("verify")}
              className={`flex-1 rounded-full py-2 text-sm font-bold ${
                tab === "verify" ? "bg-[#111827] text-white" : "border border-[var(--border)] bg-white text-[var(--text)]"
              }`}
            >
              Verify Data
            </button>
          </div>

          {tab === "count" && products.length > 0 && (
            <div className="pt-2">
              <div className="flex items-baseline justify-between text-xs font-medium text-[var(--dim)]">
                <span>
                  {countedFlavors} of {flavorProducts.length} flavors counted
                </span>
                <span>{progress}%</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#f3f4f6]">
                <div className="h-full rounded-full bg-[#111827] transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          <div className="pt-2 pb-2">
            <input
              type="search"
              aria-label="Search flavors"
              placeholder="Search flavors…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-full border border-[var(--border)] bg-[#f9fafb] px-4 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[#111827]"
            />
            <div className="pt-2">
              <FilterChips value={filter} onChange={setFilter} counts={seriesCounts} />
            </div>
            {tab === "count" && (
              <div className="flex items-center gap-2 pb-1">
                <button
                  type="button"
                  aria-pressed={onlyOrder}
                  onClick={() => setOnlyOrder((v) => !v)}
                  className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold ${
                    onlyOrder ? "border-[var(--order)] bg-[var(--order)] text-white" : "border-[var(--border)] bg-white"
                  }`}
                >
                  To order ({orderItems.length})
                </button>
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="rounded-full border border-[var(--border)] bg-white px-3 py-1.5 text-[13px] font-semibold text-[var(--dim)]"
                  >
                    Reset counts
                  </button>
                ) : (
                  <span className="flex items-center gap-2 text-[13px] font-semibold">
                    Clear all counts?
                    <button
                      type="button"
                      onClick={() => resetCounts.mutate()}
                      disabled={resetCounts.isPending}
                      className="rounded-full bg-[var(--order)] px-3 py-1.5 text-white"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="rounded-full border border-[var(--border)] px-3 py-1.5"
                    >
                      Keep
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className={`px-3 ${tab === "count" ? "pb-28" : "pb-8"}`}>
        {catalog.isPending ? (
          <p className="py-16 text-center text-sm text-[var(--dim)]">Loading catalog…</p>
        ) : catalog.isError ? (
          <div className="py-16 text-center">
            <p className="text-sm text-[var(--text)]">The catalog couldn't load.</p>
            <button
              type="button"
              onClick={() => catalog.refetch()}
              className="mt-3 rounded-full bg-[#111827] px-5 py-2 text-sm font-bold text-white"
            >
              Try again
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm text-[var(--text)]">No products imported yet.</p>
            <p className="mt-1 text-sm text-[var(--dim)]">Load the full Foger catalog from fogervapes.com.</p>
            <button
              type="button"
              onClick={() => refresh.mutate()}
              disabled={refresh.isPending}
              className="mt-3 rounded-full bg-[#111827] px-5 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {refresh.isPending ? "Loading…" : "Load catalog"}
            </button>
            {refresh.isError && (
              <p className="mt-2 text-sm text-[var(--order)]">Couldn't reach fogervapes.com. Check connection and try again.</p>
            )}
          </div>
        ) : tab === "count" ? (
          visible.length === 0 ? (
            <p className="py-16 text-center text-sm text-[var(--dim)]">
              {onlyOrder ? "Nothing marked To Order in this view yet." : "No flavors match that search."}
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-3 sm:grid-cols-4 lg:grid-cols-6">
              {visible.map((p) => (
                <CountTile
                  key={p.id}
                  product={p}
                  onSet={(productId, field, value) => setCount.mutate({ productId, field, value })}
                />
              ))}
            </div>
          )
        ) : (
          <div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs text-[var(--dim)]">
              <span>
                Source: fogervapes.com{syncedLabel ? ` · Synced ${syncedLabel}` : ""}
              </span>
              <button
                type="button"
                onClick={() => refresh.mutate()}
                disabled={refresh.isPending}
                className="rounded-full border border-[var(--border)] bg-white px-3 py-1 text-[13px] font-semibold text-[var(--text)] disabled:opacity-50"
              >
                {refresh.isPending ? "Re-syncing…" : "Re-sync"}
              </button>
              {refresh.isSuccess && <span className="font-semibold text-[var(--shelf)]">Up to date.</span>}
              {refresh.isError && <span className="font-semibold text-[var(--order)]">Re-sync failed — try again.</span>}
            </div>
            {catalog.data?.syncNote && (
              <p className="mt-2 rounded-lg bg-[#fff7ed] px-3 py-2 text-[13px] font-medium text-[#9a3412]">
                {catalog.data.syncNote}
              </p>
            )}
            {visible.length === 0 ? (
              <p className="py-16 text-center text-sm text-[var(--dim)]">No flavors match that search.</p>
            ) : (
              <div>
                {visible.map((p) => (
                  <VerifyRow key={p.id} product={p} />
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {tab === "count" && products.length > 0 && (
        <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-white pb-safe">
          <div className="flex items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold whitespace-nowrap">
                Order: {orderItems.length} flavors · {orderUnits} units
              </div>
              <div className="text-xs text-[var(--dim)]">{countedFlavors} flavors counted</div>
            </div>
            <button
              type="button"
              onClick={onCopyOrder}
              disabled={orderItems.length === 0}
              className="rounded-full bg-[#111827] px-4 py-2.5 text-sm font-bold whitespace-nowrap text-white disabled:opacity-40"
            >
              {copied ? "Copied ✓" : "Copy Order"}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={countedCount === 0}
              className="rounded-full border border-[var(--border)] bg-white px-4 py-2.5 text-sm font-bold whitespace-nowrap disabled:opacity-40"
            >
              CSV
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
