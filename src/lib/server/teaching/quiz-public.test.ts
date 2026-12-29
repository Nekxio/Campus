import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient, type Client, type InArgs, type InStatement } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq, inArray } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import * as t from '../db/schema.js';
import { publicationSnapshotSchema } from '../../domain/publication.js';
import { listPublicQuizzes, requirePublicQuizRun } from './quiz-public.js';
import { getQuizDraft, setQuizArchive } from './quizzes.js';
import { decidePublication, getPublicationReview, getPublicModule, getPublicClassPage } from './publications.js';
let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
});
afterEach(() => client.close());

const publish = async () => {
	await db.insert(t.modulePublications).values({
		contextId: ids.currentContext,
		sourceRevision: 1,
		publishedAt: new Date(),
		snapshot: publicationSnapshotSchema.parse({
			version: 2,
			title: 'Fictional public module',
			description: '',
			className: 'Demo class',
			academicYear: '2026-2027',
			objectives: [],
			resources: [],
			deadlines: [],
			recap: '',
			toDo: '',
			lessonNotes: []
		})
	});
	await db.insert(t.publicModuleLinks).values({
		id: ids.currentContext,
		moduleId: ids.module,
		contextId: ids.currentContext,
		publishedContextId: ids.currentContext,
		enabled: true
	});
};

const createQuiz = async (
	contextId: string,
	{ assessmentId = ids.quiz, quizId = crypto.randomUUID() }: { assessmentId?: string; quizId?: string } = {}
) => {
	const lessonId = crypto.randomUUID();
	const groupId = crypto.randomUUID();
	const lineId = crypto.randomUUID();
	const correctOptionId = crypto.randomUUID();
	await db
		.insert(t.lessons)
		.values({ id: lessonId, contextId, title: 'Lesson', startsAt: new Date(), endsAt: new Date() });
	await db.insert(t.rubricGroups).values({ id: groupId, assessmentId, title: 'Quizzes' });
	await db.insert(t.rubricLines).values({ id: lineId, groupId, assessmentId, label: 'Quiz', maxPoints: 1 });
	await db.insert(t.quizDrafts).values({
		id: quizId,
		moduleId: ids.module,
		contextId,
		lessonId,
		assessmentId,
		lineId,
		content: {
			version: 1,
			title: 'Visible quiz title',
			durationSeconds: 120,
			questions: [
				{
					id: crypto.randomUUID(),
					type: 'single',
					prompt: 'Private question before start',
					code: '',
					codeLanguage: '',
					options: [
						{ id: correctOptionId, text: 'Secret answer' },
						{ id: crypto.randomUUID(), text: 'Other' }
					],
					correctOptionIds: [correctOptionId]
				}
			]
		}
	});
	const runId = crypto.randomUUID();
	await db.insert(t.quizRuns).values({
		id: runId,
		quizId,
		contextId,
		teacherId: ids.teacher,
		gradeBaselines: [
			{
				studentId: ids.students[0],
				name: 'Private student name',
				correctionRevision: 7,
				requestId: crypto.randomUUID()
			}
		]
	});
	return { quizId, lessonId, runId, lineId, groupId };
};

describe('public quiz availability', () => {
	it('only announces open activities of the published class using permanent IDs without revealing the roster or questions', async () => {
		await publish();
		const { runId } = await createQuiz(ids.currentContext);
		const publicId = crypto.randomUUID();
		await db
			.update(t.publicModuleLinks)
			.set({ id: publicId })
			.where(eq(t.publicModuleLinks.contextId, ids.currentContext));
		const read = () => getPublicClassPage(db, ids.currentClass);
		const page = await read();
		expect(page.activities).toEqual([
			{ runId, contextId: publicId, title: 'Visible quiz title', course: 'Fictional public module', status: 'lobby' }
		]);
		expect(JSON.stringify(page)).not.toMatch(
			/Private question|Private student|Secret answer|correctOptionIds|gradeBaselines/
		);
		await db.update(t.quizRuns).set({ status: 'running' });
		expect((await read()).activities[0].status).toBe('running');
		await db.update(t.quizRuns).set({ status: 'closed' });
		expect((await read()).activities).toEqual([]);
		await db.update(t.quizRuns).set({ status: 'lobby' });
		await db.update(t.modulePublications).set({ unpublishedAt: new Date() });
		expect((await read()).activities).toEqual([]);
	});
	it('fails closed for an invalid or unpublished course before exposing quiz data', async () => {
		await expect(listPublicQuizzes(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
	});
	it('accepts only the validated current public projection and does not expose a roster', async () => {
		await publish();
		expect(await listPublicQuizzes(db, ids.currentContext)).toEqual([]);
		await expect(requirePublicQuizRun(db, ids.currentContext, crypto.randomUUID())).rejects.toMatchObject({
			status: 404
		});
	});
	it('projects only quiz availability metadata without questions, grading baselines or student identities', async () => {
		await publish();
		const { quizId, lessonId, runId } = await createQuiz(ids.currentContext);
		expect(await listPublicQuizzes(db, ids.currentContext)).toEqual([
			{
				id: quizId,
				title: 'Visible quiz title',
				lessonId,
				durationSeconds: 120,
				status: 'lobby',
				runId
			}
		]);
	});
	it('returns only the latest room per quiz with a deterministic tie break and keeps quizzes without a room', async () => {
		await publish();
		const quizzes = await Promise.all(Array.from({ length: 10 }, () => createQuiz(ids.currentContext)));
		const waiting = await createQuiz(ids.currentContext);
		await db.delete(t.quizRuns).where(eq(t.quizRuns.id, waiting.runId));
		const latest = new Date('2040-01-01T10:00:00Z').getTime();
		const history = quizzes.flatMap(({ quizId }, quizIndex) =>
			Array.from({ length: 29 }, (_, roomIndex) => ({
				id: `00000000-0000-4000-8000-${String(quizIndex * 100 + roomIndex).padStart(12, '0')}`,
				quizId,
				contextId: ids.currentContext,
				teacherId: ids.teacher,
				createdAt: new Date(latest - Math.max(0, 27 - roomIndex) * 1000),
				status: roomIndex === 28 ? ('running' as const) : ('closed' as const)
			}))
		);
		await db.insert(t.quizRuns).values(history);
		await db.insert(t.quizRuns).values({
			id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
			quizId: quizzes[0].quizId,
			contextId: ids.oldContext,
			teacherId: ids.teacher,
			createdAt: new Date(latest + 1000)
		});

		let roomRows = 0;
		let roomBytes = 0;
		const execute = client.execute.bind(client);
		const measured = vi
			.spyOn(client, 'execute')
			.mockImplementation(async (stmt: InStatement | string, args?: InArgs) => {
				const result = typeof stmt === 'string' ? await execute(stmt, args) : await execute(stmt);
				const statement = typeof stmt === 'string' ? stmt : stmt.sql;
				if (statement.includes('"quiz_run"')) {
					roomRows += result.rows.length;
					roomBytes += Buffer.byteLength(JSON.stringify(result.rows));
				}
				return result;
			});
		try {
			const listing = await listPublicQuizzes(db, ids.currentContext);
			expect(listing).toHaveLength(11);
			expect(listing).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: waiting.quizId, status: 'locked', runId: null }),
					...history
						.filter(({ status }) => status === 'running')
						.map(({ quizId, id }) => expect.objectContaining({ id: quizId, status: 'running', runId: id }))
				])
			);
			console.info('Room catalogue rows and bytes read from the database:', { roomRows, roomBytes });
			expect(roomRows).toBeGreaterThan(0);
			expect(roomRows).toBeLessThanOrEqual(listing.length);
		} finally {
			measured.mockRestore();
		}
	});

	it('rejects another course room before inspecting its private annual lifecycle', async () => {
		await publish();
		const { runId } = await createQuiz(ids.oldContext);
		await expect(requirePublicQuizRun(db, ids.currentContext, runId)).rejects.toMatchObject({
			status: 404
		});
	});
	it('keeps agent-authored quizzes private until teacher review', async () => {
		await publish();
		const { quizId, runId } = await createQuiz(ids.currentContext);
		await db.update(t.quizDrafts).set({ needsReview: true }).where(eq(t.quizDrafts.id, quizId));
		expect(await listPublicQuizzes(db, ids.currentContext)).toEqual([]);
		await expect(requirePublicQuizRun(db, ids.currentContext, runId)).rejects.toMatchObject({
			status: 404
		});
	});

	it('lists quizzes in lesson order, including two sittings on the same day, with stable ties', async () => {
		await publish();
		const afternoon = await createQuiz(ids.currentContext);
		const morning = await createQuiz(ids.currentContext);
		const sameTime = await createQuiz(ids.currentContext);
		for (const [quiz, hour] of [
			[afternoon, 13],
			[morning, 8],
			[sameTime, 8]
		] as const) {
			const time = new Date(Date.UTC(2026, 11, 3, hour));
			await db.update(t.lessons).set({ startsAt: time, endsAt: time }).where(eq(t.lessons.id, quiz.lessonId));
		}
		const first = [morning, sameTime].sort((a, b) => a.lessonId.localeCompare(b.lessonId));
		expect((await listPublicQuizzes(db, ids.currentContext)).map((item) => item.id)).toEqual([
			...first.map((quiz) => quiz.quizId),
			afternoon.quizId
		]);
	});

	it('keeps the authored assessment, group and scoring-line order for quizzes in the same lesson', async () => {
		await publish();
		const assessmentId = crypto.randomUUID();
		await db
			.insert(t.assessments)
			.values({ id: assessmentId, moduleId: ids.module, title: 'Other quiz', kind: 'quiz', position: 3 });
		const [first, second, otherGroup, otherAssessment] = await Promise.all([
			createQuiz(ids.currentContext, { quizId: '00000000-0000-4000-8000-000000000004' }),
			createQuiz(ids.currentContext, { quizId: '00000000-0000-4000-8000-000000000003' }),
			createQuiz(ids.currentContext, { quizId: '00000000-0000-4000-8000-000000000002' }),
			createQuiz(ids.currentContext, { quizId: '00000000-0000-4000-8000-000000000001', assessmentId })
		]);
		await db
			.update(t.quizDrafts)
			.set({ lessonId: first.lessonId })
			.where(inArray(t.quizDrafts.id, [second.quizId, otherGroup.quizId, otherAssessment.quizId]));
		await db.update(t.rubricLines).set({ label: 'First quiz' }).where(eq(t.rubricLines.id, first.lineId));
		await db
			.update(t.rubricLines)
			.set({ groupId: first.groupId, label: 'Second quiz', position: 1 })
			.where(eq(t.rubricLines.id, second.lineId));
		await db.update(t.rubricGroups).set({ position: 1 }).where(eq(t.rubricGroups.id, otherGroup.groupId));

		expect((await listPublicQuizzes(db, ids.currentContext)).map((quiz) => quiz.id)).toEqual([
			first.quizId,
			second.quizId,
			otherGroup.quizId,
			otherAssessment.quizId
		]);
		const review = (await getPublicationReview(db, ids.module, ids.currentContext)).selected!;
		const quizRubric = review.draft!.rubric.find((assessment) => assessment.assessmentId === ids.quiz)!;
		expect(quizRubric.groups.find((group) => group.lines.length === 2)?.lines.map((line) => line.label)).toEqual([
			'First quiz',
			'Second quiz'
		]);
	});

	it('archives a closed quiz for students and the next reviewed rubric, preserving teacher history and identical retries', async () => {
		await publish();
		const quiz = await createQuiz(ids.currentContext);
		await db.update(t.quizRuns).set({ status: 'closed' }).where(eq(t.quizRuns.id, quiz.runId));
		const review = (await getPublicationReview(db, ids.module, ids.currentContext)).selected!;
		const publishCommand = {
			requestId: crypto.randomUUID(),
			contextId: ids.currentContext,
			action: 'publish' as const,
			expectedRevision: review.publicationRevision,
			moduleRevision: review.moduleRevision,
			contextRevision: review.contextRevision,
			classRevision: review.classRevision,
			confirm: true as const
		};
		await decidePublication(db, ids.teacher, ids.module, publishCommand);
		const change = {
			id: quiz.quizId,
			moduleId: ids.module,
			contextId: ids.currentContext,
			requestId: crypto.randomUUID(),
			expectedRevision: 1,
			expectedContextRevision: review.contextRevision,
			archived: true
		};
		const receipt = await setQuizArchive(db, ids.teacher, change);
		expect(receipt.contextRevision).toBe(review.contextRevision + 1);
		expect(await listPublicQuizzes(db, ids.currentContext)).toEqual([]);
		await expect(requirePublicQuizRun(db, ids.currentContext, quiz.runId)).rejects.toMatchObject({ status: 404 });
		expect(await getQuizDraft(db, quiz.quizId)).toMatchObject({
			archived: true,
			content: { title: 'Visible quiz title' }
		});
		expect((await db.select().from(t.quizRuns).where(eq(t.quizRuns.id, quiz.runId)))[0].status).toBe('closed');
		const next = (await getPublicationReview(db, ids.module, ids.currentContext)).selected!;
		expect(next.draft!.rubric.some((section) => section.title === 'Quiz Demo')).toBe(false);
		expect(
			(await getPublicModule(db, ids.currentContext)).snapshot.rubric.some((section) => section.title === 'Quiz Demo')
		).toBe(true);
		await expect(
			decidePublication(db, ids.teacher, ids.module, {
				...publishCommand,
				expectedRevision: next.publicationRevision,
				requestId: crypto.randomUUID()
			})
		).rejects.toMatchObject({ status: 409 });
		await decidePublication(db, ids.teacher, ids.module, {
			...publishCommand,
			expectedRevision: next.publicationRevision,
			contextRevision: next.contextRevision,
			requestId: crypto.randomUUID()
		});
		expect(
			(await getPublicModule(db, ids.currentContext)).snapshot.rubric.some((section) => section.title === 'Quiz Demo')
		).toBe(false);
		const restore = {
			...change,
			requestId: crypto.randomUUID(),
			expectedContextRevision: receipt.contextRevision,
			archived: false
		};
		await setQuizArchive(db, ids.teacher, restore);
		expect((await listPublicQuizzes(db, ids.currentContext)).map((item) => item.id)).toEqual([quiz.quizId]);
		expect((await requirePublicQuizRun(db, ids.currentContext, quiz.runId)).id).toBe(quiz.runId);
		expect(await setQuizArchive(db, ids.teacher, change)).toEqual(receipt);
		expect((await getQuizDraft(db, quiz.quizId)).archived).toBe(false);
		await expect(setQuizArchive(db, ids.teacher, { ...change, archived: false })).rejects.toMatchObject({
			status: 409
		});
	});

	it('keeps external and unrelated-context lines when ordering active native quizzes in the public rubric', async () => {
		const late = await createQuiz(ids.currentContext);
		const early = await createQuiz(ids.currentContext);
		const archive = await createQuiz(ids.currentContext);
		const foreign = await createQuiz(ids.oldContext);
		for (const [quiz, label, position] of [
			[late, 'Later', 0],
			[early, 'Earlier', 2],
			[archive, 'Archived', 3],
			[foreign, 'Other class', 4]
		] as const)
			await db
				.update(t.rubricLines)
				.set({ groupId: late.groupId, label, position })
				.where(eq(t.rubricLines.id, quiz.lineId));
		await db.insert(t.rubricLines).values({
			id: crypto.randomUUID(),
			groupId: late.groupId,
			assessmentId: ids.quiz,
			label: 'Wayground',
			maxPoints: 5,
			position: 1
		});
		await db
			.update(t.lessons)
			.set({ startsAt: new Date('2026-11-01'), endsAt: new Date('2026-11-01') })
			.where(eq(t.lessons.id, early.lessonId));
		await db.update(t.quizDrafts).set({ archived: true }).where(eq(t.quizDrafts.id, archive.quizId));
		await db.update(t.quizDrafts).set({ archived: true }).where(eq(t.quizDrafts.id, foreign.quizId));
		const review = (await getPublicationReview(db, ids.module, ids.currentContext)).selected!;
		const groups = review.draft!.rubric.find((section) => section.title === 'Quiz Demo')!.groups;
		expect(groups.flatMap((group) => group.lines.map((line) => line.label))).toEqual([
			'Earlier',
			'Wayground',
			'Later',
			'Other class'
		]);
	});
});
