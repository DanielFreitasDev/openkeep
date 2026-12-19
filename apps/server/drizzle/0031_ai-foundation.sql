CREATE TABLE "note_embeddings" (
	"note_id" uuid PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"dims" integer NOT NULL,
	"content_hash" text NOT NULL,
	"embedding" "bytea" NOT NULL,
	"note_updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "note_embeddings_dims_check" CHECK ("note_embeddings"."dims" >= 0 and octet_length("note_embeddings"."embedding") = "note_embeddings"."dims" * 4)
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "ai_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "note_embeddings" ADD CONSTRAINT "note_embeddings_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;