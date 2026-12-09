import { listTeacherActivity, withTeacherActivity } from '../mcp/activity.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import * as t from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { decideAnnualYear, getAnnualData, resumeAnnualQuizCleanup } from './annual.js';
import { changeStudent } from './service.js';
import { studentErasureTarget } from './student-erasure.js';
import type { AnnualAction } from '../../domain/annual.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;
let quizId: string;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
	const groupId = crypto.randomUUID();
	const lineId = crypto.randomUUID();
	const optionId = crypto.randomUUID();
	quizId = crypto.randomUUID();
	await db.insert(t.rubricGroups).values({ id: groupId, assessmentId: ids.quiz, title: 'Quiz' });
	await db
		.insert(t.rubricLines)
		.values({ id: lineId, groupId, assessmentId: ids.quiz, label: 'Native quiz', maxPoints: 1 });
	await db.insert(t.quizDrafts).values({
		id: quizId,
		moduleId: ids.module,
		contextId: ids.currentContext,
		assessmentId: ids.quiz,
		lineId,
		content: {
			version: 1,
			title: 'Fictional annual quiz',
			durationSeconds: 60,
			questions: [
				{
					id: crypto.randomUUID(),
					type: 'single',
					prompt: 'Fictional question',
					code: '',
					codeLanguage: '',
					options: [
						{ id: optionId, text: 'Correct' },
						{ id: crypto.randomUUID(), text: 'Incorrect' }
					],
					correctOptionIds: [optionId]
				}
			]
		}
	});
});

afterEach(() => client.close());

const run = async (
	status: 'lobby' | 'running' | 'closed',
	contextId = ids.currentContext,
	sourceRunId: string | null = null
) => {
	const id = crypto.randomUUID();
	await db.insert(t.quizRuns).values({ id, quizId, contextId, teacherId: ids.teacher, status, sourceRunId });
	return id;
};
const action = async (kind: AnnualAction['action'], year = '2026-2027'): Promise<AnnualAction> => {
	const { selected } = await getAnnualData(db, ids.teacher, year);
	return {
		academicYear: year,
		action: kind,
		reviewToken: selected!.reviewToken,
		requestId: crypto.randomUUID(),
		typedYear: kind === 'purge' ? year : '',
		pdfsKept: kind === 'purge',
		...(kind === 'purge'
			? {
					moduleChoices: [...new Set(selected!.contexts.map((context) => context.moduleId))].map((moduleId) => ({
						moduleId,
						decision: 'pause' as const
					}))
				}
			: {})
	};
};

describe('Annual quiz lifecycle boundaries', () => {
	it.each(['lobby', 'running'] as const)(
		'blocks archive and purge while a quiz is %s, even with a claimed cleanup proof',
		async (status) => {
			await run(status);
			const purgeQuizRun = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
			for (const kind of ['archive', 'purge'] as const)
				await expect(decideAnnualYear(db, ids.teacher, await action(kind), { purgeQuizRun })).rejects.toMatchObject({
					status: 409,
					body: { message: expect.stringContaining('quiz') }
				});
			expect(await db.select().from(t.academicYears)).toHaveLength(0);
			expect(await db.select().from(t.students).where(eq(t.students.classId, ids.currentClass))).toHaveLength(12);
			expect(await db.select().from(t.quizRuns)).toHaveLength(1);
			expect(purgeQuizRun).not.toHaveBeenCalled();
		}
	);

	it('allows read-only archive of closed quizzes without deleting their index or requiring a DO cleanup', async () => {
		const runId = await run('closed');
		await decideAnnualYear(db, ids.teacher, await action('archive'));
		expect((await getAnnualData(db, ids.teacher, '2026-2027')).selected!.status).toBe('archived');
		expect((await db.select().from(t.quizRuns))[0].id).toBe(runId);
	});

	it('acknowledges a completed purge with the exact receipt and retries neither the rooms nor SQL', async () => {
		const first = await run('closed');
		const second = await run('closed', ids.currentContext, first);
		const command = await action('purge');
		await expect(decideAnnualYear(db, ids.teacher, command)).rejects.toMatchObject({ status: 409 });
		const purgeQuizRun = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
		const receipt = await decideAnnualYear(db, ids.teacher, command, { purgeQuizRun });
		expect(purgeQuizRun.mock.calls.flat()).toEqual([first, second].sort());
		expect(receipt.action).toBe('purge');
		expect(await db.select().from(t.quizRuns)).toHaveLength(0);
		expect(await db.select().from(t.students).where(eq(t.students.classId, ids.currentClass))).toHaveLength(0);
		expect(await db.select().from(t.quizDrafts)).toHaveLength(1);
		expect(await decideAnnualYear(db, ids.teacher, command)).toEqual(receipt);
	});

	it('invalidates a reviewed year when a quiz launches or changes status without changing counts', async () => {
		const beforeLaunch = await action('purge');
		const runId = await run('running');
		const purgeQuizRun = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
		await expect(decideAnnualYear(db, ids.teacher, beforeLaunch, { purgeQuizRun })).rejects.toMatchObject({
			status: 409
		});
		const beforeClose = await action('purge');
		await db.update(t.quizRuns).set({ status: 'closed' }).where(eq(t.quizRuns.id, runId));
		await expect(decideAnnualYear(db, ids.teacher, beforeClose, { purgeQuizRun })).rejects.toMatchObject({
			status: 409
		});
		expect(purgeQuizRun).not.toHaveBeenCalled();
		expect(await db.select().from(t.students).where(eq(t.students.classId, ids.currentClass))).toHaveLength(12);
	});

	it('does not broaden a year purge into another context through a malformed retake cascade', async () => {
		const first = await run('closed');
		const otherYear = await run('closed', ids.oldContext, first);
		const purgeQuizRun = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
		await expect(decideAnnualYear(db, ids.teacher, await action('purge'), { purgeQuizRun })).rejects.toMatchObject({
			status: 409
		});
		expect(await db.select().from(t.quizRuns).where(eq(t.quizRuns.id, otherYear))).toHaveLength(1);
		expect(await db.select().from(t.academicYears)).toHaveLength(0);
		expect(purgeQuizRun).not.toHaveBeenCalled();
	});

	it('keeps another year runs intact and rolls back SQL cleanup when final receipt storage fails', async () => {
		const current = await run('closed');
		const otherYear = await run('running', ids.oldContext);
		const command = await action('purge');
		await client.execute(
			"CREATE TRIGGER fail_quiz_annual_receipt BEFORE INSERT ON annual_receipt BEGIN SELECT RAISE(ABORT, 'fictional rollback'); END"
		);
		const purgeQuizRun = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
		await expect(decideAnnualYear(db, ids.teacher, command, { purgeQuizRun })).rejects.toThrow();
		expect(purgeQuizRun).not.toHaveBeenCalled();
		expect((await getAnnualData(db, ids.teacher, '2026-2027')).selected!.reviewToken).toBe(command.reviewToken);
		expect((await db.select().from(t.quizRuns)).map((run) => run.id).sort()).toEqual([current, otherYear].sort());
		expect(await db.select().from(t.students).where(eq(t.students.classId, ids.currentClass))).toHaveLength(12);
	});
	it('retries room cleanup when recording its completion fails after deletion', async () => {
		const current = await run('closed');
		const otherYear = await run('closed', ids.oldContext);
		const command = await action('purge');
		const remaining = new Set<string>([current, otherYear]);
		const purgeQuizRun = vi.fn(async (id: string) => {
			remaining.delete(id);
		});
		await client.execute(
			"CREATE TRIGGER fail_cleanup_ack BEFORE UPDATE ON annual_receipt BEGIN SELECT RAISE(ABORT, 'fictional acknowledgement failure'); END"
		);
		await expect(decideAnnualYear(db, ids.teacher, command, { purgeQuizRun })).rejects.toThrow();
		expect([...remaining]).toEqual([otherYear]);
		expect((await db.select().from(t.annualReceipts))[0].pendingQuizRunIds).toEqual([current]);
		await client.execute('DROP TRIGGER fail_cleanup_ack');
		await decideAnnualYear(db, ids.teacher, command, { purgeQuizRun });
		expect(purgeQuizRun).toHaveBeenCalledTimes(2);
		expect(purgeQuizRun.mock.calls).toEqual([[current], [current]]);
		expect((await db.select().from(t.annualReceipts))[0].pendingQuizRunIds).toEqual([]);
		expect((await db.select().from(t.quizRuns)).map((item) => item.id)).toEqual([otherYear]);
	});
	it('keeps history readable and resumes only rooms without a durable acknowledgement', async () => {
		const runs = (await Promise.all([run('closed'), run('closed'), run('closed')])).sort();
		const command = await action('purge');
		const remaining = new Set<string>(runs);
		const purgeQuizRun = vi.fn(async (id: string) => {
			if (id === runs[1]) throw new Error('Fictional transport failure');
			remaining.delete(id);
		});
		await expect(decideAnnualYear(db, ids.teacher, command, { purgeQuizRun })).rejects.toBeDefined();
		expect(purgeQuizRun.mock.calls.flat()).toEqual(runs.slice(0, 2));
		expect(await db.select().from(t.quizRuns)).toHaveLength(0);
		expect(await db.select().from(t.students).where(eq(t.students.classId, ids.currentClass))).toHaveLength(0);
		const [pending] = await db.select().from(t.annualReceipts);
		expect(pending.pendingQuizRunIds).toEqual(runs.slice(1));
		const history = await listTeacherActivity(db, ids.teacher);
		const decision = history.find((entry) => entry.action === 'decide_annual_year');
		expect(decision?.outcome).toBe('cleanup_pending');
		const reloaded = await getAnnualData(db, ids.teacher, command.academicYear);
		expect(reloaded.selected).toMatchObject({ status: 'purged', quizCleanupPending: 2 });
		const resume = vi.fn(async (id: string) => {
			remaining.delete(id);
		});
		await expect(
			resumeAnnualQuizCleanup(db, crypto.randomUUID(), command.academicYear, { purgeQuizRun: resume })
		).rejects.toMatchObject({ status: 404 });
		expect(resume).not.toHaveBeenCalled();
		expect(await resumeAnnualQuizCleanup(db, ids.teacher, command.academicYear, { purgeQuizRun: resume })).toEqual({
			remaining: 0
		});
		expect(remaining.size).toBe(0);
		expect(resume.mock.calls.flat()).toEqual(runs.slice(1));
		const finished = await listTeacherActivity(db, ids.teacher);
		expect(finished.find((entry) => entry.action === 'decide_annual_year')).toEqual({
			...decision,
			outcome: 'succeeded'
		});
		expect(await decideAnnualYear(db, ids.teacher, command)).toEqual(pending.receipt);
		await expect(decideAnnualYear(db, ids.teacher, { ...command, action: 'archive' })).rejects.toMatchObject({
			status: 409
		});
	});

	it('finishes individual erasure only after the remaining annual room is purged', async () => {
		const rooms = [await run('closed'), await run('closed')].sort();
		const otherRoom = await run('closed', ids.oldContext);
		const stageErasure = async (classId: string, studentId: string) => {
			const [classRow] = await db.select().from(t.classes).where(eq(t.classes.id, classId));
			const [student] = await db.select().from(t.students).where(eq(t.students.id, studentId));
			return withTeacherActivity({ teacherId: ids.teacher, kind: 'teacher' }, () =>
				changeStudent(db, classId, studentId, {
					expectedRevision: student.revision,
					classRevision: classRow.revision,
					confirm: true
				})
			);
		};
		const studentId = ids.students[0];
		await expect(stageErasure(ids.currentClass, studentId)).resolves.toEqual({ remaining: 2 });
		await expect(stageErasure(ids.oldClass, ids.oldStudent)).resolves.toEqual({ remaining: 1 });
		const erasure = async (id: string) =>
			(
				await db
					.select()
					.from(t.studentErasures)
					.where(eq(t.studentErasures.target, await studentErasureTarget(id)))
			)[0];
		const original = await erasure(studentId);
		const untouched = await erasure(ids.oldStudent);
		const command = await action('purge');
		await expect(
			decideAnnualYear(db, ids.teacher, command, {
				purgeQuizRun: async (id) => {
					if (id === rooms[1]) throw new Error('Fictional transport failure');
				}
			})
		).rejects.toThrow('Fictional transport failure');
		expect(await erasure(studentId)).toEqual({ ...original, pendingRoomIds: [rooms[1]] });
		const resume = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
		expect(await resumeAnnualQuizCleanup(db, ids.teacher, command.academicYear, { purgeQuizRun: resume })).toEqual({
			remaining: 0
		});
		expect(resume.mock.calls.flat()).toEqual([rooms[1]]);
		expect(await erasure(studentId)).toEqual({ ...original, pendingParticipantId: null, pendingRoomIds: [] });
		expect(await erasure(ids.oldStudent)).toEqual({ ...untouched, pendingRoomIds: [otherRoom] });
		const activity = await listTeacherActivity(db, ids.teacher);
		expect(
			activity
				.filter((entry) => entry.action === 'delete_student')
				.map((entry) => entry.outcome)
				.sort()
		).toEqual(['cleanup_pending', 'succeeded']);
		await expect(decideAnnualYear(db, ids.teacher, command)).resolves.toMatchObject({ requestId: command.requestId });
	});

	it('bounds each cleanup request and converges after two concurrent resumes and an unobserved reply', async () => {
		const runIds: string[] = [];
		for (let index = 0; index < 11; index++) runIds.push(await run('closed'));
		runIds.sort();
		const command = await action('purge');
		const tombstones = new Set<string>();
		const purgeQuizRun = vi.fn(async (id: string) => {
			tombstones.add(id);
		});
		await expect(decideAnnualYear(db, ids.teacher, command, { purgeQuizRun })).rejects.toMatchObject({ status: 503 });
		const processed = purgeQuizRun.mock.calls.flat();
		expect(processed.length).toBeGreaterThan(0);
		expect(processed.length).toBeLessThan(runIds.length);
		expect((await getAnnualData(db, ids.teacher, command.academicYear)).selected?.quizCleanupPending).toBe(
			runIds.length - processed.length
		);
		const left = Promise.withResolvers<void>();
		const right = Promise.withResolvers<void>();
		const firstPending = runIds[processed.length];
		const resume = (lock: typeof left, other: typeof right) =>
			resumeAnnualQuizCleanup(db, ids.teacher, command.academicYear, {
				purgeQuizRun: async (id) => {
					if (id === firstPending) {
						lock.resolve();
						await other.promise;
					}
					await purgeQuizRun(id);
				}
			});
		await Promise.all([resume(left, right), resume(right, left)]);
		expect([...tombstones].sort()).toEqual(runIds);
		expect((await db.select().from(t.annualReceipts))[0].pendingQuizRunIds).toEqual([]);
		expect(purgeQuizRun.mock.calls.flat().filter((id) => processed.includes(id))).toEqual(processed);
		expect(await resumeAnnualQuizCleanup(db, ids.teacher, command.academicYear, { purgeQuizRun })).toEqual({
			remaining: 0
		});
		expect(await decideAnnualYear(db, ids.teacher, command)).toMatchObject({ requestId: command.requestId });
	});
});
