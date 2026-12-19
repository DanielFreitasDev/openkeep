CREATE TABLE "note_keep_sharees" (
	"note_id" uuid NOT NULL,
	"email" text NOT NULL,
	"keep_type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "note_keep_sharees_note_id_email_pk" PRIMARY KEY("note_id","email"),
	CONSTRAINT "note_keep_sharees_email_len_check" CHECK (char_length("note_keep_sharees"."email") <= 320)
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "error_reports" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "note_keep_sharees" ADD CONSTRAINT "note_keep_sharees_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;