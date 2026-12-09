import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, primaryKey, index, check } from 'drizzle-orm/sqlite-core';
import { students, teachingContexts } from './teaching.schema.js';
import type { GradePolicy, GradeDecisionReceipt } from '../../domain/grade-policy.js';
import type { RubricData, CorrectionRecord } from '../../domain/grading.js';
import type { StudentCalculation } from '../../domain/grade-calculation.js';

export const annualGradePolicies = sqliteTable(
	'annual_grade_policy',
	{
		academicYear: text('academic_year').primaryKey(),
		policy: text('policy', { mode: 'json' }).$type<GradePolicy>().notNull(),
		revision: integer('revision').notNull()
	},
	(table) => [check('annual_grade_policy_revision_positive', sql`${table.revision} > 0`)]
);

export const gradeFinalizations = sqliteTable(
	'grade_finalization',
	{
		contextId: text('context_id')
			.primaryKey()
			.references(() => teachingContexts.id, { onDelete: 'cascade' }),
		revision: integer('revision').notNull(),
		finalizedAt: integer('finalized_at', { mode: 'timestamp_ms' }),
		engine: integer('engine').notNull().default(1),
		rubric: text('rubric', { mode: 'json' }).$type<RubricData>()
	},
	(table) => [
		check('grade_finalization_revision_positive', sql`${table.revision} > 0`),
		check('grade_finalization_freeze_complete', sql`(${table.finalizedAt} IS NULL) = (${table.rubric} IS NULL)`)
	]
);

export const finalizedStudentGrades = sqliteTable(
	'finalized_student_grade',
	{
		contextId: text('context_id')
			.notNull()
			.references(() => gradeFinalizations.contextId, { onDelete: 'cascade' }),
		studentId: text('student_id')
			.notNull()
			.references(() => students.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		corrections: text('corrections', { mode: 'json' }).$type<Omit<CorrectionRecord, 'submissionUrl'>[]>().notNull(),
		calculation: text('calculation', { mode: 'json' }).$type<StudentCalculation>().notNull()
	},
	(table) => [
		primaryKey({ columns: [table.contextId, table.studentId] }),
		index('finalized_grade_student').on(table.studentId)
	]
);

export const gradeDecisionReceipts = sqliteTable(
	'grade_decision_receipt',
	{
		contextId: text('context_id')
			.notNull()
			.references(() => gradeFinalizations.contextId, { onDelete: 'cascade' }),
		requestId: text('request_id').notNull(),
		fingerprint: text('fingerprint').notNull(),
		receipt: text('receipt', { mode: 'json' }).$type<GradeDecisionReceipt>().notNull()
	},
	(table) => [primaryKey({ columns: [table.contextId, table.requestId] })]
);

export const gradingDraftReceipts = sqliteTable(
	'grading_draft_receipt',
	{
		contextId: text('context_id')
			.notNull()
			.references(() => teachingContexts.id, { onDelete: 'cascade' }),
		studentId: text('student_id')
			.notNull()
			.references(() => students.id, { onDelete: 'cascade' }),
		field: text('field').notNull(),
		requestId: text('request_id').notNull(),
		fingerprint: text('fingerprint').notNull(),
		revision: integer('revision').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.contextId, table.studentId, table.field] }),
		index('grading_draft_receipt_student').on(table.studentId)
	]
);
