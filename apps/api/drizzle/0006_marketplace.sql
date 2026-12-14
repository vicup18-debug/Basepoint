CREATE TYPE "public"."delivery_mode" AS ENUM('vendor_delivers', 'platform_logistics', 'pickup');--> statement-breakpoint
CREATE TYPE "public"."discount_funded_by" AS ENUM('platform', 'vendor');--> statement-breakpoint
CREATE TYPE "public"."ledger_bucket" AS ENUM('pending', 'available');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_type" AS ENUM('sale', 'commission', 'delivery_fee', 'release', 'refund', 'clawback', 'payout', 'payout_reversal', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('queued', 'processing', 'paid', 'failed', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."return_status" AS ENUM('requested', 'approved', 'rejected', 'received', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('pending', 'accepted', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."sub_order_status" AS ENUM('pending_payment', 'awaiting_vendor', 'accepted', 'packed', 'with_courier', 'delivered', 'completed', 'cancelled', 'disputed');--> statement-breakpoint
CREATE TYPE "public"."vendor_document_kind" AS ENUM('cac_certificate', 'director_id', 'proof_of_address', 'other');--> statement-breakpoint
CREATE TYPE "public"."vendor_member_role" AS ENUM('owner', 'manager', 'staff');--> statement-breakpoint
CREATE TYPE "public"."vendor_status" AS ENUM('applied', 'under_review', 'approved', 'suspended', 'rejected');--> statement-breakpoint
ALTER TYPE "public"."role" ADD VALUE IF NOT EXISTS 'vendor';--> statement-breakpoint
ALTER TYPE "public"."session_kind" ADD VALUE IF NOT EXISTS 'vendor';--> statement-breakpoint
CREATE TABLE "commission_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid,
	"vendor_id" uuid,
	"rate_bps" integer NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commission_rules_rate_check" CHECK ("commission_rules"."rate_bps" >= 0 AND "commission_rules"."rate_bps" <= 10000)
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"sub_order_id" uuid,
	"payout_id" uuid,
	"entry_type" "ledger_entry_type" NOT NULL,
	"bucket" "ledger_bucket" NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"memo" varchar(255),
	"idempotency_key" varchar(160) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "ledger_entries_amount_check" CHECK ("ledger_entries"."amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"bank_account_id" uuid NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"status" "payout_status" DEFAULT 'queued' NOT NULL,
	"reference" varchar(120) NOT NULL,
	"paystack_transfer_code" varchar(60),
	"failure_reason" varchar(255),
	"requested_by" uuid,
	"initiated_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payouts_reference_unique" UNIQUE("reference"),
	CONSTRAINT "payouts_amount_check" CHECK ("payouts"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "return_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sub_order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" varchar(60) NOT NULL,
	"details" varchar(1000),
	"status" "return_status" DEFAULT 'requested' NOT NULL,
	"refund_amount" numeric(12, 2),
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sub_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"vendor_id" uuid NOT NULL,
	"sub_order_number" varchar(40) NOT NULL,
	"status" "sub_order_status" DEFAULT 'pending_payment' NOT NULL,
	"delivery_mode" "delivery_mode" NOT NULL,
	"subtotal" numeric(12, 2) NOT NULL,
	"discount_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"discount_funded_by" "discount_funded_by" DEFAULT 'platform' NOT NULL,
	"delivery_fee" numeric(12, 2) DEFAULT '0' NOT NULL,
	"commission_rate_bps" integer NOT NULL,
	"commission_amount" numeric(12, 2) NOT NULL,
	"vendor_net" numeric(12, 2) NOT NULL,
	"vendor_accept_deadline" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"packed_at" timestamp with time zone,
	"handed_over_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"release_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(60),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_orders_sub_order_number_unique" UNIQUE("sub_order_number"),
	CONSTRAINT "sub_orders_commission_rate_check" CHECK ("sub_orders"."commission_rate_bps" >= 0 AND "sub_orders"."commission_rate_bps" <= 10000),
	CONSTRAINT "sub_orders_amounts_check" CHECK ("sub_orders"."subtotal" >= 0 AND "sub_orders"."commission_amount" >= 0 AND "sub_orders"."delivery_fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE "variant_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_variant_id" uuid NOT NULL,
	"quantity_available" integer DEFAULT 0 NOT NULL,
	"low_stock_threshold" integer DEFAULT 5 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "variant_stock_product_variant_id_unique" UNIQUE("product_variant_id"),
	CONSTRAINT "variant_stock_quantity_check" CHECK ("variant_stock"."quantity_available" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vendor_bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"bank_code" varchar(20) NOT NULL,
	"bank_name" varchar(100) NOT NULL,
	"account_name" varchar(150) NOT NULL,
	"account_last4" varchar(4) NOT NULL,
	"paystack_recipient_code" varchar(60) NOT NULL,
	"verified_at" timestamp with time zone,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_bank_accounts_paystack_recipient_code_unique" UNIQUE("paystack_recipient_code")
);
--> statement-breakpoint
CREATE TABLE "vendor_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"kind" "vendor_document_kind" NOT NULL,
	"url" varchar(500) NOT NULL,
	"status" "review_status" DEFAULT 'pending' NOT NULL,
	"note" varchar(255),
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "vendor_member_role" DEFAULT 'staff' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_members_vendor_user_key" UNIQUE("vendor_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(150) NOT NULL,
	"slug" varchar(160) NOT NULL,
	"legal_name" varchar(200),
	"cac_number" varchar(30),
	"phone" varchar(20) NOT NULL,
	"email" varchar(150),
	"state" varchar(60),
	"city" varchar(100),
	"description" varchar(1000),
	"logo_url" varchar(500),
	"status" "vendor_status" DEFAULT 'applied' NOT NULL,
	"hold_days_override" integer,
	"status_reason" varchar(255),
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_slug_unique" UNIQUE("slug"),
	CONSTRAINT "vendors_hold_days_check" CHECK ("vendors"."hold_days_override" IS NULL OR "vendors"."hold_days_override" >= 0)
);
--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "sub_order_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "sub_order_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "vendor_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "moderation_status" varchar(20) DEFAULT 'pending_review' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "rejection_reason" varchar(255);--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_bank_account_id_vendor_bank_accounts_id_fk" FOREIGN KEY ("bank_account_id") REFERENCES "public"."vendor_bank_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_stock" ADD CONSTRAINT "variant_stock_product_variant_id_product_variants_id_fk" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_bank_accounts" ADD CONSTRAINT "vendor_bank_accounts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_documents" ADD CONSTRAINT "vendor_documents_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_documents" ADD CONSTRAINT "vendor_documents_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_members" ADD CONSTRAINT "vendor_members_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_members" ADD CONSTRAINT "vendor_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_rules_lookup_idx" ON "commission_rules" USING btree ("vendor_id","category_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_vendor_bucket_idx" ON "ledger_entries" USING btree ("vendor_id","bucket");--> statement-breakpoint
CREATE INDEX "ledger_entries_sub_order_idx" ON "ledger_entries" USING btree ("sub_order_id");--> statement-breakpoint
CREATE INDEX "payouts_vendor_status_idx" ON "payouts" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "return_requests_sub_order_idx" ON "return_requests" USING btree ("sub_order_id","status");--> statement-breakpoint
CREATE INDEX "sub_orders_vendor_status_idx" ON "sub_orders" USING btree ("vendor_id","status");--> statement-breakpoint
CREATE INDEX "sub_orders_order_idx" ON "sub_orders" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "sub_orders_release_idx" ON "sub_orders" USING btree ("status","release_at");--> statement-breakpoint
CREATE INDEX "vendor_bank_accounts_vendor_idx" ON "vendor_bank_accounts" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "vendor_documents_vendor_idx" ON "vendor_documents" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "vendor_members_user_idx" ON "vendor_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "vendors_status_idx" ON "vendors" USING btree ("status");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_vendor_id_idx" ON "products" USING btree ("vendor_id");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_sub_order_id_unique" UNIQUE("sub_order_id");
--> statement-breakpoint
-- ===== Backfill (hand-written) =====
-- Status is compared as text on purpose: on a brand-new database every migration runs in one
-- transaction, and Postgres refuses to use an enum value added earlier in that same transaction.
-- Existing databases get one "legacy" vendor that owns every pre-marketplace product, and every
-- existing order gets one sub-order, so old data is consistent with the new model. A fresh
-- database (no products and no orders) gets nothing here.
INSERT INTO "vendors" ("name", "slug", "phone", "status", "approved_at")
SELECT 'Legacy catalogue (pre-marketplace)', 'legacy-catalogue', '0000000000', 'approved', now()
WHERE EXISTS (SELECT 1 FROM "products") OR EXISTS (SELECT 1 FROM "orders")
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
UPDATE "products"
SET "vendor_id" = (SELECT "id" FROM "vendors" WHERE "slug" = 'legacy-catalogue'),
    "moderation_status" = 'approved'
WHERE "vendor_id" IS NULL;--> statement-breakpoint
-- Stock per variant = the sum across the old branch inventory. Variants with no inventory row get 0.
INSERT INTO "variant_stock" ("product_variant_id", "quantity_available", "low_stock_threshold")
SELECT v."id", COALESCE(SUM(i."quantity_available"), 0)::integer, COALESCE(MIN(i."low_stock_threshold"), 5)
FROM "product_variants" v
LEFT JOIN "inventory" i ON i."product_variant_id" = v."id"
GROUP BY v."id"
ON CONFLICT ("product_variant_id") DO NOTHING;--> statement-breakpoint
-- One sub-order per existing order. Commission is 0 for legacy orders and no ledger entries are
-- written for them; release_at stays NULL, so the release job never picks them up.
INSERT INTO "sub_orders" (
  "order_id", "vendor_id", "sub_order_number", "status", "delivery_mode",
  "subtotal", "discount_amount", "delivery_fee",
  "commission_rate_bps", "commission_amount", "vendor_net",
  "delivered_at", "created_at"
)
SELECT
  o."id",
  (SELECT "id" FROM "vendors" WHERE "slug" = 'legacy-catalogue'),
  o."order_number" || '-1',
  (CASE o."status"::text
    WHEN 'pending_payment' THEN 'pending_payment'
    WHEN 'confirmed' THEN 'awaiting_vendor'
    WHEN 'paid' THEN 'awaiting_vendor'
    WHEN 'packed' THEN 'packed'
    WHEN 'ready_for_pickup' THEN 'packed'
    WHEN 'dispatched' THEN 'with_courier'
    WHEN 'delivered' THEN 'delivered'
    ELSE 'cancelled'
  END)::"sub_order_status",
  (CASE o."fulfillment_type"::text WHEN 'pickup' THEN 'pickup' ELSE 'platform_logistics' END)::"delivery_mode",
  o."subtotal", o."discount_amount", o."delivery_fee",
  0, 0, o."subtotal",
  d."delivered_at",
  o."created_at"
FROM "orders" o
LEFT JOIN "deliveries" d ON d."order_id" = o."id"
WHERE NOT EXISTS (SELECT 1 FROM "sub_orders" s WHERE s."order_id" = o."id");--> statement-breakpoint
UPDATE "order_items" oi
SET "sub_order_id" = s."id"
FROM "sub_orders" s
WHERE s."order_id" = oi."order_id" AND oi."sub_order_id" IS NULL;--> statement-breakpoint
UPDATE "deliveries" d
SET "sub_order_id" = s."id"
FROM "sub_orders" s
WHERE s."order_id" = d."order_id" AND d."sub_order_id" IS NULL;
