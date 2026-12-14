ALTER TABLE "projects" ADD COLUMN "certification_sealed_at" timestamp (3) with time zone;--> statement-breakpoint
-- Backfill do selo: evento que já tem certificado emitido nasce selado, para
-- que um deploy não reabra silenciosamente as regras de quem já emitiu.
UPDATE "projects" AS p
SET "certification_sealed_at" = now()
WHERE
	p."certification_sealed_at" IS NULL
	AND EXISTS (
		SELECT 1
		FROM "event_certificates" AS c
		WHERE
			c."project_id" = p."id"
	);
