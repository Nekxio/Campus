CREATE TABLE `oral_observation` (
	`correction_id` text PRIMARY KEY NOT NULL,
	`content` text NOT NULL,
	FOREIGN KEY (`correction_id`) REFERENCES `correction`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `oral_receipt` (
	`teacher_id` text NOT NULL,
	`request_id` text NOT NULL,
	`context_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`receipt` text NOT NULL,
	PRIMARY KEY(`teacher_id`, `request_id`),
	FOREIGN KEY (`teacher_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`context_id`) REFERENCES `teaching_context`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oral_receipt_context` ON `oral_receipt` (`context_id`);--> statement-breakpoint
CREATE TABLE `oral_schedule` (
	`id` text PRIMARY KEY NOT NULL,
	`context_id` text NOT NULL,
	`module_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`context_id`,`module_id`) REFERENCES `teaching_context`(`id`,`module_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assessment_id`,`module_id`) REFERENCES `assessment`(`id`,`module_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "oral_schedule_revision_positive" CHECK("oral_schedule"."revision" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oral_schedule_context_assessment` ON `oral_schedule` (`context_id`,`assessment_id`);--> statement-breakpoint
CREATE TABLE `oral_session` (
	`id` text PRIMARY KEY NOT NULL,
	`schedule_id` text NOT NULL,
	`starts_at` integer NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`schedule_id`) REFERENCES `oral_schedule`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oral_session_schedule` ON `oral_session` (`schedule_id`,`position`);--> statement-breakpoint
CREATE TABLE `oral_slot_member` (
	`slot_id` text NOT NULL,
	`student_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`slot_id`, `student_id`),
	FOREIGN KEY (`slot_id`) REFERENCES `oral_slot`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `student`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oral_slot_member_student` ON `oral_slot_member` (`student_id`);--> statement-breakpoint
CREATE TABLE `oral_slot` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`postponed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `oral_session`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "oral_slot_duration" CHECK("oral_slot"."duration_minutes" between 1 and 1440)
);
--> statement-breakpoint
CREATE INDEX `oral_slot_session` ON `oral_slot` (`session_id`,`position`);