-- Keep this expansion short: nullable or constant-default columns, and checks on the one recovery row.
-- The migrator builds the partial index organization_deletions_open_stop_index concurrently after
-- Drizzle commits.
SET LOCAL lock_timeout = '2s';
--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" DROP CONSTRAINT "organization_deletion_recovery_cursor_check";--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ALTER COLUMN "cursor" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletions" ADD COLUMN "stop_delete_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletions" ADD COLUMN "stop_sequence" integer;--> statement-breakpoint
ALTER TABLE "organization_deletions" ADD COLUMN "final_deletion_observed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_deletions" ADD COLUMN "final_sequence" integer;--> statement-breakpoint
ALTER TABLE "organization_deletions" ADD COLUMN "pending_scan_started_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "reconciliation_phase" text;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "reconciliation_cursor" text;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "full_scan_started_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "last_full_scan_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD CONSTRAINT "organization_deletion_recovery_reconciliation_check" CHECK (("organization_deletion_recovery"."reconciliation_phase" is null or "organization_deletion_recovery"."reconciliation_phase" in ('pending', 'lookup')) and ("organization_deletion_recovery"."reconciliation_cursor" is null or ("organization_deletion_recovery"."reconciliation_phase" is not null and char_length("organization_deletion_recovery"."reconciliation_cursor") between 1 and 1024)));--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD CONSTRAINT "organization_deletion_recovery_cursor_check" CHECK ("organization_deletion_recovery"."cursor" is null or char_length("organization_deletion_recovery"."cursor") between 1 and 1024);
