ALTER TABLE "note_members" ADD COLUMN "pending_share_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "follow_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "language" text;--> statement-breakpoint
CREATE INDEX "reminders_follow_up_idx" ON "reminders" USING btree ("follow_up_at") WHERE "reminders"."follow_up_at" is not null;