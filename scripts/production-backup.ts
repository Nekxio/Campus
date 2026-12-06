import { createClient, type Client, type Transaction } from '@libsql/client';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdtemp, open, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

const backupHeader = Buffer.from('CAMPUS-BACKUP-1\n');
const nonceBytes = 12;
const tagBytes = 16;
const dataOffset = backupHeader.length + nonceBytes + tagBytes;
const pageRows = 32;
const pageRowBytes = 48 * 1024;
const individualRowBytes = 2 * 1024 * 1024;
const columnChunkBytes = 256 * 1024;
const restoreChunks = 'temp."campus_backup_chunks"';
const schemaPageRows = 16;
const maxSchemaBytes = 64 * 1024;

const keyBytes = (key: string) => {
	if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('CAMPUS_PRODUCTION_BACKUP_KEY must contain 32 hex-encoded bytes.');
	return Buffer.from(key, 'hex');
};

const identifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';

async function* schemaEntries(transaction: Transaction, tables: boolean) {
	for (let offset = 0; ; offset += schemaPageRows) {
		const { rows } = await transaction.execute({
			sql: `SELECT type, name, CASE WHEN length(CAST(sql AS BLOB)) <= ? THEN sql END AS ddl
				FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name,1,7) <> 'sqlite_'
				AND type ${tables ? '=' : '<>'} 'table' ORDER BY type, name LIMIT ? OFFSET ?`,
			args: [maxSchemaBytes, schemaPageRows, offset]
		});
		for (const row of rows) {
			if (typeof row.ddl !== 'string') throw new Error('A schema statement exceeds the backup size limit.');
			yield { name: String(row.name), ddl: row.ddl };
		}
		if (rows.length < schemaPageRows) return;
	}
}

// Text travels as hex so embedded NULs survive the driver. SQLite quotes numeric values before transport.
const encodeColumn = (column: string) =>
	`CASE typeof(${column}) WHEN 'text' THEN 'CAST(X''' || hex(CAST(${column} AS BLOB)) || ''' AS TEXT)' WHEN 'blob' THEN 'X''' || hex(${column}) || '''' ELSE quote(${column}) END`;

const insertRow = (table: string, columns: string[], values: string) =>
	`INSERT INTO main.${table} (${columns.join(',')}) VALUES (${values});`;

async function* insertChunkedRow(
	transaction: Transaction,
	table: string,
	columns: string[],
	locator: { clause: string; args: [bigint | number] }
) {
	const readColumn = async (projection: string, args: number[] = []) => {
		const { rows } = await transaction.execute({
			sql: `SELECT ${projection} FROM main.${table} ${locator.clause}`,
			args: [...args, ...locator.args]
		});
		if (!rows[0]) throw new Error('A row is missing from the backup snapshot.');
		return rows[0];
	};

	yield `CREATE TABLE ${restoreChunks} (
		column_number INTEGER, byte_offset INTEGER, chunk BLOB, PRIMARY KEY (column_number, byte_offset)
	) WITHOUT ROWID;`;
	const values: string[] = [];
	for (const [index, column] of columns.entries()) {
		const bytes = `CAST(${column} AS BLOB)`;
		const {
			storage_type: type,
			scalar_value: scalar,
			byte_length: length
		} = await readColumn(
			`typeof(${column}) AS storage_type,
				CASE WHEN typeof(${column}) IN ('text', 'blob') THEN length(${bytes}) END AS byte_length,
				CASE WHEN typeof(${column}) IN ('null', 'integer', 'real') THEN quote(${column}) END AS scalar_value`
		);
		if (typeof scalar === 'string') {
			values.push(scalar);
			continue;
		}
		const byteLength = Number(length);
		if (
			(type !== 'text' && type !== 'blob') ||
			(typeof length !== 'number' && typeof length !== 'bigint') ||
			!Number.isSafeInteger(byteLength) ||
			byteLength < 0
		)
			throw new Error('Invalid column metadata in the backup snapshot.');

		for (let offset = 0; offset < byteLength; offset += columnChunkBytes) {
			const { chunk } = await readColumn(`hex(substr(${bytes}, ?, ?)) AS chunk`, [offset + 1, columnChunkBytes]);
			if (typeof chunk !== 'string' || chunk.length !== 2 * Math.min(columnChunkBytes, byteLength - offset))
				throw new Error('Incomplete column chunk in the backup snapshot.');
			yield `INSERT INTO ${restoreChunks} VALUES (${index}, ${offset}, X'${chunk}');`;
		}

		// Concatenation is byte-preserving in the UTF-8 restore database, even across a character boundary.
		const assembled = `(SELECT group_concat(CAST(chunk AS TEXT), '') FROM (
			SELECT chunk FROM ${restoreChunks} WHERE column_number = ${index} ORDER BY byte_offset
		))`;
		values.push(`CAST(coalesce(${assembled}, '') AS ${type})`);
	}
	yield insertRow(table, columns, values.join(','));
	yield `DROP TABLE ${restoreChunks};`;
}

async function* insertStatements(transaction: Transaction, tableName: string) {
	const table = identifier(tableName);
	const { rows: schema } = await transaction.execute({
		sql: "SELECT type, wr FROM pragma_table_list WHERE schema = 'main' AND name = ?",
		args: [tableName]
	});
	if (schema[0]?.type !== 'table') throw new Error('Virtual and shadow tables require a dedicated backup procedure.');
	const { rows: columns } = await transaction.execute(`PRAGMA main.table_xinfo(${table})`);
	const writable = columns.filter((row) => Number(row.hidden) === 0).map((row) => identifier(String(row.name)));
	const primaryKey = columns
		.filter((row) => Number(row.pk) > 0)
		.sort((left, right) => Number(left.pk) - Number(right.pk))
		.map((row) => identifier(String(row.name)));
	const columnNames = new Set(columns.map((row) => String(row.name).toLowerCase()));
	const rowid = Number(schema[0].wr) === 0 && ['rowid', '_rowid_', 'oid'].find((name) => !columnNames.has(name));
	// If every rowid alias is shadowed, ties must represent identical values for offset reads.
	const order =
		rowid ||
		(Number(schema[0].wr)
			? primaryKey.join(',')
			: writable
					.map(
						(column) => `(typeof(${column}) || CASE typeof(${column}) WHEN 'real' THEN quote(${column})
				ELSE CAST(${column} AS BLOB) END) COLLATE BINARY`
					)
					.join(','));
	const encoded = writable.map(encodeColumn).join(" || ',' || ");
	// This bounds each remote result before hex encoding. Large rows use a separate single-row query.
	const size = writable.map((column) => `(64 + 2 * coalesce(length(CAST(${column} AS BLOB)),0))`).join(' + ');
	let cursor: bigint | null = null;
	let offset = 0;
	const readPage = async (rows: number, bytes: number) => {
		const projection = `SELECT ${rowid ? `CAST(${rowid} AS TEXT)` : 'NULL'} AS cursor,
			CASE WHEN ${size} <= ? THEN ${encoded} END AS encoded_values FROM main.${table}`;
		const seek = rowid && cursor !== null;
		return (
			await transaction.execute({
				sql: `${projection}${seek ? ` WHERE ${rowid} > ?` : ''} ORDER BY ${order} LIMIT ?${rowid ? '' : ' OFFSET ?'}`,
				args: rowid ? (seek ? [bytes, cursor, rows] : [bytes, rows]) : [bytes, rows, offset]
			})
		).rows;
	};
	for (;;) {
		const rows = await readPage(pageRows, pageRowBytes);
		for (const row of rows) {
			const values = row.encoded_values ?? (await readPage(1, individualRowBytes))[0]?.encoded_values;
			const rowCursor = rowid ? BigInt(String(row.cursor)) : null;
			if (typeof values === 'string') yield insertRow(table, writable, values);
			else {
				yield* insertChunkedRow(
					transaction,
					table,
					writable,
					rowCursor === null
						? { clause: `ORDER BY ${order} LIMIT 1 OFFSET ?`, args: [offset] }
						: { clause: `WHERE ${rowid} = ?`, args: [rowCursor] }
				);
			}
			if (rowid) cursor = rowCursor;
			else offset++;
		}
		if (rows.length < pageRows) return;
	}
}

export async function* backupStatements(client: Client, verifySnapshot: (transaction: Transaction) => Promise<void>) {
	const transaction = await client.transaction('read');
	try {
		await verifySnapshot(transaction);
		yield 'PRAGMA foreign_keys=OFF;';
		yield 'BEGIN TRANSACTION;';
		for await (const table of schemaEntries(transaction, true)) {
			yield table.ddl + ';';
			yield* insertStatements(transaction, table.name);
		}
		if ((await transaction.execute("SELECT 1 FROM sqlite_schema WHERE name = 'sqlite_sequence'")).rows.length) {
			yield 'DELETE FROM sqlite_sequence;';
			yield* insertStatements(transaction, 'sqlite_sequence');
		}
		for await (const schema of schemaEntries(transaction, false)) yield schema.ddl + ';';
		await transaction.commit();
		yield 'COMMIT;';
	} finally {
		transaction.close();
	}
}

async function* decryptedChunks(path: string, key: string) {
	const keyMaterial = keyBytes(key);
	const file = await open(path, 'r');
	try {
		const prefix = Buffer.alloc(dataOffset);
		const { bytesRead } = await file.read(prefix, 0, prefix.length, 0);
		if (bytesRead !== prefix.length || !prefix.subarray(0, backupHeader.length).equals(backupHeader))
			throw new Error('Invalid backup format.');
		const nonceEnd = backupHeader.length + nonceBytes;
		const decipher = createDecipheriv('aes-256-gcm', keyMaterial, prefix.subarray(backupHeader.length, nonceEnd));
		decipher.setAAD(backupHeader);
		decipher.setAuthTag(prefix.subarray(nonceEnd));
		for await (const chunk of file.createReadStream({ start: dataOffset })) yield decipher.update(chunk);
		yield decipher.final();
	} finally {
		await file.close();
	}
}

const hashChunks = async (chunks: AsyncIterable<Buffer>) => {
	const hash = createHash('sha256');
	for await (const chunk of chunks) hash.update(chunk);
	return hash.digest('hex');
};

export const hashBackup = (path: string) => hashChunks(createReadStream(path));

export const writeVerifiedBackup = async (
	path: string,
	key: string,
	statements: AsyncIterable<string>,
	verifyRestored: (restored: Client) => Promise<void>
) => {
	const keyMaterial = keyBytes(key);
	const directory = await mkdtemp(join(dirname(path), '.campus-backup-'));
	try {
		const staging = join(directory, 'backup.enc');
		const database = join(directory, 'verification.sqlite');
		await (await open(database, 'wx', 0o600)).close();
		const restored = new DatabaseSync(database);
		const plaintextHash = createHash('sha256');
		try {
			restored.exec('PRAGMA journal_mode=OFF; PRAGMA temp_store=FILE;');
			const nonce = randomBytes(nonceBytes);
			const cipher = createCipheriv('aes-256-gcm', keyMaterial, nonce);
			cipher.setAAD(backupHeader);
			const file = await open(staging, 'wx', 0o600);
			try {
				await file.writeFile(Buffer.concat([backupHeader, nonce, Buffer.alloc(tagBytes)]));
				for await (const statement of statements) {
					restored.exec(statement);
					const bytes = Buffer.from(statement + '\n');
					plaintextHash.update(bytes);
					await file.writeFile(cipher.update(bytes));
				}
				await file.writeFile(cipher.final());
				const { bytesWritten } = await file.write(cipher.getAuthTag(), 0, tagBytes, backupHeader.length + nonceBytes);
				if (bytesWritten !== tagBytes) throw new Error('Incomplete backup authentication tag.');
			} finally {
				await file.close();
			}
		} finally {
			restored.close();
		}
		const verification = createClient({ url: pathToFileURL(database).href, intMode: 'bigint' });
		try {
			await verifyRestored(verification);
		} finally {
			verification.close();
		}
		if ((await hashChunks(decryptedChunks(staging, key))) !== plaintextHash.digest('hex'))
			throw new Error('Backup encryption verification failed.');
		const digest = await hashBackup(staging);
		await link(staging, path);
		return digest;
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
};

export const decryptBackupToFile = async (input: string, output: string, key: string) => {
	const directory = await mkdtemp(join(dirname(output), '.campus-restore-'));
	try {
		const staging = join(directory, 'backup.sql');
		await pipeline(decryptedChunks(input, key), createWriteStream(staging, { flags: 'wx', mode: 0o600 }));
		await link(staging, output);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
};
