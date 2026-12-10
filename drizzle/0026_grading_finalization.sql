CREATE TABLE `annual_grade_policy` (
	`academic_year` text PRIMARY KEY NOT NULL,
	`policy` text NOT NULL,
	`revision` integer NOT NULL,
	CONSTRAINT `annual_grade_policy_revision_positive` CHECK ("annual_grade_policy"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE `grade_finalization` (
	`context_id` text PRIMARY KEY NOT NULL REFERENCES `teaching_context`(`id`) ON DELETE cascade,
	`revision` integer NOT NULL,
	`finalized_at` integer,
	`engine` integer DEFAULT 1 NOT NULL,
	`rubric` text,
	CONSTRAINT `grade_finalization_revision_positive` CHECK ("grade_finalization"."revision" > 0),
	CONSTRAINT `grade_finalization_freeze_complete` CHECK (("grade_finalization"."finalized_at" IS NULL) = ("grade_finalization"."rubric" IS NULL))
);
--> statement-breakpoint
CREATE TABLE `finalized_student_grade` (
	`context_id` text NOT NULL REFERENCES `grade_finalization`(`context_id`) ON DELETE cascade,
	`student_id` text NOT NULL REFERENCES `student`(`id`) ON DELETE cascade,
	`name` text NOT NULL,
	`corrections` text NOT NULL,
	`calculation` text NOT NULL,
	PRIMARY KEY(`context_id`, `student_id`)
);
--> statement-breakpoint
CREATE INDEX `finalized_grade_student` ON `finalized_student_grade` (`student_id`);
--> statement-breakpoint
CREATE TABLE `grade_decision_receipt` (
	`context_id` text NOT NULL REFERENCES `grade_finalization`(`context_id`) ON DELETE cascade,
	`request_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`receipt` text NOT NULL,
	PRIMARY KEY(`context_id`, `request_id`)
);
--> statement-breakpoint
CREATE TABLE `grading_draft_receipt` (
	`context_id` text NOT NULL REFERENCES `teaching_context`(`id`) ON DELETE cascade,
	`student_id` text NOT NULL REFERENCES `student`(`id`) ON DELETE cascade,
	`field` text NOT NULL,
	`request_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`context_id`, `student_id`, `field`)
);
--> statement-breakpoint
CREATE INDEX `grading_draft_receipt_student` ON `grading_draft_receipt` (`student_id`);
