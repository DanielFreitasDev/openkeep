CREATE TABLE "google_task_links" (
	"note_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"task_list_id" text NOT NULL,
	"task_id" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "google_task_links_note_id_user_id_pk" PRIMARY KEY("note_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "google_tasks_sync" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "google_task_links" ADD CONSTRAINT "google_task_links_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_task_links" ADD CONSTRAINT "google_task_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "google_task_links_user_idx" ON "google_task_links" USING btree ("user_id");