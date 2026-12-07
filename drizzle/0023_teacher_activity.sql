CREATE TABLE `teacher_activity` (
	`receipt` text PRIMARY KEY NOT NULL,
	`teacher_id` text NOT NULL,
	`kind` text NOT NULL,
	`client_id` text,
	`grant_id` text,
	`action` text NOT NULL,
	`outcome` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`replay_hash` text,
	FOREIGN KEY (`teacher_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `teacher_activity_recent` ON `teacher_activity` (`teacher_id`,`occurred_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `teacher_activity_receipt_match` ON `teacher_activity` (`teacher_id`,`action`,`replay_hash`);