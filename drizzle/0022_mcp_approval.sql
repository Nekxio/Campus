CREATE TABLE `mcp_approval` (
	`challenge_hash` text PRIMARY KEY NOT NULL,
	`binding_hash` text NOT NULL,
	`impact_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`retain_until` integer NOT NULL,
	`state` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mcp_approval_retain_until` ON `mcp_approval` (`retain_until`);