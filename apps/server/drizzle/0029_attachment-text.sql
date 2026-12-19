ALTER TABLE "attachments" ADD COLUMN "text" text;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "text_status" text;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "text_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "search_tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('openkeep', coalesce(text, '')), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "attachments_search_idx" ON "attachments" USING gin ("search_tsv");--> statement-breakpoint
CREATE INDEX "attachments_text_backlog_idx" ON "attachments" USING btree ("created_at") WHERE "attachments"."text_status" is null and "attachments"."kind" in ('image', 'audio');--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_text_status_check" CHECK ("attachments"."text_status" in ('pending', 'done', 'failed', 'removed'));--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_text_len_check" CHECK (char_length("attachments"."text") <= 20000);