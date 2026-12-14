ALTER TABLE "branches" ADD COLUMN "is_marketplace" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "is_marketplace" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "stock_reserved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Marketplace orders belong to one pseudo-branch, so every branch-based screen (orders, reports, the
-- admin branch switcher) keeps working. It is never online and offers neither pickup nor delivery,
-- so the store's own checkout can never choose it.
INSERT INTO "branches" ("name", "public_name", "address", "city", "offers_pickup", "offers_delivery", "is_online", "is_active", "is_marketplace", "sort_order")
SELECT 'Marketplace', 'Sidi Marketplace', 'Online marketplace', 'Online', false, false, false, true, true, 999
WHERE NOT EXISTS (SELECT 1 FROM "branches" WHERE "is_marketplace");
