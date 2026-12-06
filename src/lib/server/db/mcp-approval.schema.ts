import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const mcpApprovals = sqliteTable(
	'mcp_approval',
	{
		challengeHash: text('challenge_hash').primaryKey(),
		bindingHash: text('binding_hash').notNull(),
		impactHash: text('impact_hash').notNull(),
		expiresAt: integer('expires_at').notNull(),
		retainUntil: integer('retain_until').notNull(),
		state: text('state', { enum: ['pending', 'claimed', 'completed', 'cancelled'] }).notNull()
	},
	(table) => [index('mcp_approval_retain_until').on(table.retainUntil)]
);
