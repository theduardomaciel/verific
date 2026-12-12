CREATE TABLE "signature_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"type" text NOT NULL,
	"ip" text,
	"user_agent" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"prev_hash" text NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signature_handoffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"device_secret_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"claimed_at" timestamp (3) with time zone,
	"consumed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signature_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"signer_name" text NOT NULL,
	"signer_title" text,
	"signer_email" text NOT NULL,
	"signer_cpf" text,
	"signer_user_id" uuid,
	"signer_role" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"token_version" integer DEFAULT 0 NOT NULL,
	"token_expires_at" timestamp (3) with time zone,
	"otp_hash" text,
	"otp_expires_at" timestamp (3) with time zone,
	"otp_attempts" integer DEFAULT 0 NOT NULL,
	"auth_method" text,
	"authenticated_at" timestamp (3) with time zone,
	"sent_at" timestamp (3) with time zone,
	"first_viewed_at" timestamp (3) with time zone,
	"bound_fingerprint" text,
	"signed_at" timestamp (3) with time zone,
	"declined_at" timestamp (3) with time zone,
	"decline_reason" text,
	"signature_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_certificates" ADD COLUMN "pdf_sha256" text;--> statement-breakpoint
ALTER TABLE "event_certificates" ADD COLUMN "sealed_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "event_certificates" ADD COLUMN "seal_kind" text;--> statement-breakpoint
ALTER TABLE "event_certificates" ADD COLUMN "seal_warnings" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "event_signatures" ADD COLUMN "origin" text DEFAULT 'organizer' NOT NULL;--> statement-breakpoint
ALTER TABLE "signature_evidence" ADD CONSTRAINT "signature_evidence_request_id_signature_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."signature_requests"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "signature_handoffs" ADD CONSTRAINT "signature_handoffs_request_id_signature_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."signature_requests"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_signer_user_id_users_id_fk" FOREIGN KEY ("signer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_signature_id_event_signatures_id_fk" FOREIGN KEY ("signature_id") REFERENCES "public"."event_signatures"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "signature_evidence_request_seq_unique" ON "signature_evidence" USING btree ("request_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "signature_handoffs_code_hash_unique" ON "signature_handoffs" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "signature_handoffs_request_status_idx" ON "signature_handoffs" USING btree ("request_id","status");--> statement-breakpoint
CREATE INDEX "signature_requests_project_status_idx" ON "signature_requests" USING btree ("project_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "signature_requests_live_unique" ON "signature_requests" USING btree ("project_id","signer_email") WHERE status in ('pending', 'sent', 'viewed', 'authenticated');