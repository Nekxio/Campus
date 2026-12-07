import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { OralGradeCommand, OralScheduleCommand } from '../../domain/oral-defense.js';
import { createDatabase } from '../db/index.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { seedOralDefense } from '../db/testing/oral-defense-fixtures.js';
import { getGradeGrid, saveSemesterComment } from '../teaching/grading.js';
import { oralOperations } from './oral-tools.js';

let client: ReturnType<typeof createClient>;
let db: ReturnType<typeof createDatabase>;
let teacher: Awaited<ReturnType<typeof seedFoundationFixtures>>;
let oral: Awaited<ReturnType<typeof seedOralDefense>>;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	teacher = await seedFoundationFixtures(db);
	oral = await seedOralDefense(db);
});
afterEach(() => client.close());

it('saves a group with an exact replay and exposes only selected oral assessments and participants', async () => {
	const operations = oralOperations(db, teacher.teacher);
	const { contextId, rubricRevision, contextRevision } = oral;
	const target = { contextId, assessmentId: oral.oral.id };
	const [first, second, third] = oral.members;
	const command: OralGradeCommand = {
		requestId: crypto.randomUUID(),
		contextRevision,
		rubricRevision,
		students: [first, second].map(({ id }, index) => ({
			studentId: id,
			expectedRevision: 0,
			status: 'graded',
			observation: index ? 'DEMO_UNSELECTED_OBSERVATION' : 'DEMO_SELECTED_OBSERVATION',
			scores: oral.oral.lines.map(({ id, maxPoints }) => ({ lineId: id, points: maxPoints - index }))
		}))
	};
	await saveSemesterComment(db, contextId, first.id, { expectedRevision: 0, content: 'DEMO_SEMESTER_COMMENT' });
	const receipt = await operations.savePassage({ ...target, command });
	expect(receipt).toMatchObject({ graded: 2, requestId: command.requestId });
	expect(await operations.savePassage({ ...target, command })).toEqual(receipt);
	const selected = await operations.getWorkspace({ ...target, studentIds: [first.id, third.id] });
	expect(selected.participants.map(({ id }) => id)).toEqual([first.id, third.id]);
	expect(JSON.stringify(selected)).toContain('DEMO_SELECTED_OBSERVATION');
	expect(JSON.stringify(selected)).not.toMatch(/DEMO_UNSELECTED_OBSERVATION|DEMO_SEMESTER_COMMENT/);
	expect((await getGradeGrid(db, oral.moduleId, contextId)).students[0].corrections[0].status).toBe('graded');
	await expect(operations.getWorkspace({ ...target, studentIds: [teacher.oldStudent] })).rejects.toMatchObject({
		status: 404
	});
	await expect(operations.getWorkspace({ ...target, assessmentId: teacher.project })).rejects.toMatchObject({
		status: 404
	});
	const grade = command.students[0];
	const edit: OralGradeCommand = {
		...command,
		requestId: crypto.randomUUID(),
		students: [{ ...grade, expectedRevision: 1, status: 'to_evaluate' }]
	};
	expect(await operations.reviewPassageImpact({ ...target, command: edit })).toEqual([]);
	edit.students[0].scores = grade.scores.map((score) => ({ ...score, points: null }));
	edit.students[0].observation = '';
	expect(await operations.reviewPassageImpact({ ...target, command: edit })).toMatchObject([
		{
			studentId: first.id,
			name: first.name,
			clearedObservation: true,
			clearedScores: oral.oral.lines.map(({ id, label }) => ({ id, label }))
		}
	]);
	edit.students[0].status = 'absent_justified';
	expect(await operations.reviewPassageImpact({ ...target, command: edit })).toMatchObject([
		{ clearedScores: [], clearedObservation: true }
	]);
	edit.students[0].observation = ' \n';
	expect(await operations.reviewPassageImpact({ ...target, command: edit })).toMatchObject([
		{ clearedScores: [], clearedObservation: true }
	]);
});

it('saves schedules independently and enumerates exact removals before any write', async () => {
	const operations = oralOperations(db, teacher.teacher);
	const target = { contextId: oral.contextId, assessmentId: oral.oral.id };
	const slot = {
		id: crypto.randomUUID(),
		kind: 'passage' as const,
		studentIds: oral.members.map(({ id }) => id),
		durationMinutes: 20,
		postponed: false
	};
	const session = { id: crypto.randomUUID(), startsAt: '2026-12-04T08:00:00.000Z', slots: [slot] };
	const command: OralScheduleCommand = {
		requestId: crypto.randomUUID(),
		expectedRevision: 0,
		contextRevision: oral.contextRevision,
		sessions: [session]
	};
	const first = await operations.saveSchedule({ ...target, command });
	expect(first).toMatchObject({ revision: 1 });
	expect(await operations.saveSchedule({ ...target, command })).toEqual(first);
	const edit = {
		...command,
		requestId: crypto.randomUUID(),
		expectedRevision: 1,
		sessions: [{ ...session, slots: [{ ...slot, durationMinutes: 25 }] }]
	};
	expect(await operations.reviewScheduleImpact({ ...target, command: edit })).toEqual([]);
	expect(await operations.reviewScheduleImpact({ ...target, command: { ...edit, sessions: [] } })).toMatchObject([
		{
			sessionId: session.id,
			startsAt: session.startsAt,
			removedSession: true,
			slots: [{ slotId: slot.id, students: oral.members.map(({ id, name }) => ({ id, name })) }]
		}
	]);
	await operations.saveSchedule({ ...target, command: edit });
	await expect(operations.reviewScheduleImpact({ ...target, command: edit })).rejects.toMatchObject({ status: 409 });
	const workspace = await operations.getWorkspace({ ...target, studentIds: [oral.members[0].id] });
	expect(workspace.schedule.revision).toBe(2);
	expect(workspace.participants[0].revision).toBe(0);
});
