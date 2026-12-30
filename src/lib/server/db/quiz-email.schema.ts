import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { classes, students } from './teaching.schema.js';
import { quizRuns } from './quiz.schema.js';

export const quizEmailSuppressions = sqliteTable('quiz_email_suppression', {
	email: text('email').primaryKey(),
	suppressedAt: integer('suppressed_at').notNull()
});

export const quizEmailContacts = sqliteTable(
	'quiz_email_contact',
	{
		studentId: text('student_id')
			.primaryKey()
			.references(() => students.id, { onDelete: 'cascade' }),
		classId: text('class_id')
			.notNull()
			.references(() => classes.id, { onDelete: 'cascade' }),
		email: text('email').notNull(),
		currentConsentId: text('current_consent_id'),
		suppressedAt: integer('suppressed_at')
	},
	(table) => [uniqueIndex('quiz_email_class_address').on(table.classId, table.email)]
);

export const quizEmailConsents = sqliteTable(
	'quiz_email_consent',
	{
		id: text('id').primaryKey(),
		studentId: text('student_id')
			.notNull()
			.references(() => students.id, { onDelete: 'cascade' }),
		email: text('email').notNull(),
		tokenHash: text('token_hash').unique(),
		version: text('version').notNull(),
		disclosure: text('disclosure').notNull(),
		requestedAt: integer('requested_at').notNull(),
		expiresAt: integer('expires_at').notNull(),
		confirmedAt: integer('confirmed_at'),
		withdrawnAt: integer('withdrawn_at'),
		suppressedAt: integer('suppressed_at'),
		providerId: text('provider_id').unique()
	},
	(table) => [
		index('quiz_email_consent_student').on(table.studentId),
		index('quiz_email_consent_expiry').on(table.expiresAt),
		index('quiz_email_consent_address').on(table.email)
	]
);

export const quizEmailSignupLinks = sqliteTable('quiz_email_signup_link', {
	classId: text('class_id')
		.primaryKey()
		.references(() => classes.id, { onDelete: 'cascade' }),
	tokenHash: text('token_hash').notNull().unique(),
	expiresAt: integer('expires_at').notNull()
});

export const quizEmailRequests = sqliteTable(
	'quiz_email_request',
	{
		id: text('id').primaryKey(),
		classId: text('class_id')
			.notNull()
			.references(() => classes.id, { onDelete: 'cascade' }),
		email: text('email').notNull(),
		version: text('version').notNull(),
		disclosure: text('disclosure').notNull(),
		requestedAt: integer('requested_at').notNull()
	},
	(table) => [uniqueIndex('quiz_email_request_class_address').on(table.classId, table.email)]
);

export const quizEmailDeliveries = sqliteTable(
	'quiz_email_delivery',
	{
		runId: text('run_id')
			.notNull()
			.references(() => quizRuns.id, { onDelete: 'cascade' }),
		studentId: text('student_id')
			.notNull()
			.references(() => students.id, { onDelete: 'cascade' }),
		consentId: text('consent_id')
			.notNull()
			.references(() => quizEmailConsents.id, { onDelete: 'cascade' }),
		state: text('state', {
			enum: ['pending', 'accepted', 'sent', 'delivered', 'failed', 'quota', 'bounced', 'complained', 'suppressed']
		}).notNull(),
		providerId: text('provider_id').unique(),
		payloadHash: text('payload_hash'),
		createdAt: integer('created_at').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.runId, table.studentId] }),
		index('quiz_email_delivery_student').on(table.studentId)
	]
);
