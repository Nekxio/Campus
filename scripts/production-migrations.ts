import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { readMigrationFiles, type MigrationMeta } from 'drizzle-orm/migrator';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { developmentDatabaseUrl } from '../src/lib/server/db/targets.js';
import { backupStatements, decryptBackupToFile, hashBackup, writeVerifiedBackup } from './production-backup.js';
import {
	parseProductionDatabaseUrl,
	productionDatabaseSecrets,
	validateRelease,
	type ProductionEnvironment
} from './production.js';

export const productionMigrationSettings = (settings: ProductionEnvironment) => {
	const secrets = productionDatabaseSecrets(settings);
	const selected = parseProductionDatabaseUrl(settings.CAMPUS_PRODUCTION_DATABASE_URL);
	const connected = parseProductionDatabaseUrl(secrets.TURSO_DATABASE_URL);
	if (connected.hostname === new URL(developmentDatabaseUrl).hostname)
		throw new Error('Production cannot use the development database.');
	if (selected.hostname !== connected.hostname)
		throw new Error('Production database does not match CAMPUS_PRODUCTION_DATABASE_URL.');
	return { url: connected.url, authToken: secrets.TURSO_AUTH_TOKEN };
};

export const assertMigrationPrefix = (
	rows: ReadonlyArray<Readonly<Record<string, unknown>>>,
	expected: MigrationMeta[]
) => {
	if (
		!expected.length ||
		expected.some(
			(entry, index) =>
				!Number.isSafeInteger(entry.folderMillis) ||
				entry.folderMillis < 1 ||
				(index > 0 && entry.folderMillis <= expected[index - 1].folderMillis)
		)
	) {
		throw new Error('Invalid local migration order.');
	}
	if (
		rows.length > expected.length ||
		rows.some(
			(row, index) =>
				row.hash !== expected[index].hash || String(row.created_at) !== String(expected[index].folderMillis)
		)
	) {
		throw new Error('Production migration journal differs from the exact expected prefix.');
	}
	return rows.length;
};

const readJournal = async (client: Pick<Client, 'execute'>, expected: MigrationMeta[]) => {
	const result = await client.execute({
		sql: 'SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at, id LIMIT ?',
		args: [expected.length + 1]
	});
	return assertMigrationPrefix(result.rows, expected);
};

const verifyForeignKeys = async (client: Pick<Client, 'execute'>) => {
	if ((await client.execute('SELECT 1 FROM pragma_foreign_key_check LIMIT 1')).rows.length)
		throw new Error('Production foreign key validation failed.');
};

export const inspectProductionJournal = async (client: Pick<Client, 'execute'>, expected: MigrationMeta[]) => {
	const applied = await readJournal(client, expected);
	if (applied === expected.length) await verifyForeignKeys(client);
	return applied;
};

export const createProductionBackup = async (
	client: Client,
	path: string,
	key: string,
	expected: MigrationMeta[],
	applied: number
) => {
	const statements = backupStatements(client, async (transaction) => {
		if ((await readJournal(transaction, expected)) !== applied)
			throw new Error('Migration journal changed before backup.');
	});
	return writeVerifiedBackup(path, key, statements, async (restored) => {
		if ((await readJournal(restored, expected)) !== applied) throw new Error('Backup journal verification failed.');
		if ((await restored.execute('PRAGMA integrity_check(1)')).rows[0]?.[0] !== 'ok')
			throw new Error('Backup integrity verification failed.');
		await verifyForeignKeys(restored);
	});
};

export const applyPreparedMigrations = async (
	client: Client,
	expected: MigrationMeta[],
	folder: string,
	applied: number,
	requireBackup: () => Promise<void>
) => {
	if ((await readJournal(client, expected)) !== applied)
		throw new Error('Migration journal changed after preparation.');
	if (applied < expected.length) {
		await requireBackup();
		await migrate(drizzle(client), { migrationsFolder: folder });
	}
	if ((await readJournal(client, expected)) !== expected.length)
		throw new Error('Production migration journal is incomplete.');
	await verifyForeignKeys(client);
};

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

class MigrationStageError extends Error {}

const runStage = async <T>(stage: string, operation: () => T | Promise<T>): Promise<T> => {
	try {
		return await operation();
	} catch {
		// Driver and filesystem errors can contain private values. Only report the stage.
		throw new MigrationStageError('Production database operation failed during ' + stage + '.');
	}
};

const main = async () => {
	const command = process.argv[2];
	if (command === 'decrypt-backup') {
		const { CAMPUS_BACKUP_INPUT: input, CAMPUS_BACKUP_OUTPUT: output, CAMPUS_PRODUCTION_BACKUP_KEY: key } = process.env;
		if (!input || !output || !key) throw new Error('Backup input, new output path and recovery key are required.');
		await decryptBackupToFile(input, output, key);
		console.log('Backup decrypted to the selected private SQL file. Restore only into a new isolated database.');
		return;
	}
	const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
	await runStage('release validation', () => validateRelease(process.env, sha));
	const settings = await runStage('database configuration validation', () => productionMigrationSettings(process.env));
	if (!process.env.RUNNER_TEMP || !process.env.GITHUB_OUTPUT) throw new Error('GitHub runner context required.');
	if (command !== 'prepare' && command !== 'apply')
		throw new Error('Usage: production-migrations.ts <prepare|apply|decrypt-backup>');
	const folder = resolve('drizzle');
	const expected = await runStage('local migration loading', () => readMigrationFiles({ migrationsFolder: folder }));
	const signature = sha256(JSON.stringify(expected));
	const backupPath = resolve(process.env.RUNNER_TEMP, 'campus-production-backup.enc');
	const planPath = resolve(process.env.RUNNER_TEMP, 'campus-production-migrations.json');
	const client = await runStage('Turso client setup', () =>
		createClient({ url: settings.url, authToken: settings.authToken, intMode: 'bigint' })
	);
	try {
		if (command === 'prepare') {
			const applied = await runStage('Turso journal and integrity verification', () =>
				inspectProductionJournal(client, expected)
			);
			const pending = applied < expected.length;
			if (pending) {
				const key = process.env.CAMPUS_PRODUCTION_BACKUP_KEY ?? '';
				await runStage('encrypted backup preparation', async () => {
					const backupHash = await createProductionBackup(client, backupPath, key, expected, applied);
					await writeFile(planPath, JSON.stringify({ sha, signature, applied, backupHash }), {
						flag: 'wx',
						mode: 0o600
					});
				});
			}
			const output = process.env.GITHUB_OUTPUT;
			await runStage('migration status reporting', () => appendFile(output, 'pending=' + pending + '\n'));
			console.log(
				'Production journal verified: ' +
					applied +
					'/' +
					expected.length +
					(pending ? '; encrypted backup prepared.' : '; foreign keys valid, no migrations pending.')
			);
		} else {
			await runStage('migration plan and application verification', async () => {
				const plan = JSON.parse(await readFile(planPath, 'utf8'));
				if (
					plan.sha !== sha ||
					plan.signature !== signature ||
					!Number.isInteger(plan.applied) ||
					plan.applied < 0 ||
					plan.applied > expected.length
				)
					throw new Error('Invalid migration preparation.');
				await applyPreparedMigrations(client, expected, folder, plan.applied, async () => {
					if (!process.env.CAMPUS_BACKUP_ARTIFACT_ID?.match(/^\d+$/))
						throw new Error('Durable backup upload must succeed before migration.');
					if (!plan.backupHash || (await hashBackup(backupPath)) !== plan.backupHash)
						throw new Error('Prepared encrypted backup is missing or changed.');
				});
			});
			console.log(`Production migrations verified: ${expected.length}/${expected.length}; foreign keys valid.`);
		}
	} finally {
		client.close();
	}
};

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
	main().catch((cause: unknown) => {
		console.error(cause instanceof MigrationStageError ? cause.message : 'Production database command failed.');
		process.exitCode = 1;
	});
}
