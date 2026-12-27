CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"timestamp" timestamp DEFAULT now() NOT NULL,
	"user_id" integer,
	"actor_email" text DEFAULT '' NOT NULL,
	"actor_role" text DEFAULT '' NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text DEFAULT '' NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"ip_or_device" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_staff_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"course_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"assigned_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"instructor" text DEFAULT '' NOT NULL,
	"start_at" timestamp NOT NULL,
	"end_at" timestamp NOT NULL,
	"registration_deadline" timestamp,
	"location" text NOT NULL,
	"max_seats" integer NOT NULL,
	"registered_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"cover_image" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "courses_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "registrations" (
	"id" serial PRIMARY KEY NOT NULL,
	"reg_code" text NOT NULL,
	"user_id" integer NOT NULL,
	"course_id" integer NOT NULL,
	"applicant_name" text NOT NULL,
	"applicant_email" text NOT NULL,
	"applicant_phone" text NOT NULL,
	"company" text NOT NULL,
	"position" text NOT NULL,
	"attachment_url" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"pdpa_consent" boolean DEFAULT false NOT NULL,
	"pdpa_consent_at" timestamp,
	"status" text DEFAULT 'WAITING_VALIDATION' NOT NULL,
	"validation_summary" text DEFAULT '' NOT NULL,
	"email_status" text DEFAULT 'PENDING' NOT NULL,
	"email_retry_count" integer DEFAULT 0 NOT NULL,
	"email_last_error" text DEFAULT '' NOT NULL,
	"email_sent_at" timestamp,
	"reviewed_by" integer,
	"reviewed_at" timestamp,
	"review_note" text DEFAULT '' NOT NULL,
	"approved_by" integer,
	"approved_at" timestamp,
	"reject_reason" text DEFAULT '' NOT NULL,
	"qr_token" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "registrations_reg_code_unique" UNIQUE("reg_code")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"full_name" text DEFAULT '' NOT NULL,
	"email" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"position" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'USER' NOT NULL,
	"account_status" text DEFAULT 'ACTIVE' NOT NULL,
	"pdpa_consent" boolean DEFAULT false NOT NULL,
	"pdpa_consent_at" timestamp,
	"pdpa_consent_version" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_staff_assignments" ADD CONSTRAINT "course_staff_assignments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_staff_assignments" ADD CONSTRAINT "course_staff_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_timestamp_idx" ON "audit_logs" USING btree ("timestamp");--> statement-breakpoint
CREATE INDEX "audit_action_idx" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE UNIQUE INDEX "course_staff_unique_idx" ON "course_staff_assignments" USING btree ("course_id","user_id");--> statement-breakpoint
CREATE INDEX "reg_course_idx" ON "registrations" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "reg_user_idx" ON "registrations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reg_status_idx" ON "registrations" USING btree ("status");