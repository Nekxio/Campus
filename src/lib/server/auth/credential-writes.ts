import { AsyncLocalStorage } from 'node:async_hooks';
import type { Client, InArgs, InStatement, Transaction, TransactionMode } from '@libsql/client/web';

const credentialPaths = new Set([
	'/api/auth/passkey/verify-registration',
	'/api/auth/passkey/verify-authentication',
	'/api/auth/oauth2/authorize',
	'/api/auth/oauth2/continue',
	'/api/auth/oauth2/consent',
	'/api/auth/oauth2/token',
	'/api/auth/oauth2/revoke'
]);

type WriteScope = { transaction: Transaction; nextSavepoint: number };

const nestedTransaction = async (scope: WriteScope): Promise<Transaction> => {
	const tx = scope.transaction;
	const savepoint = `credential_write_${scope.nextSavepoint++}`;
	await tx.execute(`SAVEPOINT ${savepoint}`);
	let closed = false;
	const commit = async () => {
		await tx.execute(`RELEASE SAVEPOINT ${savepoint}`);
		closed = true;
	};
	return {
		execute: tx.execute.bind(tx),
		batch: tx.batch.bind(tx),
		executeMultiple: tx.executeMultiple.bind(tx),
		commit,
		rollback: async () => {
			await tx.execute(`ROLLBACK TO SAVEPOINT ${savepoint}`);
			await commit();
		},
		get closed() {
			return closed;
		},
		close: () => {
			if (!closed) throw new Error('Credential savepoint requires an awaited rollback.');
		}
	};
};

const localWrites = new WeakMap<Client, Promise<unknown>>();

// Serialize multi-step SDK issuance against the operator's database write.
// SDK adapter transactions still roll back independently at a savepoint.
export const credentialWrites = (client: Client) => {
	const writeScopes = new AsyncLocalStorage<WriteScope>();
	const scopedClient: Client = {
		execute: (statement: InStatement, args?: InArgs) => {
			const sql: InStatement = typeof statement === 'string' ? { sql: statement, args } : statement;
			return writeScopes.getStore()?.transaction.execute(sql) ?? client.execute(sql);
		},
		batch: (statements, mode) => {
			const scope = writeScopes.getStore();
			if (!scope) return client.batch(statements, mode);
			return scope.transaction.batch(
				statements.map((statement) =>
					Array.isArray(statement) ? { sql: statement[0], args: statement[1] } : statement
				)
			);
		},
		transaction: (mode?: TransactionMode) => {
			const scope = writeScopes.getStore();
			return scope ? nestedTransaction(scope) : client.transaction(mode);
		},
		executeMultiple: (sql) => writeScopes.getStore()?.transaction.executeMultiple(sql) ?? client.executeMultiple(sql),
		migrate: client.migrate.bind(client),
		sync: client.sync.bind(client),
		get closed() {
			return client.closed;
		},
		get protocol() {
			return client.protocol;
		},
		close: client.close.bind(client),
		reconnect: client.reconnect.bind(client)
	};
	const run = async (operation: () => Promise<Response>) => {
		const transaction = await client.transaction('write');
		try {
			const result = await writeScopes.run({ transaction, nextSavepoint: 0 }, operation);
			if (result.status >= 500) await transaction.rollback();
			else await transaction.commit();
			return result;
		} finally {
			transaction.close();
		}
	};
	const handle = (request: Request, handler: (request: Request) => Promise<Response>) => {
		if (!credentialPaths.has(new URL(request.url).pathname.replace(/\/+$/, ''))) return handler(request);
		if (client.protocol !== 'file') return run(() => handler(request));
		// Auth instances sharing a local client must share its transaction queue.
		const result = (localWrites.get(client) ?? Promise.resolve()).then(() => run(() => handler(request)));
		localWrites.set(
			client,
			result.catch(() => undefined)
		);
		return result;
	};
	return { client: scopedClient, handle };
};
