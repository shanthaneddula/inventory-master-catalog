DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_path TEXT NOT NULL UNIQUE,
  series TEXT NOT NULL,
  series_label TEXT NOT NULL,
  flavor_name TEXT NOT NULL,
  flavor_profile TEXT NOT NULL DEFAULT '',
  puff_count TEXT NOT NULL DEFAULT '',
  nicotine_level TEXT NOT NULL DEFAULT '',
  battery_capacity TEXT NOT NULL DEFAULT '',
  eliquid_flavor TEXT NOT NULL DEFAULT '',
  source_image_url TEXT NOT NULL DEFAULT '',
  image_blob_key TEXT,
  sort_name TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE counts (
  product_id INTEGER PRIMARY KEY REFERENCES products(id),
  on_shelf INTEGER NOT NULL DEFAULT 0,
  to_order INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
