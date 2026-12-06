import { createClient, type Client } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CorrectionWrite } from '../../domain/grading.js';
import type { ModulePatchImport } from '../../domain/module-patch.js';
import type { QuizContent } from '../../domain/quiz-content.js';
import type { QuizTeacherProjection } from '../../domain/quiz-session.js';
import { createDatabase, type Database } from '../db/index.js';
import * as t from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { patchModule } from '../agent/patch.js';
import { getAnnualData } from '../teaching/annual.js';
import { getModule } from '../teaching/service.js';
import {
	reviewAgentQuizPatch,
	reviewLegacyModuleUpdate,
	reviewModulePatch,
	reviewQuizArchive,
	reviewQuizDraft
} from './draft-impact.js';
import { reviewQuizRoomCommand } from './room-impact.js';
import {
	reviewAccountRemoval,
	reviewAnnualAction,
	reviewCalendarCommand,
	reviewCorrection,
	reviewProposalDecision,
	reviewSemesterComment,
	reviewStudentErasure
} from './teaching-impact.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;
const id = () => crypto.randomUUID();
const patch = async (value: Partial<ModulePatchImport>): Promise<ModulePatchImport> => ({
	version: 2,
	requestId: id(),
	moduleId: ids.module,
	expectedRevision: (await getModule(db, ids.module)).revision,
	patch: {},
	...value
});

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
});
afterEach(() => client.close());

describe('Authoritative room and account targets', () => {
	it('uses exact room participant IDs, permits normal extra time and binds the live answer version', async () => {
		const studentId = ids.students[0],
			homonymId = ids.students[1];
		const room: QuizTeacherProjection = {
			id: id(),
			title: 'Quiz fictif',
			status: 'running',
			revision: 6,
			rosterRevision: 3,
			maxPoints: 1,
			serverNow: 10,
			startedAt: 1,
			closedAt: null,
			participants: [studentId, homonymId].map((id) => ({
				id,
				name: 'Camille Fictif',
				status: 'active',
				connected: true,
				answerVersion: 1,
				answeredCount: 1,
				startedAt: 1,
				deadlineAt: 100,
				extraSeconds: 0,
				points: null,
				incidents: { focus: 0, fullscreen: 0 }
			}))
		};
		const requestId = id();
		expect(
			await reviewQuizRoomCommand(room, {
				type: 'add_time',
				requestId,
				participantId: studentId,
				seconds: 1,
				expectedExtraSeconds: 0
			})
		).toBeNull();
		const command = { type: 'interrupt' as const, requestId, participantId: studentId };
		const impact = await reviewQuizRoomCommand(room, command);
		expect(impact?.question).toContain(studentId);
		expect(JSON.stringify(impact)).not.toContain(homonymId);
		expect(await reviewQuizRoomCommand({ ...room, serverNow: 11 }, command)).toEqual(impact);
		room.participants[0].answerVersion++;
		const changed = await reviewQuizRoomCommand(room, command);
		expect(changed?.impactFingerprint).not.toBe(impact?.impactFingerprint);
	});

	it('uses only safe labels from the account adapter and rechecks the exact reviewed version', async () => {
		const command = { id: id(), reviewedVersion: 'a'.repeat(64) };
		const read = async () => ({ ...command, name: 'Application fictive' });
		const impact = await reviewAccountRemoval('application', command, read);
		expect(impact?.question).toContain('Application fictive');
		expect(impact?.question).toContain(command.id);
		await expect(
			reviewAccountRemoval('application', command, async () => ({ ...(await read()), reviewedVersion: 'b'.repeat(64) }))
		).rejects.toMatchObject({ status: 409 });
	});
});

describe('Module and quiz impact', () => {
	it('preserves omitted collections, notes and empty first use', async () => {
		expect(
			await reviewModulePatch(db, await patch({ patch: { description: 'Updated teaching note', resources: [] } }))
		).toBeNull();
		const update = await patch({ patch: { studentContent: { lessonSemesters: {}, dossierGuidance: null } } });
		expect(await reviewModulePatch(db, update)).toBeNull();
	});

	it('reviews cleared module text and each removed objective while allowing retained content edits', async () => {
		const objectives = ['Premier objectif', 'Objectif répété', 'Objectif répété'];
		await patchModule(
			db,
			ids.teacher,
			await patch({
				patch: {
					description: 'Saved description',
					objectives,
					sourcePath: '/private/course-source',
					preparation: { framing: 'Private framing', nextSteps: 'Private next steps' }
				}
			})
		);
		const ordinaryEdit = await patch({
			patch: {
				description: 'Updated description',
				objectives: [' Objectif   répété ', 'Objectif répété', 'Nouvel objectif', 'Premier objectif'],
				sourcePath: '/private/revised-source',
				preparation: { framing: 'Updated framing' }
			}
		});
		expect(await reviewModulePatch(db, ordinaryEdit)).toBeNull();

		const clearing = await patch({
			patch: {
				description: '',
				preparation: { framing: ' \n ', nextSteps: '' },
				objectives: objectives.slice(0, 2),
				sourcePath: ' '
			}
		});
		const review = await reviewModulePatch(db, clearing);
		expect(review?.items).toEqual([
			expect.objectContaining({ kind: 'module-field', id: `${ids.module}/description` }),
			expect.objectContaining({ kind: 'module-field', id: `${ids.module}/preparation/framing` }),
			expect.objectContaining({ kind: 'module-field', id: `${ids.module}/preparation/nextSteps` }),
			expect.objectContaining({ kind: 'module-field', id: `${ids.module}/sourcePath` }),
			expect.objectContaining({ kind: 'module-objective', id: `${ids.module}/objectives/2`, name: 'Objectif répété' })
		]);
		expect(JSON.stringify(review)).not.toMatch(/Saved description|Private framing|Private next steps|\/private\//);
		expect(await reviewModulePatch(db, clearing)).toEqual(review);
		const changedObjectiveList = await reviewModulePatch(db, { ...clearing, patch: { objectives: [] } });
		expect(changedObjectiveList?.items).toHaveLength(3);
		expect(changedObjectiveList?.impactFingerprint).not.toBe(review?.impactFingerprint);
	});

	it('reviews only the saved lesson notes explicitly cleared on the exact lesson', async () => {
		const lessonId = id();
		await db.insert(t.lessons).values(
			[lessonId, id()].map((id) => ({
				id,
				contextId: ids.currentContext,
				title: 'Séance fictive',
				startsAt: new Date('2026-10-13T08:00:00Z'),
				endsAt: new Date('2026-10-13T10:00:00Z'),
				recap: 'Private recap',
				toDo: 'Private action'
			}))
		);
		const lessonPatch = (fields: { recap?: string; toDo?: string }) =>
			patch({ patch: { contexts: [{ id: ids.currentContext, lessons: [{ id: lessonId, ...fields }] }] } });
		expect(await reviewModulePatch(db, await lessonPatch({ recap: 'Revised recap' }))).toBeNull();
		const review = await reviewModulePatch(db, await lessonPatch({ recap: '', toDo: ' \n ' }));
		expect(review?.items).toEqual([
			expect.objectContaining({
				kind: 'lesson-field',
				id: `${lessonId}/recap`,
				name: 'Séance fictive · Récapitulatif'
			}),
			expect.objectContaining({ kind: 'lesson-field', id: `${lessonId}/toDo`, name: 'Séance fictive · À faire' })
		]);
		expect(JSON.stringify(review)).not.toMatch(/Private recap|Private action/);
		const recapOnly = await reviewModulePatch(db, await lessonPatch({ recap: '' }));
		expect(recapOnly?.items).toEqual([expect.objectContaining({ id: `${lessonId}/recap` })]);
	});

	it('uses legacy import merge semantics while recognizing a retained link replacement', async () => {
		const module = await getModule(db, ids.module);
		const input: Parameters<typeof reviewLegacyModuleUpdate>[1] = {
			version: 1,
			requestId: id(),
			moduleId: ids.module,
			expectedRevision: module.revision,
			confirmRubricReplacement: false,
			draft: {
				title: module.title,
				description: module.description,
				objectives: module.objectives,
				sourcePath: module.sourcePath,
				preparation: module.preparation,
				resources: [],
				contexts: []
			}
		};
		expect(await reviewLegacyModuleUpdate(db, input)).toBeNull();
		const replacement = await reviewLegacyModuleUpdate(db, {
			...input,
			draft: {
				...input.draft,
				contexts: [],
				resources: [{ ...module.resources[0], url: 'https://example.test/another-destination' }]
			}
		});
		expect(replacement?.items).toEqual([expect.objectContaining({ id: ids.resource, kind: 'resource-url' })]);
		expect(replacement?.question).not.toContain('example.test');
		const clearing = await reviewLegacyModuleUpdate(db, {
			...input,
			draft: { ...input.draft, description: '' }
		});
		expect(clearing?.items).toEqual([
			expect.objectContaining({ id: `${ids.module}/description`, kind: 'module-field' })
		]);
	});

	it('names actual nested removals and never returns private bodies', async () => {
		const exerciseId = id();
		const documentId = id();
		await patchModule(
			db,
			ids.teacher,
			await patch({
				patch: {
					studentContent: {
						exercises: [
							{
								id: exerciseId,
								title: 'Atelier fictif',
								instructions: 'Draft body',
								solution: 'Private solution',
								resourceIds: [ids.resource]
							}
						],
						referenceDocuments: [
							{
								id: documentId,
								title: 'Support fictif',
								semester: 'S1',
								status: 'published',
								sections: [
									{ id: 'keep', markdown: '## Retained' },
									{ id: 'removed', markdown: '## Removed\nFull hidden body' }
								]
							}
						]
					}
				}
			})
		);
		const command = await patch({
			patch: {
				studentContent: {
					exercises: [{ id: exerciseId, resourceIds: [] }],
					referenceDocuments: [{ id: documentId, removeSectionIds: ['removed'] }]
				}
			}
		});
		const review = await db.transaction((tx) => reviewModulePatch(tx, command));
		expect(review?.question).toContain('Atelier fictif');
		expect(review?.question).toContain('Support fictif');
		expect(review?.items.map(({ kind }) => kind)).toEqual(
			expect.arrayContaining(['exercise-link', 'reference-section'])
		);
		expect(JSON.stringify(review)).not.toMatch(/Full hidden body|Private solution|example\.test/);
		expect(await db.transaction((tx) => reviewModulePatch(tx, command))).toEqual(review);
		expect((await getModule(db, ids.module)).revision).toBe(command.expectedRevision);
	});

	it('binds raw points including a zero even without a rubric revision change', async () => {
		const command = await patch({ remove: { lines: [ids.firstLine] } });
		const first = await reviewModulePatch(db, command);
		expect(first?.question).toContain('First feature');
		expect(first?.question).toContain('points bruts');
		await db.update(t.scores).set({ points: 0 }).where(eq(t.scores.lineId, ids.firstLine));
		const second = await reviewModulePatch(db, command);
		expect(second?.impactFingerprint).not.toBe(first?.impactFingerprint);
		expect(second?.items).toEqual(first?.items);
	});

	it('shows when lowering a maximum invalidates retained raw points, including archived contexts', async () => {
		const command = await patch({
			rubric: { assessments: [{ id: ids.project, lines: [{ id: ids.firstLine, maxPoints: 7 }] }] }
		});
		const impact = await reviewModulePatch(db, command);
		expect(impact?.items).toEqual([expect.objectContaining({ kind: 'rubric-maximum', id: ids.firstLine })]);
		expect(impact?.question).toContain('1 saisie');
		await db.update(t.scores).set({ points: 7 }).where(eq(t.scores.lineId, ids.firstLine));
		expect(await reviewModulePatch(db, command)).toBeNull();
	});

	it('names a legacy deadline removed by a rubric rewrite even when its assessment is retired', async () => {
		const assessmentId = id();
		for (const activeId of [ids.quiz, ids.oral]) {
			const groupId = id();
			await db.insert(t.rubricGroups).values({ id: groupId, assessmentId: activeId, title: 'Groupe fictif' });
			await db
				.insert(t.rubricLines)
				.values({ assessmentId: activeId, groupId, label: 'Critère fictif', maxPoints: 20 });
		}
		await db.insert(t.assessments).values({
			id: assessmentId,
			moduleId: ids.module,
			title: 'Évaluation retirée',
			kind: 'other',
			retiredAt: new Date('2026-10-01T10:00:00Z')
		});
		const deadline = {
			contextId: ids.currentContext,
			moduleId: ids.module,
			assessmentId,
			dueAt: new Date('2026-10-01T09:00:00Z'),
			submissionInstructions: 'Private retained delivery instructions'
		};
		await db.insert(t.assessmentDeadlines).values(deadline);
		await db.insert(t.assessmentDeadlines).values({ ...deadline, contextId: ids.oldContext });
		const command = await patch({ rubric: { assessments: [{ id: ids.project, title: 'Projet retitré' }] } });
		const first = await reviewModulePatch(db, command);
		expect(first?.items).toEqual([
			expect.objectContaining({ id: `${ids.currentContext}/${assessmentId}`, kind: 'rubric-deadline' })
		]);
		expect(first?.question).toContain('Évaluation retirée');
		expect(first?.question).not.toContain('Private retained delivery instructions');
		await patchModule(db, ids.teacher, command);
		expect(
			await db.select().from(t.assessmentDeadlines).where(eq(t.assessmentDeadlines.assessmentId, assessmentId))
		).toEqual([expect.objectContaining({ contextId: ids.oldContext })]);
	});

	it('distinguishes partial quiz edits from removal and replacement of question options', async () => {
		const quizId = id(),
			lessonId = id(),
			groupId = id(),
			lineId = id();
		const questionId = id(),
			optionA = id(),
			optionB = id(),
			optionC = id();
		const content: QuizContent = {
			version: 1,
			title: 'Quiz fictif',
			durationSeconds: 30,
			questions: [
				{
					id: questionId,
					type: 'single',
					prompt: 'Question fictive',
					code: '',
					codeLanguage: '',
					options: [
						{ id: optionA, text: 'A' },
						{ id: optionB, text: 'B' },
						{ id: optionC, text: 'C' }
					],
					correctOptionIds: [optionA]
				}
			]
		};
		await db.insert(t.lessons).values({
			id: lessonId,
			contextId: ids.currentContext,
			title: 'Synthetic',
			startsAt: new Date(0),
			endsAt: new Date(1)
		});
		await db.insert(t.rubricGroups).values({ id: groupId, assessmentId: ids.quiz, title: 'Synthetic' });
		await db
			.insert(t.rubricLines)
			.values({ id: lineId, assessmentId: ids.quiz, groupId, label: 'Synthetic', maxPoints: 1 });
		await db.insert(t.quizDrafts).values({
			id: quizId,
			lessonId,
			moduleId: ids.module,
			contextId: ids.currentContext,
			assessmentId: ids.quiz,
			lineId,
			content
		});
		const base = { id: quizId, expectedRevision: 1, requestId: id() };
		expect(
			await reviewQuizDraft(db, {
				kind: 'patch',
				input: { ...base, patch: { questions: [{ id: questionId, prompt: 'Edited prompt' }] } }
			})
		).toBeNull();
		const removal = await reviewQuizDraft(db, {
			kind: 'patch',
			input: { ...base, patch: {}, removeOptionIds: [optionB] }
		});
		expect(removal?.items).toEqual([expect.objectContaining({ kind: 'quiz-option', id: optionB })]);
		const write = {
			...base,
			lessonId,
			moduleId: ids.module,
			contextId: ids.currentContext,
			assessmentId: ids.quiz,
			lineId,
			content: {
				...content,
				questions: content.questions.map((q) => ({
					...q,
					options: q.options.filter((o) => o.id !== optionA),
					correctOptionIds: [optionB]
				}))
			}
		};
		const replacement = await reviewQuizDraft(db, { kind: 'save', input: write });
		expect(replacement?.items.map(({ kind }) => kind)).toEqual(
			expect.arrayContaining(['quiz-option', 'quiz-answer-key'])
		);
		expect(await reviewQuizDraft(db, { kind: 'save', input: { ...write, id: id(), expectedRevision: 0 } })).toBeNull();
		await expect(
			reviewAgentQuizPatch(db, { ...base, moduleId: ids.secondModule, patch: {}, removeOptionIds: [optionB] })
		).rejects.toMatchObject({ status: 404 });
		const archive = {
			...base,
			moduleId: ids.module,
			contextId: ids.currentContext,
			expectedContextRevision: 1,
			archived: true
		};
		expect((await reviewQuizArchive(db, archive))?.question).toContain('Quiz fictif');
		expect(await reviewQuizArchive(db, { ...archive, archived: false })).toBeNull();
	});
});

describe('Personal and annual records', () => {
	const correction = (changes: Partial<CorrectionWrite> = {}) => ({
		contextId: ids.currentContext,
		studentId: ids.students[0],
		assessmentId: ids.project,
		input: {
			expectedRevision: 1,
			rubricRevision: 1,
			status: 'to_evaluate',
			submissionUrl: 'https://example.test/edited',
			submittedAt: null,
			latenessDecision: 'automatic',
			scores: [
				{ lineId: ids.firstLine, points: 6 },
				{ lineId: ids.secondLine, points: 5 }
			],
			...changes
		} satisfies CorrectionWrite
	});
	it('asks for clearing an existing zero and submission metadata, while absent statuses preserve points', async () => {
		await db.update(t.scores).set({ points: 0 }).where(eq(t.scores.lineId, ids.firstLine));
		expect(await reviewCorrection(db, correction())).toBeNull();
		const scores = [
			{ lineId: ids.firstLine, points: null },
			{ lineId: ids.secondLine, points: 1 }
		];
		expect(await reviewCorrection(db, correction({ status: 'absent_justified', scores }))).toBeNull();
		const impact = await reviewCorrection(db, correction({ submissionUrl: null, scores }));
		expect(impact?.items.map(({ kind }) => kind)).toEqual(
			expect.arrayContaining(['correction-points', 'correction-field'])
		);
		expect(impact?.question).toContain('First feature');
		expect(JSON.stringify(impact)).not.toContain('example.test');
	});

	it('keeps homonyms separate and clears comments only when an existing nonblank value is lost', async () => {
		const first = ids.students[0],
			second = ids.students[1];
		await db.update(t.students).set({ name: 'Camille Fictif' }).where(eq(t.students.classId, ids.currentClass));
		await db
			.insert(t.semesterComments)
			.values({ contextId: ids.currentContext, studentId: second, content: 'Exact hidden text' });
		const review = (studentId: string, expectedRevision: number, content: string) =>
			reviewSemesterComment(db, { contextId: ids.currentContext, studentId, input: { expectedRevision, content } });
		expect(await review(second, 1, 'Ordinary edit')).toBeNull();
		const impact = await review(second, 1, '   ');
		expect(impact?.question).toContain(second);
		expect(JSON.stringify(impact)).not.toMatch(new RegExp(`${first}|Exact hidden text`));
		expect(await review(ids.students[2], 0, '')).toBeNull();
		const request = {
			classId: ids.currentClass,
			studentId: second,
			input: { confirm: true, classRevision: 1, expectedRevision: 1 } as const
		};
		const erasure = await reviewStudentErasure(db, request);
		expect(erasure?.question).toContain(second);
		expect(JSON.stringify(erasure)).not.toMatch(new RegExp(`${first}|Exact hidden text`));
		await expect(reviewStudentErasure(db, { ...request, classId: ids.oldClass })).rejects.toMatchObject({
			status: 404
		});
	});

	it('does not erase proposal content when rejecting or keeping its comment', async () => {
		const decision = { requestId: id(), expectedRevision: 1, action: 'reject' as const };
		expect(await reviewProposalDecision(db, { proposalId: id(), decision })).toBeNull();
		expect(
			await reviewProposalDecision(db, { proposalId: id(), decision: { ...decision, action: 'keep_comment' } })
		).toBeNull();
	});

	it('names a connected calendar and the lessons which lose synchronization, without showing its URL', async () => {
		const lessonId = id(),
			mappingId = id(),
			generation = id();
		await db
			.insert(t.calendarSubscriptions)
			.values({ teacherId: ids.teacher, generation, active: true, url: 'https://example.test/private-feed' });
		await db.insert(t.calendarMappings).values({
			id: mappingId,
			teacherId: ids.teacher,
			generation,
			course: 'Cours fictif',
			contextId: ids.currentContext
		});
		await db.insert(t.lessons).values({
			id: lessonId,
			contextId: ids.currentContext,
			title: 'Séance fictive',
			startsAt: new Date(0),
			endsAt: new Date(1)
		});
		await db.insert(t.calendarLessons).values({ lessonId, mappingId, eventKey: 'fixture' });
		const impact = await reviewCalendarCommand(db, ids.teacher, { action: 'disconnect', revision: 1 });
		expect(impact?.question).toContain('Séance fictive');
		expect(impact?.question).toContain('conservée');
		expect(JSON.stringify(impact)).not.toContain('private-feed');
		await expect(reviewCalendarCommand(db, ids.teacher, { action: 'disconnect', revision: 2 })).rejects.toMatchObject({
			status: 409
		});
	});

	it('binds an annual purge to the existing review token and named year and classes', async () => {
		const academicYear = '2025-2026';
		const { selected } = await getAnnualData(db, ids.teacher, academicYear);
		const input = {
			academicYear,
			action: 'purge' as const,
			typedYear: academicYear,
			pdfsKept: true,
			requestId: id(),
			reviewToken: selected!.reviewToken,
			moduleChoices: [{ moduleId: ids.module, decision: 'pause' as const }]
		};
		const impact = await db.transaction((tx) => reviewAnnualAction(tx, ids.teacher, input));
		expect(impact?.question).toContain(academicYear);
		expect(impact?.question).toContain('B2 Demo');
		expect(impact?.items.some(({ id }) => id === ids.currentClass)).toBe(false);
		await db.update(t.scores).set({ points: 0 }).where(eq(t.scores.correctionId, ids.oldCorrection));
		await expect(reviewAnnualAction(db, ids.teacher, input)).rejects.toMatchObject({ status: 409 });
	});
});
