import { createClient, type InStatement } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { expect, it, vi } from 'vitest';
import { getGradeGrid, getRubric } from '../teaching/grading.js';
import { createDatabase } from './index.js';
import * as tables from './schema.js';
import { seedPublicationFixtures } from './testing/publication-fixtures.js';
import { seedNativeQuizFixtures } from './testing/quiz-fixtures.js';

const migrationFolder = './drizzle';
const targetModule = 'audit-rubric-module-0';
const corpus = 'WITH RECURSIVE items(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM items WHERE n < 1999)';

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
	const client = createClient({ url: ':memory:' });
	try {
		const migrations = readMigrationFiles({ migrationsFolder: migrationFolder });
		await client.migrate(migrations.slice(0, 18).flatMap((migration) => migration.sql));
		const db = createDatabase(client);
		const ids = await seedPublicationFixtures(db);
		const quiz = await seedNativeQuizFixtures(db, ids, true);
		const [draft] = await db.select().from(tables.quizDrafts).where(eq(tables.quizDrafts.id, quiz.quizId));
		const studentId = quiz.roster[0].id;
		const correctionId = crypto.randomUUID();
		await db.insert(tables.corrections).values({
			id: correctionId,
			contextId: quiz.contextId,
			studentId,
			moduleId: quiz.moduleId,
			assessmentId: draft.assessmentId,
			status: 'graded'
		});
		await db.insert(tables.scores).values({
			correctionId,
			assessmentId: draft.assessmentId,
			lineId: draft.lineId,
			points: 0
		});
		await db.update(tables.quizRuns).set({ status: 'closed' }).where(eq(tables.quizRuns.id, quiz.runId));
		await db.insert(tables.quizGradeReports).values({
			quizId: quiz.quizId,
			runId: quiz.runId,
			contextId: quiz.contextId,
			studentId,
			correctionId,
			lineId: draft.lineId,
			points: 0,
			source: 'attempt',
			correctionRevision: 1
		});
		await seedRubrics(client);

		const readHistoricalRecords = async () => ({
			grid: await getGradeGrid(db, ids.module, ids.oldContext, true),
			students: await db.select().from(tables.students),
			contexts: await db.select().from(tables.teachingContexts),
			deadlines: await db.select().from(tables.assessmentDeadlines),
			lessons: await db.select().from(tables.lessons),
			corrections: await db.select().from(tables.corrections),
			scores: await db.select().from(tables.scores),
			quizRuns: await db.select().from(tables.quizRuns),
			quizResults: await db.select().from(tables.quizGradeReports)
		});
		const history = await readHistoricalRecords();
		expect(history.grid.students).toHaveLength(1);
		expect(history.grid.students[0].corrections[0].scores).toContainEqual({ lineId: ids.firstLine, points: 7 });
		expect(history.quizResults).toMatchObject([{ correctionId, points: 0 }]);
		const execute = vi.spyOn(client, 'execute');
		const rubric = await getRubric(db, targetModule);
		const statements = execute.mock.calls.map(([statement]): InStatement => statement);
		execute.mockRestore();
		const queries = ['assessment', 'rubric_group', 'rubric_line'].map((table) =>
			statements.find(
				(statement): statement is Exclude<InStatement, string> =>
					typeof statement !== 'string' && statement.sql.includes(`from "${table}"`)
			)!
		);
		const explain = async () =>
			Promise.all(
				queries.map(async ({ sql, args }) =>
					(await client.execute({ sql: `EXPLAIN QUERY PLAN ${sql}`, args })).rows
						.map((row) => String(row.detail))
						.join('\n')
				)
			);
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
		expect(await getRubric(db, targetModule)).toEqual(rubric);
		expect(await readHistoricalRecords()).toEqual(history);
	} finally {
		client.close();
	}
});
