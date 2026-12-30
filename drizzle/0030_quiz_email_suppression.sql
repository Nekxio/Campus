CREATE TABLE `quiz_email_suppression` (
	`email` text PRIMARY KEY NOT NULL,
	`suppressed_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `quiz_email_suppression` (`email`, `suppressed_at`)
SELECT lower(trim(`email`)), min(`suppressed_at`)
FROM (
	SELECT `email`, `suppressed_at` FROM `quiz_email_consent` WHERE `suppressed_at` IS NOT NULL
	UNION ALL
	SELECT `email`, `suppressed_at` FROM `quiz_email_contact` WHERE `suppressed_at` IS NOT NULL
)
GROUP BY lower(trim(`email`));
