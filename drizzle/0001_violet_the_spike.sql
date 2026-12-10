CREATE TABLE "workout_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"futbolista_id" uuid NOT NULL,
	"exercise_id" varchar(80) NOT NULL,
	"exercise_name" varchar(160) NOT NULL,
	"set_number" integer DEFAULT 1 NOT NULL,
	"prescribed_weight_kg" numeric(6, 2),
	"prescribed_reps" varchar(32),
	"completed_weight_kg" numeric(6, 2) DEFAULT '0' NOT NULL,
	"completed_reps" integer DEFAULT 0 NOT NULL,
	"completed_minutes" numeric(6, 2),
	"completed_distance_km" numeric(6, 2),
	"is_bodyweight_only" boolean DEFAULT false NOT NULL,
	"rpe" numeric(3, 1),
	"is_pr" boolean DEFAULT false NOT NULL,
	"notes" text,
	"idempotency_key" varchar(120),
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_futbolista_id_futbolistas_id_fk" FOREIGN KEY ("futbolista_id") REFERENCES "public"."futbolistas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_workout_sets_fid_date" ON "workout_sets" USING btree ("futbolista_id","completed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_workout_sets_idempotency" ON "workout_sets" USING btree ("futbolista_id","idempotency_key");