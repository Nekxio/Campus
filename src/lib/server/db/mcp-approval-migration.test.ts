import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { issueAgentKey, authenticateAgent } from '../agent/keys.js';
import { createAuth } from '../auth.js';
import { createDatabase } from './index.js';
import { publicClassLinks, publicModuleLinks, mcpApprovals } from './schema.js';
import { seedFoundationFixtures } from './testing/fixtures.js';

it('upgrades 0021 without modifying existing fictional agent keys, scores, public links or foreign keys', async () => {
	const baseline = await mkdtemp(join(tmpdir(), 'campus-approval-migration-'));
	const client = createClient({ url: ':memory:' });
	const db = createDatabase(client);
	try {
		const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8'));
		journal.entries = journal.entries.filter(({ idx }: { idx: number }) => idx < 22);
		await mkdir(join(baseline, 'meta'));
		await writeFile(join(baseline, 'meta/_journal.json'), JSON.stringify(journal));
		await Promise.all(
			journal.entries.map(({ tag }: { tag: string }) => copyFile(`drizzle/${tag}.sql`, join(baseline, `${tag}.sql`)))
		);
		await migrate(db, { migrationsFolder: baseline });
		const ids = await seedFoundationFixtures(db);
		await db.insert(publicClassLinks).values({ id: crypto.randomUUID(), classId: ids.currentClass });
		await db.insert(publicModuleLinks).values({
			id: crypto.randomUUID(),
			moduleId: ids.module,
			contextId: ids.currentContext,
			publishedContextId: ids.oldContext
		});
		const auth = await createAuth(
			{
				ORIGIN: 'https://campus.example.test',
				BETTER_AUTH_SECRET: randomBytes(32).toString('hex')
			},
			client
		);
		const key = await issueAgentKey(auth, client, 'teacher@example.test');
		const tables = await client.execute(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_\\_%' ESCAPE '\\'"
		);
		const readRows = () =>
			Promise.all(
				tables.rows.map(({ name }) => {
					if (typeof name !== 'string' || !/^[a-z_]+$/u.test(name)) throw new Error('Unexpected fixture table name');
					return client.execute(`SELECT * FROM "${name}" ORDER BY rowid`).then(({ rows }) => rows);
				})
			);
		const rows = await readRows();
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
		// Freeze the upper bound as well, so future migrations cannot obscure this proof.
		const nextTag = '0022_mcp_approval';
		const next = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8')).entries.find(
			({ tag }: { tag: string }) => tag === nextTag
		);
		journal.entries.push(next);
		await writeFile(join(baseline, 'meta/_journal.json'), JSON.stringify(journal));
		await copyFile(`drizzle/${nextTag}.sql`, join(baseline, `${nextTag}.sql`));
		await migrate(db, { migrationsFolder: baseline });
		expect(await db.select().from(mcpApprovals)).toEqual([]);
		expect(await readRows()).toEqual(rows);
		expect((await client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
		expect(await authenticateAgent(auth, client, key.key, 'update')).toMatchObject({
			teacherId: ids.teacher,
			keyId: key.id
		});
	} finally {
		client.close();
		await rm(baseline, { recursive: true, force: true });
	}
});
