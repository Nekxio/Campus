CREATE TABLE `quiz_email_consent` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`email` text NOT NULL,
	`token_hash` text,
	`version` text NOT NULL,
	`disclosure` text NOT NULL,
	`requested_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`confirmed_at` integer,
	`withdrawn_at` integer,
	`provider_id` text,
	FOREIGN KEY (`student_id`) REFERENCES `student`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_email_consent_token_hash_unique` ON `quiz_email_consent` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_email_consent_provider_id_unique` ON `quiz_email_consent` (`provider_id`);--> statement-breakpoint
CREATE INDEX `quiz_email_consent_student` ON `quiz_email_consent` (`student_id`);--> statement-breakpoint
CREATE INDEX `quiz_email_consent_expiry` ON `quiz_email_consent` (`expires_at`);--> statement-breakpoint
CREATE TABLE `quiz_email_contact` (
	`student_id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`email` text NOT NULL,
	`current_consent_id` text,
	`suppressed_at` integer,
	FOREIGN KEY (`student_id`) REFERENCES `student`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `class`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_email_class_address` ON `quiz_email_contact` (`class_id`,`email`);--> statement-breakpoint
CREATE TABLE `quiz_email_delivery` (
	`run_id` text NOT NULL,
	`student_id` text NOT NULL,
	`consent_id` text NOT NULL,
	`state` text NOT NULL,
	`provider_id` text,
	`payload_hash` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`run_id`, `student_id`),
	FOREIGN KEY (`run_id`) REFERENCES `quiz_run`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `student`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`consent_id`) REFERENCES `quiz_email_consent`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_email_delivery_provider_id_unique` ON `quiz_email_delivery` (`provider_id`);--> statement-breakpoint
CREATE INDEX `quiz_email_delivery_student` ON `quiz_email_delivery` (`student_id`);--> statement-breakpoint
CREATE TABLE `quiz_email_signup_link` (
	`class_id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`class_id`) REFERENCES `class`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_email_signup_link_token_hash_unique` ON `quiz_email_signup_link` (`token_hash`);