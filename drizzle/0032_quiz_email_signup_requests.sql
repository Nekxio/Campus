CREATE TABLE `quiz_email_request` (
	`id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`email` text NOT NULL,
	`version` text NOT NULL,
	`disclosure` text NOT NULL,
	`requested_at` integer NOT NULL,
	FOREIGN KEY (`class_id`) REFERENCES `class`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_email_request_class_address` ON `quiz_email_request` (`class_id`,`email`);