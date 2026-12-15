ALTER TABLE "projects" ADD COLUMN "cover_mime" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "cover_version" integer DEFAULT 0 NOT NULL;