PRAGMA foreign_keys=OFF;
--> statement-breakpoint
CREATE TABLE `__new_quiz_draft` (
	`id` text PRIMARY KEY NOT NULL,
	`module_id` text NOT NULL,
	`context_id` text NOT NULL,
	`lesson_id` text,
	`assessment_id` text,
	`line_id` text,
	`content` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`needs_review` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`module_id`) REFERENCES `module`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`lesson_id`) REFERENCES `lesson`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`context_id`,`module_id`) REFERENCES `teaching_context`(`id`,`module_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`assessment_id`,`module_id`) REFERENCES `assessment`(`id`,`module_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`line_id`,`assessment_id`) REFERENCES `rubric_line`(`id`,`assessment_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT `quiz_draft_revision_positive` CHECK (`revision` > 0),
	CONSTRAINT `quiz_draft_grading_pair` CHECK ((`assessment_id` IS NULL) = (`line_id` IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_quiz_draft` (id,module_id,context_id,lesson_id,assessment_id,line_id,content,revision,needs_review,created_at,archived)
SELECT id,module_id,context_id,lesson_id,assessment_id,line_id,content,revision,needs_review,created_at,archived FROM `quiz_draft`;
--> statement-breakpoint
DROP TABLE `quiz_draft`;
--> statement-breakpoint
ALTER TABLE `__new_quiz_draft` RENAME TO `quiz_draft`;
--> statement-breakpoint
CREATE UNIQUE INDEX `quiz_draft_scoring_line` ON `quiz_draft` (`context_id`,`line_id`);
--> statement-breakpoint
CREATE INDEX `quiz_draft_module` ON `quiz_draft` (`module_id`);
--> statement-breakpoint
PRAGMA foreign_keys=ON;
