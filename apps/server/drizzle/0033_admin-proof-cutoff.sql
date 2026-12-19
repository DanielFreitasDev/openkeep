ALTER TABLE "instance_settings" ADD COLUMN "admin_proof_cutoff" timestamp with time zone;--> statement-breakpoint
-- The moment this release reached the instance (DECISIONS #68): ADMIN_EMAILS
-- accounts created before it keep the panel without a verified address. On a
-- fresh install this runs before any account exists, so it grandfathers nobody.
-- Written once: the row is created if missing, and an existing cutoff is never moved.
INSERT INTO "instance_settings" ("id", "admin_proof_cutoff") VALUES ('singleton', now())
ON CONFLICT ("id") DO UPDATE SET "admin_proof_cutoff" = COALESCE("instance_settings"."admin_proof_cutoff", now());
