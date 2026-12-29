CREATE TABLE `__new_public_module_link` (
	`id` text PRIMARY KEY NOT NULL,
	`module_id` text NOT NULL,
	`context_id` text NOT NULL,
	`published_context_id` text,
	`enabled` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`module_id`) REFERENCES `module`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`context_id`,`module_id`) REFERENCES `teaching_context`(`id`,`module_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`published_context_id`,`module_id`) REFERENCES `teaching_context`(`id`,`module_id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
-- libSQL suspends foreign keys during migration. Fail the copy on any mismatched context.
INSERT INTO `__new_public_module_link` (`id`, `module_id`, `context_id`, `published_context_id`, `enabled`)
SELECT link.id,
	CASE WHEN current_context.id IS NOT NULL AND (link.published_context_id IS NULL OR published_context.id IS NOT NULL)
		THEN link.module_id
	END,
	link.context_id, link.published_context_id, link.enabled
FROM public_module_link AS link
LEFT JOIN teaching_context AS current_context
	ON current_context.id = link.context_id AND current_context.module_id = link.module_id
LEFT JOIN teaching_context AS published_context
	ON published_context.id = link.published_context_id AND published_context.module_id = link.module_id;
--> statement-breakpoint
DROP TABLE `public_module_link`;--> statement-breakpoint
ALTER TABLE `__new_public_module_link` RENAME TO `public_module_link`;--> statement-breakpoint
CREATE UNIQUE INDEX `public_module_current_unique` ON `public_module_link` (`context_id`);
