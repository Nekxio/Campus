import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createDatabase } from '../db/index.js';
import { teacherActivity, user } from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { saveTeacherName } from '../auth/profile-data.js';
import {
	finishTeacherActivityCleanupScope,
	listTeacherActivity,
	recordTeacherActivity,
	withTeacherActivity
} from './activity.js';

let client: ReturnType<typeof createClient>;
let db: ReturnType<typeof createDatabase>;
let teacherId: string;
const otherTeacher = 'other-fictional-teacher';
const grantA = { kind: 'oauth' as const, teacherId: '', clientId: 'client-A', grantId: 'grant-A' };
const grantB = { kind: 'oauth' as const, teacherId: '', clientId: 'client-B', grantId: 'grant-B' };
const dayMs = 24 * 60 * 60 * 1000;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	teacherId = (await seedFoundationFixtures(db)).teacher;
	await db.insert(user).values({ id: otherTeacher, name: 'Other Demo', email: 'other@example.test', role: 'teacher' });
});
afterEach(() => client.close());

it('attributes a non-receipt write to its exact grant and never records a rolled-back or identical write', async () => {
	const saved = await withTeacherActivity({ ...grantA, teacherId }, () =>
		saveTeacherName(db, teacherId, { name: 'Private Test Name' })
	);
	await withTeacherActivity({ ...grantB, teacherId }, () =>
		saveTeacherName(db, teacherId, { name: 'Private Test Name' }, saved.revision)
	);
	await expect(
		db.transaction(async (tx) => {
			await saveTeacherName(tx, teacherId, { name: 'Uncommitted Demo' });
			throw new Error('fictional rollback');
		})
	).rejects.toThrow('fictional rollback');
	await saveTeacherName(db, teacherId, { name: 'Second private name' }, saved.revision);
	const history = await listTeacherActivity(db, teacherId);
	expect(history).toHaveLength(2);
	expect(history).toEqual(
		expect.arrayContaining([
			{
				kind: 'oauth',
				clientId: 'client-A',
				grantId: 'grant-A',
				action: 'update_teacher_profile',
				outcome: 'succeeded',
				occurredAt: expect.any(String),
				receipt: expect.any(String)
			},
			{
				kind: 'teacher',
				clientId: null,
				grantId: null,
				action: 'update_teacher_profile',
				outcome: 'succeeded',
				occurredAt: expect.any(String),
				receipt: expect.any(String)
			}
		])
	);
	expect(JSON.stringify(history)).not.toMatch(/Private Test Name|Uncommitted|Second private name|example\.test/);
	expect(await listTeacherActivity(db, teacherId, { grantId: grantA.grantId })).toHaveLength(1);
	expect(await listTeacherActivity(db, teacherId, { grantId: grantB.grantId })).toEqual([]);
	expect(await listTeacherActivity(db, otherTeacher)).toEqual([]);
});

it('prunes at 30 days on reads and writes and keeps the attribution of the first matching receipt', async () => {
	const at = new Date('2026-11-18T12:00:00Z');
	const log = (
		principal: typeof grantA,
		action: 'decide_publication' | 'decide_annual_year',
		receiptKey: string,
		now: Date
	) =>
		withTeacherActivity({ ...principal, teacherId }, () =>
			db.transaction((tx) => recordTeacherActivity(tx, action, { receiptKey, now }))
		);
	await log(grantA, 'decide_publication', 'fictional-receipt-A', at);
	await log(grantB, 'decide_publication', 'fictional-receipt-A', new Date(+at + dayMs));
	await log(grantB, 'decide_annual_year', 'fictional-receipt-B', new Date(+at + 29 * dayMs));
	expect(await listTeacherActivity(db, teacherId, { now: new Date(+at + 29 * dayMs) })).toMatchObject([
		{ action: 'decide_annual_year', clientId: 'client-B' },
		{ action: 'decide_publication', clientId: 'client-A' }
	]);
	expect(await listTeacherActivity(db, teacherId, { now: new Date(+at + 30 * dayMs) })).toMatchObject([
		{ action: 'decide_annual_year', clientId: 'client-B' }
	]);
	await log(grantB, 'decide_publication', 'fictional-receipt-C', new Date(+at + 59 * dayMs));
	expect(await listTeacherActivity(db, teacherId, { now: new Date(+at + 59 * dayMs) })).toMatchObject([
		{ action: 'decide_publication', clientId: 'client-B' }
	]);
	expect(await db.select().from(teacherActivity)).toHaveLength(1);
});

const seedRecentActivity = async (count: number, occurredAt: Date) => {
	for (let start = 0; start < count; start += 100) {
		await db.insert(teacherActivity).values(
			Array.from({ length: Math.min(count - start, 100) }, (_, index) => ({
				teacherId,
				receipt: `fixture-${String(start + index).padStart(3, '0')}`,
				kind: 'oauth' as const,
				clientId: grantA.clientId,
				grantId: grantA.grantId,
				action: 'update_teacher_profile' as const,
				outcome: 'succeeded' as const,
				occurredAt
			}))
		);
	}
};

it('prunes an existing history by timestamp and receipt across grants without touching another teacher', async () => {
	const now = new Date('2026-11-18T12:00:00Z');
	await seedRecentActivity(501, now);
	await db.insert(teacherActivity).values({
		teacherId: otherTeacher,
		receipt: 'other-teacher-fixture',
		kind: 'teacher',
		action: 'update_teacher_profile',
		outcome: 'succeeded',
		occurredAt: new Date(+now - 31 * dayMs)
	});

	expect(await listTeacherActivity(db, teacherId, { grantId: grantB.grantId, now })).toEqual([]);
	const retained = await db.select().from(teacherActivity).where(eq(teacherActivity.teacherId, teacherId));
	expect(retained).toHaveLength(500);
	expect(retained.map((row) => row.receipt)).not.toContain('fixture-000');
	expect(await listTeacherActivity(db, teacherId, { grantId: grantA.grantId, now })).toMatchObject(
		Array.from({ length: 50 }, (_, index) => ({ receipt: `fixture-${500 - index}` }))
	);
	expect(await db.select().from(teacherActivity).where(eq(teacherActivity.teacherId, otherTeacher))).toHaveLength(1);
});

it('bounds native batches and transaction writes while retaining original grant attribution and pending completion', async () => {
	const at = new Date('2026-11-18T12:00:00Z');
	const now = new Date(+at + 1);
	await seedRecentActivity(500, at);
	const command = {
		now,
		occurredAt: now,
		receiptKey: 'fixture-close-command',
		cleanupScope: 'fixture-quiz-room',
		outcome: 'cleanup_pending' as const
	};
	await withTeacherActivity({ ...grantA, teacherId }, () => recordTeacherActivity(db, 'command_quiz_room', command));
	const afterBatch = await db.select().from(teacherActivity).where(eq(teacherActivity.teacherId, teacherId));
	expect(afterBatch).toHaveLength(500);
	expect(afterBatch.map((row) => row.receipt)).not.toContain('fixture-000');

	await withTeacherActivity({ ...grantB, teacherId }, () =>
		db.transaction((tx) =>
			recordTeacherActivity(tx, 'command_quiz_room', {
				...command,
				receiptKey: 'fixture-earlier-command',
				occurredAt: new Date(+at - 1)
			})
		)
	);
	expect(await db.select().from(teacherActivity).where(eq(teacherActivity.teacherId, teacherId))).toEqual(afterBatch);

	await expect(
		db.transaction(async (tx) => {
			await recordTeacherActivity(tx, 'update_teacher_profile', { teacherId, now: new Date(+now + 1) });
			throw new Error('fictional rollback at retention limit');
		})
	).rejects.toThrow('fictional rollback at retention limit');
	expect(await db.select().from(teacherActivity).where(eq(teacherActivity.teacherId, teacherId))).toEqual(afterBatch);

	await withTeacherActivity({ ...grantB, teacherId }, () =>
		db.transaction((tx) => recordTeacherActivity(tx, 'command_quiz_room', command))
	);
	expect(await db.select().from(teacherActivity).where(eq(teacherActivity.teacherId, teacherId))).toEqual(afterBatch);
	await finishTeacherActivityCleanupScope(db, teacherId, 'command_quiz_room', command.cleanupScope);
	expect(await listTeacherActivity(db, teacherId, { grantId: grantB.grantId, now })).toEqual([]);
	expect((await listTeacherActivity(db, teacherId, { grantId: grantA.grantId, now }))[0]).toMatchObject({
		receipt: afterBatch.find((row) => row.action === 'command_quiz_room')?.receipt,
		action: 'command_quiz_room',
		outcome: 'succeeded',
		occurredAt: now.toISOString()
	});
});
