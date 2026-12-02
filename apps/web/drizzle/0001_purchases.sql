CREATE TYPE "public"."purchase_status" AS ENUM('PLANNED', 'ORDERED', 'RECEIVED', 'INVOICED');--> statement-breakpoint
CREATE TABLE "purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"task_id" uuid,
	"order" double precision DEFAULT 0 NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"date" date,
	"reference" text DEFAULT '' NOT NULL,
	"supplier" text DEFAULT '' NOT NULL,
	"status" "purchase_status" DEFAULT 'PLANNED' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "purchase_budget" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchases_project" ON "purchases" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "purchases_task" ON "purchases" USING btree ("task_id");