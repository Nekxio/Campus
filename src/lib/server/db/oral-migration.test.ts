import { it, expect } from 'vitest';
import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { copyFile, mkdir, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createDatabase } from './index.js';
import { seedFoundationFixtures } from './testing/fixtures.js';
import { seedOralDefense } from './testing/oral-defense-fixtures.js';
import { getGradeGrid, saveCorrection } from '../teaching/grading.js';
import { getOralWorkspace } from '../teaching/oral-defense.js';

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
		await seedFoundationFixtures(db);
		const f = await seedOralDefense(db);
		const student = f.members[0];
		const scores = f.oral.lines.map((line, i) => ({ lineId: line.id, points: i }));
		await saveCorrection(db, f.contextId, student.id, f.oral.id, {
			expectedRevision: 0,
			rubricRevision: f.rubricRevision,
			status: 'graded',
			scores,
			submissionUrl: null,
			submittedAt: null,
			latenessDecision: 'automatic'
		});
		const before = await getGradeGrid(db, f.moduleId, f.contextId);
		await migrate(db, { migrationsFolder: './drizzle' });
		expect(await getGradeGrid(db, f.moduleId, f.contextId)).toEqual(before);
		const workspace = await getOralWorkspace(db, f.contextId, f.oral.id, [student.id]);
		expect(workspace.participants[0]).toMatchObject({ status: 'graded', revision: 1, scores, observation: '' });
		expect(workspace.schedule).toEqual({ revision: 0, sessions: [] });
	} finally {
		client.close();
	}
});
