CREATE TABLE `student_erasure` (
	`target` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`command_fingerprint` text NOT NULL,
	`pending_participant_id` text,
	`pending_room_ids` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`class_id`) REFERENCES `class`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `student_erasure_class` ON `student_erasure` (`class_id`);