import { beforeEach, afterEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDatabase, type Database } from '../db/index.js';
import * as t from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { seedOralDefense } from '../db/testing/oral-defense-fixtures.js';
import { getOralWorkspace, saveOralPassage, saveOralSchedule } from './oral-defense.js';
import { getGradeGrid, getRubric, replaceRubric, saveCorrection, saveSemesterComment } from './grading.js';
import { getStudentGradeExport } from './grade-export.js';
import { getPublicationReview } from './publications.js';
import { getCorrectionContext } from './proposals.js';
import { eq } from 'drizzle-orm';
import { getAnnualData, decideAnnualYear } from './annual.js';
import { copyModuleToClass } from './service.js';
import type { OralGradeCommand, OralScheduleCommand } from '../../domain/oral-defense.js';

let client: Client,
	db: Database,
	f: Awaited<ReturnType<typeof seedOralDefense>>,
	other: Awaited<ReturnType<typeof seedFoundationFixtures>>;
beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	other = await seedFoundationFixtures(db);
	f = await seedOralDefense(db);
});
afterEach(() => client.close());
const workspace = (ids: string[] = []) => getOralWorkspace(db, f.contextId, f.oral.id, ids);
const command = (): OralGradeCommand => ({
	requestId: crypto.randomUUID(),
	contextRevision: f.contextRevision,
	rubricRevision: f.rubricRevision,
	students: f.members.slice(0, 2).map((s, i) => ({
		studentId: s.id,
		expectedRevision: 0,
		status: i === 0 ? 'graded' : 'to_evaluate',
		observation: i === 0 ? 'PRIVATE_ORAL_OBSERVATION' : '',
		scores: f.oral.lines.map((line, j) => ({ lineId: line.id, points: i === 0 ? [3, 4, 7][j] : [0, 4, null][j] }))
	}))
});
const save = (input: OralGradeCommand) => saveOralPassage(db, other.teacher, f.contextId, f.oral.id, input);
const schedule = (): OralScheduleCommand => ({
	requestId: crypto.randomUUID(),
	expectedRevision: 0,
	contextRevision: f.contextRevision,
	sessions: [
		{
			id: crypto.randomUUID(),
			startsAt: '2026-12-04T08:00:00.000Z',
			slots: [
				{
					id: crypto.randomUUID(),
					kind: 'passage',
					studentIds: [f.members[2].id],
					durationMinutes: 20,
					postponed: false
				},
				{ id: crypto.randomUUID(), kind: 'break', studentIds: [], durationMinutes: 10, postponed: false }
			]
		}
	]
});
const plan = (input: OralScheduleCommand) => saveOralSchedule(db, other.teacher, f.contextId, f.oral.id, input);

it('opens any roster group without a plan, loads only its oral, and saves mixed outcomes into ordinary grading', async () => {
	const before = await workspace();
	expect(before.schedule).toEqual({ revision: 0, sessions: [] });
	expect(before.participants).toEqual([]);
	expect(before.orals.map((a) => a.id)).toEqual([f.oral.id, f.formative.id]);
	await saveSemesterComment(db, f.contextId, f.members[0].id, { expectedRevision: 0, content: 'Semester only' });
	const input = command();
	const receipt = await save(input);
	expect(receipt).toMatchObject({ graded: 1, drafts: 1, absent: 0, requestId: input.requestId });
	const selected = await workspace([f.members[1].id, f.members[0].id]);
	expect(selected.participants.map((s) => s.id)).toEqual([f.members[1].id, f.members[0].id]);
	expect(selected.participants[0]).toMatchObject({
		revision: 1,
		status: 'to_evaluate',
		scores: input.students[1].scores
	});
	expect(selected.participants[1]).toMatchObject({ status: 'graded', observation: 'PRIVATE_ORAL_OBSERVATION' });
	const grid = await getGradeGrid(db, f.moduleId, f.contextId);
	expect(grid.students[0].comment.content).toBe('Semester only');
	expect(JSON.stringify(grid)).not.toContain('PRIVATE_ORAL');
	const pdf = await getStudentGradeExport(db, f.contextId, f.members[0].id);
	expect(pdf.results).toEqual([{ title: 'Résultat oral', mark: 14 }]);
	expect(JSON.stringify(pdf)).not.toContain('PRIVATE_ORAL');
	await expect(getStudentGradeExport(db, f.contextId, f.members[1].id)).rejects.toMatchObject({ status: 409 });
	const review = await getPublicationReview(db, f.moduleId, f.contextId);
	expect(JSON.stringify(review)).not.toContain('PRIVATE_ORAL');
	const delegated = await getCorrectionContext(db, f.moduleId, f.contextId, f.members[0].id);
	expect(JSON.stringify(delegated)).not.toContain('PRIVATE_ORAL');
	expect((await db.select().from(t.oralReceipts)).map((r) => r.receipt)).toEqual([receipt]);
});

it('rolls back the entire group on stale, invalid, duplicate or foreign rows and replays one acknowledged write', async () => {
	const first = command();
	const receipt = await save(first);
	const next = command();
	next.students.forEach((s) => (s.expectedRevision = 1));
	next.students[0].observation = 'Other';
	next.students[1].expectedRevision = 0;
	await expect(save(next)).rejects.toMatchObject({ status: 409 });
	next.students[1].expectedRevision = 1;
	for (const change of [
		{ studentId: other.oldStudent },
		{ studentId: f.members[0].id },
		{ status: 'graded' as const }
	]) {
		await expect(
			save({ ...next, students: [next.students[0], { ...next.students[1], ...change }] })
		).rejects.toBeDefined();
	}
	expect((await workspace([f.members[0].id])).participants[0]).toMatchObject({
		revision: 1,
		observation: 'PRIVATE_ORAL_OBSERVATION'
	});
	expect(await save(next)).toMatchObject({ graded: 0, drafts: 1, updated: 1 });
	expect(await save(first)).toEqual(receipt);
	await expect(save({ ...first, students: next.students })).rejects.toMatchObject({ status: 409 });
	await expect(save({ ...command(), contextRevision: f.contextRevision + 1 })).rejects.toMatchObject({ status: 409 });
	await expect(save({ ...command(), rubricRevision: f.rubricRevision + 1 })).rejects.toMatchObject({ status: 409 });
	await expect(getOralWorkspace(db, f.contextId, other.project, [])).rejects.toMatchObject({ status: 404 });
	await expect(workspace([other.oldStudent])).rejects.toMatchObject({ status: 404 });
});

it('preserves legacy submission metadata, earned zeroes and observations across absence and ordinary correction edits', async () => {
	const s = command().students[1];
	const existing = {
		expectedRevision: 0,
		rubricRevision: f.rubricRevision,
		status: 'to_evaluate' as const,
		scores: s.scores,
		submissionUrl: 'https://example.test/portfolio',
		submittedAt: '2026-11-25T12:01:02.000Z',
		latenessDecision: 'automatic' as const
	};
	await saveCorrection(db, f.contextId, s.studentId, f.oral.id, existing);
	expect((await workspace([s.studentId])).participants[0].observation).toBe('');
	await save({
		...command(),
		students: [
			{
				...s,
				expectedRevision: 1,
				observation: 'Private',
				status: 'absent_justified',
				scores: s.scores.map((x) => ({ ...x, points: null }))
			}
		]
	});
	const grid = await getGradeGrid(db, f.moduleId, f.contextId);
	expect(grid.students[1].corrections[0]).toMatchObject({
		submissionUrl: existing.submissionUrl,
		submittedAt: existing.submittedAt,
		status: 'absent_justified',
		scores: expect.arrayContaining(s.scores)
	});
	await saveCorrection(db, f.contextId, s.studentId, f.oral.id, { ...existing, expectedRevision: 2 });
	const { observation: _observation, ...withoutNote } = s;
	void _observation;
	await save({ ...command(), students: [{ ...withoutNote, expectedRevision: 3, status: 'absent_unjustified' }] });
	expect((await workspace([s.studentId])).participants[0]).toMatchObject({ observation: 'Private', scores: s.scores });
});

it('plans, reorders and postpones independently of grades, with scoped identities and exact retries', async () => {
	const a = schedule();
	const ack = await plan(a);
	const grade = command();
	await save(grade);
	const b = structuredClone(a);
	b.requestId = crypto.randomUUID();
	b.expectedRevision = 1;
	b.sessions[0].slots.reverse();
	b.sessions[0].slots[1].postponed = true;
	await plan(b);
	expect(await plan(a)).toEqual(ack);
	expect((await workspace()).schedule).toEqual({ revision: 2, sessions: b.sessions });
	await expect(plan({ ...b, requestId: crypto.randomUUID() })).rejects.toMatchObject({ status: 409 });
	const foreign = structuredClone(b);
	foreign.expectedRevision = 2;
	foreign.requestId = crypto.randomUUID();
	foreign.sessions[0].slots[1].studentIds = [other.oldStudent];
	await expect(plan(foreign)).rejects.toMatchObject({ status: 404 });
	const elsewhere = { ...a, requestId: crypto.randomUUID() };
	await expect(saveOralSchedule(db, other.teacher, f.contextId, f.formative.id, elsewhere)).rejects.toMatchObject({
		status: 422
	});
	elsewhere.sessions = [{ ...a.sessions[0], id: crypto.randomUUID() }];
	await expect(saveOralSchedule(db, other.teacher, f.contextId, f.formative.id, elsewhere)).rejects.toMatchObject({
		status: 422
	});
	await expect(plan({ ...b, requestId: grade.requestId })).rejects.toMatchObject({ status: 409 });
	expect((await workspace([f.members[0].id])).participants[0]).toMatchObject({ status: 'graded', revision: 1 });
	expect((await getOralWorkspace(db, f.contextId, f.formative.id, [])).schedule.sessions).toEqual([]);
	const copy = await copyModuleToClass(db, f.moduleId, other.currentClass);
	const grid = await getGradeGrid(db, copy.id);
	const ctx = grid.rubric!.contexts[0].id,
		oral = grid.rubric!.assessments.find((a) => a.kind === 'oral')!;
	expect((await getOralWorkspace(db, ctx, oral.id, [])).schedule.sessions).toEqual([]);
});

it('invalidates a reviewed year after planning and purges private oral data only in the selected year', async () => {
	const older = await seedOralDefense(db, 3, '2024-2025');
	const otherSchedule = schedule();
	otherSchedule.sessions[0].slots[0].studentIds = [older.members[0].id];
	await saveOralSchedule(db, other.teacher, older.contextId, older.oral.id, {
		...otherSchedule,
		contextRevision: older.contextRevision
	});
	await saveOralPassage(db, other.teacher, older.contextId, older.oral.id, {
		requestId: crypto.randomUUID(),
		contextRevision: older.contextRevision,
		rubricRevision: older.rubricRevision,
		students: [
			{
				studentId: older.members[0].id,
				expectedRevision: 0,
				status: 'to_evaluate',
				scores: older.oral.lines.map((line) => ({ lineId: line.id, points: 0 })),
				observation: 'Other year'
			}
		]
	});
	const reviewed = await getAnnualData(db, other.teacher, f.academicYear);
	const close = {
		academicYear: f.academicYear,
		action: 'purge' as const,
		requestId: crypto.randomUUID(),
		reviewToken: reviewed.selected!.reviewToken,
		typedYear: f.academicYear,
		pdfsKept: true,
		nextAcademicYear: '2027-2028',
		moduleChoices: [...new Set(reviewed.selected!.contexts.map((c) => c.moduleId))].map((moduleId) => ({
			moduleId,
			decision: moduleId === f.moduleId ? ('continue' as const) : ('pause' as const)
		}))
	};
	await plan(schedule());
	await expect(decideAnnualYear(db, other.teacher, close)).rejects.toMatchObject({ status: 409 });
	await save(command());
	const latest = await getAnnualData(db, other.teacher, f.academicYear);
	await decideAnnualYear(db, other.teacher, { ...close, reviewToken: latest.selected!.reviewToken });
	expect(await db.select().from(t.oralSchedules)).toHaveLength(1);
	expect((await db.select().from(t.oralObservations)).map((note) => note.content)).toEqual(['Other year']);
	expect((await db.select().from(t.oralReceipts)).map((receipt) => receipt.contextId)).toEqual([
		older.contextId,
		older.contextId
	]);
	expect((await getOralWorkspace(db, older.contextId, older.oral.id, [older.members[0].id])).schedule.sessions).toEqual(
		otherSchedule.sessions
	);
	await expect(workspace()).rejects.toBeDefined();
	const nextYearGrid = await getGradeGrid(db, f.moduleId);
	const nextYear = await getOralWorkspace(db, nextYearGrid.contextId!, f.oral.id);
	expect(nextYear).toMatchObject({
		academicYear: '2027-2028',
		roster: [],
		participants: [],
		schedule: { revision: 0, sessions: [] }
	});
});

it('retains the raw points of a reviewed grade after its rubric maximum decreases', async () => {
	await save(command());
	const rubric = await getRubric(db, f.moduleId);
	const changed = rubric.assessments.map((a) =>
		a.id !== f.oral.id ? a : { ...a, lines: a.lines.map((line, i) => (i === 2 ? { ...line, maxPoints: 5 } : line)) }
	);
	const updated = await replaceRubric(db, f.moduleId, {
		expectedRevision: rubric.module.revision,
		assessments: changed,
		results: rubric.results,
		contexts: []
	});
	const student = (await workspace([f.members[0].id])).participants[0];
	expect(student.needsReview).toBe(true);
	expect(student.scores[2].points).toBe(7);
	const input = command();
	input.rubricRevision = updated.module.revision;
	input.students = [{ ...input.students[0], expectedRevision: student.revision }];
	await expect(save(input)).rejects.toMatchObject({ status: 422 });
	input.students[0].scores[2].points = 5;
	await expect(save(input)).rejects.toMatchObject({ status: 422 });
	expect((await workspace([student.id])).participants[0].needsReview).toBe(true);
	input.students[0].reviewed = true;
	expect(await save(input)).toMatchObject({ graded: 1, updated: 0 });
});

it('disallows new oral work for archived years and retired assessments, keeping other results independent', async () => {
	const input = command();
	await save(input);
	await saveOralPassage(db, other.teacher, f.contextId, f.formative.id, {
		...input,
		requestId: crypto.randomUUID(),
		students: [{ ...input.students[0], scores: [{ lineId: f.formative.lines[0].id, points: 5 }] }]
	});
	expect((await getStudentGradeExport(db, f.contextId, f.members[0].id)).results[0].mark).toBe(14);
	await db.update(t.assessments).set({ retiredAt: new Date() }).where(eq(t.assessments.id, f.formative.id));
	await expect(getOralWorkspace(db, f.contextId, f.formative.id, [])).rejects.toMatchObject({ status: 404 });
	const review = await getAnnualData(db, other.teacher, f.academicYear);
	await decideAnnualYear(db, other.teacher, {
		academicYear: f.academicYear,
		action: 'archive',
		typedYear: f.academicYear,
		pdfsKept: true,
		requestId: crypto.randomUUID(),
		reviewToken: review.selected!.reviewToken
	});
	await expect(workspace()).rejects.toMatchObject({ status: 404 });
	await expect(plan(schedule())).rejects.toMatchObject({ status: 404 });
	await expect(save(command())).rejects.toMatchObject({ status: 404 });
});
