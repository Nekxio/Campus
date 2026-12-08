import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, foreignKey, primaryKey, uniqueIndex, index, check } from 'drizzle-orm/sqlite-core';
import { assessments, corrections, students, teachingContexts } from './teaching.schema.js';
import { user } from './auth.schema.js';
import type { OralGradeReceipt, OralScheduleReceipt } from '../../domain/oral-defense.js';

export const oralObservations = sqliteTable('oral_observation', {
	correctionId: text('correction_id')
		.primaryKey()
		.references(() => corrections.id, { onDelete: 'cascade' }),
	content: text('content').notNull()
});
export const oralSchedules = sqliteTable(
	'oral_schedule',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		contextId: text('context_id').notNull(),
		moduleId: text('module_id').notNull(),
		assessmentId: text('assessment_id').notNull(),
		revision: integer('revision').notNull().default(1)
	},
	(t) => [
		uniqueIndex('oral_schedule_context_assessment').on(t.contextId, t.assessmentId),
		foreignKey({
			columns: [t.contextId, t.moduleId],
			foreignColumns: [teachingContexts.id, teachingContexts.moduleId]
		}).onDelete('cascade'),
		foreignKey({
			columns: [t.assessmentId, t.moduleId],
			foreignColumns: [assessments.id, assessments.moduleId]
		}).onDelete('cascade'),
		check('oral_schedule_revision_positive', sql`${t.revision} > 0`)
	]
);
export const oralSessions = sqliteTable(
	'oral_session',
	{
		id: text('id').primaryKey(),
		scheduleId: text('schedule_id')
			.notNull()
			.references(() => oralSchedules.id, { onDelete: 'cascade' }),
		startsAt: integer('starts_at', { mode: 'timestamp_ms' }).notNull(),
		position: integer('position').notNull()
	},
	(t) => [index('oral_session_schedule').on(t.scheduleId, t.position)]
);
export const oralSlots = sqliteTable(
	'oral_slot',
	{
		id: text('id').primaryKey(),
		sessionId: text('session_id')
			.notNull()
			.references(() => oralSessions.id, { onDelete: 'cascade' }),
		position: integer('position').notNull(),
		kind: text('kind', { enum: ['passage', 'break'] }).notNull(),
		durationMinutes: integer('duration_minutes').notNull(),
		postponed: integer('postponed', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [
		index('oral_slot_session').on(t.sessionId, t.position),
		check('oral_slot_duration', sql`${t.durationMinutes} between 1 and 1440`)
	]
);
export const oralSlotMembers = sqliteTable(
	'oral_slot_member',
	{
		slotId: text('slot_id')
			.notNull()
			.references(() => oralSlots.id, { onDelete: 'cascade' }),
		studentId: text('student_id')
			.notNull()
			.references(() => students.id, { onDelete: 'cascade' }),
		position: integer('position').notNull()
	},
	(t) => [primaryKey({ columns: [t.slotId, t.studentId] }), index('oral_slot_member_student').on(t.studentId)]
);
export const oralReceipts = sqliteTable(
	'oral_receipt',
	{
		teacherId: text('teacher_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		requestId: text('request_id').notNull(),
		contextId: text('context_id')
			.notNull()
			.references(() => teachingContexts.id, { onDelete: 'cascade' }),
		fingerprint: text('fingerprint').notNull(),
		receipt: text('receipt', { mode: 'json' }).$type<OralGradeReceipt | OralScheduleReceipt>().notNull()
	},
	(t) => [primaryKey({ columns: [t.teacherId, t.requestId] }), index('oral_receipt_context').on(t.contextId)]
);
