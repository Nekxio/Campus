import { it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { copyFile, mkdir, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createDatabase } from './index.js';
import { getGradeGrid } from '../teaching/grading.js';
import { getOralWorkspace } from '../teaching/oral-defense.js';
import { getModule } from '../teaching/service.js';
import { calculateAssessment } from '../../domain/grade-calculation.js';

const studentId = '00000000-0000-4000-8000-000000000001';
const roster = [
	{ id: studentId, name: 'Alix Demo' },
	{ id: '00000000-0000-4000-8000-000000000002', name: 'Noé Demo' },
	{ id: '00000000-0000-4000-8000-000000000003', name: 'Lou Demo' }
];
const recordedScores = [
	{ lineId: 'demo-line-1', points: 0 },
	{ lineId: 'demo-line-2', points: 1 },
	{ lineId: 'demo-line-3', points: 2 }
];
const lessonStart = '2026-10-12T08:00:00.000Z';
const lessonEnd = '2026-10-12T10:00:00.000Z';
const preparation = '{"framing":"","nextSteps":"","sourceLinks":[]}';

const seedOralAt0016 = (client: ReturnType<typeof createClient>) =>
	client.batch(
		[
			{
				sql: "INSERT INTO module (id, title, preparation, revision, created_at) VALUES ('demo-module', 'Fictional module', ?, 2, ?)",
				args: [preparation, Date.parse(lessonStart)]
			},
			{
				sql: "INSERT INTO class (id, name, academic_year, created_at) VALUES ('demo-class', 'Fictional class', '2026-2027', ?)",
				args: [Date.parse(lessonStart)]
			},
			{
				sql: `INSERT INTO teaching_context (id, module_id, class_id, class_name, academic_year, preparation, created_at)
				VALUES ('demo-context', 'demo-module', 'demo-class', 'Fictional class', '2026-2027', ?, ?)`,
				args: [preparation, Date.parse(lessonStart)]
			},
			...roster.map(({ id, name }, position) => ({
				sql: "INSERT INTO student (id, class_id, name, position) VALUES (?, 'demo-class', ?, ?)",
				args: [id, name, position]
			})),
			{
				sql: `INSERT INTO lesson (id, context_id, title, starts_at, ends_at)
				VALUES ('demo-lesson', 'demo-context', 'Fictional lesson', ?, ?)`,
				args: [Date.parse(lessonStart), Date.parse(lessonEnd)]
			},
			`INSERT INTO assessment (id, module_id, title, kind, purpose, position) VALUES
				('demo-oral', 'demo-module', 'Project defense', 'oral', 'graded', 0),
				('demo-formative', 'demo-module', 'Practice defense', 'oral', 'formative', 1)`,
			`INSERT INTO rubric_group (id, assessment_id, title) VALUES
				('demo-group', 'demo-oral', 'Presentation'), ('demo-practice', 'demo-formative', 'Practice')`,
			`INSERT INTO rubric_line (id, assessment_id, group_id, label, max_points, position) VALUES
				('demo-line-1', 'demo-oral', 'demo-group', 'Demonstration', 5, 0),
				('demo-line-2', 'demo-oral', 'demo-group', 'Technical choices', 5, 1),
				('demo-line-3', 'demo-oral', 'demo-group', 'Questions', 10, 2),
				('demo-practice-line', 'demo-formative', 'demo-practice', 'Demonstration', 5, 0)`,
			`INSERT INTO result_definition (id, module_id, title, rule)
				VALUES ('demo-result', 'demo-module', 'Oral result', '{"kind":"points_ratio","assessmentIds":["demo-oral"]}')`,
			{
				sql: `INSERT INTO assessment_deadline (id, context_id, module_id, assessment_id, due_at)
				VALUES ('demo-deadline', 'demo-context', 'demo-module', 'demo-oral', ?)`,
				args: [Date.parse(lessonEnd)]
			},
			{
				sql: `INSERT INTO correction (id, context_id, module_id, student_id, assessment_id, status)
				VALUES ('demo-correction', 'demo-context', 'demo-module', ?, 'demo-oral', 'graded')`,
				args: [studentId]
			},
			...recordedScores.map(({ lineId, points }) => ({
				sql: "INSERT INTO score (id, correction_id, assessment_id, line_id, points) VALUES (?, 'demo-correction', 'demo-oral', ?, ?)",
				args: [`score-${lineId}`, lineId, points]
			}))
		],
		'write'
	);

it('upgrades an existing oral correction without changing its recorded points or creating a schedule', async () => {
	await using directory = await mkdtempDisposable(join(tmpdir(), 'campus-oral-migration-'));
	await mkdir(join(directory.path, 'meta'));
	const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8'));
	journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx < 17);
	await writeFile(join(directory.path, 'meta/_journal.json'), JSON.stringify(journal));
	for (const { tag } of journal.entries) await copyFile('drizzle/' + tag + '.sql', join(directory.path, tag + '.sql'));
	const client = createClient({ url: ':memory:' });
	try {
		const db = createDatabase(client);
		await migrate(db, { migrationsFolder: directory.path });
		await seedOralAt0016(client);
		const readGrid = () => getGradeGrid(db, 'demo-module', 'demo-context');
		const readRecordedPoints = async () =>
			(
				await client.execute(`SELECT correction.id AS correction_id, score.id AS score_id, line_id, points
					FROM correction JOIN score ON score.correction_id = correction.id ORDER BY line_id`)
			).rows;
		const readLessonDates = async () =>
			(await client.execute('SELECT id, context_id, starts_at, ends_at FROM lesson')).rows;
		const lessonDates = await readLessonDates();
		const readMark = (grid: Awaited<ReturnType<typeof readGrid>>) =>
			calculateAssessment(grid.rubric!.assessments[0], grid.students[0].corrections[0]).mark;
		const recordedRoster = (await client.execute('SELECT id, name FROM student ORDER BY position')).rows;
		expect(recordedRoster).toEqual(roster);
		const recordedPoints = await readRecordedPoints();
		expect(recordedPoints).toHaveLength(3);
		expect(recordedPoints.map(({ line_id, points }) => ({ lineId: line_id, points }))).toEqual(recordedScores);
		await migrate(db, { migrationsFolder: './drizzle' });
		const after = await readGrid();
		expect(after.students.map(({ id, name }) => ({ id, name }))).toEqual(recordedRoster);
		expect(after.students[0].corrections).toMatchObject([
			{ assessmentId: 'demo-oral', status: 'graded', revision: 1, scores: recordedScores }
		]);
		expect(after.rubric?.contexts[0].deadlines).toMatchObject([{ assessmentId: 'demo-oral', dueAt: lessonEnd }]);
		expect(readMark(after)).toBe(3);
		expect(await readRecordedPoints()).toEqual(recordedPoints);
		expect(await readLessonDates()).toEqual(lessonDates);
		const module = await getModule(db, 'demo-module');
		expect(module.contexts[0].lessons).toMatchObject([{ id: 'demo-lesson', startsAt: lessonStart, endsAt: lessonEnd }]);
		const workspace = await getOralWorkspace(db, 'demo-context', 'demo-oral', [studentId]);
		expect(workspace.roster).toEqual(roster);
		expect(workspace.participants[0]).toMatchObject({
			id: studentId,
			status: 'graded',
			revision: 1,
			scores: recordedScores,
			observation: ''
		});
		expect(workspace.schedule).toEqual({ revision: 0, sessions: [] });
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
	} finally {
		client.close();
	}
});
