ALTER TABLE "organization_deletion_recovery" DROP CONSTRAINT "organization_deletion_recovery_cursor_check";--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ALTER COLUMN "cursor" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletions" ADD COLUMN "stop_delete_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "full_scan_started_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "last_full_scan_at" timestamp (3) with time zone;--> statement-breakpoint
CREATE INDEX "organization_deletions_stop_delete_at_index" ON "organization_deletions" USING btree ("stop_delete_at","organization_id") WHERE "organization_deletions"."stop_delete_at" is not null;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD CONSTRAINT "organization_deletion_recovery_cursor_check" CHECK ("organization_deletion_recovery"."cursor" is null or char_length("organization_deletion_recovery"."cursor") between 1 and 1024);