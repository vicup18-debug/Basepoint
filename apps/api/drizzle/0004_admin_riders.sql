CREATE TYPE "public"."rider_kind" AS ENUM('in_house', 'third_party');--> statement-breakpoint
CREATE TYPE "public"."session_kind" AS ENUM('shop', 'staff', 'rider');--> statement-breakpoint
ALTER TYPE "public"."code_purpose" ADD VALUE 'rider_sign_in';--> statement-breakpoint
ALTER TYPE "public"."delivery_status" ADD VALUE 'accepted' BEFORE 'picked_up';--> statement-breakpoint
ALTER TYPE "public"."delivery_status" ADD VALUE 'at_branch' BEFORE 'picked_up';--> statement-breakpoint
ALTER TYPE "public"."discount_type" ADD VALUE 'free_delivery';--> statement-breakpoint
ALTER TYPE "public"."order_status" ADD VALUE 'confirmed' BEFORE 'paid';--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'pay_on_delivery';--> statement-breakpoint
CREATE TABLE "cash_hand_ins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rider_id" uuid NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"confirmed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" varchar(60) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(20) NOT NULL,
	"type" varchar(40) NOT NULL,
	"branch_id" uuid,
	"order_id" uuid,
	"product_variant_id" uuid,
	"title" varchar(150) NOT NULL,
	"detail" varchar(200),
	"opened_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" varchar(150) NOT NULL,
	"email" varchar(150) NOT NULL,
	"role" "role" NOT NULL,
	"branch_id" uuid,
	"token_hash" varchar(64) NOT NULL,
	"invited_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "stock_sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" varchar(30) NOT NULL,
	"products_synced" integer DEFAULT 0 NOT NULL,
	"new_products" integer DEFAULT 0 NOT NULL,
	"unmatched" jsonb,
	"error" varchar(255),
	"triggered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "riders" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "public_name" varchar(150);--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "phone" varchar(20);--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "is_online" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "assigned_by" uuid;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "arrived_at_branch_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "bags" integer;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "third_party_fee" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "collected_method" varchar(20);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "collected_amount" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "handed_to" varchar(20);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "failure_reason" varchar(40);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "failure_note" varchar(255);--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "cash_hand_in_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "picked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "actual_weight_kg" numeric(7, 3);--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "unavailable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "final_line_total" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "placed_after_hours" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "picking_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "picking_started_by" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refund_due" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refunded_amount" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refund_status" varchar(20);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_reason" varchar(60);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_note" varchar(255);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "wait_alerted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "popular_rank" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "allow_pay_on_delivery" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "return_window_hours" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "synced_name" varchar(200);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "shelf_location" varchar(60);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "last_edited_by" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "applies_to" varchar(20) DEFAULT 'subtotal' NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "category_ids" jsonb;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "uses_per_customer" integer;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "branch_ids" jsonb;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "show_on_home" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "kind" "rider_kind" DEFAULT 'in_house' NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "full_name" varchar(150) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "area_branch_ids" jsonb;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "vehicle" varchar(30) DEFAULT 'motorbike' NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "fee_per_delivery" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "id_number" varchar(40);--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "on_duty" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "on_duty_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "riders" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "kind" "session_kind" DEFAULT 'shop' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notifications_read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cash_hand_ins" ADD CONSTRAINT "cash_hand_ins_rider_id_riders_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."riders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_hand_ins" ADD CONSTRAINT "cash_hand_ins_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_product_variant_id_product_variants_id_fk" FOREIGN KEY ("product_variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_sync_runs" ADD CONSTRAINT "stock_sync_runs_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_alerts_created_at_idx" ON "staff_alerts" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_picking_started_by_users_id_fk" FOREIGN KEY ("picking_started_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_last_edited_by_users_id_fk" FOREIGN KEY ("last_edited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;