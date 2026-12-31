import { createClient, type TransactionMode } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { spawnSync } from 'node:child_process';
import { createCipheriv, createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
	assertMigrationPrefix,
	productionMigrationSettings,
	inspectProductionJournal,
	createProductionBackup,
	applyPreparedMigrations
} from '../../../../scripts/production-migrations.js';
import { decryptBackupToFile, hashBackup } from '../../../../scripts/production-backup.js';
import { developmentDatabaseUrl } from '../db/targets.js';

const settings = {
	TURSO_DATABASE_URL: 'libsql://production-fixture.turso.io',
	CAMPUS_PRODUCTION_DATABASE_URL: 'libsql://production-fixture.turso.io',
	TURSO_AUTH_TOKEN: 'fictional-token',
	CAMPUS_PRODUCTION_BACKUP_KEY: 'ab'.repeat(32)
};
const migrations = [
	{ hash: 'a'.repeat(64), folderMillis: 1, sql: [], bps: true },
	{ hash: 'b'.repeat(64), folderMillis: 2, sql: [], bps: true }
];

const addFixtureJournal = async (client: ReturnType<typeof createClient>) => {
	await client.execute('CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT, created_at INTEGER)');
	await client.execute({ sql: 'INSERT INTO __drizzle_migrations VALUES (1, ?, 1)', args: [migrations[0].hash] });
};

describe('production migration safety', () => {
	it('accepts only an exact applied prefix, including an already current database', () => {
		expect(assertMigrationPrefix([{ hash: migrations[0].hash, created_at: 1 }], migrations)).toBe(1);
		expect(
			assertMigrationPrefix(
				migrations.map((m) => ({ hash: m.hash, created_at: m.folderMillis })),
				migrations
			)
		).toBe(2);
	});
	it.each(
		[
			[{ hash: 'wrong', created_at: 1 }],
			[{ hash: migrations[1].hash, created_at: 2 }],
			[{ hash: migrations[0].hash, created_at: 2 }],
			[
				{ hash: migrations[0].hash, created_at: 1 },
				{ hash: migrations[0].hash, created_at: 1 }
			],
			[...migrations.map((m) => ({ hash: m.hash, created_at: m.folderMillis })), { hash: 'extra', created_at: 3 }]
		].map((rows) => ({ rows }))
	)('blocks divergent, reordered, duplicate or extra history', ({ rows }) => {
		expect(() => assertMigrationPrefix(rows, migrations)).toThrow('journal');
	});
	it('rejects an invalid local migration order', () => {
		expect(() => assertMigrationPrefix([], [...migrations].reverse())).toThrow('order');
	});
	it('accepts equivalent URLs for the same verified Turso database without requiring a backup key', () => {
		const alias = 'https://production-fixture.turso.io/';
		expect(productionMigrationSettings({ ...settings, CAMPUS_PRODUCTION_DATABASE_URL: alias }).url).toBe(
			settings.TURSO_DATABASE_URL
		);
		expect(
			productionMigrationSettings({ ...settings, TURSO_DATABASE_URL: alias, CAMPUS_PRODUCTION_BACKUP_KEY: undefined })
				.url
		).toBe(alias);
	});
	it('rejects the development host even if both production settings select it', () => {
		for (const url of [developmentDatabaseUrl, developmentDatabaseUrl.replace('libsql:', 'https:')])
			expect(() =>
				productionMigrationSettings({ ...settings, TURSO_DATABASE_URL: url, CAMPUS_PRODUCTION_DATABASE_URL: url })
			).toThrow('development');
	});
	it('rejects credentials or independently configured targets outside the selected Turso host', () => {
		for (const override of [
			{ CAMPUS_PRODUCTION_DATABASE_URL: undefined },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'https://other.turso.io' },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'http://production-fixture.turso.io' },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'https://production-fixture.turso.io:8443' },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'https://production-fixture.turso.io/other' },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'https://production-fixture.turso.io/?option=value' },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'https://production-fixture.turso.io/#fragment' },
			{ CAMPUS_PRODUCTION_DATABASE_URL: 'https://name:password@production-fixture.turso.io' },
			{ TURSO_DATABASE_URL: 'file:local.db', CAMPUS_PRODUCTION_DATABASE_URL: 'file:local.db' },
			{ TURSO_AUTH_TOKEN: '' }
		])
			expect(() => productionMigrationSettings({ ...settings, ...override })).toThrow();
	});
	it('checks foreign keys on the no-migration path before the Worker can deploy', async () => {
		const base = {
			rows: migrations.map((migration) => ({ hash: migration.hash, created_at: migration.folderMillis }))
		};
		const execute = vi
			.fn()
			.mockResolvedValueOnce(base)
			.mockResolvedValueOnce({ rows: [] })
			.mockResolvedValueOnce(base)
			.mockResolvedValueOnce({ rows: [{ table: 'child' }] });
		await expect(inspectProductionJournal({ execute }, migrations)).resolves.toBe(migrations.length);
		await expect(inspectProductionJournal({ execute }, migrations)).rejects.toThrow('foreign key');
		expect(execute).toHaveBeenNthCalledWith(2, 'SELECT 1 FROM pragma_foreign_key_check LIMIT 1');
		expect(execute).toHaveBeenNthCalledWith(4, 'SELECT 1 FROM pragma_foreign_key_check LIMIT 1');
	});
	it('defers the foreign key check when migrations are pending', async () => {
		const execute = vi.fn().mockResolvedValue({
			rows: [{ hash: migrations[0].hash, created_at: migrations[0].folderMillis }]
		});
		await expect(inspectProductionJournal({ execute }, migrations)).resolves.toBe(1);
		expect(execute).toHaveBeenCalledTimes(1);
	});
	it('decrypts legacy backups and preserves the output on authentication or destination failure', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-legacy-backup-'));
		try {
			const sql = 'BEGIN; CREATE TABLE example (name TEXT); COMMIT;\n';
			const header = Buffer.from('CAMPUS-BACKUP-1\n');
			const nonce = Buffer.alloc(12, 1);
			const key = settings.CAMPUS_PRODUCTION_BACKUP_KEY;
			const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), nonce);
			cipher.setAAD(header);
			const encrypted = Buffer.concat([cipher.update(sql), cipher.final()]);
			const backup = Buffer.concat([header, nonce, cipher.getAuthTag(), encrypted]);
			expect(backup.includes(Buffer.from(sql))).toBe(false);
			const input = join(folder, 'legacy.enc');
			const output = join(folder, 'restored.sql');
			await writeFile(input, backup);
			await expect(decryptBackupToFile(input, output, '')).rejects.toThrow('32 hex-encoded bytes');
			await expect(decryptBackupToFile(input, output, 'cd'.repeat(32))).rejects.toThrow();
			await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' });
			await decryptBackupToFile(input, output, key);
			expect(await readFile(output, 'utf8')).toBe(sql);
			await expect(decryptBackupToFile(input, output, key)).rejects.toMatchObject({ code: 'EEXIST' });
			const damaged = Buffer.from(backup);
			damaged[damaged.length - 1] ^= 1;
			await writeFile(input, damaged);
			await expect(decryptBackupToFile(input, join(folder, 'damaged.sql'), key)).rejects.toThrow();
			await expect(readFile(join(folder, 'damaged.sql'))).rejects.toMatchObject({ code: 'ENOENT' });
			expect(await readFile(output, 'utf8')).toBe(sql);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('produces a restorable snapshot with blobs, large integers, generated columns, triggers and sequence state', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-backup-types-'));
		const source = createClient({ url: ':memory:', intMode: 'bigint' });
		const restored = createClient({ url: ':memory:', intMode: 'bigint' });
		try {
			await addFixtureJournal(source);
			await source.executeMultiple(
				`CREATE TABLE sample (id INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT, data BLOB, large INTEGER, derived TEXT GENERATED ALWAYS AS (value || '!') STORED); CREATE TABLE audit (value TEXT); CREATE TRIGGER sample_audit AFTER INSERT ON sample BEGIN INSERT INTO audit VALUES (new.value); END;`
			);
			await source.execute({
				sql: 'INSERT INTO sample (id,value,data,large) VALUES (?,?,?,?)',
				args: [9, "élève\u0000's", new Uint8Array([0, 255]), 9007199254740993n]
			});
			await source.execute('DELETE FROM sample WHERE id = 9');
			await source.execute({
				sql: 'INSERT INTO sample (id,value,data,large) VALUES (?,?,?,?)',
				args: [1, "élève\u0000's", new Uint8Array([0, 255]), 9007199254740993n]
			});
			await source.executeMultiple(`
				CREATE TABLE mixed (id INTEGER PRIMARY KEY, value);
				WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<73)
				INSERT INTO mixed SELECT i, CASE i % 4 WHEN 0 THEN NULL WHEN 1 THEN 1.25 WHEN 2 THEN i WHEN 3 THEN 'é' || char(0) END FROM n;
				INSERT INTO mixed VALUES (-9223372036854775808, -9223372036854775808), (9223372036854775807, zeroblob(65536));
				CREATE TABLE indexed_only (rowid TEXT COLLATE NOCASE, part INTEGER, data BLOB, PRIMARY KEY (rowid DESC, part)) WITHOUT ROWID;
				INSERT INTO indexed_only SELECT 'clé' || id, id, CAST(value AS BLOB) FROM mixed;
			`);
			const backup = join(folder, 'backup.enc');
			const output = join(folder, 'backup.sql');
			const key = settings.CAMPUS_PRODUCTION_BACKUP_KEY;
			const digest = await createProductionBackup(source, backup, key, migrations, 1);
			expect(await hashBackup(backup)).toBe(digest);
			await decryptBackupToFile(backup, output, key);
			await restored.executeMultiple(await readFile(output, 'utf8'));
			for (const query of [
				'SELECT id, typeof(value), value FROM mixed ORDER BY id',
				'SELECT rowid, part, hex(data) FROM indexed_only ORDER BY rowid, part',
				'SELECT id, hex(value), hex(data), large, hex(derived) FROM sample ORDER BY id'
			]) {
				expect((await restored.execute(query)).rows).toEqual((await source.execute(query)).rows);
			}
			expect((await restored.execute('SELECT * FROM sample')).rows).toEqual(
				(await source.execute('SELECT * FROM sample')).rows
			);
			expect((await restored.execute('SELECT * FROM audit')).rows).toEqual(
				(await source.execute('SELECT * FROM audit')).rows
			);
			expect((await restored.execute('PRAGMA integrity_check')).rows[0][0]).toBe('ok');
			await restored.execute("INSERT INTO sample(value) VALUES ('new')");
			expect((await restored.execute("SELECT id FROM sample WHERE value='new'")).rows[0][0]).toBe(10n);
		} finally {
			source.close();
			restored.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('keeps pages and column chunks in the same snapshot when another connection changes a later row', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-backup-snapshot-'));
		const url = pathToFileURL(join(folder, 'source.sqlite')).href;
		const source = createClient({ url, intMode: 'bigint' });
		const writer = createClient({ url });
		const restored = createClient({ url: ':memory:' });
		try {
			await source.execute('PRAGMA journal_mode=WAL');
			await addFixtureJournal(source);
			await source.executeMultiple(`
				CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
				WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<73)
				INSERT INTO sample SELECT i, 'original' FROM n;
				UPDATE sample SET value=CAST(zeroblob(1100000) || value AS TEXT) WHERE id=73;
			`);
			const openSnapshot = source.transaction.bind(source);
			const duringBackup = vi.fn(() => writer.execute("UPDATE sample SET value='updated' WHERE id=73"));
			vi.spyOn(source, 'transaction').mockImplementation(async (mode?: TransactionMode) => {
				const transaction = await openSnapshot(mode);
				const execute = transaction.execute.bind(transaction);
				vi.spyOn(transaction, 'execute').mockImplementation(async (statement) => {
					const result = await execute(statement);
					if (
						typeof statement !== 'string' &&
						statement.sql.includes('AS encoded_values FROM main."sample"') &&
						!duringBackup.mock.calls.length
					)
						await duringBackup();
					return result;
				});
				return transaction;
			});
			const backup = join(folder, 'snapshot.enc');
			const output = join(folder, 'snapshot.sql');
			const key = settings.CAMPUS_PRODUCTION_BACKUP_KEY;
			await createProductionBackup(source, backup, key, migrations, 1);
			await decryptBackupToFile(backup, output, key);
			await restored.executeMultiple(await readFile(output, 'utf8'));
			expect(duringBackup).toHaveBeenCalledOnce();
			expect((await source.execute('SELECT value FROM sample WHERE id=73')).rows[0][0]).toBe('updated');
			expect(
				(
					await restored.execute(
						'SELECT length(CAST(value AS BLOB)), substr(CAST(value AS BLOB), -8) FROM sample WHERE id=73'
					)
				).rows[0]
			).toMatchObject({ 0: 1100008, 1: Uint8Array.from(Buffer.from('original')).buffer });
		} finally {
			source.close();
			writer.close();
			restored.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('round trips large SQLite text and blobs in rowid, composite-key and shadowed-rowid tables', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-backup-large-values-'));
		const source = createClient({ url: ':memory:', intMode: 'bigint' });
		const restored = createClient({ url: ':memory:', intMode: 'bigint' });
		const text = Buffer.concat([
			Buffer.alloc(256 * 1024 - 1, 0x61),
			Buffer.from('🦉\u0000élève'.repeat(90_000)),
			Buffer.from([0xff, 0x80])
		]);
		const blob = Buffer.from([0, 0x80, 0xff, 0x27, 0x10]);
		const digestHex = (value: string) => createHash('sha256').update(value).digest('hex');
		try {
			await addFixtureJournal(source);
			await source.executeMultiple(`
				CREATE TABLE campus_backup_chunks (id INTEGER PRIMARY KEY, label TEXT, payload BLOB, score INTEGER);
				CREATE TABLE indexed_only (
					rowid TEXT COLLATE NOCASE, part INTEGER, label TEXT, payload BLOB, score INTEGER, PRIMARY KEY (rowid DESC, part)
				) WITHOUT ROWID;
				CREATE TABLE shadowed (rowid TEXT, _rowid_ TEXT, oid TEXT, label TEXT, payload BLOB, score INTEGER);
				INSERT INTO campus_backup_chunks VALUES
					(-9223372036854775808, 'before', X'01', 1), (9223372036854775807, 'after', X'02', 2);
				INSERT INTO campus_backup_chunks VALUES (1, '', X'', -9223372036854775808);
			`);
			await source.execute({
				sql: 'UPDATE campus_backup_chunks SET label=CAST(? AS TEXT), payload=CAST(zeroblob(1100000) || ? AS BLOB) WHERE id=1',
				args: [text, blob]
			});
			await source.executeMultiple(`
				INSERT INTO indexed_only SELECT 'key', id, label, payload, score FROM campus_backup_chunks;
				INSERT INTO shadowed SELECT 'same', 'key', 'values', label, payload, score FROM campus_backup_chunks;
			`);
			const backup = join(folder, 'backup.enc');
			const output = join(folder, 'backup.sql');
			const key = settings.CAMPUS_PRODUCTION_BACKUP_KEY;
			await createProductionBackup(source, backup, key, migrations, 1);
			await decryptBackupToFile(backup, output, key);
			await restored.executeMultiple(await readFile(output, 'utf8'));

			const values =
				'typeof(label) AS label_type, hex(label) AS label, typeof(payload) AS payload_type, hex(payload) AS payload, score';
			for (const query of [
				`SELECT id, ${values} FROM campus_backup_chunks ORDER BY id`,
				`SELECT rowid, part, ${values} FROM indexed_only ORDER BY rowid DESC, part`,
				`SELECT rowid, _rowid_, oid, ${values} FROM shadowed ORDER BY score`
			]) {
				const readRows = async (client: typeof source) =>
					(await client.execute(query)).rows.map(({ label, payload, ...row }) => ({
						...row,
						label: digestHex(String(label)),
						payload: digestHex(String(payload))
					}));
				expect(await readRows(restored)).toEqual(await readRows(source));
			}
			expect((await restored.execute('PRAGMA integrity_check')).rows[0][0]).toBe('ok');
			expect((await restored.execute("SELECT name FROM sqlite_temp_schema WHERE type='table'")).rows).toEqual([]);
		} finally {
			source.close();
			restored.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('leaves no artifact when export rejects an incompatible virtual table', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-backup-failure-'));
		const source = createClient({ url: ':memory:' });
		try {
			await addFixtureJournal(source);
			await source.execute('CREATE VIRTUAL TABLE sample USING fts5(content)');
			const backup = join(folder, 'backup.enc');
			await expect(
				createProductionBackup(source, backup, settings.CAMPUS_PRODUCTION_BACKUP_KEY, migrations, 1)
			).rejects.toThrow('Virtual and shadow tables require a dedicated backup procedure');
			await expect(readFile(backup)).rejects.toMatchObject({ code: 'ENOENT' });
		} finally {
			source.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('leaves no artifact when foreign key verification fails', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-backup-failure-'));
		const source = createClient({ url: ':memory:' });
		try {
			await addFixtureJournal(source);
			await source.executeMultiple(`
				PRAGMA foreign_keys=OFF;
				CREATE TABLE parent (id INTEGER PRIMARY KEY);
				CREATE TABLE child (parent_id INTEGER REFERENCES parent(id));
				INSERT INTO child VALUES (1);
			`);
			const backup = join(folder, 'backup.enc');
			await expect(
				createProductionBackup(source, backup, settings.CAMPUS_PRODUCTION_BACKUP_KEY, migrations, 1)
			).rejects.toThrow('foreign key validation failed');
			await expect(readFile(backup)).rejects.toMatchObject({ code: 'ENOENT' });
		} finally {
			source.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('applies only pending migrations after a durable backup, preserves rows and supports retries', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-ci-migrations-'));
		const client = createClient({ url: ':memory:' });
		try {
			await mkdir(join(folder, 'meta'));
			await writeFile(join(folder, '0000.sql'), 'CREATE TABLE demo (id INTEGER PRIMARY KEY, value TEXT);');
			await writeFile(
				join(folder, 'meta/_journal.json'),
				JSON.stringify({ entries: [{ tag: '0000', when: 1, breakpoints: true }] })
			);
			await migrate(drizzle(client), { migrationsFolder: folder });
			await client.execute("INSERT INTO demo VALUES (1, 'retained')");
			await writeFile(join(folder, '0001.sql'), 'ALTER TABLE demo ADD archived INTEGER DEFAULT false NOT NULL;');
			await writeFile(
				join(folder, 'meta/_journal.json'),
				JSON.stringify({
					entries: [
						{ tag: '0000', when: 1, breakpoints: true },
						{ tag: '0001', when: 2, breakpoints: true }
					]
				})
			);
			const expected = readMigrationFiles({ migrationsFolder: folder });
			const backup = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('upload failed'));
			await expect(applyPreparedMigrations(client, expected, folder, 1, backup)).rejects.toThrow('upload failed');
			expect((await client.execute('SELECT * FROM demo')).columns).not.toContain('archived');
			backup.mockResolvedValue();
			await applyPreparedMigrations(client, expected, folder, 1, backup);
			expect((await client.execute('SELECT value,archived FROM demo')).rows[0]).toMatchObject({
				value: 'retained',
				archived: 0
			});
			await applyPreparedMigrations(client, expected, folder, 2, backup);
			expect(backup).toHaveBeenCalledTimes(2);
		} finally {
			client.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('restores the complete repository schema and its exact migration journal', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'campus-backup-journal-'));
		const client = createClient({ url: ':memory:', intMode: 'bigint' });
		try {
			await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
			const expected = readMigrationFiles({ migrationsFolder: 'drizzle' });
			const backup = join(folder, 'schema.enc');
			const key = settings.CAMPUS_PRODUCTION_BACKUP_KEY;
			await expect(createProductionBackup(client, backup, key, expected, expected.length - 1)).rejects.toThrow(
				'changed before backup'
			);
			await expect(readFile(backup)).rejects.toMatchObject({ code: 'ENOENT' });
			await expect(createProductionBackup(client, backup, key, expected, expected.length)).resolves.toMatch(
				/^[a-f0-9]{64}$/
			);
		} finally {
			client.close();
			await rm(folder, { recursive: true, force: true });
		}
	});
	it('validates deployment credentials without a secrets file or logging their values', () => {
		const validate = (overrides: Record<string, string | undefined>) =>
			spawnSync(process.execPath, ['--import=tsx', 'scripts/production.ts', 'validate-secrets'], {
				env: {
					TURSO_DATABASE_URL: settings.TURSO_DATABASE_URL,
					TURSO_AUTH_TOKEN: settings.TURSO_AUTH_TOKEN,
					CLOUDFLARE_API_TOKEN: 'fictional-cloudflare-token',
					BETTER_AUTH_SECRET: 'fictional-auth-secret-'.repeat(2),
					...overrides
				},
				encoding: 'utf8'
			});
		const valid = validate({});
		expect(valid.status).toBe(0);
		expect(valid.stdout + valid.stderr).not.toContain('fictional');
		for (const overrides of [
			{ CLOUDFLARE_API_TOKEN: '' },
			{ BETTER_AUTH_SECRET: 'fictional' },
			{ QUIZ_EMAIL_QUEUE_NAME: 'fictional-quiz-email' }
		]) {
			const invalid = validate(overrides);
			expect(invalid.status).toBe(1);
			expect(invalid.stdout + invalid.stderr).not.toContain('fictional');
		}
	});
	it('places backup persistence and migration before deployment, only for the current production commit', async () => {
		const workflow = await readFile('.github/workflows/ci.yml', 'utf8');
		const job = workflow.split('\n  deploy:\n')[1].split('\n  deploy-preview:\n')[0];
		expect(job.indexOf('production-migrations.ts prepare')).toBeGreaterThan(job.indexOf('check-current-main'));
		const validation = job.indexOf('production.ts validate-secrets');
		expect(validation).toBeGreaterThan(job.indexOf('actions/upload-artifact@'));
		expect(job.indexOf('production-migrations.ts apply')).toBeGreaterThan(validation);
		expect(job.indexOf('production.ts secrets')).toBeGreaterThan(job.indexOf('production-migrations.ts apply'));
		expect(job.indexOf('wrangler deploy')).toBeGreaterThan(job.indexOf('production-migrations.ts apply'));
		expect(job).toContain('if-no-files-found: error');
		expect(job).toContain("if: steps.current.outputs.current == 'true'");
		const [backupPreparation, afterPreparation] = job.split('      - name: Recheck main before database writes');
		expect(backupPreparation).toContain('CAMPUS_PRODUCTION_BACKUP_KEY:');
		expect(afterPreparation).not.toContain('CAMPUS_PRODUCTION_BACKUP_KEY:');
		expect(afterPreparation).toContain("if: steps.migrations.outputs.pending == 'true'");
		expect(afterPreparation).toContain(
			"steps.migrations.outputs.pending == 'false' || steps.migration-current.outputs.current == 'true'"
		);
	});
});
