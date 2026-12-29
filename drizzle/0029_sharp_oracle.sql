ALTER TABLE `quiz_email_consent` ADD `suppressed_at` integer;--> statement-breakpoint
CREATE INDEX `quiz_email_consent_address` ON `quiz_email_consent` (`email`);