-- Remove the legacy certificate/template tables. They were never wired to
-- runtime code and were confirmed empty by the owner before this migration.
-- `event_certificates` and `document_templates` are the current model.
DROP TABLE IF EXISTS "certificates";--> statement-breakpoint
DROP TABLE IF EXISTS "templates";
