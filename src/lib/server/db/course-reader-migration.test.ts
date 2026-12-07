import { it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createDatabase } from './index.js';
import { getPublicModule } from '../teaching/publications.js';

it('backfills the historical reader for its public link even when another link shares its publication', async () => {
	const before = await mkdtemp(join(tmpdir(), 'campus-reader-migration-'));
	const client = createClient({ url: ':memory:' });
	const db = createDatabase(client);
	try {
		const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8'));
		journal.entries = journal.entries.filter(({ idx }: { idx: number }) => idx < 20);
		await mkdir(join(before, 'meta'));
		await writeFile(join(before, 'meta/_journal.json'), JSON.stringify(journal));
		await Promise.all(
			journal.entries.map(({ tag }: { tag: string }) => copyFile(`drizzle/${tag}.sql`, join(before, `${tag}.sql`)))
		);
		await migrate(db, { migrationsFolder: before });
		const publicId = 'c8a5f1a8-b4f1-431f-b048-2f581caf34a7';
		const hiddenId = 'ed07ddd1-dd13-48de-ab73-3c1f8e23cc67';
		const exerciseId = '472d0f61-fb02-4d67-b9a2-9269666bf126';
		const [moduleId, current, retained, peer, unrelated] = Array.from({ length: 5 }, () => crypto.randomUUID());
		const snapshot = {
			version: 2,
			title: 'Archived course',
			description: '',
			className: 'Demo',
			academicYear: '2025-2026',
			objectives: [],
			recap: '',
			toDo: '',
			lessonNotes: [],
			deadlines: [],
			rubric: [],
			resources: [{ id: hiddenId, url: 'https://example.test/hidden', label: 'Hidden handout', kind: 'resource' }],
			studentContent: {
				instructions: '## Pixel & Manette · Commande du premier site de vente\n\nRead the brief.',
				projectInstructions: '',
				exercises: [
					{ id: exerciseId, title: 'Exercise', instructions: '', solution: '', code: '', resourceIds: [hiddenId] }
				],
				resourceGroups: [{ id: 'hidden', label: 'Hidden group', resourceIds: [hiddenId] }]
			}
		};
		await client.batch(
			[
				{
					sql: 'insert into module (id,title,preparation,created_at) values (?,?,?,1)',
					args: [moduleId, 'Demo', '{}']
				},
				...[current, retained, peer, unrelated].map((id) => ({
					sql: "insert into teaching_context (id,module_id,class_name,academic_year,preparation,archived_at,created_at) values (?,?,'Demo','2025-2026','{}',1,1)",
					args: [id, moduleId]
				})),
				...[retained, unrelated].map((id) => ({
					sql: 'insert into module_publication (id,context_id,snapshot,source_revision,published_at) values (?,?,?,1,1)',
					args: [crypto.randomUUID(), id, JSON.stringify(snapshot)]
				})),
				...[
					[publicId, current, retained],
					[peer, peer, retained],
					[unrelated, unrelated, unrelated]
				].map(([id, context, published]) => ({
					sql: 'insert into public_module_link (id,module_id,context_id,published_context_id) values (?,?,?,?)',
					args: [id, moduleId, context, published]
				}))
			],
			'write'
		);
		await migrate(db, { migrationsFolder: './drizzle' });
		const saved = await getPublicModule(db, publicId);
		expect(saved.contextId).toBe(publicId);
		expect(saved.snapshot.resources).toEqual([]);
		expect(saved.snapshot.studentContent.exercises[0].resourceIds).toEqual([]);
		expect(saved.snapshot.studentContent.resourceGroups).toEqual([]);
		expect(saved.snapshot.reader?.exerciseLinks?.[exerciseId][0].target).toEqual({
			tab: 'dossiers',
			anchor: 'pixel-manette'
		});
		for (const id of [peer, unrelated]) {
			const other = (await getPublicModule(db, id)).snapshot;
			expect(other.resources).toEqual(snapshot.resources);
			expect(other.reader).toBeUndefined();
		}
		expect((await client.execute('pragma foreign_key_check')).rows).toEqual([]);
	} finally {
		client.close();
		await rm(before, { recursive: true, force: true });
	}
});
