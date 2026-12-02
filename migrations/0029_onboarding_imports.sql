CREATE TABLE "import_report_rows" (
	"organization_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"source_ref" text NOT NULL,
	"line" integer,
	"outcome" text NOT NULL,
	"code" text,
	"task_key" text,
	CONSTRAINT "import_report_rows_pkey" PRIMARY KEY("organization_id","import_id","position"),
	CONSTRAINT "import_report_rows_outcome_check" CHECK ("import_report_rows"."outcome" in ('created', 'adjusted', 'skipped')),
	CONSTRAINT "import_report_rows_code_check" CHECK (("import_report_rows"."code" is null) = ("import_report_rows"."outcome" = 'created') and ("import_report_rows"."task_key" is null) = ("import_report_rows"."outcome" = 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "import_report_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_report_rows" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_uploads" (
	"organization_id" uuid NOT NULL,
	"id" uuid DEFAULT uuidv7() NOT NULL,
	"created_by" uuid NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"import_id" uuid,
	CONSTRAINT "import_uploads_pkey" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "import_uploads_source_check" CHECK ("import_uploads"."source" in ('trello', 'jira', 'csv')),
	CONSTRAINT "import_uploads_content_type_check" CHECK ("import_uploads"."content_type" in ('application/json', 'text/csv')),
	CONSTRAINT "import_uploads_size_check" CHECK ("import_uploads"."size_bytes" between 1 and 20971520),
	CONSTRAINT "import_uploads_file_name_check" CHECK (char_length("import_uploads"."file_name") between 5 and 255)
);
--> statement-breakpoint
ALTER TABLE "import_uploads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_uploads" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "imports" (
	"organization_id" uuid NOT NULL,
	"id" uuid DEFAULT uuidv7() NOT NULL,
	"created_by" uuid NOT NULL,
	"upload_id" uuid NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"space_id" uuid NOT NULL,
	"time_zone" text NOT NULL,
	"date_order" text NOT NULL,
	"status" text NOT NULL,
	"analysis" jsonb,
	"column_fields" jsonb,
	"analysis_generation" integer DEFAULT 1 NOT NULL,
	"mapping" jsonb,
	"progress_done" integer,
	"progress_total" integer,
	"result" jsonb,
	"failure" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"phase_deadline" timestamp (3) with time zone NOT NULL,
	"ready_deadline" timestamp (3) with time zone,
	"ended_at" timestamp (3) with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "imports_pkey" PRIMARY KEY("organization_id","id"),
	CONSTRAINT "imports_source_check" CHECK ("imports"."source" in ('trello', 'jira', 'csv')),
	CONSTRAINT "imports_date_order_check" CHECK ("imports"."date_order" in ('day-first', 'month-first')),
	CONSTRAINT "imports_status_check" CHECK ("imports"."status" in ('analyzing', 'ready', 'queued', 'running', 'completed', 'failed', 'cancelled', 'expired')),
	CONSTRAINT "imports_ended_check" CHECK (("imports"."ended_at" is null) = ("imports"."status" in ('analyzing', 'ready', 'queued', 'running'))),
	CONSTRAINT "imports_progress_check" CHECK (("imports"."progress_done" is null) = ("imports"."progress_total" is null) and ("imports"."progress_done" is null or "imports"."progress_done" between 0 and "imports"."progress_total")),
	CONSTRAINT "imports_version_check" CHECK ("imports"."version" >= 1 and "imports"."analysis_generation" >= 1)
);
--> statement-breakpoint
ALTER TABLE "imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "imports" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_report_rows" ADD CONSTRAINT "import_report_rows_import_fkey" FOREIGN KEY ("organization_id","import_id") REFERENCES "public"."imports"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_uploads_creator_index" ON "import_uploads" USING btree ("organization_id","created_by","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "imports_upload_index" ON "imports" USING btree ("organization_id","upload_id");--> statement-breakpoint
CREATE UNIQUE INDEX "imports_active_index" ON "imports" USING btree ("organization_id","created_by") WHERE "imports"."status" in ('analyzing', 'ready', 'queued', 'running');--> statement-breakpoint
CREATE INDEX "imports_page_index" ON "imports" USING btree ("organization_id","created_by","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE POLICY "import_report_rows_organization_isolation" ON "import_report_rows" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
CREATE POLICY "import_uploads_organization_isolation" ON "import_uploads" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
CREATE POLICY "imports_organization_isolation" ON "imports" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');