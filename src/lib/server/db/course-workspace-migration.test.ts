import { createClient } from '@libsql/client';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { expect, it } from 'vitest';
import { createDatabase } from './index.js';
import { seedFoundationFixtures } from './testing/fixtures.js';
import { getPublicModule, getPublicationReview } from '../teaching/publications.js';
import { getGradeGrid } from '../teaching/grading.js';

it('upgrades a populated 0023 database without widening public delivery, finalizing live grades or altering prior rows', async () => {
	const client = createClient({ url: ':memory:' });
	try {
		const versions = readMigrationFiles({ migrationsFolder: './drizzle' });
		await client.migrate(versions.slice(0, 24).flatMap((entry) => entry.sql));
		const db = createDatabase(client),
			ids = await seedFoundationFixtures(db);
		const published = {
			version: 2,
			title: 'Version publique approuvée',
			description: 'Description antérieure',
			className: 'B2 Demo',
			academicYear: '2026-2027',
			objectives: [],
			resources: [],
			rubric: [],
			deadlines: [],
			lessonNotes: [],
			recap: '',
			toDo: '',
			studentContent: { instructions: 'Ancienne consigne validée', projectInstructions: '', exercises: [] }
		};
		await client.execute({
			sql: 'INSERT INTO module_publication (id, context_id, snapshot, source_revision, published_at) VALUES (?, ?, ?, 1, 0)',
			args: [crypto.randomUUID(), ids.currentContext, JSON.stringify(published)]
		});
		await client.execute({
			sql: 'INSERT INTO public_module_link (id,module_id,context_id,published_context_id) VALUES (?,?,?,?)',
			args: [ids.currentContext, ids.module, ids.currentContext, ids.currentContext]
		});
		await client.execute({
			sql: 'UPDATE module SET title=? WHERE id=?',
			args: ['Contenu privé postérieur', ids.module]
		});
		const names = (
			await client.execute(
				"SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name"
			)
		).rows.map((row) => String(row.name));
		const queries = await Promise.all(
			names.map(async (name) => {
				const columns = (await client.execute('PRAGMA table_info("' + name + '")')).rows.map(
					(row) => '"' + row.name + '"'
				);
				return 'SELECT ' + columns.join(',') + ' FROM "' + name + '" ORDER BY rowid';
			})
		);
		const rows = () => Promise.all(queries.map(async (query) => (await client.execute(query)).rows));
		const before = await rows();
		for (const migration of versions.slice(24, 27)) await client.migrate(migration.sql);
		expect(await rows()).toEqual(before);
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
		const review = (await getPublicationReview(db, ids.module, ids.currentContext)).selected!;
		expect(review).toMatchObject({
			changed: true,
			continuous: false,
			previous: null,
			published: { title: published.title },
			draft: { title: 'Contenu privé postérieur' }
		});
		expect((await getPublicModule(db, ids.currentContext)).snapshot.title).toBe(published.title);
		expect((await getGradeGrid(db, ids.module, ids.currentContext)).finalization).toBeUndefined();
		for (const name of ['grade_finalization', 'finalized_student_grade', 'annual_grade_policy'])
			expect((await client.execute('SELECT count(*) AS n FROM ' + name)).rows[0].n).toBe(0);
	} finally {
		client.close();
	}
});
