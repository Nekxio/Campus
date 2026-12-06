import { createClient, type Client, type Transaction } from '@libsql/client/web';
import { is, QueryPromise } from 'drizzle-orm';
import type { BatchItem, BatchResponse } from 'drizzle-orm/batch';
import { drizzle } from 'drizzle-orm/libsql/web';
import { SQLiteSelectBase } from 'drizzle-orm/sqlite-core';
import * as schema from './schema.js';

type DrizzleDatabase = ReturnType<typeof drizzle<typeof schema, Client>>;
type DrizzleTransaction = Parameters<Parameters<DrizzleDatabase['transaction']>[0]>[0];
type DatabaseTransaction = {
	batch: DrizzleDatabase['batch'];
	transaction: TransactionRunner;
} & DrizzleTransaction;
type TransactionRunner = <T>(operation: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;

const executeSeparately = async <U extends BatchItem<'sqlite'>, T extends readonly [U, ...U[]]>(
	queries: T
): Promise<BatchResponse<T>> => {
	const results: unknown[] = [];
	for (const query of queries) {
		// SQLite selects mix in QueryPromise without extending it.
		if (!is(query, QueryPromise) && !is(query, SQLiteSelectBase)) {
			throw new TypeError('Expected an executable SQLite batch query.');
		}
		results.push(await query.execute());
	}
	return results as BatchResponse<T>;
};

export const batchTransaction = (tx: DrizzleTransaction): DrizzleTransaction & Pick<DrizzleDatabase, 'batch'> =>
	'batch' in tx ? (tx as DatabaseTransaction) : Object.assign(tx, { batch: executeSeparately });

const withTransactionBatch = (tx: DrizzleTransaction, batch: DrizzleDatabase['batch']): DatabaseTransaction => {
	const transaction = tx.transaction.bind(tx);
	return Object.assign(tx, {
		batch,
		transaction: <T>(operation: (nested: DatabaseTransaction) => Promise<T>) =>
			transaction((nested) => operation(withTransactionBatch(nested, batch)))
	}) as DatabaseTransaction;
};

export const createDatabase = (client: Client): DrizzleDatabase => {
	const db = drizzle(client, { schema });
	const transaction: TransactionRunner = <T>(operation: (tx: DatabaseTransaction) => Promise<T>) => {
		let connection: Transaction;
		// Drizzle maps batch results using its normal query builders. Route those batches
		// through the same interactive transaction and any active nested savepoint.
		const scopedClient = new Proxy(client, {
			get: (target, key) => {
				if (key === 'transaction') return async () => (connection = await target.transaction());
				if (key === 'batch') return connection.batch.bind(connection);
				const member = Reflect.get(target, key, target);
				return typeof member === 'function' ? member.bind(target) : member;
			}
		});
		const scopedDb = drizzle(scopedClient, { schema });
		return scopedDb.transaction<T>((tx) => operation(withTransactionBatch(tx, scopedDb.batch.bind(scopedDb))));
	};
	return Object.assign(db, { transaction }) as { transaction: typeof transaction } & DrizzleDatabase;
};

// Drizzle's libSQL adapter ignores transaction configuration and defaults to write mode.
export const withReadTransactions = (client: Client): Client =>
	new Proxy(client, {
		get: (target, key) => {
			if (key === 'transaction') return () => target.transaction('read');
			const member = Reflect.get(target, key, target);
			return typeof member === 'function' ? member.bind(target) : member;
		}
	});

export function validateTursoSettings(url: string, authToken: string) {
	const parsed = new URL(url);
	if (
		!['libsql:', 'https:'].includes(parsed.protocol) ||
		!parsed.hostname ||
		parsed.username ||
		parsed.password ||
		parsed.search ||
		parsed.hash ||
		(parsed.pathname !== '/' && parsed.pathname !== '') ||
		!authToken
	) {
		throw new Error('Configurer TURSO_DATABASE_URL et TURSO_AUTH_TOKEN.');
	}
}

export function createTursoClient(url: string, authToken: string) {
	validateTursoSettings(url, authToken);
	return createClient({ url, authToken });
}

export type Database = DrizzleDatabase;
