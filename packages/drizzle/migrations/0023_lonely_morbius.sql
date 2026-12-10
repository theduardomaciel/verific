CREATE TABLE "certificate_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"status" text DEFAULT 'queued' NOT NULL,
	"filter" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"completed" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"zip_key" text,
	"error" text,
	"expires_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificate_export_items" (
	"export_id" uuid NOT NULL,
	"certificate_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificate_export_items_export_id_certificate_id_pk" PRIMARY KEY("export_id","certificate_id")
);
--> statement-breakpoint
ALTER TABLE "certificate_exports" ADD CONSTRAINT "certificate_exports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "certificate_exports" ADD CONSTRAINT "certificate_exports_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "certificate_export_items" ADD CONSTRAINT "certificate_export_items_export_id_certificate_exports_id_fk" FOREIGN KEY ("export_id") REFERENCES "public"."certificate_exports"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "certificate_export_items" ADD CONSTRAINT "certificate_export_items_certificate_id_event_certificates_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "public"."event_certificates"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "certificate_exports_project_created_idx" ON "certificate_exports" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "certificate_export_items_status_idx" ON "certificate_export_items" USING btree ("export_id","status");