ALTER TABLE `module_publication` ADD `continuous` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `module_publication` ADD `previous_snapshot` text;
