import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { copyFile, mkdir, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createDatabase } from './index.js';
import { lessons, modules, teachingContexts } from './schema.js';

it('erases only preparation text from existing modules and annual contexts and blocks legacy writes', async () => {
	await using directory = await mkdtempDisposable(join(tmpdir(), 'campus-preparation-notes-'));
	await mkdir(join(directory.path, 'meta'));
	const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8'));
	journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx <= 26);
	await writeFile(join(directory.path, 'meta/_journal.json'), JSON.stringify(journal));
	for (const { tag } of journal.entries) await copyFile(`drizzle/${tag}.sql`, join(directory.path, `${tag}.sql`));

	const client = createClient({ url: ':memory:' });
	try {
		const db = createDatabase(client);
		await migrate(db, { migrationsFolder: directory.path });
		const archivedAt = new Date('2026-07-10T00:00:00Z');
		const references = { sourceLinks: [{ label: 'Teaching reference', url: 'https://example.test/guide' }] };
		const formerNotes = { framing: 'Old pedagogical notes', nextSteps: 'Old next steps', ...references };
		const retainedPreparation = { ...references, framing: '', nextSteps: '' };
		const writeModule = (id: string) =>
			db
				.insert(modules)
				.values({ id, title: 'Archived course', sourcePath: '/fictional/course', preparation: formerNotes });
		const writeContext = (id: string) =>
			db.insert(teachingContexts).values({
				id,
				moduleId: 'legacy-module',
				className: 'Fictional group',
				academicYear: '2025-2026',
				archivedAt,
				preparation: formerNotes
			});
		await writeModule('legacy-module');
		await writeContext('legacy-context');
		await db.insert(lessons).values({
			id: 'legacy-lesson',
			contextId: 'legacy-context',
			title: 'Fictional lesson',
			startsAt: new Date('2026-06-08T08:00:00Z'),
			endsAt: new Date('2026-06-08T10:00:00Z'),
			recap: 'Legacy lesson recap',
			toDo: 'Legacy lesson follow-up'
		});
		const previousLessons = await db.select().from(lessons);
		const [previousModule] = await db.select().from(modules);
		const [previousContext] = await db.select().from(teachingContexts);
		await migrate(db, { migrationsFolder: './drizzle' });
		expect(await db.select().from(modules)).toEqual([{ ...previousModule, preparation: retainedPreparation }]);
		expect(await db.select().from(teachingContexts)).toEqual([
			{ ...previousContext, preparation: retainedPreparation }
		]);
		expect(await db.select().from(lessons)).toEqual(previousLessons);

		await db.update(modules).set({ preparation: formerNotes });
		await db.update(teachingContexts).set({ preparation: formerNotes });
		await writeModule('legacy-insert-module');
		await writeContext('legacy-insert-context');
		expect(await db.select({ preparation: modules.preparation }).from(modules)).toEqual([
			{ preparation: retainedPreparation },
			{ preparation: retainedPreparation }
		]);
		expect(await db.select({ preparation: teachingContexts.preparation }).from(teachingContexts)).toEqual([
			{ preparation: retainedPreparation },
			{ preparation: retainedPreparation }
		]);
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
	} finally {
		client.close();
	}
});
