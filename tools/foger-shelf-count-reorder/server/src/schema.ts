// Drizzle schema for the Foger shelf-count artifact.
//
// products: one row per catalog item imported from fogervapes.com
// (217 flavors + the Switch Pro Battery). `sourcePath` is the product's
// path on fogervapes.com as returned by the storefront feed — it is the
// stable identity used for upserts so counts survive a re-sync.
// counts: one row per product holding the employee-entered numbers.
// meta: single-row key/value store (catalog sync state).

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourcePath: text("source_path").notNull().unique(),
  series: text("series", {
    enum: ["kit", "pod", "bit", "battery"],
  }).notNull(),
  seriesLabel: text("series_label").notNull(),
  flavorName: text("flavor_name").notNull(),
  flavorProfile: text("flavor_profile").notNull().default(""),
  puffCount: text("puff_count").notNull().default(""),
  nicotineLevel: text("nicotine_level").notNull().default(""),
  batteryCapacity: text("battery_capacity").notNull().default(""),
  eliquidFlavor: text("eliquid_flavor").notNull().default(""),
  sourceImageUrl: text("source_image_url").notNull().default(""),
  imageBlobKey: text("image_blob_key"),
  sortName: text("sort_name").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const counts = sqliteTable("counts", {
  productId: integer("product_id")
    .primaryKey()
    .references(() => products.id),
  onShelf: integer("on_shelf").notNull().default(0),
  toOrder: integer("to_order").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
