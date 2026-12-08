import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
	teacherActivityOrigins,
	teacherActivityOutcomes,
	type TeacherActivityAction
} from '../../domain/teacher-activity.js';
import { user } from './auth.schema.js';

export const teacherActivity = sqliteTable(
	'teacher_activity',
	{
		receipt: text('receipt').primaryKey(),
		teacherId: text('teacher_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: teacherActivityOrigins }).notNull(),
		clientId: text('client_id'),
		grantId: text('grant_id'),
		action: text('action').$type<TeacherActivityAction>().notNull(),
		outcome: text('outcome', { enum: teacherActivityOutcomes }).notNull(),
		occurredAt: integer('occurred_at', { mode: 'timestamp_ms' }).notNull(),
		replayHash: text('replay_hash')
	},
	(table) => [
		index('teacher_activity_recent').on(table.teacherId, table.occurredAt),
		uniqueIndex('teacher_activity_receipt_match').on(table.teacherId, table.action, table.replayHash)
	]
);
