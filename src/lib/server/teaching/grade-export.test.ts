import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createClient, type Client, type TransactionMode } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { and, eq, sql } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import { seedGradingFixtures } from '../db/testing/grading-fixtures.js';
import { getRubricScoreRanges, getGradeGrid, saveCorrection, saveSemesterComment, replaceRubric } from './grading.js';
import { applyGradeDecision, gradeReviewToken, saveAnnualGradePolicy } from './grade-finalization.js';
import { getFinalGradeExport, getStudentGradeExport } from './grade-export.js';
import { projectStudentGradeExport } from '../../domain/student-export.js';
import {
	assessmentDeadlines,
	classes,
	corrections,
	scores,
	students,
	teachingContexts,
	finalizedStudentGrades
} from '../db/schema.js';
let client: Client, db: Database, ids: Awaited<ReturnType<typeof seedGradingFixtures>>;
beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedGradingFixtures(db);
});
afterEach(() => client.close());
const currentGrid = () => getGradeGrid(db, ids.module, ids.currentContext);
const correctionDraft = (row: Awaited<ReturnType<typeof currentGrid>>['students'][number]['corrections'][number]) => ({
	expectedRevision: row.revision,
	rubricRevision: row.rubricRevision,
	status: row.status,
	submittedAt: row.submittedAt,
	submissionUrl: row.submissionUrl,
	latenessDecision: row.latenessDecision,
	scores: row.scores
});
async function completeClass() {
	const grid = await getGradeGrid(db, ids.module, ids.currentContext);
	for (const student of grid.students)
		for (const assessment of grid.rubric!.assessments) {
			const current = student.corrections.find((c) => c.assessmentId === assessment.id);
			await saveCorrection(db, ids.currentContext, student.id, assessment.id, {
				expectedRevision: current?.revision ?? 0,
				rubricRevision: grid.rubric!.module.revision,
				status: 'graded',
				submissionUrl: null,
				submittedAt: '2026-10-09T12:00:00Z',
				latenessDecision: 'automatic',
				scores: assessment.lines.map((line) => ({ lineId: line.id, points: line.maxPoints }))
			});
		}
}
describe('Saved final grade export', () => {
	it('freezes reviewed class and student results, supports exact replay, and explicitly reopens them', async () => {
		const contextId = ids.currentContext;
		const review = async () => gradeReviewToken(await getGradeGrid(db, ids.module, contextId));
		const decide = async (action: 'finalize' | 'reopen') => ({
			contextId,
			action,
			reviewToken: await review(),
			requestId: crypto.randomUUID()
		});
		await expect(applyGradeDecision(db, await decide('finalize'))).rejects.toMatchObject({ status: 409 });
		await completeClass();
		const command = await decide('finalize');
		const row = (await getGradeGrid(db, ids.module, contextId)).students[0].corrections[0];
		const { assessmentId } = row;
		const correction = correctionDraft(row);
		await saveCorrection(db, contextId, ids.students[0], assessmentId, correction);
		await expect(applyGradeDecision(db, command)).rejects.toMatchObject({ status: 409 });
		const current = await decide('finalize');
		const receipt = await applyGradeDecision(db, current);
		const saved = await getStudentGradeExport(db, contextId, ids.students[0]);
		expect(saved.finalizedAt).toBe(receipt.finalizedAt);
		expect(saved.results[0].mark).toBe(20);
		expect((await getFinalGradeExport(db, contextId)).finalizedAt).toBe(receipt.finalizedAt);
		const live = (await currentGrid()).rubric!;
		await replaceRubric(db, ids.module, {
			expectedRevision: live.module.revision,
			assessments: live.assessments.map((a) => ({ ...a, title: 'Revised ' + a.title })),
			results: live.results,
			contexts: live.contexts.map(({ id, expectedRevision, deadlines }) => ({ id, expectedRevision, deadlines }))
		});
		expect(await getStudentGradeExport(db, contextId, ids.students[0])).toEqual(saved);
		await expect(
			saveCorrection(db, contextId, ids.students[0], assessmentId, {
				...correction,
				expectedRevision: row.revision + 1
			})
		).rejects.toMatchObject({ status: 409 });
		await applyGradeDecision(db, await decide('reopen'));
		expect(await applyGradeDecision(db, current)).toEqual(receipt);
		expect((await getGradeGrid(db, ids.module, contextId)).finalization?.finalizedAt).toBeNull();
	});
	it('changes only the selected year and rejects a stale policy command', async () => {
		const context = (await currentGrid()).rubric!.contexts.find((item) => item.id === ids.currentContext)!;
		const old = await getStudentGradeExport(db, context.id, ids.students[0]);
		const history = await getGradeGrid(db, ids.module, ids.oldContext, true);
		const archived = history.rubric!.contexts.find((item) => item.id === ids.oldContext)!;
		const command = {
			academicYear: context.academicYear,
			expectedRevision: 0,
			pointsPerDay: 2,
			limitDays: 5,
			afterLimit: 'cap' as const
		};
		const applied = await saveAnnualGradePolicy(db, command);
		expect(await saveAnnualGradePolicy(db, command)).toEqual(applied);
		const other = await getGradeGrid(db, ids.module, ids.oldContext, true);
		expect(other.rubric!.contexts.find((item) => item.id === ids.oldContext)?.latenessPolicy).toEqual(
			archived.latenessPolicy
		);
		await expect(saveAnnualGradePolicy(db, { ...command, academicYear: archived.academicYear })).rejects.toMatchObject({
			status: 409
		});
		const next = await getStudentGradeExport(db, context.id, ids.students[0]);
		expect(next.sections.find((s) => s.kind === 'project')!.penalty).toBe(4);
		expect(next.results[0].mark).toBeLessThan(old.results[0].mark);
		await expect(saveAnnualGradePolicy(db, { ...command, pointsPerDay: 3 })).rejects.toMatchObject({ status: 409 });
	});
	it('identifies existing raw scores affected by a smaller maximum without exposing students or finalized work', async () => {
		const grid = await currentGrid();
		const line = grid.rubric!.assessments[0].lines[0];
		const scoresByLine = await getRubricScoreRanges(db, ids.module);
		expect(scoresByLine[line.id]).toBe(
			Math.max(
				...grid.students.flatMap((s) =>
					s.corrections.flatMap((c) =>
						c.scores.filter((p) => p.lineId === line.id && p.points !== null).map((p) => p.points!)
					)
				)
			)
		);
		expect(Object.values(scoresByLine).every((n) => typeof n === 'number')).toBe(true);
		await completeClass();
		await applyGradeDecision(db, {
			contextId: ids.currentContext,
			action: 'finalize',
			reviewToken: await gradeReviewToken(await currentGrid()),
			requestId: crypto.randomUUID()
		});
		expect(await getRubricScoreRanges(db, ids.module)).toEqual({});
	});
	it('acknowledges exact draft retries and retains later changes independently for scores and comments', async () => {
		const person = (await currentGrid()).students[0];
		const row = person.corrections[0];
		const id = crypto.randomUUID();
		const input = correctionDraft(row);
		const save = (body: typeof input, key: string) =>
			saveCorrection(db, ids.currentContext, person.id, row.assessmentId, body, false, key);
		const response = await save(input, id);
		expect(await save(input, id)).toEqual(response);
		await expect(save({ ...input, status: 'to_evaluate' }, id)).rejects.toMatchObject({ status: 409 });
		const comment = { expectedRevision: person.comment.revision, content: 'Private observation' };
		const saveComment = (body: typeof comment, key: string) =>
			saveSemesterComment(db, ids.currentContext, person.id, body, false, key);
		const commentKey = crypto.randomUUID();
		const ack = await saveComment(comment, commentKey);
		expect(await saveComment(comment, commentKey)).toEqual(ack);
		await saveComment({ expectedRevision: ack.revision, content: 'Later observation' }, crypto.randomUUID());
		await expect(saveComment(comment, commentKey)).rejects.toMatchObject({ status: 409 });
		await save({ ...input, expectedRevision: input.expectedRevision + 1 }, crypto.randomUUID());
		await expect(save(input, id)).rejects.toMatchObject({ status: 409 });
		expect((await currentGrid()).students[0].comment.content).toBe('Later observation');
	});
	it('does not attest a late roster addition and erases one person’s frozen details on removal', async () => {
		await completeClass();
		const before = await currentGrid();
		const context = before.rubric!.contexts.find((ctx) => ctx.id === ids.currentContext)!;
		const person = before.students[0];
		await applyGradeDecision(db, {
			contextId: context.id,
			action: 'finalize',
			reviewToken: await gradeReviewToken(before),
			requestId: crypto.randomUUID()
		});
		const frozen = await getStudentGradeExport(db, context.id, person.id);
		const [snapshot] = await db
			.select()
			.from(finalizedStudentGrades)
			.where(eq(finalizedStudentGrades.studentId, person.id));
		expect(snapshot.corrections.every((record) => !('submissionUrl' in record))).toBe(true);
		expect(snapshot).not.toHaveProperty('comment');
		const late = { id: crypto.randomUUID(), classId: context.classId!, name: 'New fictional student', position: 30 };
		await db.insert(students).values(late);
		await expect(getStudentGradeExport(db, context.id, late.id)).rejects.toMatchObject({ status: 409 });
		await expect(getFinalGradeExport(db, context.id)).rejects.toMatchObject({ status: 409 });
		expect(await getStudentGradeExport(db, context.id, person.id)).toEqual(frozen);
		await db.delete(students).where(eq(students.id, late.id));
		await db.delete(students).where(eq(students.id, person.id));
		expect(
			await db.select().from(finalizedStudentGrades).where(eq(finalizedStudentGrades.studentId, person.id))
		).toEqual([]);
		const remaining = await getFinalGradeExport(db, context.id);
		expect(remaining.students.map((entry) => entry.name)).toEqual(before.students.slice(1).map((entry) => entry.name));
		await expect(getStudentGradeExport(db, context.id, person.id)).rejects.toMatchObject({ status: 404 });
	});
	it.each([1, 30])('scopes an individual snapshot in a class of %s students', async (size) => {
		const classId = crypto.randomUUID();
		const contextId = crypto.randomUUID();
		const year = '2024-2025';
		const className = 'Export audit';
		await db.insert(classes).values({ id: classId, name: className, academicYear: year });
		await db.insert(teachingContexts).values({
			id: contextId,
			classId,
			moduleId: ids.module,
			className,
			academicYear: year,
			archivedAt: new Date('2025-07-01T00:00:00Z')
		});
		await db.insert(assessmentDeadlines).values({
			contextId,
			moduleId: ids.module,
			assessmentId: ids.project,
			dueAt: new Date('2026-10-10T21:59:00Z')
		});
		const roster = Array.from({ length: size }, (_, position) => ({
			id: crypto.randomUUID(),
			classId,
			name: `Student ${position + 1}`,
			position
		}));
		await db.insert(students).values(roster);
		const original = await getGradeGrid(db, ids.module, ids.currentContext);
		for (const person of roster) {
			for (const record of original.students[0].corrections) {
				const correctionId = crypto.randomUUID();
				await db.insert(corrections).values({
					id: correctionId,
					contextId,
					moduleId: ids.module,
					studentId: person.id,
					assessmentId: record.assessmentId,
					status: record.status,
					submittedAt: record.submittedAt ? new Date(record.submittedAt) : null
				});
				await db.insert(scores).values(
					record.scores.map((score) => ({
						...score,
						correctionId,
						assessmentId: record.assessmentId
					}))
				);
			}
		}
		const grid = await getGradeGrid(db, ids.module, contextId, true);
		const studentId = roster[0].id;
		const expected = projectStudentGradeExport(grid, studentId);
		expect(expected?.sections.flatMap((section) => section.groups.flatMap((group) => group.lines))).toHaveLength(16);

		const reads: { sql: string; rowCount: number }[] = [];
		const begin = client.transaction.bind(client) as (mode?: TransactionMode) => ReturnType<Client['transaction']>;
		const transaction = vi.spyOn(client, 'transaction').mockImplementationOnce(async (mode?: TransactionMode) => {
			const tx = await begin(mode);
			const execute = tx.execute.bind(tx);
			vi.spyOn(tx, 'execute').mockImplementation(async (statement) => {
				const result = await execute(statement);
				reads.push({ sql: typeof statement === 'string' ? statement : statement.sql, rowCount: result.rows.length });
				return result;
			});
			return tx;
		});
		expect(await getStudentGradeExport(db, contextId, studentId)).toEqual(expected);
		expect(transaction).toHaveBeenCalledWith('read');
		expect(reads).toHaveLength(10);
		expect(reads.filter((query) => query.sql.includes('from "student"'))).toEqual([]);
		expect(reads.filter((query) => query.sql.includes('from "semester_comment"'))).toEqual([]);
		expect(reads.find((query) => query.sql.includes('from "correction"'))?.rowCount).toBe(3);
		expect(reads.find((query) => query.sql.includes('from "score"'))?.rowCount).toBe(16);
		expect(reads.find((query) => query.sql.includes('from "assessment_deadline"'))?.rowCount).toBe(1);
		transaction.mockRestore();
		expect((await getFinalGradeExport(db, contextId)).students.map((student) => student.name)).toEqual(
			roster.map((student) => student.name)
		);
		await expect(getStudentGradeExport(db, contextId, ids.students[0])).rejects.toMatchObject({ status: 404 });
	});

	it('ignores malformed correction data belonging to another student', async () => {
		const before = await getStudentGradeExport(db, ids.currentContext, ids.students[0]);
		await db
			.update(corrections)
			.set({ submittedAt: sql`9000000000000000` })
			.where(and(eq(corrections.studentId, ids.students[1]), eq(corrections.assessmentId, ids.project)));
		await expect(getGradeGrid(db, ids.module, ids.currentContext, true)).rejects.toThrow(RangeError);
		expect(await getStudentGradeExport(db, ids.currentContext, ids.students[0])).toEqual(before);
	});

	it('exports every saved student and awkward weighted result while still blocking invalid data', async () => {
		const initial = await getGradeGrid(db, ids.module, ids.currentContext);
		const rubric = initial.rubric!;
		const results = [
			{ title: 'Poids entiers', weights: [3, 79, 18] },
			{ title: 'Poids décimaux', weights: [0.5, 79.8, 19.7] },
			{ title: 'Somme admise', weights: [3, 79, 18 + 5e-9] }
		].map(({ title, weights }) => ({
			id: crypto.randomUUID(),
			title,
			rule: {
				kind: 'weighted' as const,
				components: rubric.assessments.map((assessment, index) => ({
					assessmentIds: [assessment.id],
					weight: weights[index]
				}))
			}
		}));
		await replaceRubric(db, ids.module, {
			expectedRevision: rubric.module.revision,
			assessments: rubric.assessments,
			results,
			contexts: rubric.contexts.map(({ id, expectedRevision, deadlines }) => ({
				id,
				expectedRevision,
				deadlines
			}))
		});
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
		await completeClass();
		const document = await getFinalGradeExport(db, ids.currentContext);
		expect(document.results).toEqual(results.map((result) => result.title));
		expect(document.students).toHaveLength(12);
		expect(document.students.map((student) => student.name)).toEqual(initial.students.map((student) => student.name));
		expect(document.students.map((student) => student.marks)).toEqual(initial.students.map(() => [20, 20, 20]));
		expect(document.students.every((student) => student.marks.every((mark) => mark >= 0 && mark <= 20))).toBe(true);
		const grid = await getGradeGrid(db, ids.module, ids.currentContext);
		const student = grid.students[0];
		const current = student.corrections.find((correction) => correction.assessmentId === ids.quiz)!;
		await saveCorrection(db, ids.currentContext, student.id, ids.quiz, {
			expectedRevision: current.revision,
			rubricRevision: grid.rubric!.module.revision,
			status: 'to_evaluate',
			submissionUrl: null,
			submittedAt: null,
			latenessDecision: 'automatic',
			scores: current.scores.map((score) => ({ ...score, points: null }))
		});
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
		await completeClass();
		const complete = await getGradeGrid(db, ids.module, ids.currentContext);
		const updatedRubric = complete.rubric!;
		const quiz = updatedRubric.assessments.find((assessment) => assessment.id === ids.quiz)!;
		const retainedPoints = complete.students[0].corrections.find((correction) => correction.assessmentId === ids.quiz)!
			.scores[0].points;
		quiz.lines[0].maxPoints = 1;
		await replaceRubric(db, ids.module, {
			expectedRevision: updatedRubric.module.revision,
			assessments: updatedRubric.assessments,
			results: updatedRubric.results,
			contexts: updatedRubric.contexts.map(({ id, expectedRevision, deadlines }) => ({
				id,
				expectedRevision,
				deadlines
			}))
		});
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
		const invalid = await getGradeGrid(db, ids.module, ids.currentContext);
		expect(
			invalid.students[0].corrections.find((correction) => correction.assessmentId === ids.quiz)!.scores[0].points
		).toBe(retainedPoints);
		expect(retainedPoints).toBe(15);
	});
	it('blocks incomplete persisted data then rechecks current values at every request', async () => {
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
		await completeClass();
		const document = await getFinalGradeExport(db, ids.currentContext);
		expect(document.students).toHaveLength(12);
		expect(document.students.every((student) => student.marks[0] === 20)).toBe(true);
		expect(Object.keys(document.students[0]).sort()).toEqual(['marks', 'name', 'sectionMarks']);
		const grid = await getGradeGrid(db, ids.module, ids.currentContext);
		const current = grid.students[0].corrections.find((c) => c.assessmentId === ids.oral)!;
		await saveCorrection(db, ids.currentContext, grid.students[0].id, ids.oral, {
			expectedRevision: current.revision,
			rubricRevision: grid.rubric!.module.revision,
			status: 'absent_justified',
			submissionUrl: null,
			submittedAt: null,
			latenessDecision: 'automatic',
			scores: current.scores
		});
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
	});
	it('recalculates after rubric replacement and blocks excessive retained scores', async () => {
		await completeClass();
		const { rubric } = await getGradeGrid(db, ids.module, ids.currentContext);
		rubric!.assessments[0].lines[0].maxPoints = 1;
		await replaceRubric(db, ids.module, {
			expectedRevision: rubric!.module.revision,
			assessments: rubric!.assessments,
			results: rubric!.results,
			contexts: rubric!.contexts.map(({ id, expectedRevision, deadlines }) => ({
				id,
				expectedRevision,
				deadlines
			}))
		});
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
	});
	it('rejects unknown contexts and rechecks archived incomplete contexts without a fallback', async () => {
		await expect(getFinalGradeExport(db, crypto.randomUUID())).rejects.toMatchObject({
			status: 404
		});
		await db
			.update(teachingContexts)
			.set({ archivedAt: new Date() })
			.where(eq(teachingContexts.id, ids.currentContext));
		await expect(getFinalGradeExport(db, ids.currentContext)).rejects.toMatchObject({
			status: 409
		});
	});
});
