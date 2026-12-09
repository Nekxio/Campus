import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, type InStatement } from '@libsql/client';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { expect, it, vi } from 'vitest';
import { calculateAssessment } from '../../domain/grade-calculation.js';
import { getGradeGrid, getRubric } from '../teaching/grading.js';
import { createDatabase } from './index.js';

const migrationFolder = './drizzle';
const targetModule = 'audit-rubric-module-0';
const corpus = 'WITH RECURSIVE items(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM items WHERE n < 1999)';
const preparation = '{"framing":"","nextSteps":"","sourceLinks":[]}';

const seedHistoryAt0017 = (client: ReturnType<typeof createClient>) =>
	client.batch(
		[
			`INSERT INTO user (id, name, email, created_at, updated_at)
			VALUES ('demo-teacher', 'Fictional teacher', 'teacher@example.test', 0, 0)`,
			`INSERT INTO module (id, title, preparation, created_at)
			VALUES ('demo-module', 'Fictional teaching module', '${preparation}', 0)`,
			`INSERT INTO class (id, name, academic_year, created_at) VALUES
				('demo-old-class', 'Fictional class', '2025-2026', 0),
				('demo-class', 'Fictional class', '2026-2027', 0)`,
			`INSERT INTO teaching_context (id, module_id, class_id, class_name, academic_year, preparation, archived_at, created_at) VALUES
				('demo-old-context', 'demo-module', 'demo-old-class', 'Fictional class', '2025-2026', '${preparation}', unixepoch('2026-09-01') * 1000, 0),
				('demo-context', 'demo-module', 'demo-class', 'Fictional class', '2026-2027', '${preparation}', NULL, 0)`,
			`INSERT INTO student (id, class_id, name) VALUES
				('demo-old-student', 'demo-old-class', 'Fictional former student'),
				('demo-student', 'demo-class', 'Fictional current student')`,
			`INSERT INTO lesson (id, context_id, title, starts_at, ends_at) VALUES
				('demo-old-lesson', 'demo-old-context', 'Fictional archived lesson', unixepoch('2025-10-13 08:00') * 1000, unixepoch('2025-10-13 10:00') * 1000),
				('demo-lesson', 'demo-context', 'Fictional quiz lesson', unixepoch('2026-10-12 08:00') * 1000, unixepoch('2026-10-12 10:00') * 1000)`,
			`INSERT INTO assessment (id, module_id, title, kind, position) VALUES
				('demo-project', 'demo-module', 'Project', 'project', 0), ('demo-quiz-assessment', 'demo-module', 'Quiz', 'quiz', 1)`,
			`INSERT INTO rubric_group (id, assessment_id, title) VALUES
				('demo-project-group', 'demo-project', 'Features'), ('demo-quiz-group', 'demo-quiz-assessment', 'Quiz')`,
			`INSERT INTO rubric_line (id, assessment_id, group_id, label, max_points, position) VALUES
				('demo-first-line', 'demo-project', 'demo-project-group', 'First feature', 10, 0),
				('demo-second-line', 'demo-project', 'demo-project-group', 'Second feature', 10, 1),
				('demo-quiz-line', 'demo-quiz-assessment', 'demo-quiz-group', 'Quiz result', 1, 0)`,
			`INSERT INTO result_definition (id, module_id, title, rule)
				VALUES ('demo-result', 'demo-module', 'Project result', '{"kind":"points_ratio","assessmentIds":["demo-project"]}')`,
			`INSERT INTO assessment_deadline (id, context_id, module_id, assessment_id, due_at, submission_instructions)
				VALUES ('demo-deadline', 'demo-old-context', 'demo-module', 'demo-project', unixepoch('2025-11-01 17:00') * 1000, 'Use the external repository.')`,
			`INSERT INTO correction (id, context_id, module_id, student_id, assessment_id, status, submitted_at, submission_url) VALUES
				('demo-project-correction', 'demo-old-context', 'demo-module', 'demo-old-student', 'demo-project', 'graded', unixepoch('2025-11-01 16:00') * 1000, 'https://example.test/old-repository'),
				('demo-quiz-correction', 'demo-context', 'demo-module', 'demo-student', 'demo-quiz-assessment', 'graded', NULL, NULL)`,
			`INSERT INTO score (id, correction_id, assessment_id, line_id, points) VALUES
				('demo-old-score', 'demo-project-correction', 'demo-project', 'demo-first-line', 7),
				('demo-old-second-score', 'demo-project-correction', 'demo-project', 'demo-second-line', 4),
				('demo-quiz-score', 'demo-quiz-correction', 'demo-quiz-assessment', 'demo-quiz-line', 0)`,
			`INSERT INTO quiz_draft (id, module_id, context_id, lesson_id, assessment_id, line_id, content, created_at)
				VALUES ('demo-quiz', 'demo-module', 'demo-context', 'demo-lesson', 'demo-quiz-assessment', 'demo-quiz-line',
				'{"version":1,"title":"Fictional quiz","durationSeconds":60,"questions":[{"id":"00000000-0000-4000-8000-000000000001","type":"true_false","prompt":"Is 1 + 1 equal to 2?","options":[{"id":"00000000-0000-4000-8000-000000000002","text":"True"},{"id":"00000000-0000-4000-8000-000000000003","text":"False"}],"correctOptionIds":["00000000-0000-4000-8000-000000000002"]}]}', 0)`,
			`INSERT INTO quiz_run (id, quiz_id, context_id, teacher_id, status, opening_fingerprint, shuffle_seed, grade_baselines, created_at)
				VALUES ('demo-run', 'demo-quiz', 'demo-context', 'demo-teacher', 'closed', 'fictional-opening', 'fictional-seed',
				'[ {"studentId":"demo-student","name":"Fictional current student","correctionRevision":0,"requestId":"00000000-0000-4000-8000-000000000004"} ]',
				unixepoch('2026-10-12 08:30') * 1000)`,
			`INSERT INTO quiz_grade_report (id, quiz_id, run_id, context_id, student_id, correction_id, line_id, points, source, correction_revision, created_at)
				VALUES ('demo-report', 'demo-quiz', 'demo-run', 'demo-context', 'demo-student', 'demo-quiz-correction', 'demo-quiz-line', 0, 'attempt', 1, unixepoch('2026-10-12 08:31') * 1000)`
		],
		'write'
	);

const seedRubrics = (client: ReturnType<typeof createClient>) =>
	client.batch(
		[
			`${corpus} INSERT INTO module (id, title, preparation, created_at)
			SELECT 'audit-rubric-module-' || n, 'Fictional module', '{"framing":"","nextSteps":"","sourceLinks":[]}', 0
			FROM items WHERE n < 250`,
			`${corpus} INSERT INTO assessment (id, module_id, title, kind, position, retired_at)
			SELECT 'assessment-' || n, 'audit-rubric-module-' || (n / 8), 'Section', 'other', n % 8,
				CASE WHEN n >= 8 AND n % 4 = 0 THEN 1 END FROM items`,
			`${corpus} INSERT INTO rubric_group (id, assessment_id, title, position, retired_at)
			SELECT 'group-' || n, 'assessment-' || n, 'Group', n % 8,
				CASE WHEN n >= 8 AND n % 4 = 0 THEN 1 END FROM items`,
			`${corpus} INSERT INTO rubric_line (id, assessment_id, group_id, label, max_points, position, retired_at)
			SELECT 'line-' || n, 'assessment-' || n, 'group-' || n, 'Criterion', 10, n % 8,
				CASE WHEN n >= 8 AND n % 4 = 0 THEN 1 END FROM items`
		],
		'write'
	);

it('uses partial indexes for an active rubric without changing historical records', async () => {
	await using directory = await mkdtempDisposable(join(tmpdir(), 'campus-rubric-plan-'));
	const url = pathToFileURL(join(directory.path, 'history.db')).href;
	const client = createClient({ url });
	const querySource = createClient({ url: ':memory:' });
	try {
		const migrations = readMigrationFiles({ migrationsFolder: migrationFolder });
		await client.migrate(migrations.slice(0, 18).flatMap((migration) => migration.sql));
		const db = createDatabase(client);
		await seedHistoryAt0017(client);
		await seedRubrics(client);

		const readRows = async (sql: string) => (await client.execute(sql)).rows;
		const readGrade = async (contextId: string, assessmentId: string, includeArchived = false) => {
			const grid = await getGradeGrid(db, 'demo-module', contextId, includeArchived);
			const assessment = grid.rubric!.assessments.find(({ id }) => id === assessmentId)!;
			const context = grid.rubric!.contexts.find(({ id }) => id === contextId)!;
			const deadline = context.deadlines.find((entry) => entry.assessmentId === assessmentId);
			const correction = grid.students[0].corrections.find((entry) => entry.assessmentId === assessmentId);
			return { grid, mark: calculateAssessment(assessment, correction, deadline?.dueAt).mark };
		};
		const readHistoricalRecords = async () => ({
			assessments: await readRows(
				"SELECT id, module_id, title, kind, position, retired_at FROM assessment WHERE module_id = 'demo-module' ORDER BY id"
			),
			students: await readRows('SELECT id, class_id, name, position, revision FROM student ORDER BY id'),
			contexts: await readRows(
				'SELECT id, module_id, class_id, class_name, academic_year, preparation, revision, created_at, archived_at FROM teaching_context ORDER BY id'
			),
			deadlines: await readRows(
				'SELECT id, context_id, module_id, assessment_id, due_at, submission_instructions FROM assessment_deadline ORDER BY id'
			),
			lessons: await readRows(
				'SELECT id, context_id, title, starts_at, ends_at, recap, to_do, exercise_ids FROM lesson ORDER BY id'
			),
			corrections: await readRows(
				'SELECT id, context_id, module_id, student_id, assessment_id, status, revision, submitted_at, submission_url, lateness_decision, needs_review FROM correction ORDER BY id'
			),
			scores: await readRows('SELECT id, correction_id, assessment_id, line_id, points FROM score ORDER BY id'),
			quizRuns: await readRows(
				'SELECT id, quiz_id, context_id, teacher_id, status, source_run_id, quiz_revision, opening_fingerprint, shuffle_seed, grade_baselines, created_at FROM quiz_run ORDER BY id'
			),
			quizResults: await readRows(
				'SELECT id, quiz_id, run_id, context_id, student_id, correction_id, line_id, points, source, correction_revision, created_at FROM quiz_grade_report ORDER BY id'
			)
		});
		const history = await readHistoricalRecords();
		expect(history.quizResults).toMatchObject([{ correction_id: 'demo-quiz-correction', points: 0 }]);
		// Capture today's actual rubric queries on the current schema, then explain them against each historical index set.
		await querySource.migrate(migrations.flatMap((migration) => migration.sql));
		await seedRubrics(querySource);
		const execute = vi.spyOn(querySource, 'execute');
		const rubric = await getRubric(createDatabase(querySource), targetModule);
		const statements = execute.mock.calls.map(([statement]): InStatement => statement);
		execute.mockRestore();
		const queries = ['assessment', 'rubric_group', 'rubric_line'].map((table) =>
			statements.find(
				(statement): statement is Exclude<InStatement, string> =>
					typeof statement !== 'string' && statement.sql.includes(`from "${table}"`)
			)!
		);
		const explain = async () => {
			const planner = createClient({ url });
			try {
				return await Promise.all(
					queries.map(async ({ sql, args }) =>
						(await planner.execute({ sql: `EXPLAIN QUERY PLAN ${sql}`, args })).rows
							.map((row) => String(row.detail))
							.join('\n')
					)
				);
			} finally {
				planner.close();
			}
		};
		expect(rubric.assessments).toHaveLength(8);
		const before = await explain();
		expect(before).toEqual([
			expect.stringContaining('SCAN assessment'),
			expect.stringContaining('SCAN rubric_group'),
			expect.stringContaining('SCAN rubric_line')
		]);
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
		const pagesBefore = Number((await client.execute('PRAGMA page_count')).rows[0].page_count);
		expect(migrations[18], 'The active rubric index migration follows 0017').toBeDefined();
		const start = performance.now();
		await client.migrate(migrations[18].sql);
		const elapsed = performance.now() - start;
		const pagesAfter = Number((await client.execute('PRAGMA page_count')).rows[0].page_count);
		const pageSize = Number((await client.execute('PRAGMA page_size')).rows[0].page_size);
		const after = await explain();
		console.log(
			`Rubric index migration: ${elapsed.toFixed(1)} ms, ${(pagesAfter - pagesBefore) * pageSize} bytes added\n${after.join('\n')}`
		);
		expect(after).toEqual([
			expect.stringContaining('SEARCH assessment USING INDEX assessment_active_module_position_idx'),
			expect.stringContaining('SEARCH rubric_group USING INDEX rubric_group_active_assessment_position_idx'),
			expect.stringContaining('SEARCH rubric_line USING INDEX rubric_line_active_assessment_position_idx')
		]);
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
		expect(await readHistoricalRecords()).toEqual(history);

		await client.migrate(migrations.slice(19).flatMap((migration) => migration.sql));
		const projectGrade = await readGrade('demo-old-context', 'demo-project', true);
		const quizGrade = await readGrade('demo-context', 'demo-quiz-assessment');
		expect(projectGrade.mark).toBe(11);
		expect(projectGrade.grid.students).toMatchObject([
			{
				id: 'demo-old-student',
				corrections: [
					{
						scores: [
							{ lineId: 'demo-first-line', points: 7 },
							{ lineId: 'demo-second-line', points: 4 }
						]
					}
				]
			}
		]);
		expect(quizGrade.mark).toBe(0);
		expect(quizGrade.grid.students).toMatchObject([
			{ id: 'demo-student', corrections: [{ scores: [{ lineId: 'demo-quiz-line', points: 0 }] }] }
		]);
		expect(await getRubric(db, targetModule)).toEqual(rubric);
		expect(await readHistoricalRecords()).toEqual(history);
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
	} finally {
		querySource.close();
		client.close();
	}
});
