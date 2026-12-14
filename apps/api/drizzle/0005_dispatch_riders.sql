-- Riders come from dispatch companies: no in-house riders, so no rider type; record the company.
ALTER TABLE "riders" ADD COLUMN "provider" varchar(100);--> statement-breakpoint
ALTER TABLE "riders" DROP COLUMN "kind";--> statement-breakpoint
DROP TYPE "public"."rider_kind";